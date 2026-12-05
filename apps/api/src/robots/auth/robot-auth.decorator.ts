import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { ROBOT_TOKEN_HEADER } from './robot-token';

export const ROBOT_AUTH_KEY = 'robotAuth';

/**
 * Endpoint appelé par un bridge robot (pas par un utilisateur) :
 * pas de JWT, mais un token robot dans l'en-tête X-Robot-Token,
 * vérifié par RobotTokenGuard.
 */
export const RobotAuth = () =>
  applyDecorators(
    Public(),
    SetMetadata(ROBOT_AUTH_KEY, true),
    ApiHeader({ name: ROBOT_TOKEN_HEADER, description: 'Token du robot (Paramètres → Robots)', required: true }),
  );
