import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RobotEntity } from './robot.entity';
import { RobotsService } from './robots.service';
import { RobotsController } from './robots.controller';
import { RobotTokenGuard } from './auth/robot-token.guard';

@Module({
  imports: [TypeOrmModule.forFeature([RobotEntity])],
  // Guard global, inactif hors des routes @RobotAuth() (voir robot-token.guard.ts)
  providers: [RobotsService, { provide: APP_GUARD, useClass: RobotTokenGuard }],
  controllers: [RobotsController],
  exports: [RobotsService],
})
export class RobotsModule {}
