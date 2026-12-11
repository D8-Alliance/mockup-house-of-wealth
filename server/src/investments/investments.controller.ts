import { Body, Controller, Get, Param, Patch, Post, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { CurrentUser } from '../auth/current-user.decorator';
import { RequirePermission, Roles } from '../auth/roles.decorator';
import { AuthenticatedUser } from '../auth/identity.service';
import { InvestmentsService } from './investments.service';
import { FeatureModuleGuard } from '../modules/feature-module.guard';
import { RequireFeatureModule } from '../modules/feature-module.decorator';
import { CancelInvestmentOrderDto, CreateInvestmentOrderDto, SettleInvestmentOrderDto } from './investments.dto';
import { InvestmentAgreementsService, sendPdf as pdf } from './investment-agreements.service';

@Controller('investments')
@UseGuards(FeatureModuleGuard)
@RequireFeatureModule('WEALTH_POOLING')
@RequirePermission('pooling', 'read')
export class InvestmentsController {
  constructor(private readonly investments: InvestmentsService, private readonly agreements: InvestmentAgreementsService) {}

  /** The investment agreement for the order, to print and sign on paper. */
  @Get('orders/:id/agreement')
  async agreement(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Res() response: Response) { return pdf(response, await this.agreements.agreementPdf(actor, id)); }

  /** The order's uploaded signed copies and where the agreement stands. */
  @Get('orders/:id/agreement/copies')
  agreementCopies(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) { return this.agreements.copies(actor, id); }

  @Post('orders/:id/agreement/copies')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  uploadAgreement(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @UploadedFile() file: Express.Multer.File | undefined) { return this.agreements.uploadSignedCopy(actor, id, file); }

  @Get('orders/:id/agreement/copies/:copyId/file')
  async agreementCopyFile(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Param('copyId') copyId: string, @Res() response: Response) { return pdf(response, await this.agreements.copyFile(actor, id, copyId)); }

  @Post('orders')
  create(@CurrentUser() actor: AuthenticatedUser, @Body() input: CreateInvestmentOrderDto) { return this.investments.createOrder(actor, input); }

  @Get('settlement-queue')
  @Roles('Super Admin', 'Settlement Officer', 'Portfolio Manager', 'Finance Officer')
  settlementQueue(@CurrentUser() actor: AuthenticatedUser) { return this.investments.settlementQueue(actor); }

  @Get('orders')
  list(@CurrentUser() actor: AuthenticatedUser) { return this.investments.listOrders(actor); }

  /** The signed-in investor's holding in each pool; investor accounts only. */
  @Get('positions')
  positions(@CurrentUser() actor: AuthenticatedUser) { return this.investments.positions(actor); }

  /** The investor's profit from each distribution period; investor accounts only. */
  @Get('distributions')
  distributions(@CurrentUser() actor: AuthenticatedUser) { return this.investments.myDistributions(actor); }

  /** Where the investor transfers the money for their own order, and the reference to use. */
  @Get('orders/:id/payment-instructions')
  paymentInstructions(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) { return this.investments.paymentInstructions(actor, id); }

  @Get('orders/:id')
  get(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) { return this.investments.getOrder(actor, id); }

  // Mirrors SETTLEMENT_ROLES in InvestmentsService; investors cannot settle (confirm payment of) orders.
  @Post('orders/:id/settle')
  @Roles('Super Admin', 'Settlement Officer', 'Portfolio Manager', 'Finance Officer')
  settle(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() input: SettleInvestmentOrderDto) { return this.investments.settle(actor, id, input.paymentReference); }

  /** Settled orders in pools that missed their minimum: Finance returns each one in full. */
  @Get('refund-queue')
  @Roles('Super Admin', 'Settlement Officer', 'Portfolio Manager', 'Finance Officer')
  refundQueue(@CurrentUser() actor: AuthenticatedUser) { return this.investments.refundQueue(actor); }

  @Post('orders/:id/refund')
  @Roles('Super Admin', 'Settlement Officer', 'Portfolio Manager', 'Finance Officer')
  refund(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() input: SettleInvestmentOrderDto) { return this.investments.refund(actor, id, input.paymentReference); }

  @Patch('orders/:id/cancel')
  cancel(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() input: CancelInvestmentOrderDto) { return this.investments.cancel(actor, id, input.reason); }
}
