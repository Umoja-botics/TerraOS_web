import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiQuery, ApiOperation } from '@nestjs/swagger';
import { ReportsService } from './reports.service';
import { RobotAuth } from '../robots/auth/robot-auth.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '@terra-os/types';

@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private reportsService: ReportsService) {}

  @Get()
  @ApiQuery({ name: 'missionId', required: false })
  findAll(@Query('missionId') missionId?: string) {
    if (missionId) return this.reportsService.findByMission(missionId);
    return this.reportsService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.reportsService.findById(id);
  }

  @Delete(':id')
  @Roles(Role.OPERATOR, Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string) {
    return this.reportsService.delete(id);
  }
}

// Separate controller for bridge ingest — token robot (X-Robot-Token), pas de JWT
@ApiTags('telemetry')
@Controller('robots/:robotId/reports')
export class RobotReportsController {
  constructor(private reportsService: ReportsService) {}

  @RobotAuth()
  @Post()
  @ApiOperation({ summary: 'Bridge posts mission report when mission ends' })
  ingestReport(@Param('robotId') _robotId: string, @Body() body: Record<string, unknown>) {
    return this.reportsService.ingest(body);
  }
}
