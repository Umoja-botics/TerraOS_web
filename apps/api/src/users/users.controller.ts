import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { IsEmail, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { UsersService } from './users.service';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UserEntity } from './user.entity';
import { Role } from '@terra-os/types';

class CreateUserDto {
  @IsEmail() email: string;
  @IsString() name: string;
  @IsString() @MinLength(8) password: string;
  @IsEnum(Role) @IsOptional() role?: Role;
}

class UpdateUserDto {
  @IsString() @IsOptional() name?: string;
  @IsEnum(Role) @IsOptional() role?: Role;
}

// bcrypt ignore au-delà de 72 octets : on refuse plutôt que tronquer en silence.
class ChangeOwnPasswordDto {
  @IsString() currentPassword: string;
  @IsString() @MinLength(8) @MaxLength(72) newPassword: string;
}

class ResetPasswordDto {
  @IsString() @MinLength(8) @MaxLength(72) newPassword: string;
}

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private usersService: UsersService) {}

  // Déclarée avant les routes ':id' pour que 'me' ne soit pas lu comme un id.
  @Patch('me/password')
  @HttpCode(204)
  async changeOwnPassword(@CurrentUser() user: UserEntity, @Body() dto: ChangeOwnPasswordDto) {
    await this.usersService.changeOwnPassword(user.id, dto.currentPassword, dto.newPassword);
  }

  @Patch(':id/password')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  async resetPassword(@Param('id') id: string, @Body() dto: ResetPasswordDto) {
    await this.usersService.resetPassword(id, dto.newPassword);
  }

  @Get()
  @Roles(Role.ADMIN)
  findAll() {
    return this.usersService.findAll();
  }

  @Get(':id')
  @Roles(Role.ADMIN)
  findOne(@Param('id') id: string) {
    return this.usersService.findById(id);
  }

  @Post()
  @Roles(Role.ADMIN)
  create(@Body() dto: CreateUserDto) {
    return this.usersService.create(dto);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  update(@Param('id') id: string, @Body() dto: UpdateUserDto) {
    return this.usersService.update(id, dto);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  remove(@Param('id') id: string) {
    return this.usersService.remove(id);
  }
}
