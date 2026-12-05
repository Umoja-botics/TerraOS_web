import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { RobotTokenGuard } from './robot-token.guard';
import { ROBOT_AUTH_KEY } from './robot-auth.decorator';
import { generateRobotToken, hashRobotToken, readRobotAuthMode, safeEqual } from './robot-token';

const ROBOT = 'robot-1';
const SIM_ROBOT = 'sim-1';
const VALID = 'trt_valide';
const SIM = 'sim-token-demo';

/** Faux RobotsService : ROBOT a le token VALID, SIM_ROBOT est simulé sans token. */
function robotsService(opts: { robotHasToken?: boolean } = {}) {
  const hasToken = opts.robotHasToken ?? true;
  return {
    verifyApiToken: jest.fn(async (id: string, t: string) => hasToken && id === ROBOT && t === VALID),
    findIdByApiToken: jest.fn(async (t: string) => (hasToken && t === VALID ? ROBOT : null)),
    hasApiToken: jest.fn(async (id: string) => hasToken && id === ROBOT),
    isSimulated: jest.fn(async (id: string) => id === SIM_ROBOT),
  };
}

function makeGuard(env: Record<string, string>, service = robotsService(), robotRoute = true) {
  const reflector = { getAllAndOverride: jest.fn((key: string) => (key === ROBOT_AUTH_KEY ? robotRoute : undefined)) };
  const config = { get: (k: string) => env[k] } as unknown as ConfigService;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new RobotTokenGuard(reflector as unknown as Reflector, service as any, config);
}

function ctx(params: Record<string, string>, token?: string) {
  const req = { params, headers: token === undefined ? {} : { 'x-robot-token': token } };
  return {
    ctx: {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext,
    req,
  };
}

const REQUIRED = { ROBOT_AUTH: 'required' };

describe('RobotTokenGuard', () => {
  it('ignore les routes non marquées @RobotAuth', async () => {
    const guard = makeGuard(REQUIRED, robotsService(), false);
    await expect(guard.canActivate(ctx({}).ctx)).resolves.toBe(true);
  });

  describe('ROBOT_AUTH=required (défaut)', () => {
    it('accepte le token du robot de l’URL', async () => {
      const { ctx: c, req } = ctx({ id: ROBOT }, VALID);
      await expect(makeGuard(REQUIRED).canActivate(c)).resolves.toBe(true);
      expect((req as { robotAuth?: unknown }).robotAuth).toEqual({ robotId: ROBOT, via: 'robot-token' });
    });

    it('lit aussi :robotId', async () => {
      await expect(makeGuard(REQUIRED).canActivate(ctx({ robotId: ROBOT }, VALID).ctx)).resolves.toBe(true);
    });

    it('refuse sans token', async () => {
      await expect(makeGuard(REQUIRED).canActivate(ctx({ id: ROBOT }).ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('refuse un token invalide', async () => {
      await expect(makeGuard(REQUIRED).canActivate(ctx({ id: ROBOT }, 'faux').ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('refuse le token d’un robot utilisé pour un AUTRE robot', async () => {
      await expect(makeGuard(REQUIRED).canActivate(ctx({ id: 'robot-2' }, VALID).ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('route sans id robot : accepte un token robot valide', async () => {
      await expect(makeGuard(REQUIRED).canActivate(ctx({}, VALID).ctx)).resolves.toBe(true);
    });

    it('une valeur inconnue de ROBOT_AUTH reste stricte', async () => {
      await expect(makeGuard({ ROBOT_AUTH: 'off' }).canActivate(ctx({ id: ROBOT }).ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });

  describe('ROBOT_AUTH=optional (transition)', () => {
    const OPTIONAL = { ROBOT_AUTH: 'optional' };

    it('accepte sans token un robot qui n’a PAS de token configuré', async () => {
      const guard = makeGuard(OPTIONAL, robotsService({ robotHasToken: false }));
      await expect(guard.canActivate(ctx({ id: ROBOT }).ctx)).resolves.toBe(true);
    });

    it('refuse sans token un robot qui A un token configuré', async () => {
      await expect(makeGuard(OPTIONAL).canActivate(ctx({ id: ROBOT }).ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('refuse toujours un token invalide', async () => {
      const guard = makeGuard(OPTIONAL, robotsService({ robotHasToken: false }));
      await expect(guard.canActivate(ctx({ id: ROBOT }, 'faux').ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });

  describe('SIM_ROBOT_TOKEN', () => {
    const DEMO = { ...REQUIRED, DEMO_MODE: 'true', SIM_ROBOT_TOKEN: SIM };

    it('accepté pour un robot simulé en DEMO_MODE', async () => {
      await expect(makeGuard(DEMO).canActivate(ctx({ id: SIM_ROBOT }, SIM).ctx)).resolves.toBe(true);
    });

    it('accepté pour une route sans id robot (scenario/complete)', async () => {
      await expect(makeGuard(DEMO).canActivate(ctx({}, SIM).ctx)).resolves.toBe(true);
    });

    it('refusé pour un robot réel', async () => {
      await expect(makeGuard(DEMO).canActivate(ctx({ id: ROBOT }, SIM).ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('refusé hors DEMO_MODE', async () => {
      const guard = makeGuard({ ...REQUIRED, SIM_ROBOT_TOKEN: SIM });
      await expect(guard.canActivate(ctx({ id: SIM_ROBOT }, SIM).ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });
});

describe('robot-token utils', () => {
  it('génère des tokens uniques, préfixés, ~256 bits', () => {
    const a = generateRobotToken();
    expect(a).toMatch(/^trt_[A-Za-z0-9_-]{43}$/);
    expect(generateRobotToken()).not.toBe(a);
  });

  it('hash SHA-256 hex stable', () => {
    expect(hashRobotToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('safeEqual gère des longueurs différentes', () => {
    expect(safeEqual('a', 'ab')).toBe(false);
    expect(safeEqual('ab', 'ab')).toBe(true);
  });

  it('readRobotAuthMode : seul "optional" assouplit', () => {
    expect(readRobotAuthMode(undefined)).toBe('required');
    expect(readRobotAuthMode(' Optional ')).toBe('optional');
    expect(readRobotAuthMode('false')).toBe('required');
  });
});
