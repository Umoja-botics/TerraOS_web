import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { RobotEntity } from '../robots/robot.entity';
import { PathEntity } from '../paths/path.entity';
import { MissionEntity } from '../missions/mission.entity';
import { UsersService } from '../users/users.service';
import { DEMO_ACCOUNT_EMAILS } from '../users/demo-accounts';
import { RobotStatus, MissionStatus, NavMode, Role } from '@terra-os/types';
import { buildFieldWaypoints } from './sim-arc';

// Stable IDs for the demo fleet (UGV reuses the historical sim id).
export const DEMO_IDS = {
  ugv:        '00000000-0000-0000-0000-000000000001',
  fieldPath:  '00000000-0000-0000-0000-000000000002',
  ugvMission: '00000000-0000-0000-0000-000000000003',
  cart:       '00000000-0000-0000-0000-000000000004',
  drone:      '00000000-0000-0000-0000-000000000005',
} as const;

export const DEMO_ROBOT_IDS = [DEMO_IDS.ugv, DEMO_IDS.cart, DEMO_IDS.drone];

/**
 * Seeds the demo fleet (3 simulators + 2 demo accounts) — but ONLY when
 * DEMO_MODE=true. Without it, no simulated robots or demo users exist, so
 * `pnpm dev` behaves exactly as a clean install (acceptance criterion 4).
 */
@Injectable()
export class SimSeedService implements OnApplicationBootstrap {
  private readonly log = new Logger(SimSeedService.name);

  constructor(
    @InjectRepository(RobotEntity)   private robots:   Repository<RobotEntity>,
    @InjectRepository(PathEntity)    private paths:    Repository<PathEntity>,
    @InjectRepository(MissionEntity) private missions: Repository<MissionEntity>,
    private users: UsersService,
    private config: ConfigService,
  ) {}

  get demoMode(): boolean {
    return this.config.get<string>('DEMO_MODE') === 'true';
  }

  async onApplicationBootstrap() {
    if (!this.demoMode) {
      this.log.log('DEMO_MODE off — no simulated robots or demo accounts seeded');
      return;
    }
    await this.seedAll();
  }

  /** Idempotent: create anything missing, refresh the MQTT link of the demo robots. */
  async seedAll() {
    await this.seedRobots();
    await this.seedPath();
    await this.ensureMissionTemplate();
    await this.seedDemoUsers();
  }

  /** Flotte MQTT de la démo (terra/{fleet}/…) : doit valoir MQTT_FLEET des simulateurs. */
  get demoFleet(): string {
    return this.config.get<string>('SIM_MQTT_FLEET') || 'demo';
  }

  /**
   * Les 3 simulateurs forment UNE flotte multi-agent, comme un robot Faucon
   * réel : l'UGV de référence + ses agents brouette et drone.
   */
  private async seedRobots() {
    const fleet = this.demoFleet;
    const robots = [
      { id: DEMO_IDS.ugv,   name: 'UGV Faucon (démo)',          type: 'ugv',   agent: 'ugv' as const,
        description: 'Robot de travail au sol — simulé' },
      { id: DEMO_IDS.cart,  name: 'Brouette logistique (démo)', type: 'cart',  agent: 'brouette' as const,
        description: 'Navette de transfert — simulée' },
      { id: DEMO_IDS.drone, name: 'Drone éclaireur (démo)',     type: 'drone', agent: 'drone' as const,
        description: 'Reconnaissance aérienne — simulée' },
    ];
    for (const r of robots) {
      const link = { mqttFleet: fleet, mqttAgent: r.agent, bridgeUrl: null, isSimulated: true };
      const existing = await this.robots.findOneBy({ id: r.id });
      if (!existing) {
        await this.robots.save({
          id: r.id, name: r.name, type: r.type, status: RobotStatus.OFFLINE,
          description: r.description, ...link,
        });
        this.log.log(`Demo robot created: ${r.name} (flotte ${fleet}, agent ${r.agent})`);
      } else if (existing.mqttFleet !== fleet || existing.mqttAgent !== r.agent
        || existing.bridgeUrl !== null || !existing.isSimulated) {
        await this.robots.update(r.id, link);
      }
    }
  }

  private async seedPath() {
    const waypoints = buildFieldWaypoints();
    const existing = await this.paths.findOneBy({ id: DEMO_IDS.fieldPath });
    if (existing) {
      // Refresh waypoints if the field geometry moved (e.g. new origin).
      if (existing.waypoints?.[0]?.lat !== waypoints[0].lat) {
        await this.paths.update(DEMO_IDS.fieldPath, { waypoints });
        this.log.log('Demo field path waypoints refreshed');
      }
      return;
    }
    await this.paths.save({
      id: DEMO_IDS.fieldPath,
      name: 'Champ démo — rangs parcelle nord',
      navMode: NavMode.FOLLOW_WAYPOINTS,
      waypoints,
      createdBy: DEMO_IDS.ugv,
      yamlContent: null,
    });
    this.log.log('Demo field path created (57 waypoints)');
  }

  /** Multi-agent demo mission: UGV (rows) + brouette (perimeter) + drone (recon). */
  private demoAgentsJson(): string {
    return JSON.stringify([
      { agentId: 'ugv', pathId: DEMO_IDS.fieldPath, task: 'follow_path' },
      { agentId: 'brouette', pathId: DEMO_IDS.fieldPath, task: 'follow_waypoints' },
      { agentId: 'drone', task: 'inspection' },
    ]);
  }

  /** Recreate the IDLE multi-agent mission template if absent (used on reset). */
  async ensureMissionTemplate() {
    const agentsJson = this.demoAgentsJson();
    const existing = await this.missions.findOneBy({ id: DEMO_IDS.ugvMission });
    if (existing) {
      const patch: Partial<MissionEntity> = {};
      if (existing.status !== MissionStatus.IDLE) {
        Object.assign(patch, { status: MissionStatus.IDLE, startedAt: null, endedAt: null });
      }
      if (existing.agentsJson !== agentsJson) patch.agentsJson = agentsJson;  // upgrade to multi-agent
      if (Object.keys(patch).length) await this.missions.update(DEMO_IDS.ugvMission, patch);
      return;
    }
    await this.missions.save({
      id: DEMO_IDS.ugvMission,
      robotId: DEMO_IDS.ugv,
      name: 'Mission agricole démo',
      pathId: DEMO_IDS.fieldPath,
      agentsJson,
      status: MissionStatus.IDLE,
      startedAt: null,
      endedAt: null,
      navMode: NavMode.FOLLOW_WAYPOINTS,
    });
    this.log.log('Demo multi-agent mission template created');
  }

  private async seedDemoUsers() {
    const accounts = [
      { email: DEMO_ACCOUNT_EMAILS[0],      name: 'Démo Viewer',
        role: Role.VIEWER,
        password: this.config.get<string>('DEMO_VIEWER_PASSWORD')   ?? 'demo-viewer' },
      { email: DEMO_ACCOUNT_EMAILS[1],      name: 'Démo Operator',
        role: Role.OPERATOR,
        password: this.config.get<string>('DEMO_OPERATOR_PASSWORD') ?? 'demo-operator' },
      // Admin account so /demo/reset + the VPS cron work out of the box.
      // MUST be given a strong DEMO_ADMIN_PASSWORD on any public deployment.
      { email: DEMO_ACCOUNT_EMAILS[2],      name: 'Démo Admin',
        role: Role.ADMIN,
        password: this.config.get<string>('DEMO_ADMIN_PASSWORD')    ?? 'demo-admin' },
    ];
    for (const a of accounts) {
      const existing = await this.users.findByEmail(a.email);
      if (existing) continue;
      await this.users.create({
        email: a.email, name: a.name, role: a.role, password: a.password,
      }).catch((err) => this.log.warn(`Demo user ${a.email}: ${String(err)}`));
      this.log.log(`Demo account created: ${a.email} (${a.role})`);
    }
  }
}
