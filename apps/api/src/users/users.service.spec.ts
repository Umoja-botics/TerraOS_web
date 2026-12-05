import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { UsersService } from './users.service';
import type { UserEntity } from './user.entity';

const USER_ID = 'u-1';
const CURRENT = 'ancien-mot-de-passe';

function makeService(user: Partial<UserEntity> | null) {
  const repo = {
    findOne: jest.fn().mockResolvedValue(user),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { service: new UsersService(repo as any), repo };
}

async function storedHash(repo: { update: jest.Mock }): Promise<string> {
  expect(repo.update).toHaveBeenCalledTimes(1);
  const [where, values] = repo.update.mock.calls[0];
  expect(where).toEqual({ id: USER_ID });
  // Chaque changement de mot de passe doit révoquer les sessions (JwtStrategy).
  expect(typeof values.tokenVersion).toBe('function');
  expect(values.tokenVersion()).toBe('"tokenVersion" + 1');
  return values.passwordHash;
}

describe('UsersService — mots de passe', () => {
  let currentHash: string;
  const savedDemoMode = process.env.DEMO_MODE;

  beforeAll(async () => {
    currentHash = await bcrypt.hash(CURRENT, 4); // coût faible : tests rapides
  });

  afterEach(() => {
    process.env.DEMO_MODE = savedDemoMode;
  });

  const user = () => ({ id: USER_ID, email: 'ops@example.com', passwordHash: currentHash });

  describe('changeOwnPassword', () => {
    it('stocke un nouveau hash bcrypt valide', async () => {
      const { service, repo } = makeService(user());
      await service.changeOwnPassword(USER_ID, CURRENT, 'nouveau-mot-de-passe');
      const hash = await storedHash(repo);
      expect(hash).toMatch(/^\$2[aby]\$12\$/);
      expect(await bcrypt.compare('nouveau-mot-de-passe', hash)).toBe(true);
    });

    it('refuse un mot de passe actuel incorrect (400, pas 401)', async () => {
      const { service, repo } = makeService(user());
      await expect(service.changeOwnPassword(USER_ID, 'faux', 'nouveau-mot-de-passe'))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('refuse un nouveau mot de passe identique', async () => {
      const { service, repo } = makeService(user());
      await expect(service.changeOwnPassword(USER_ID, CURRENT, CURRENT))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('404 si l’utilisateur n’existe plus', async () => {
      const { service } = makeService(null);
      await expect(service.changeOwnPassword(USER_ID, CURRENT, 'nouveau-mot-de-passe'))
        .rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('resetPassword (admin)', () => {
    it('ne demande pas le mot de passe actuel', async () => {
      const { service, repo } = makeService(user());
      await service.resetPassword(USER_ID, 'mot-de-passe-admin');
      expect(await bcrypt.compare('mot-de-passe-admin', await storedHash(repo))).toBe(true);
    });
  });

  describe('comptes démo', () => {
    const demoUser = () => ({ ...user(), email: 'demo-operator@terraos.app' });

    it('bloqués quand DEMO_MODE=true', async () => {
      process.env.DEMO_MODE = 'true';
      const { service, repo } = makeService(demoUser());
      await expect(service.changeOwnPassword(USER_ID, CURRENT, 'nouveau-mot-de-passe'))
        .rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.resetPassword(USER_ID, 'nouveau-mot-de-passe'))
        .rejects.toBeInstanceOf(ForbiddenException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('modifiables hors DEMO_MODE (adresse sans statut particulier)', async () => {
      process.env.DEMO_MODE = 'false';
      const { service, repo } = makeService(demoUser());
      await service.changeOwnPassword(USER_ID, CURRENT, 'nouveau-mot-de-passe');
      expect(repo.update).toHaveBeenCalledTimes(1);
    });
  });
});
