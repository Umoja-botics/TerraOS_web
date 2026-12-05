import type { RobotAgentId } from '@terra-os/types';

const AGENTS: RobotAgentId[] = ['ugv', 'drone', 'brouette'];

/** Agent MQTT déduit du type de robot (UGV / DRONE / BROUETTE), ugv par défaut. */
export function agentFromType(type: string): RobotAgentId {
  const t = type.trim().toLowerCase() as RobotAgentId;
  return AGENTS.includes(t) ? t : 'ugv';
}

/** Champs de lien MQTT à envoyer à l'API : fleet vide = lien MQTT retiré. */
export function mqttLinkFields(fleet: string, type: string): { mqttFleet: string | null; mqttAgent: RobotAgentId | null } {
  const f = fleet.trim();
  return f ? { mqttFleet: f, mqttAgent: agentFromType(type) } : { mqttFleet: null, mqttAgent: null };
}

export const MQTT_FLEET_PATTERN = '[A-Za-z0-9_\\-]{1,64}';
