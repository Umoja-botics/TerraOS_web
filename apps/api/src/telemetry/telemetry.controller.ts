import { Body, Controller, Param, Post } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { TelemetryGateway } from './telemetry.gateway';
import { TelemetryIngestService } from './telemetry-ingest.service';
import { RobotAuth } from '../robots/auth/robot-auth.decorator';
import type {
  RobotTelemetryEvent,
  RobotStatusEvent,
  SystemHealthEvent,
  RobotEventPayload,
  OrchestrationStatus,
} from '@terra-os/types';

@ApiTags('telemetry')
@Controller('robots/:id/telemetry')
export class TelemetryController {
  constructor(private ingest: TelemetryIngestService) {}

  @RobotAuth()
  @Post('status')
  @ApiOperation({ summary: 'Bridge pushes robot status' })
  pushStatus(@Param('id') robotId: string, @Body() body: Omit<RobotStatusEvent, 'robotId'>) {
    this.ingest.status(robotId, body);
    return { ok: true };
  }

  @RobotAuth()
  @Post()
  @ApiOperation({ summary: 'Bridge pushes telemetry data' })
  pushTelemetry(@Param('id') robotId: string, @Body() body: Omit<RobotTelemetryEvent, 'robotId'>) {
    this.ingest.telemetry(robotId, body);
    return { ok: true };
  }

  @RobotAuth()
  @Post('health')
  @ApiOperation({ summary: 'Bridge pushes system health' })
  pushHealth(@Param('id') robotId: string, @Body() body: Omit<SystemHealthEvent, 'robotId'>) {
    this.ingest.health(robotId, body);
    return { ok: true };
  }

  @RobotAuth()
  @Post('event')
  @ApiOperation({ summary: 'Bridge pushes robot event' })
  pushEvent(@Param('id') robotId: string, @Body() body: Omit<RobotEventPayload, 'robotId'>) {
    this.ingest.event(robotId, body);
    return { ok: true };
  }

  @RobotAuth()
  @Post('mission')
  @ApiOperation({ summary: 'Bridge pushes mission update' })
  async pushMission(@Param('id') robotId: string, @Body() body: Record<string, unknown>) {
    await this.ingest.mission(robotId, body);
    return { ok: true };
  }
}

// ── Agent status controller ────────────────────────────────────────────────

@ApiTags('telemetry')
@Controller('robots/:robotId/agents')
export class AgentsController {
  constructor(private ingest: TelemetryIngestService) {}

  @RobotAuth()
  @Post(':agentId/status')
  @ApiOperation({ summary: 'Bridge pushes agent mission status' })
  pushAgentStatus(
    @Param('robotId') robotId: string,
    @Param('agentId') agentId: string,
    @Body() body: Record<string, unknown>,
  ) {
    this.ingest.agentStatus(robotId, agentId, body);
    return { ok: true };
  }
}

// ── Orchestration controller ───────────────────────────────────────────────

import { Controller as Ctrl } from '@nestjs/common';

@ApiTags('orchestration')
@Ctrl('orchestration')
export class OrchestrationController {
  constructor(private gateway: TelemetryGateway) {}

  @RobotAuth()
  @Post('status')
  @ApiOperation({ summary: 'Bridge pushes multi-agent orchestration status' })
  pushStatus(@Body() body: OrchestrationStatus) {
    this.gateway.broadcastOrchestration(body);
    return { ok: true };
  }
}
