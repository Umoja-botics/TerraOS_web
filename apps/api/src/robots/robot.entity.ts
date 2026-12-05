import { Column, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { RobotStatus, type RobotAgentId } from '@terra-os/types';

@Entity('robots')
export class RobotEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column()
  type: string;

  @Column({ type: 'varchar', default: RobotStatus.OFFLINE })
  status: RobotStatus;

  @Column({ type: 'text', nullable: true })
  bridgeUrl: string | null;

  // Lien MQTT natif : espace terra/{mqttFleet}/… (prioritaire sur bridgeUrl).
  @Column({ type: 'varchar', length: 64, nullable: true })
  mqttFleet: string | null;

  // Agent porté par ce robot dans la flotte : ugv | drone | brouette (null = ugv).
  @Column({ type: 'varchar', length: 16, nullable: true })
  mqttAgent: RobotAgentId | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @UpdateDateColumn({ nullable: true })
  lastSeen: Date | null;

  @Column({ type: 'simple-json', default: '{}' })
  config: Record<string, unknown>;

  // Demo simulators (no physical hardware). Drives the SIMULATION UI badge
  // and routes mission control to the scenario player instead of a real bridge.
  @Column({ type: 'boolean', default: false })
  isSimulated: boolean;

  // SHA-256 (hex) du token robot → API. Jamais renvoyé par l'API (select: false).
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  apiTokenHash?: string | null;

  // Date ISO de génération du token (varchar : portable sqlite/postgres).
  // null = aucun token configuré. Affiché dans l'UI, ne révèle rien du token.
  @Column({ type: 'varchar', length: 32, nullable: true })
  apiTokenSetAt: string | null;
}
