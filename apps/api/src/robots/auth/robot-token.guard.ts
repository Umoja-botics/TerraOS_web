import { CanActivate, ExecutionContext, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { RobotsService } from '../robots.service';
import { ROBOT_AUTH_KEY } from './robot-auth.decorator';
import { ROBOT_TOKEN_HEADER, readRobotAuthMode, safeEqual, type RobotAuthMode } from './robot-token';

interface RobotRequest {
  headers: Record<string, string | string[] | undefined>;
  params: Record<string, string | undefined>;
  robotAuth?: { robotId: string | null; via: 'robot-token' | 'sim-token' | 'unauthenticated' };
}

/**
 * Guard global : ne s'applique qu'aux routes marquées @RobotAuth().
 *
 * - Route avec :robotId / :id → le token doit appartenir à CE robot.
 * - Route sans id robot → n'importe quel token robot valide.
 * - SIM_ROBOT_TOKEN : accepté uniquement si DEMO_MODE=true, et seulement
 *   pour des robots isSimulated (ou des routes sans id robot).
 */
@Injectable()
export class RobotTokenGuard implements CanActivate {
  private readonly logger = new Logger(RobotTokenGuard.name);
  private readonly mode: RobotAuthMode;
  private readonly simToken: string | null;
  private readonly warned = new Set<string>();

  constructor(
    private reflector: Reflector,
    private robotsService: RobotsService,
    config: ConfigService,
  ) {
    this.mode = readRobotAuthMode(config.get<string>('ROBOT_AUTH'));
    const demo = config.get<string>('DEMO_MODE') === 'true';
    const sim = config.get<string>('SIM_ROBOT_TOKEN')?.trim();
    this.simToken = demo && sim ? sim : null;
    if (this.mode === 'optional') {
      this.logger.warn('ROBOT_AUTH=optional — robots sans token acceptés (mode transition, à désactiver)');
    }
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isRobotRoute = this.reflector.getAllAndOverride<boolean>(ROBOT_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!isRobotRoute) return true;

    const req = context.switchToHttp().getRequest<RobotRequest>();
    const robotId = req.params.robotId ?? req.params.id ?? null;
    const header = req.headers[ROBOT_TOKEN_HEADER];
    const token = (Array.isArray(header) ? header[0] : header)?.trim() || null;

    if (token) {
      if (await this.acceptsSimToken(token, robotId)) {
        req.robotAuth = { robotId, via: 'sim-token' };
        return true;
      }
      const owner = robotId
        ? ((await this.robotsService.verifyApiToken(robotId, token)) ? robotId : null)
        : await this.robotsService.findIdByApiToken(token);
      if (owner) {
        req.robotAuth = { robotId: owner, via: 'robot-token' };
        return true;
      }
      throw new UnauthorizedException('Token robot invalide');
    }

    if (this.mode === 'optional' && !(robotId && (await this.robotsService.hasApiToken(robotId)))) {
      this.warnOnce(robotId ?? '(sans id robot)');
      req.robotAuth = { robotId, via: 'unauthenticated' };
      return true;
    }
    throw new UnauthorizedException(`En-tête ${ROBOT_TOKEN_HEADER} requis`);
  }

  private async acceptsSimToken(token: string, robotId: string | null): Promise<boolean> {
    if (!this.simToken || !safeEqual(token, this.simToken)) return false;
    return robotId === null || this.robotsService.isSimulated(robotId);
  }

  private warnOnce(key: string): void {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.logger.warn(`Requête robot sans token acceptée (ROBOT_AUTH=optional) : ${key}`);
  }
}
