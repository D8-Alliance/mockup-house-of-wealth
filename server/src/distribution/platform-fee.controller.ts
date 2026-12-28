import { Body, Controller, Get, Put } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsNumber, Max, Min } from 'class-validator';
import { CurrentUser } from '../auth/current-user.decorator';
import { Public, Roles } from '../auth/roles.decorator';
import { AuthenticatedUser } from '../auth/identity.service';
import { DistributionService } from './distribution.service';

export class PlatformFeeDto {
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(20) platformFeePct!: number;
}

/**
 * The platform fee: a % of the net profit to share, kept by the Settlement Officer before the profit is shared.
 * Anyone can read it (the terms and conditions show it); only a Super Admin changes it.
 */
@Controller('settlement/platform-fee')
export class PlatformFeeController {
  constructor(private readonly distributions: DistributionService) {}

  @Get()
  @Public()
  async get() { return { platformFeePct: await this.distributions.currentPlatformFeePct() }; }

  @Put()
  @Roles('Super Admin')
  set(@CurrentUser() actor: AuthenticatedUser, @Body() input: PlatformFeeDto) { return this.distributions.setPlatformFeePct(actor, input.platformFeePct); }
}
