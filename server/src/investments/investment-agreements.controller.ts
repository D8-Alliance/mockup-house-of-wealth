import { Body, Controller, Get, Param, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../auth/current-user.decorator';
import { RequirePermission, Roles } from '../auth/roles.decorator';
import { AuthenticatedUser } from '../auth/identity.service';
import { FeatureModuleGuard } from '../modules/feature-module.guard';
import { RequireFeatureModule } from '../modules/feature-module.decorator';
import { InvestmentAgreementDecisionDto } from './investments.dto';
import { INVESTMENT_AGREEMENT_CHECKERS, InvestmentAgreementsService, sendPdf } from './investment-agreements.service';

/** Legal's checks of investors' signed agreements (Legal Officers have no pooling access, so this sits apart). */
@Controller('investment-agreements')
@UseGuards(FeatureModuleGuard)
@RequireFeatureModule('WEALTH_POOLING')
@Roles(...INVESTMENT_AGREEMENT_CHECKERS)
@RequirePermission('contracts', 'approve')
export class InvestmentAgreementsController {
  constructor(private readonly agreements: InvestmentAgreementsService) {}

  @Get('queue')
  queue(@CurrentUser() actor: AuthenticatedUser) { return this.agreements.queue(actor); }

  /** The agreement generated for the order, to compare with the signed copy. */
  @Get('orders/:orderId/agreement')
  async agreement(@CurrentUser() actor: AuthenticatedUser, @Param('orderId') orderId: string, @Res() response: Response) { return sendPdf(response, await this.agreements.agreementPdf(actor, orderId)); }

  @Get('orders/:orderId/copies/:copyId/file')
  async copyFile(@CurrentUser() actor: AuthenticatedUser, @Param('orderId') orderId: string, @Param('copyId') copyId: string, @Res() response: Response) { return sendPdf(response, await this.agreements.copyFile(actor, orderId, copyId)); }

  @Post(':copyId/decision')
  decide(@CurrentUser() actor: AuthenticatedUser, @Param('copyId') copyId: string, @Body() input: InvestmentAgreementDecisionDto) { return this.agreements.decide(actor, copyId, input); }
}
