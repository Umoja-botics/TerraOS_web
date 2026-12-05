import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { Role } from '@terra-os/types';

@Entity('users')
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  email: string;

  @Column()
  name: string;

  @Column({ select: false })
  passwordHash: string;

  @Column({ type: 'varchar', default: Role.VIEWER })
  role: Role;

  /**
   * Version des sessions : recopiée dans le JWT (claim `tv`), incrémentée à
   * chaque changement de mot de passe → tous les tokens émis avant sont refusés.
   */
  @Column({ type: 'int', default: 0 })
  tokenVersion: number;

  @CreateDateColumn()
  createdAt: Date;
}
