/**
 * Point d'entrée unique des commandes API → robot.
 *
 * Choix du transport, par robot :
 *   1. robot.mqttFleet défini  → MQTT natif (contrat terra/{fleet}/…)
 *   2. sinon robot.bridgeUrl   → bridge HTTP legacy (transition)
 *   3. sinon                   → { ok: false, error: 'bridge_unavailable' }
 *
 * Les appelants (gateway WebSocket, MissionsService) ne connaissent plus ni
 * URL ni topic : ils envoient des RobotCommand.
 */
import { Injectable, Logger } from '@nestjs/common';
import { RobotsService } from '../robots/robots.service';
import type { RobotEntity } from '../robots/robot.entity';
import { AGENT_IDS, type AgentId, type LinkResult, type RobotCommand } from './robot-command';
import { commandToMessages, missionCommandMessages, normalizeMissionCommand, type MqttMessage } from './mqtt-topics';
import { MqttClientService } from './mqtt-client.service';
import { sendViaHttpBridge } from './http-bridge.transport';
import { UgvStartGate } from './ugv-start-gate';

/** Commandes réservées à l'UGV (Mode Manager, téléop). */
const UGV_ONLY = new Set<RobotCommand['kind']>(['teleop', 'mode_request', 'set_mode']);
const CANCELS_PENDING_START = new Set(['PAUSE', 'CANCEL', 'STOP']);

export function robotAgent(robot: Pick<RobotEntity, 'mqttAgent'>): AgentId {
  return robot.mqttAgent ?? 'ugv';
}

@Injectable()
export class RobotLinkService {
  private readonly logger = new Logger(RobotLinkService.name);
  private readonly startGates = new Map<string, UgvStartGate>();

  constructor(
    private readonly robots: RobotsService,
    private readonly mqtt: MqttClientService,
  ) {}

  /** Le robot a-t-il un moyen d'être commandé ? */
  hasLink(robot: Pick<RobotEntity, 'mqttFleet' | 'bridgeUrl'> | null | undefined): boolean {
    return !!(robot?.mqttFleet || robot?.bridgeUrl);
  }

  async send(robotId: string, cmd: RobotCommand): Promise<LinkResult> {
    const robot = await this.robots.findById(robotId).catch(() => null);
    return robot ? this.sendToRobot(robot, cmd) : { ok: false, error: 'bridge_unavailable' };
  }

  async sendToRobot(robot: RobotEntity, cmd: RobotCommand): Promise<LinkResult> {
    if (robot.mqttFleet) return this.sendMqtt(robot.mqttFleet, robotAgent(robot), cmd);
    if (robot.bridgeUrl) return sendViaHttpBridge(robot.bridgeUrl, cmd);
    return { ok: false, error: 'bridge_unavailable' };
  }

  /** Envoi direct à une URL de bridge (planificateur legacy : orchestratorUrl). */
  sendToBridgeUrl(bridgeUrl: string, cmd: RobotCommand): Promise<LinkResult> {
    return sendViaHttpBridge(bridgeUrl, cmd);
  }

  /**
   * Statut mission reçu de la flotte : libère un START UGV en attente
   * quand le coordinator a accepté la mission.
   */
  async onMissionStatus(fleet: string, state: string, totalWp: number): Promise<void> {
    if (!this.gate(fleet).onMissionStatus(state, totalWp)) return;
    this.logger.log(`[${fleet}] coordinator prêt (${totalWp} WP) → START UGV`);
    const result = await this.mqtt.publish(fleet, missionCommandMessages('ugv', 'START'));
    if (!result.ok) this.logger.warn(`[${fleet}] START différé non transmis : ${result.error}`);
  }

  private async sendMqtt(fleet: string, agent: AgentId, cmd: RobotCommand): Promise<LinkResult> {
    if (agent !== 'ugv' && UGV_ONLY.has(cmd.kind)) {
      return { ok: false, error: 'unsupported_for_agent' };
    }
    if (cmd.kind === 'mission_command') {
      return this.mqtt.publish(fleet, this.missionCommand(fleet, agent, cmd.agentId, cmd.command));
    }
    if (cmd.kind === 'mission_load') this.gate(fleet).onMissionLoaded();
    return this.mqtt.publish(fleet, commandToMessages(cmd));
  }

  private missionCommand(fleet: string, robotAgentId: AgentId, target: AgentId | 'all', command: string): MqttMessage[] {
    const cmd = normalizeMissionCommand(command);
    // Un robot « drone » ne pilote que son agent ; l'UGV (référence) pilote la flotte.
    const targets: readonly AgentId[] = target === 'all'
      ? (robotAgentId === 'ugv' ? AGENT_IDS : [robotAgentId])
      : [target];
    const gate = this.gate(fleet);
    const messages: MqttMessage[] = [];
    for (const agent of targets) {
      if (agent === 'ugv') {
        if (cmd === 'START' && !gate.requestStart()) {
          this.logger.warn(`[${fleet}] START UGV différé jusqu'à coordinator IDLE + total_wp > 0`);
          continue;
        }
        if (CANCELS_PENDING_START.has(cmd)) gate.cancelPending();
      }
      messages.push(...missionCommandMessages(agent, cmd));
    }
    return messages;
  }

  private gate(fleet: string): UgvStartGate {
    let gate = this.startGates.get(fleet);
    if (!gate) {
      gate = new UgvStartGate();
      this.startGates.set(fleet, gate);
    }
    return gate;
  }
}
