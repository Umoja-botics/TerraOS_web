import { UnauthorizedException } from '@nestjs/common';
import { DemoPlayerGuard } from './demo-player.guard';

function guard(env: Record<string, string>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new DemoPlayerGuard({ get: (k: string) => env[k] } as any);
}

function ctx(token?: string) {
  const headers = token === undefined ? {} : { 'x-robot-token': token };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { switchToHttp: () => ({ getRequest: () => ({ headers }) }) } as any;
}

describe('DemoPlayerGuard', () => {
  const demo = { DEMO_MODE: 'true', SIM_ROBOT_TOKEN: 'secret-token' };

  it('accepte le bon token en DEMO_MODE', () => {
    expect(guard(demo).canActivate(ctx('secret-token'))).toBe(true);
  });

  it('refuse un token absent ou faux', () => {
    expect(() => guard(demo).canActivate(ctx())).toThrow(UnauthorizedException);
    expect(() => guard(demo).canActivate(ctx('secret-tokeN'))).toThrow(UnauthorizedException);
  });

  it('refuse tout hors DEMO_MODE ou sans SIM_ROBOT_TOKEN configuré', () => {
    expect(() => guard({ ...demo, DEMO_MODE: 'false' }).canActivate(ctx('secret-token'))).toThrow(UnauthorizedException);
    expect(() => guard({ DEMO_MODE: 'true' }).canActivate(ctx(''))).toThrow(UnauthorizedException);
  });
});
