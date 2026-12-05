import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';

function makeStrategy(user: { id: string; tokenVersion: number } | null) {
  const config = { getOrThrow: () => 'test-secret' };
  const users = { findById: jest.fn().mockResolvedValue(user) };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new JwtStrategy(config as any, users as any);
}

describe('JwtStrategy — révocation par tokenVersion', () => {
  it('accepte un token de la version courante', async () => {
    const user = { id: 'u1', tokenVersion: 2 };
    await expect(makeStrategy(user).validate({ sub: 'u1', email: 'a@b.c', tv: 2 })).resolves.toBe(user);
  });

  it('refuse un token émis avant un changement de mot de passe', async () => {
    const strategy = makeStrategy({ id: 'u1', tokenVersion: 3 });
    await expect(strategy.validate({ sub: 'u1', email: 'a@b.c', tv: 2 })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('token ancien format (sans tv) : valide tant que le mot de passe n\'a jamais changé', async () => {
    await expect(makeStrategy({ id: 'u1', tokenVersion: 0 }).validate({ sub: 'u1', email: 'a@b.c' })).resolves.toBeTruthy();
    await expect(makeStrategy({ id: 'u1', tokenVersion: 1 }).validate({ sub: 'u1', email: 'a@b.c' }))
      .rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('refuse un utilisateur supprimé', async () => {
    await expect(makeStrategy(null).validate({ sub: 'u1', email: 'a@b.c', tv: 0 })).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
