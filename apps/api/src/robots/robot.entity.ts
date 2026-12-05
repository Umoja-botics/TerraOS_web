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

  // Lien MQTT : espace terra/{mqttFleet}/… (seul lien robot ⇄ API).
  // null = robot enregistré mais non pilotable.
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
  // and routes mission start/pause/stop to the scenario player.
  @Column({ type: 'boolean', default: false })
  isSimulated: boolean;
}
