import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { RobotsService } from './robots.service';
import { ROBOT_TOKEN_HEADER } from './auth/robot-token';
import { Roles } from '../common/decorators/roles.decorator';
import { Role, type RobotAgentId } from '@terra-os/types';

class CreateRobotDto {
  @IsString() name: string;
  @IsString() type: string;
  @IsString() @IsOptional() bridgeUrl?: string;
  // Ni '/', ni joker MQTT : le fleet est inséré tel quel dans terra/{fleet}/…
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{1,64}$/, { message: 'mqttFleet : lettres, chiffres, _ ou - (64 max)' })
  mqttFleet?: string | null;
  @IsOptional() @IsIn(['ugv', 'drone', 'brouette']) mqttAgent?: RobotAgentId | null;
  @IsString() @IsOptional() description?: string;
  @IsBoolean() @IsOptional() isSimulated?: boolean;
}

class UpdateRobotDto {
  @IsString() @IsOptional() name?: string;
  @IsString() @IsOptional() type?: string;
  @IsString() @IsOptional() bridgeUrl?: string;
  // Ni '/', ni joker MQTT : le fleet est inséré tel quel dans terra/{fleet}/…
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{1,64}$/, { message: 'mqttFleet : lettres, chiffres, _ ou - (64 max)' })
  mqttFleet?: string | null;
  @IsOptional() @IsIn(['ugv', 'drone', 'brouette']) mqttAgent?: RobotAgentId | null;
  @IsString() @IsOptional() description?: string;
  @IsBoolean() @IsOptional() isSimulated?: boolean;
}

@ApiTags('robots')
@ApiBearerAuth()
@Controller('robots')
export class RobotsController {
  constructor(private robotsService: RobotsService) {}

  @Get()
  findAll() {
    return this.robotsService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.robotsService.findById(id);
  }

  @Post()
  @Roles(Role.ADMIN)
  create(@Body() dto: CreateRobotDto) {
    return this.robotsService.create(dto);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  update(@Param('id') id: string, @Body() dto: UpdateRobotDto) {
    return this.robotsService.update(id, dto);
  }

  @Post(':id/token')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Génère (ou remplace) le token robot → API — affiché une seule fois' })
  async rotateToken(@Param('id') id: string) {
    const { token, setAt } = await this.robotsService.rotateApiToken(id);
    return { robotId: id, token, header: ROBOT_TOKEN_HEADER, setAt };
  }

  @Delete(':id/token')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  @ApiOperation({ summary: 'Révoque le token du robot' })
  async revokeToken(@Param('id') id: string) {
    await this.robotsService.revokeApiToken(id);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  remove(@Param('id') id: string) {
    return this.robotsService.remove(id);
  }
}
