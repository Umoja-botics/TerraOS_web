import { RobotStatus } from './enums';

export type RobotAgentId = 'ugv' | 'drone' | 'brouette';

export interface Robot {
  id: string;
  name: string;
  type: string;
  status: RobotStatus;
  /** Espace MQTT terra/{mqttFleet}/… — seul lien robot ⇄ API ; null = non pilotable. */
  mqttFleet: string | null;
  /** Agent porté par ce robot dans la flotte (ugv par défaut). */
  mqttAgent: RobotAgentId | null;
  description: string | null;
  lastSeen: string | null;
  config: Record<string, unknown>;
  /** True for demo simulators (no physical hardware). Drives UI badges. */
  isSimulated: boolean;
}

export interface CreateRobotDto {
  name: string;
  type: string;
  mqttFleet?: string | null;
  mqttAgent?: RobotAgentId | null;
  description?: string;
  config?: Record<string, unknown>;
  isSimulated?: boolean;
}

export interface UpdateRobotDto {
  name?: string;
  type?: string;
  mqttFleet?: string | null;
  mqttAgent?: RobotAgentId | null;
  description?: string;
  status?: RobotStatus;
  config?: Record<string, unknown>;
  isSimulated?: boolean;
}
