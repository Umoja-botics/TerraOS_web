/**
 * Contrat MQTT Terra — traduction commande → messages (logique pure, testée).
 *
 * Espace de noms : terra/{fleet}/…  (fleet = robot.mqttFleet)
 * Topics consommés côté robot (Faucon : agv_bridge, mission_bridge,
 * drone_bridge, brouette_bridge) :
 *
 *   commands/estop                {"active": bool}          → /terra/ihm/estop
 *   commands/acknowledge          {}                        → ACKNOWLEDGE Mode Manager
 *   commands/ugv/cmd_vel          {"linear":{"x"},"angular":{"z"}}
 *   commands/ugv/mission/command  {"cmd": START|PAUSE|RESUME|CANCEL}
 *   commands/ugv/mode/request     {"type": REQUEST_AUTONOMOUS|REQUEST_TELEOP|MISSION_LOCK|…}
 *   commands/ugv/mode/set         {"mode": "STANDBY"|…}
 *   commands/{drone|brouette}/mission  {"cmd": PAUSE|RESUME|CANCEL}
 *   mission/ugv                   mission unifiée → mission_bridge
 *
 * Reprend à l'identique le comportement de l'ancien bridge HTTP (apps/bridge).
 */
import type { AgentId, RobotCommand } from './robot-command';

export interface MqttMessage {
  /** Suffixe après terra/{fleet}/ */
  suffix: string;
  payload: Record<string, unknown>;
  qos: 0 | 1;
}

/** Saturation téléop côté cloud (le Mode Manager sature aussi : défense en profondeur). */
export const TELEOP_LIMITS = { linearMin: -0.3, linearMax: 0.5, angular: 0.8 } as const;

const FLEET_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Un fleet ne doit contenir ni '/', ni joker MQTT ('+', '#'). */
export function isValidFleet(fleet: unknown): fleet is string {
  return typeof fleet === 'string' && FLEET_RE.test(fleet);
}

export function topic(fleet: string, suffix: string): string {
  return `terra/${fleet}/${suffix}`;
}

/** terra/{fleet}/{suffix} → {fleet, suffix}, ou null si hors contrat. */
export function parseTopic(full: string): { fleet: string; suffix: string } | null {
  const m = /^terra\/([^/]+)\/(.+)$/.exec(full);
  if (!m || !isValidFleet(m[1])) return null;
  return { fleet: m[1], suffix: m[2] };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function normalizeModeRequest(type: string): string {
  const t = type.trim().toUpperCase();
  return t === 'REQUEST_AUTO' ? 'REQUEST_AUTONOMOUS' : t;
}

export function normalizeMissionCommand(command: string): string {
  const c = command.trim().toUpperCase();
  return c === 'ABORT' ? 'CANCEL' : c;
}

const REMOTE_AGENT_COMMANDS = new Set(['PAUSE', 'RESUME', 'CANCEL']);

/**
 * Messages pour une commande de mission vers un agent (hors START UGV différé,
 * géré par UgvStartGate). Drone/brouette démarrent au chargement : pas de START.
 */
export function missionCommandMessages(agent: AgentId, command: string): MqttMessage[] {
  const cmd = normalizeMissionCommand(command);
  if (agent === 'ugv') {
    return [{ suffix: 'commands/ugv/mission/command', payload: { cmd }, qos: 1 }];
  }
  return REMOTE_AGENT_COMMANDS.has(cmd)
    ? [{ suffix: `commands/${agent}/mission`, payload: { cmd }, qos: 1 }]
    : [];
}

/**
 * Traduction des commandes sans état. `mission_command` est traité par
 * RobotLinkService (ciblage 'all' + START différé).
 */
export function commandToMessages(cmd: Exclude<RobotCommand, { kind: 'mission_command' }>): MqttMessage[] {
  switch (cmd.kind) {
    case 'teleop':
      return [{
        suffix: 'commands/ugv/cmd_vel',
        payload: {
          linear: { x: clamp(cmd.linear, TELEOP_LIMITS.linearMin, TELEOP_LIMITS.linearMax) },
          angular: { z: clamp(cmd.angular, -TELEOP_LIMITS.angular, TELEOP_LIMITS.angular) },
        },
        qos: 0,
      }];
    case 'estop':
      return [{ suffix: 'commands/estop', payload: { active: cmd.active }, qos: 1 }];
    case 'acknowledge':
      return [{ suffix: 'commands/acknowledge', payload: {}, qos: 1 }];
    case 'mode_request':
      return [{ suffix: 'commands/ugv/mode/request', payload: { type: normalizeModeRequest(cmd.type) }, qos: 1 }];
    case 'set_mode':
      return [{ suffix: 'commands/ugv/mode/set', payload: { mode: cmd.mode.toUpperCase() }, qos: 1 }];
    case 'mission_load':
      return [{
        suffix: 'mission/ugv',
        payload: {
          mission_id: cmd.missionId,
          agents: [{
            id: cmd.agentId,
            task: String(cmd.payload['nav_mode'] ?? cmd.payload['task'] ?? 'FOLLOW_WAYPOINTS'),
            waypoints: cmd.payload['waypoints'] ?? [],
          }],
        },
        qos: 1,
      }];
    case 'orchestration_load':
      return [{ suffix: 'mission/ugv', payload: cmd.profile, qos: 1 }];
    case 'orchestration_command':
      return [{ suffix: 'commands/ugv/mission/command', payload: { cmd: cmd.command.toUpperCase() }, qos: 1 }];
  }
}
