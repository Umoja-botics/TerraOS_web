import { Module } from '@nestjs/common';
import { RobotsModule } from '../robots/robots.module';
import { MqttClientService } from './mqtt-client.service';
import { RobotLinkService } from './robot-link.service';

/** Transport API ↔ robot (MQTT natif, bridge HTTP legacy). */
@Module({
  imports: [RobotsModule],
  providers: [MqttClientService, RobotLinkService],
  exports: [MqttClientService, RobotLinkService],
})
export class RobotLinkModule {}
