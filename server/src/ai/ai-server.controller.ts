import { Body, Controller, Get, Put } from '@nestjs/common';
import { IsString, Matches } from 'class-validator';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser } from '../auth/identity.service';
import { AiServerService } from './ai-server.service';

export class SetActiveAiServerDto {
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9-]{0,39}$/)
  key!: string;
}

/** Lets an administrator see the AI servers listed in AI_SERVERS, check them, and choose the one in use. */
@Controller('admin/ai-servers')
export class AiServerController {
  constructor(private readonly servers: AiServerService) {}

  @Get()
  @Roles('Super Admin', 'AI Administrator')
  list() {
    return this.servers.list();
  }

  @Put('active')
  @Roles('Super Admin', 'AI Administrator')
  setActive(@Body() input: SetActiveAiServerDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.servers.setActive(input.key, actor);
  }
}
