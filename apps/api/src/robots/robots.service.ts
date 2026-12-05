import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RobotEntity } from './robot.entity';
import { generateRobotToken, hashRobotToken, safeEqual } from './auth/robot-token';
import { RobotStatus, type CreateRobotDto, type UpdateRobotDto } from '@terra-os/types';

@Injectable()
export class RobotsService {
  constructor(
    @InjectRepository(RobotEntity)
    private repo: Repository<RobotEntity>,
  ) {}

  findAll(): Promise<RobotEntity[]> {
    return this.repo.find();
  }

  /** Robots rattachés à un espace MQTT (routage de la télémétrie). */
  findByFleet(fleet: string): Promise<RobotEntity[]> {
    return this.repo.findBy({ mqttFleet: fleet });
  }

  async findById(id: string): Promise<RobotEntity> {
    const robot = await this.repo.findOneBy({ id });
    if (!robot) throw new NotFoundException(`Robot ${id} not found`);
    return robot;
  }

  create(dto: CreateRobotDto): Promise<RobotEntity> {
    return this.repo.save(this.repo.create(dto));
  }

  async update(id: string, dto: UpdateRobotDto): Promise<RobotEntity> {
    const robot = await this.findById(id);
    Object.assign(robot, dto);
    return this.repo.save(robot);
  }

  async updateLastSeen(id: string, status: RobotStatus): Promise<void> {
    await this.repo.update(id, { status, lastSeen: new Date() });
  }

  // ── Tokens robot → API ───────────────────────────────────────────────────

  /** Génère (ou remplace) le token du robot. Le clair n'est renvoyé qu'ici. */
  async rotateApiToken(id: string): Promise<{ token: string; setAt: string }> {
    await this.findById(id);
    const token = generateRobotToken();
    const setAt = new Date().toISOString();
    await this.repo.update({ id }, { apiTokenHash: hashRobotToken(token), apiTokenSetAt: setAt });
    return { token, setAt };
  }

  async revokeApiToken(id: string): Promise<void> {
    await this.findById(id);
    await this.repo.update({ id }, { apiTokenHash: null, apiTokenSetAt: null });
  }

  async verifyApiToken(id: string, token: string): Promise<boolean> {
    const stored = await this.findTokenHash(id);
    return !!stored && safeEqual(hashRobotToken(token), stored);
  }

  /** Pour les routes sans id robot : identifie le robot propriétaire du token. */
  async findIdByApiToken(token: string): Promise<string | null> {
    const robot = await this.repo.findOne({
      where: { apiTokenHash: hashRobotToken(token) },
      select: { id: true },
    });
    return robot?.id ?? null;
  }

  async hasApiToken(id: string): Promise<boolean> {
    return !!(await this.findTokenHash(id));
  }

  async isSimulated(id: string): Promise<boolean> {
    const robot = await this.repo.findOne({ where: { id }, select: { id: true, isSimulated: true } });
    return robot?.isSimulated === true;
  }

  private async findTokenHash(id: string): Promise<string | null> {
    const robot = await this.repo.findOne({ where: { id }, select: { id: true, apiTokenHash: true } });
    return robot?.apiTokenHash ?? null;
  }

  async remove(id: string): Promise<void> {
    const robot = await this.findById(id);
    await this.repo.remove(robot);
  }
}
