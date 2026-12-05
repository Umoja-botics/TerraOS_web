/**
 * Télémétrie MQTT → API : remplace le relais MQTT → HTTP des bridges.
 *
 * Pour chaque message terra/{fleet}/… :
 *   1. effets au niveau flotte (une fois) : datum, rapport de mission,
 *      libération du START UGV différé ;
 *   2. diffusion vers chaque robot de la flotte concerné (TelemetryIngestService).
 *
 * Présence : tout message publié par l'agent d'un robot le marque connecté ; sans message
 * pendant MQTT_ROBOT_TIMEOUT_S (défaut 10 s) il passe OFFLINE.
 *
 * Flotte simulée (tous ses robots isSimulated) : pas de rapport de mission
 * automatique, la démo génère les siens en fin de scénario (DemoService).
 */
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RobotStatus, type RobotEventPayload, type SystemHealthEvent } from '@terra-os/types';
import { RobotsService } from '../robots/robots.service';
import type { RobotEntity } from '../robots/robot.entity';
import { MissionsService } from '../missions/missions.service';
import { ReportsService } from '../reports/reports.service';
import { MissionReportTracker, type MissionReportPayload } from '../reports/mission-report-tracker';
import { MqttClientService } from '../robot-link/mqtt-client.service';
import { RobotLinkService, robotAgent } from '../robot-link/robot-link.service';
import { parseTopic } from '../robot-link/mqtt-topics';
import {
  agentGps, routeTelemetry, sourceAgent, type TelemetryRoute, type TelemetryScope,
} from '../robot-link/mqtt-telemetry-router';
import { TelemetryIngestService, toNumber } from './telemetry-ingest.service';

const FLEET_CACHE_MS = 5000;
const AGENT_TELEMETRY_INTERVAL_MS = 1000;   // même cadence que agent_bridge.py
const WATCHDOG_PERIOD_MS = 2000;
const LAST_SEEN_DB_REFRESH_MS = 30_000;

interface FleetState {
  datum?: { lat: number; lon: number };
  tracker: MissionReportTracker;
}

interface Presence {
  lastSeen: number;
  online: boolean;
  dbRefreshedAt: number;
}

@Injectable()
export class MqttTelemetryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttTelemetryService.name);
  private readonly fleets = new Map<string, FleetState>();
  private readonly fleetRobots = new Map<string, { at: number; robots: Promise<RobotEntity[]> }>();
  private readonly presence = new Map<string, Presence>();
  private readonly throttle = new Map<string, number>();
  private readonly timeoutMs: number;
  private watchdog?: NodeJS.Timeout;

  constructor(
    config: ConfigService,
    private readonly mqtt: MqttClientService,
    private readonly link: RobotLinkService,
    private readonly ingest: TelemetryIngestService,
    private readonly robots: RobotsService,
    private readonly missions: MissionsService,
    private readonly reports: ReportsService,
  ) {
    this.timeoutMs = Math.max(1, toNumber(config.get('MQTT_ROBOT_TIMEOUT_S'), 10)) * 1000;
  }

  onModuleInit(): void {
    this.mqtt.onMessage((topic, payload, retained) => {
      this.handle(topic, payload, retained).catch((err) => this.logger.warn(`MQTT ${topic} : ${String(err)}`));
    });
    this.watchdog = setInterval(() => this.checkPresence(), WATCHDOG_PERIOD_MS);
    this.watchdog.unref();
  }

  onModuleDestroy(): void {
    if (this.watchdog) clearInterval(this.watchdog);
  }

  /**
   * @param retained message rejoué par le broker (ex. datum) : il ne prouve
   *   pas que le robot est en ligne, la présence n'est donc pas mise à jour.
   */
  async handle(topic: string, raw: Buffer, retained = false): Promise<void> {
    const parsed = parseTopic(topic);
    if (!parsed) return;
    const payload = parseJsonObject(raw);
    if (!payload) return;

    const routes = routeTelemetry(parsed.suffix, payload);
    if (routes.length === 0) return;

    const robots = await this.robotsOf(parsed.fleet);
    if (robots.length === 0) return;   // flotte non enregistrée dans l'API

    if (!retained) {
      const source = sourceAgent(parsed.suffix);
      for (const robot of robots) if (robotAgent(robot) === source) this.markSeen(robot.id);
    }

    const fleet = this.fleetState(parsed.fleet);
    const simulated = robots.every((r) => r.isSimulated);
    for (const route of routes) {
      await this.applyFleetEffects(parsed.fleet, fleet, route, simulated);
      for (const robot of robots.filter((r) => inScope(r, route.scope))) {
        await this.applyToRobot(robot, fleet, route, parsed.suffix);
      }
    }
  }

  /** Effets uniques par message, indépendants du nombre de robots. */
  private async applyFleetEffects(
    fleetId: string, fleet: FleetState, { scope, action }: TelemetryRoute, simulated: boolean,
  ): Promise<void> {
    switch (action.kind) {
      case 'datum':
        fleet.datum = { lat: action.lat, lon: action.lon };
        return;
      case 'telemetry': {
        const gps = action.data['gps'] as Record<string, unknown> | undefined;
        if (gps) fleet.tracker.onGps(gps['lat'], gps['lon']);
        return;
      }
      case 'health':
        if (scope === 'ugv') fleet.tracker.onHealth(action.data);   // rapport = mission UGV
        return;
      case 'mission': {
        const finished = simulated ? null : fleet.tracker.onMissionStatus(action.data);
        if (finished) await this.saveReport(finished);
        await this.link.onMissionStatus(
          fleetId,
          String(action.data['state'] ?? 'IDLE'),
          toNumber(action.data['total_wp'] ?? action.data['totalWp'], 0),
        );
        return;
      }
      default:
        return;
    }
  }

  private async applyToRobot(robot: RobotEntity, fleet: FleetState, { action }: TelemetryRoute, suffix: string): Promise<void> {
    switch (action.kind) {
      case 'telemetry':
        if (robotAgent(robot) !== 'ugv' && !this.allow(`${robot.id}:${suffix}`)) return;
        this.ingest.telemetry(robot.id, action.data);
        return;
      case 'status':
        this.ingest.status(robot.id, action.data);
        return;
      case 'health':
        this.ingest.health(robot.id, action.data as unknown as Omit<SystemHealthEvent, 'robotId'>);
        return;
      case 'event':
        this.ingest.event(robot.id, action.data as unknown as Omit<RobotEventPayload, 'robotId'>);
        return;
      case 'mission':
        await this.ingest.mission(robot.id, action.data);
        return;
      case 'agent_status':
        this.ingest.agentStatus(robot.id, action.agentId, action.data);
        return;
      case 'agent_gps': {
        if (!this.allow(`${robot.id}:${suffix}`)) return;
        const gps = agentGps(action.data, fleet.datum);
        if (gps) this.ingest.telemetry(robot.id, { gps });
        return;
      }
      default:
        return;   // datum, seen : rien à diffuser
    }
  }

  private async saveReport(report: MissionReportPayload): Promise<void> {
    // mission_id = id de la mission API quand elle a été lancée depuis TerraOS.
    const mission = await this.missions.findById(report.mission_id).catch(() => null);
    if (mission) report.name = mission.name;
    await this.reports.ingest(report as unknown as Record<string, unknown>)
      .then(() => this.logger.log(`Rapport ${report.report_id} enregistré (${report.status})`))
      .catch((err) => this.logger.warn(`Rapport ${report.report_id} non enregistré : ${String(err)}`));
  }

  private markSeen(robotId: string): void {
    const now = Date.now();
    const p = this.presence.get(robotId);
    if (!p) {
      this.presence.set(robotId, { lastSeen: now, online: true, dbRefreshedAt: now });
      this.ingest.status(robotId, { connected: true });
      return;
    }
    p.lastSeen = now;
    if (!p.online) {
      p.online = true;
      p.dbRefreshedAt = now;
      this.ingest.status(robotId, { connected: true });
    } else if (now - p.dbRefreshedAt > LAST_SEEN_DB_REFRESH_MS) {
      p.dbRefreshedAt = now;
      void this.robots.updateLastSeen(robotId, RobotStatus.ONLINE).catch(() => undefined);
    }
  }

  checkPresence(now = Date.now()): void {
    for (const [robotId, p] of this.presence) {
      if (p.online && now - p.lastSeen > this.timeoutMs) {
        p.online = false;
        this.logger.warn(`Robot ${robotId} muet depuis ${Math.round((now - p.lastSeen) / 1000)} s → OFFLINE`);
        this.ingest.status(robotId, { connected: false });
      }
    }
  }

  private allow(key: string): boolean {
    const now = Date.now();
    if (now - (this.throttle.get(key) ?? 0) < AGENT_TELEMETRY_INTERVAL_MS) return false;
    this.throttle.set(key, now);
    return true;
  }

  private robotsOf(fleet: string): Promise<RobotEntity[]> {
    const cached = this.fleetRobots.get(fleet);
    if (cached && Date.now() - cached.at < FLEET_CACHE_MS) return cached.robots;
    const robots = this.robots.findByFleet(fleet).catch(() => []);
    this.fleetRobots.set(fleet, { at: Date.now(), robots });
    return robots;
  }

  private fleetState(fleet: string): FleetState {
    let state = this.fleets.get(fleet);
    if (!state) {
      state = { tracker: new MissionReportTracker() };
      this.fleets.set(fleet, state);
    }
    return state;
  }
}

function inScope(robot: RobotEntity, scope: TelemetryScope): boolean {
  return scope === 'fleet' || robotAgent(robot) === scope;
}

function parseJsonObject(raw: Buffer): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw.toString('utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}
