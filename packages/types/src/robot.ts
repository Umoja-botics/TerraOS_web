import { RobotStatus } from './enums';

export type RobotAgentId = 'ugv' | 'drone' | 'brouette';

export interface Robot {
  id: string;
  name: string;
  type: string;
  status: RobotStatus;
  bridgeUrl: string | null;
  /** Espace MQTT terra/{mqttFleet}/… — défini = commandes et télémétrie en MQTT direct. */
  mqttFleet: string | null;
  /** Agent porté par ce robot dans la flotte (ugv par défaut). */
  mqttAgent: RobotAgentId | null;
  description: string | null;
  lastSeen: string | null;
  config: Record<string, unknown>;
  /** True for demo simulators (no physical hardware). Drives UI badges. */
  isSimulated: boolean;
  /** Date ISO de génération du token robot → API ; null = aucun token. */
  apiTokenSetAt: string | null;
}

/** Réponse de POST /robots/:id/token — le token n'est jamais renvoyé ailleurs. */
export interface RobotTokenResponse {
  robotId: string;
  token: string;
  header: string;
  setAt: string;
}

export interface CreateRobotDto {
  name: string;
  type: string;
  bridgeUrl?: string;
  mqttFleet?: string | null;
  mqttAgent?: RobotAgentId | null;
  description?: string;
  config?: Record<string, unknown>;
  isSimulated?: boolean;
}

export interface UpdateRobotDto {
  name?: string;
  type?: string;
  bridgeUrl?: string;
  mqttFleet?: string | null;
  mqttAgent?: RobotAgentId | null;
  description?: string;
  status?: RobotStatus;
  config?: Record<string, unknown>;
  isSimulated?: boolean;
}
