/**
 * Commandes API → robot, indépendantes du transport.
 *
 * RobotLinkService les traduit en messages MQTT ; le reste de l'API ne
 * manipule que ces types.
 */
export type AgentId = 'ugv' | 'drone' | 'brouette';
export const AGENT_IDS: readonly AgentId[] = ['ugv', 'drone', 'brouette'];

export type RobotCommand =
  | { kind: 'teleop'; linear: number; angular: number }
  | { kind: 'estop'; active: boolean }
  | { kind: 'acknowledge' }
  | { kind: 'mode_request'; type: string }
  | { kind: 'set_mode'; mode: string }
  | { kind: 'mission_command'; agentId: AgentId | 'all'; command: string }
  | { kind: 'mission_load'; agentId: AgentId; missionId: string; payload: Record<string, unknown> }
  | { kind: 'orchestration_load'; profile: Record<string, unknown> }
  | { kind: 'orchestration_command'; command: string };

export interface LinkResult {
  ok: boolean;
  error?: string;
}

export function isAgentId(value: unknown): value is AgentId {
  return typeof value === 'string' && (AGENT_IDS as readonly string[]).includes(value);
}
