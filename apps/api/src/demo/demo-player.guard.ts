import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';

/** En-tête envoyé par le scenario player (apps/bridge/scenario_player.py). */
export const DEMO_PLAYER_TOKEN_HEADER = 'x-robot-token';

/**
 * Authentifie le scenario player de la démo (pas d'utilisateur, pas de JWT) :
 * SIM_ROBOT_TOKEN, accepté uniquement si DEMO_MODE=true.
 */
@Injectable()
export class DemoPlayerGuard implements CanActivate {
  private readonly token: string | null;

  constructor(config: ConfigService) {
    const demo = config.get<string>('DEMO_MODE') === 'true';
    const token = config.get<string>('SIM_ROBOT_TOKEN')?.trim();
    this.token = demo && token ? token : null;
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{ headers: Record<string, string | string[] | undefined> }>();
    const header = req.headers[DEMO_PLAYER_TOKEN_HEADER];
    const sent = (Array.isArray(header) ? header[0] : header)?.trim();
    if (!this.token || !sent || !safeEqual(sent, this.token)) {
      throw new UnauthorizedException('Token du scenario player invalide');
    }
    return true;
  }
}

/** Comparaison en temps constant. */
function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
