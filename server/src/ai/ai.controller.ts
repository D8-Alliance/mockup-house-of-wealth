import { Body, Controller, Get, Param, Patch, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthenticatedUser } from '../auth/identity.service';
import { Roles } from '../auth/roles.decorator';
import { FeatureModuleGuard } from '../modules/feature-module.guard';
import { RequireFeatureModule } from '../modules/feature-module.decorator';
import { AiService } from './ai.service';
import { CitationAuditService } from './citation-audit.service';
import { PreparedAnswersService } from './prepared-answers.service';
import { AiDecisionDto, PrepareAnswerDto, PreparedAnswerQueryDto, PreparedAnswerReviewDto, PreparedAnswerUpdateDto, AssetAdvisorDto, AssetOfferAdvisorDto, PartnershipReviewAssistDto, ChatDto, ContractAdvisorDto, ContractDraftDto, ContractRetrievalDto, DueDiligenceDto, ProjectDueDiligenceDto, RagDocumentDto, RagReviewDto, RagSearchDto, RagSupersedeDto, RagUploadMetadataDto, CitationAuditQueryDto, CitationReviewDto, ShariahAnalyzeDto, ShariahValidationDto } from './ai.dto';
import { FeasibilityReviewDto } from './project-feasibility.dto';

@Controller('ai')
@UseGuards(FeatureModuleGuard)
@RequireFeatureModule('AI_INTELLIGENCE')
export class AiController {
  constructor(private readonly ai: AiService, private readonly citations: CitationAuditService, private readonly prepared: PreparedAnswersService) {}

  // Citation Audit (per-role scope and audit logging live in CitationAuditService).
  @Get('citations')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin', 'Shariah Reviewer', 'Shariah Committee')
  listCitations(@CurrentUser() actor: AuthenticatedUser, @Query() query: CitationAuditQueryDto) { return this.citations.list(actor, query); }

  @Get('citations/summary')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin', 'Shariah Reviewer', 'Shariah Committee')
  citationSummary(@CurrentUser() actor: AuthenticatedUser, @Query() query: CitationAuditQueryDto) { return this.citations.summary(actor, query); }

  @Get('citations/export')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin', 'Shariah Reviewer', 'Shariah Committee')
  async exportCitations(@CurrentUser() actor: AuthenticatedUser, @Query() query: CitationAuditQueryDto, @Res() response: Response) {
    const result = await this.citations.exportCsv(actor, query);
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
    response.setHeader('X-Row-Count', String(result.rowCount));
    // BOM so spreadsheet apps read UTF-8 (Arabic/Malay text) correctly.
    response.send(`\uFEFF${result.csv}`);
  }

  @Post('citations/:id/review')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin')
  reviewCitation(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() input: CitationReviewDto) { return this.citations.review(actor, id, input); }

  // Prepared answers (knowledge-base managers; the service also checks the role and the country).
  @Get('prepared-answers')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin')
  listPreparedAnswers(@CurrentUser() actor: AuthenticatedUser, @Query() query: PreparedAnswerQueryDto) { return this.prepared.list(actor, query.status); }

  @Post('prepared-answers')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin')
  prepareAnswer(@CurrentUser() actor: AuthenticatedUser, @Body() input: PrepareAnswerDto) { return this.ai.prepareAnswer(actor, input); }

  @Post('prepared-answers/:id/regenerate')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin')
  regenerateAnswer(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() input: PrepareAnswerDto) { return this.ai.prepareAnswer(actor, input, id); }

  @Patch('prepared-answers/:id')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin')
  updatePreparedAnswer(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() input: PreparedAnswerUpdateDto) { return this.prepared.update(actor, id, input); }

  @Post('prepared-answers/:id/review')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin')
  reviewPreparedAnswer(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() input: PreparedAnswerReviewDto) { return this.prepared.review(actor, id, input.decision, input.comment); }

  @Post('chat') chat(@CurrentUser() actor: AuthenticatedUser, @Body() input: ChatDto) { return this.ai.chat(actor, input); }

  @Post('assets/:id/advise')
  @Roles('Super Admin', 'Asset Owner', 'Asset Manager')
  assetAdvisor(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() input: AssetAdvisorDto) { return this.ai.assetAdvisor(actor, id, input.question); }

  /** Suggestion while offering an asset to a project need: akad, indicative terms, points to watch. */
  @Post('asset-partnerships/needs/:needId/advise')
  @Roles('Super Admin', 'Asset Owner', 'Asset Manager')
  assetOfferAdvisor(@CurrentUser() actor: AuthenticatedUser, @Param('needId') needId: string, @Body() input: AssetOfferAdvisorDto) { return this.ai.assetOfferAdvisor(actor, needId, input.assetId); }

  /** Explains the scored comparison of offers for a need to its delivery partner. */
  @Post('asset-partnerships/needs/:needId/compare-explain')
  @Roles('Super Admin', 'Project Sponsor', 'Project Manager', 'Organization Admin')
  explainOfferComparison(@CurrentUser() actor: AuthenticatedUser, @Param('needId') needId: string) { return this.ai.explainOfferComparison(actor, needId); }

  /** For the Legal or Shariah reviewer of an accepted partnership: summary, questions and a draft note. */
  @Post('asset-partnerships/engagements/:id/review-assist')
  @Roles('Super Admin', 'Country Admin', 'Legal Officer', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee')
  partnershipReviewAssistant(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() input: PartnershipReviewAssistDto) { return this.ai.partnershipReviewAssistant(actor, id, input.track); }

  @Post('contract-advisor/analyze')
  @Roles('Super Admin', 'AI Administrator', 'Shariah Reviewer', 'Shariah Advisor', 'Legal Officer', 'Project Sponsor', 'Project Manager', 'Organization Admin')
  contractAdvisor(@CurrentUser() actor: AuthenticatedUser, @Body() input: ContractAdvisorDto) { return this.ai.contractAdvisor(actor, input); }

  /** The project's saved contract advice, newest first: each analysis is kept as a version. */
  @Get('projects/:id/contract-advice')
  @Roles('Super Admin', 'AI Administrator', 'AI Model Reviewer', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee', 'Legal Officer', 'Compliance Officer', 'Risk Officer', 'Project Sponsor', 'Project Manager', 'Organization Admin')
  contractAdviceHistory(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) { return this.ai.contractAdviceHistory(actor, id); }

  @Post('contract-drafts/generate')
  @Roles('Super Admin', 'AI Administrator', 'Shariah Reviewer', 'Legal Officer', 'Project Sponsor', 'Project Manager', 'Organization Admin', 'Retail Investor', 'HNWI Investor', 'Institutional Investor', 'Corporate Investor', 'Family Office')
  contractDraft(@CurrentUser() actor: AuthenticatedUser, @Body() input: ContractDraftDto) { return this.ai.contractDraft(actor, input); }

  @Post('shariah/analyze')
  @Roles('Super Admin', 'AI Administrator', 'AI Model Reviewer', 'Shariah Advisor', 'Shariah Reviewer', 'Shariah Committee')
  shariah(@CurrentUser() actor: AuthenticatedUser, @Body() input: ShariahAnalyzeDto) { return this.ai.shariah(actor, input); }

  @Post('contracts/retrieve-clauses')
  @Roles('Super Admin', 'AI Administrator', 'AI Model Reviewer', 'Shariah Advisor', 'Shariah Reviewer', 'Shariah Committee', 'Legal Officer', 'Project Sponsor', 'Project Manager', 'Organization Admin')
  retrieveContractClauses(@CurrentUser() actor: AuthenticatedUser, @Body() input: ContractRetrievalDto) { return this.ai.retrieveContractClauses(actor, input); }

  @Post('contracts/validate-rules')
  @Roles('Super Admin', 'AI Administrator', 'AI Model Reviewer', 'Shariah Advisor', 'Shariah Reviewer', 'Shariah Committee', 'Legal Officer', 'Compliance Officer', 'Risk Officer')
  validateContractRules(@CurrentUser() actor: AuthenticatedUser, @Body() input: ShariahValidationDto) { return this.ai.validateContractRules(actor, input); }

  @Post('pools/:poolId/risk-check')
  @Roles('Retail Investor', 'HNWI Investor', 'Institutional Investor', 'Corporate Investor', 'Family Office')
  poolRiskCheck(@CurrentUser() actor: AuthenticatedUser, @Param('poolId') poolId: string, @Query('lang') lang?: string) { return this.ai.investorPoolReview(actor, poolId, 'RISK_CHECK', lang === 'ms' ? 'ms' : 'en'); }

  @Post('pools/:poolId/due-diligence')
  @Roles('Retail Investor', 'HNWI Investor', 'Institutional Investor', 'Corporate Investor', 'Family Office')
  poolDueDiligence(@CurrentUser() actor: AuthenticatedUser, @Param('poolId') poolId: string, @Query('lang') lang?: string) { return this.ai.investorPoolReview(actor, poolId, 'DUE_DILIGENCE', lang === 'ms' ? 'ms' : 'en'); }

  @Get('pools/:poolId/reviews/latest')
  @Roles('Retail Investor', 'HNWI Investor', 'Institutional Investor', 'Corporate Investor', 'Family Office')
  latestPoolReview(@CurrentUser() actor: AuthenticatedUser, @Param('poolId') poolId: string, @Query('kind') kind: string) { return this.ai.latestInvestorPoolReview(actor, poolId, kind === 'DUE_DILIGENCE' ? 'DUE_DILIGENCE' : 'RISK_CHECK'); }

  @Post('projects/:projectId/offer-memo')
  @Roles('Project Sponsor', 'Project Manager')
  offerMemoDraft(@CurrentUser() actor: AuthenticatedUser, @Param('projectId') projectId: string, @Query('lang') lang?: string) { return this.ai.offerMemoDraft(actor, projectId, lang === 'ms' ? 'ms' : 'en'); }

  @Get('projects/:projectId/offer-memo/latest')
  @Roles('Project Sponsor', 'Project Manager')
  latestOfferMemo(@CurrentUser() actor: AuthenticatedUser, @Param('projectId') projectId: string) { return this.ai.latestOfferMemo(actor, projectId); }

  @Post('due-diligence/analyze')
  @Roles('Super Admin', 'AI Administrator', 'Compliance Officer', 'KYC Officer', 'KYB Officer', 'AML Officer', 'Risk Officer', 'Legal Officer', 'Project Sponsor', 'Project Manager', 'Organization Admin')
  dueDiligence(@CurrentUser() actor: AuthenticatedUser, @Body() input: DueDiligenceDto) { return this.ai.dueDiligence(actor, input); }

  @Post('projects/due-diligence/scan')
  @Roles('Super Admin', 'AI Administrator', 'Compliance Officer', 'KYC Officer', 'KYB Officer', 'AML Officer', 'Risk Officer', 'Legal Officer', 'Project Sponsor', 'Project Manager', 'Organization Admin', 'Retail Investor', 'HNWI Investor', 'Institutional Investor', 'Corporate Investor', 'Family Office')
  scanProjectDueDiligence(@CurrentUser() actor: AuthenticatedUser, @Body() input: ProjectDueDiligenceDto) { return this.ai.scanProjectDueDiligence(actor, input.projectId); }

  /** The dashboard's "Needs your action": feasibility stages and evidence waiting for this reviewer. */
  @Get('feasibility/review-queue')
  @Roles('Finance Officer', 'Risk Officer', 'Compliance Officer', 'Country Admin', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee')
  feasibilityReviewQueue(@CurrentUser() actor: AuthenticatedUser) { return this.ai.feasibilityReviewQueue(actor); }

  @Post('projects/:projectId/feasibility/analyze')
  @Roles('Project Sponsor', 'Project Manager', 'Finance Officer', 'Risk Officer', 'Compliance Officer', 'Country Admin', 'Organization Admin', 'AI Model Reviewer', 'Shariah Reviewer')
  analyzeProjectFeasibility(@CurrentUser() actor: AuthenticatedUser, @Param('projectId') projectId: string) { return this.ai.runProjectFeasibility(actor, projectId); }

  @Get('projects/:projectId/feasibility/latest')
  @Roles('Super Admin', 'Project Sponsor', 'Project Manager', 'Finance Officer', 'Risk Officer', 'Compliance Officer', 'Country Admin', 'Organization Admin', 'AI Model Reviewer', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee')
  latestProjectFeasibility(@CurrentUser() actor: AuthenticatedUser, @Param('projectId') projectId: string) { return this.ai.latestProjectFeasibility(actor, projectId); }

  @Post('projects/:projectId/feasibility/:runId/review')
  @Roles('Project Sponsor', 'Project Manager', 'Finance Officer', 'Risk Officer', 'Compliance Officer', 'Country Admin', 'Organization Admin', 'AI Model Reviewer', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee')
  reviewProjectFeasibility(@CurrentUser() actor: AuthenticatedUser, @Param('projectId') projectId: string, @Param('runId') runId: string, @Body() input: FeasibilityReviewDto) { return this.ai.reviewProjectFeasibility(actor, projectId, runId, input); }

  @Get('projects/:projectId/due-diligence/latest')
  @Roles('Super Admin', 'AI Administrator', 'Compliance Officer', 'KYC Officer', 'KYB Officer', 'AML Officer', 'Risk Officer', 'Legal Officer', 'Project Sponsor', 'Project Manager', 'Organization Admin', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee')
  latestDueDiligence(@CurrentUser() actor: AuthenticatedUser, @Param('projectId') projectId: string) { return this.ai.latestProjectDueDiligence(actor, projectId); }

  @Post('projects/:projectId/documents/:documentId/analyze')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin', 'Compliance Officer', 'Risk Officer', 'Legal Officer', 'Project Sponsor', 'Project Manager', 'Organization Admin', 'Retail Investor', 'HNWI Investor', 'Institutional Investor', 'Corporate Investor', 'Family Office', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee')
  analyzeProjectDocument(@CurrentUser() actor: AuthenticatedUser, @Param('projectId') projectId: string, @Param('documentId') documentId: string) { return this.ai.analyzeProjectDocument(actor, projectId, documentId); }

  @Post('decisions/:id/review')
  @Roles('Super Admin', 'AI Administrator', 'AI Model Reviewer', 'Shariah Reviewer', 'Shariah Committee', 'Compliance Officer', 'Risk Officer')
  review(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() input: AiDecisionDto) { return this.ai.reviewDecision(actor, id, input); }

  @Get('rag/countries')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin')
  ragCountries() { return this.ai.listRagCountries(); }

  @Get('rag/documents')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin')
  listDocuments(@CurrentUser() actor: AuthenticatedUser, @Query('scope') scope?: string, @Query('projectId') projectId?: string, @Query('approvalStatus') approvalStatus?: string) {
    return this.ai.listRagDocuments(actor, { scope, projectId, approvalStatus });
  }

  @Post('rag/documents/:id/supersede')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin')
  supersedeDocument(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() input: RagSupersedeDto) { return this.ai.supersedeRagDocument(actor, id, input); }

  @Post('rag/documents/:id/review')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin')
  reviewDocument(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() input: RagReviewDto) { return this.ai.reviewRagDocument(actor, id, input); }

  @Post('rag/embeddings/backfill')
  @Roles('Super Admin', 'AI Administrator')
  backfillEmbeddings(@CurrentUser() actor: AuthenticatedUser) { return this.ai.backfillRagEmbeddings(actor); }

  @Post('rag/documents')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin')
  createDocument(@CurrentUser() actor: AuthenticatedUser, @Body() input: RagDocumentDto) { return this.ai.createDocument(actor, input); }

  @Post('rag/documents/upload')
  @Roles('Super Admin', 'AI Administrator', 'Country Admin')
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_request, file, callback) => callback(null, file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')),
  }))
  uploadDocument(@CurrentUser() actor: AuthenticatedUser, @Body() metadata: RagUploadMetadataDto, @UploadedFile() file?: Express.Multer.File) {
    return this.ai.uploadPdf(actor, metadata, file);
  }

  @Post('rag/documents/search') search(@CurrentUser() actor: AuthenticatedUser, @Body() input: RagSearchDto) { return this.ai.searchDocuments(actor, input); }

  @Get('conversations') listConversations(@CurrentUser() actor: AuthenticatedUser) { return this.ai.listConversations(actor); }

  @Get('conversations/:id') getConversation(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.ai.getConversation(actor, id);
  }
}
