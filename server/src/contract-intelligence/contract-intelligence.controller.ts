import { Body, Controller, Get, Param, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser } from '../auth/identity.service';
import { CreateContractClauseDto, CreateContractInputSchemaDto, CreateContractTemplateDto, CreateDocumentVersionDto, CreateShariahRuleDto } from './contract-intelligence.dto';
import { ContractIntelligenceService } from './contract-intelligence.service';
import { AgreementGenerationService } from './agreement-generation.service';
import { AgreementPartyActionDto, AgreementReviewDto, AgreementWizardDto, LeaseAgreementDto, SignedCopyDecisionDto } from './agreement.dto';
import { FeatureModuleGuard } from '../modules/feature-module.guard';
import { RequireFeatureModule } from '../modules/feature-module.decorator';

@Controller('contract-intelligence')
@UseGuards(FeatureModuleGuard)
@RequireFeatureModule('CONTRACTS')
export class ContractIntelligenceController {
  constructor(private readonly engine: ContractIntelligenceService, private readonly agreements: AgreementGenerationService) {}

  @Get('agreements') listAgreements(@CurrentUser() actor: AuthenticatedUser) { return this.agreements.list(actor); }
  /** The Ijarah agreement of an approved direct lease, drafted by the asset owner from the lease's terms. */
  @Post('agreements/lease-drafts') createLeaseAgreement(@Body() input: LeaseAgreementDto, @CurrentUser() actor: AuthenticatedUser) { return this.agreements.draftForLease(actor, input); }
  @Post('agreements/drafts') createAgreementDraft(@Body() input: AgreementWizardDto, @CurrentUser() actor: AuthenticatedUser) { return this.agreements.createDraft(actor, input); }
  @Get('agreements/:agreementId') agreement(@Param('agreementId') id: string, @CurrentUser() actor: AuthenticatedUser) { return this.agreements.get(actor, id); }
  @Get('agreements/:agreementId/checks') agreementChecks(@Param('agreementId') id: string, @CurrentUser() actor: AuthenticatedUser) { return this.agreements.textChecks(actor, id); }
  @Post('agreements/:agreementId/gap-scan') agreementGapScan(@Param('agreementId') id: string, @CurrentUser() actor: AuthenticatedUser) { return this.agreements.gapScan(actor, id); }
  /** Agreements are signed on paper: a party uploads the scan of the signed approved version; a Legal Officer checks it. */
  @Post('agreements/:agreementId/signed-copies') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } })) uploadSignedCopy(@Param('agreementId') id: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() actor: AuthenticatedUser) { return this.agreements.uploadSignedCopy(actor, id, file); }
  @Get('agreements/:agreementId/signed-copies/:copyId/file') async signedCopyFile(@Param('agreementId') id: string, @Param('copyId') copyId: string, @CurrentUser() actor: AuthenticatedUser, @Res() response: Response) { const result = await this.agreements.signedCopyFile(actor, id, copyId); return response.set({ 'Content-Type': 'application/pdf', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `inline; filename="${result.filename}"` }).send(result.buffer); }
  @Post('agreements/:agreementId/signed-copies/:copyId/decision') decideSignedCopy(@Param('agreementId') id: string, @Param('copyId') copyId: string, @Body() input: SignedCopyDecisionDto, @CurrentUser() actor: AuthenticatedUser) { return this.agreements.decideSignedCopy(actor, id, copyId, input); }
  @Get('agreements/:agreementId/integrity') integrity(@Param('agreementId') id: string, @CurrentUser() actor: AuthenticatedUser) { return this.agreements.integrity(actor, id); }
  @Get('agreements/:agreementId/history.pdf') async historyPdf(@Param('agreementId') id: string, @CurrentUser() actor: AuthenticatedUser, @Res() response: Response) { const result = await this.agreements.historyPdf(actor, id); return response.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${result.filename}"` }).send(result.buffer); }
  @Get('agreements/:agreementId/signed.pdf') async signedPdf(@Param('agreementId') id: string, @CurrentUser() actor: AuthenticatedUser, @Res() response: Response) { const result = await this.agreements.signedPdf(actor, id); return response.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${result.filename}"` }).send(result.buffer); }
  @Get('agreements/:agreementId/timestamp.tsr') async signedTimestamp(@Param('agreementId') id: string, @CurrentUser() actor: AuthenticatedUser, @Res() response: Response) { const result = await this.agreements.signedTimestamp(actor, id); return response.set({ 'Content-Type': 'application/timestamp-reply', 'Content-Disposition': `attachment; filename="${result.filename}"` }).send(result.buffer); }
  @Post('agreements/:agreementId/party-action') partyAction(@Param('agreementId') id: string, @Body() input: AgreementPartyActionDto, @CurrentUser() actor: AuthenticatedUser) { return this.agreements.partyAction(actor, id, input); }
  @Post('agreements/:agreementId/review') reviewAgreement(@Param('agreementId') id: string, @Body() input: AgreementReviewDto, @CurrentUser() actor: AuthenticatedUser) { return this.agreements.review(actor, id, input); }
  @Get('agreements/:agreementId/download/:format') async downloadAgreement(@Param('agreementId') id: string, @Param('format') format: 'docx' | 'pdf', @CurrentUser() actor: AuthenticatedUser, @Res() response: Response) { if (!['docx', 'pdf'].includes(format)) return response.status(400).json({ message: 'Format must be docx or pdf' }); const result = await this.agreements.render(actor, id, format); return response.set({ 'Content-Type': result.contentType, 'Content-Disposition': `attachment; filename="${result.filename}"` }).send(result.buffer); }

  @Get('templates') templates(@CurrentUser() actor: AuthenticatedUser, @Query('contractType') contractType?: string) { return this.engine.listTemplates(actor, contractType); }
  @Post('templates') createTemplate(@Body() input: CreateContractTemplateDto, @CurrentUser() actor: AuthenticatedUser) { return this.engine.createTemplate(input, actor); }

  @Get('clauses') clauses(@CurrentUser() actor: AuthenticatedUser, @Query('contractType') contractType?: string) { return this.engine.listClauses(actor, contractType); }
  @Post('clauses') createClause(@Body() input: CreateContractClauseDto, @CurrentUser() actor: AuthenticatedUser) { return this.engine.createClause(input, actor); }

  @Get('input-schemas') inputSchemas(@CurrentUser() actor: AuthenticatedUser, @Query('contractType') contractType?: string) { return this.engine.listInputSchemas(actor, contractType); }
  @Post('input-schemas') createInputSchema(@Body() input: CreateContractInputSchemaDto, @CurrentUser() actor: AuthenticatedUser) { return this.engine.createInputSchema(input, actor); }

  @Get('rules') rules(@CurrentUser() actor: AuthenticatedUser, @Query('contractType') contractType?: string, @Query('jurisdiction') jurisdiction?: string) { return this.engine.listRules(actor, contractType, jurisdiction); }
  @Post('rules') createRule(@Body() input: CreateShariahRuleDto, @CurrentUser() actor: AuthenticatedUser) { return this.engine.createRule(input, actor); }

  @Get('documents/:documentId/versions') documentVersions(@Param('documentId') documentId: string, @CurrentUser() actor: AuthenticatedUser) { return this.engine.listDocumentVersions(documentId, actor); }
  @Post('documents/:documentId/versions') createDocumentVersion(@Param('documentId') documentId: string, @Body() input: CreateDocumentVersionDto, @CurrentUser() actor: AuthenticatedUser) { return this.engine.createDocumentVersion(documentId, input, actor); }
}
