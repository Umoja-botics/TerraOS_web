import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { UserEntity } from './user.entity';
import { isProtectedDemoAccount } from './demo-accounts';

const BCRYPT_ROUNDS = 12;
import { Role, type CreateUserDto, type UpdateUserDto } from '@terra-os/types';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(UserEntity)
    private repo: Repository<UserEntity>,
  ) {}

  async findAll(): Promise<UserEntity[]> {
    const users = await this.repo.find();
    return users.map((user) => this.sanitize(user));
  }

  async findById(id: string): Promise<UserEntity | null> {
    const user = await this.repo.findOneBy({ id });
    return this.sanitize(user);
  }

  async findByEmail(email: string, includePassword = false): Promise<UserEntity | null> {
    if (includePassword) {
      return this.repo
        .createQueryBuilder('user')
        .addSelect('user.passwordHash')
        .where('user.email = :email', { email })
        .getOne();
    }
    const user = await this.repo.findOneBy({ email });
    return this.sanitize(user);
  }

  countAdmins(): Promise<number> {
    return this.repo.countBy({ role: Role.ADMIN });
  }

  async create(dto: CreateUserDto): Promise<UserEntity> {
    const existing = await this.findByEmail(dto.email);
    if (existing) throw new ConflictException('Email already in use');

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    const user = this.repo.create({ ...dto, passwordHash });
    return this.sanitize(await this.repo.save(user));
  }

  async update(id: string, dto: UpdateUserDto): Promise<UserEntity> {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException(`User ${id} not found`);
    Object.assign(user, dto);
    return this.sanitize(await this.repo.save(user));
  }

  async remove(id: string): Promise<void> {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException(`User ${id} not found`);
    await this.repo.remove(user);
  }

  /**
   * Changement par l'utilisateur lui-même : exige le mot de passe actuel.
   * Erreurs en 400 (pas 401) : un 401 déconnecterait le client web.
   */
  async changeOwnPassword(id: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.findByIdWithHash(id);
    this.assertPasswordChangeAllowed(user);
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new BadRequestException('Mot de passe actuel incorrect');
    }
    if (currentPassword === newPassword) {
      throw new BadRequestException('Le nouveau mot de passe doit être différent de l\'actuel');
    }
    await this.storePassword(id, newPassword);
  }

  /** Réinitialisation par un administrateur (pas de mot de passe actuel requis). */
  async resetPassword(id: string, newPassword: string): Promise<void> {
    const user = await this.findByIdWithHash(id);
    this.assertPasswordChangeAllowed(user);
    await this.storePassword(id, newPassword);
  }

  private async findByIdWithHash(id: string): Promise<UserEntity> {
    const user = await this.repo.findOne({
      where: { id },
      select: { id: true, email: true, passwordHash: true },
    });
    if (!user) throw new NotFoundException(`User ${id} not found`);
    return user;
  }

  private assertPasswordChangeAllowed(user: UserEntity): void {
    if (isProtectedDemoAccount(user.email)) {
      throw new ForbiddenException('Mot de passe des comptes démo non modifiable');
    }
  }

  private async storePassword(id: string, password: string): Promise<void> {
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    // Incrément atomique côté SQL : invalide toutes les sessions existantes.
    await this.repo.update({ id }, { passwordHash, tokenVersion: () => '"tokenVersion" + 1' });
  }

  private sanitize<T extends UserEntity | null>(user: T): T {
    if (user) {
      delete (user as Partial<UserEntity>).passwordHash;
    }
    return user;
  }
}
