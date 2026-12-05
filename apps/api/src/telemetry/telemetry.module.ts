import { Module } from '@nestjs/common';
import { TelemetryGateway } from './telemetry.gateway';
import { TelemetryController, AgentsController, OrchestrationController } from './telemetry.controller';
import { TelemetryIngestService } from './telemetry-ingest.service';
import { MqttTelemetryService } from './mqtt-telemetry.service';
import { RobotsModule } from '../robots/robots.module';
import { MissionsModule } from '../missions/missions.module';
import { ReportsModule } from '../reports/reports.module';
import { RobotLinkModule } from '../robot-link/robot-link.module';
import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [RobotsModule, MissionsModule, ReportsModule, RobotLinkModule, AuthModule, UsersModule],
  providers: [TelemetryGateway, TelemetryIngestService, MqttTelemetryService],
  controllers: [TelemetryController, AgentsController, OrchestrationController],
  exports: [TelemetryGateway],
})
export class TelemetryModule {}
