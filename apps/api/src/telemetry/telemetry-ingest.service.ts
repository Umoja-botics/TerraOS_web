/**
 * Ingestion de la télémétrie robot, indépendante du transport.
 *
 * Appelée par les routes HTTP (bridges legacy, simulateurs) et par
 * MqttTelemetryService (lien MQTT natif) : un seul chemin de traitement.
 */
import { Injectable } from '@nestjs/common';
import { RobotStatus } from '@terra-os/types';
import type {
  AgentStatusEvent,
  MissionUpdateEvent,
  RobotEventPayload,
  RobotStatusEvent,
  RobotTelemetryEvent,
  SystemHealthEvent,
} from '@terra-os/types';
import { TelemetryGateway } from './telemetry.gateway';
import { MissionsService } from '../missions/missions.service';
import { RobotsService } from '../robots/robots.service';

@Injectable()
export class TelemetryIngestService {
  constructor(
    private readonly gateway: TelemetryGateway,
    private readonly missions: MissionsService,
    private readonly robots: RobotsService,
  ) {}

  /** Mise à jour partielle : chaque source n'envoie que ce qu'elle connaît. */
  status(robotId: string, body: Partial<Omit<RobotStatusEvent, 'robotId'>>): void {
    this.gateway.broadcastStatus({ robotId, ...body } as RobotStatusEvent);
    const dbStatus = body.connected === false ? RobotStatus.OFFLINE : RobotStatus.ONLINE;
    void this.robots.updateLastSeen(robotId, dbStatus).catch(() => undefined);
  }

  telemetry(robotId: string, body: Record<string, unknown>): void {
    this.gateway.broadcastTelemetry({ robotId, ...body } as RobotTelemetryEvent);
  }

  health(robotId: string, body: Omit<SystemHealthEvent, 'robotId'>): void {
    this.gateway.broadcastHealth({ robotId, ...body });
  }

  event(robotId: string, body: Omit<RobotEventPayload, 'robotId'>): void {
    this.gateway.broadcastEvent({ robotId, ...body });
  }

  async mission(robotId: string, body: Record<string, unknown>): Promise<MissionUpdateEvent> {
    const mission = {
      robotId,
      missionId: String(body['missionId'] ?? body['mission_id'] ?? ''),
      state: String(body['state'] ?? 'IDLE'),
      currentWp: toNumber(body['currentWp'] ?? body['current_wp'], 0),
      totalWp: toNumber(body['totalWp'] ?? body['total_wp'], 0),
      navMode: String(body['navMode'] ?? body['nav_mode'] ?? ''),
      error: String(body['error'] ?? ''),
    } satisfies MissionUpdateEvent;
    this.gateway.broadcastMissionUpdate(mission);
    await this.missions.syncFromMissionStatus(robotId, mission).catch(() => undefined);
    return mission;
  }

  agentStatus(robotId: string, agentId: string, body: Record<string, unknown>): void {
    const currentWp = toNumber(body['currentWp'] ?? body['current_wp'], 0);
    const totalWp = toNumber(body['totalWp'] ?? body['total_wp'], 0);
    const rawProgress = body['progress'];
    const progress = rawProgress !== undefined
      ? toNumber(rawProgress, 0)
      : totalWp > 0 ? Math.round((currentWp / totalWp) * 100) : 0;
    this.gateway.broadcastAgentStatus({
      robotId,
      agentId: agentId as AgentStatusEvent['agentId'],
      state: String(body['state'] ?? 'IDLE') as AgentStatusEvent['state'],
      currentWp,
      totalWp,
      progress,
    });
  }
}

export function toNumber(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
