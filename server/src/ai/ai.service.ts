import { ModuleRef } from '@nestjs/core';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException, Optional } from '@nestjs/common';
import { extractFinancialFacts, missingFeasibilityEvidence } from './financial-facts';
import { AiProviderResponse } from './ai.types';
import { feasibilityFallback, feasibilityModelContext } from './feasibility-model';
import { AssetsService } from '../assets/assets.service';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma, UserRole as PrismaUserRole } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/identity.service';
import { PrismaService } from '../prisma.service';
import { assertTenantScope, tenantScopeFilter, assertProjectAccess } from '../tenancy/tenant-scope';
import { assertProjectUnlocked, isProjectLocked, LOCKED_PROJECT_STATUSES } from '../projects/project-lock';
import { formatLocalDateTime } from '../tenancy/country-time';
import { inspectDocument, withStoredChecks } from '../projects/document-integrity';
import { readPdfPageItems } from '../documents/pdf-reader';
import * as XLSX from 'xlsx';
import { AiProvider, chatDeadline } from './ai.provider';
import { PreparedAnswersService } from './prepared-answers.service';
import { MODEL_BUSY_MESSAGE, ModelBusyError, chatQueueFull } from './model-gate';
import { AiDecisionDto, ChatDto, PrepareAnswerDto, ContractAdvisorDto, ContractDraftDto, ContractRetrievalDto, DueDiligenceDto, RagDocumentDto, RagReviewDto, RagSearchDto, RagSupersedeDto, RagUploadMetadataDto, ShariahAnalyzeDto, ShariahValidationDto } from './ai.dto';
import { scopeOf } from './ai.types';
import { DECIDING_REVIEW_STAGE, EVIDENCE_NOTIFY_ROLES, EVIDENCE_VERIFIER_ROLES, FEASIBILITY_REVIEW_STAGES, FEASIBILITY_REVIEWER_ROLES, FEASIBILITY_STAGE_LABELS, FeasibilityReviewStage } from './project-feasibility.dto';
import { NotificationService } from '../notifications/notification.service';
import { ASSET_OWNER_ROLES, assetMatchesAnswer, assetsAnswer, detectFactListIntent, detectLanguage, FactAnswer, FactLanguage, FactListKind, money, openPoolsAnswer, projectsAnswer } from './ai-fact-lists';
import type { AgreementGenerationService } from '../contract-intelligence/agreement-generation.service';
import { isPageSummaryQuestion, pageSummaryAnswer, pageWorkSections } from './ai-page-summary';
import { AGREEMENT_QUEUE, olderThanDays, requestedSections, WorkQueueSection, workQueueAnswer, WorkSection, WorkTask } from './ai-work-queue';
import { kycReviewScope } from '../kyc/kyc-workflow';
import { LEGAL_REVIEWERS, SHARIAH_REVIEWERS } from '../asset-partnerships/asset-partnerships.service';
import { settlementScopeFilter } from '../distribution/distribution.service';
import { membershipAnswer } from './ai-membership';
import { localisedNoSources, namedStandards, questionLanguage, sourceIsStandard, standardsMissingAnswer } from './ai-chat-language';
import { guideForRole, isPlatformQuestion, namedGuides, PLATFORM_GUIDE_CATEGORY, platformGuideMissingAnswer, rankGuideSources } from './ai-platform-guide';
import { AssetRent, EarningsFacts, earningsAnswer, focusEarnings, PoolEarning, ProjectEarning } from './ai-earnings';
import { assetStatusFilter, filterLabel, namedRows } from './ai-fact-filters';
import { assertCanViewPool, INVESTOR_ROLES } from '../pools/pool-access';
import { POOL_REVIEW_FEATURE, POOL_REVIEW_SYSTEM_PROMPT, PoolReviewKind, poolReviewFacts, poolReviewFallback, replyLanguageRule, ReviewLanguage } from './investor-pool-review';
import { CLOSED_PROJECT_STATUSES } from '../asset-partnerships/asset-partnership-rules';
import { EARNED_DISTRIBUTION_STATUSES } from '../investments/positions';
import { GroundedAnswer, groundAnswer, labelSources } from './ai-citations';
import { chunkPages, chunkText, cleanPages, expandQuery, extractPdfPages, MIN_KEYWORD_SCORE, queryVariants, RagChunkInput, scoreChunk } from './rag-text';
import { RAG_EMBEDDING_DIMENSIONS, RagEmbeddingService } from './rag-embedding.service';
import { assertRagTransition, canManageRagScope, isRagManager, ragManagementWhere, RagScope, ragScopeKey, ragVisibilitySql, ragVisibilityWhere } from './rag-scope';
import { MembershipService, SPONSOR_PLAN_ROLES } from '../membership/membership.service';
import { MemoSection, memoSections, OFFER_MEMO_FEATURE, OFFER_MEMO_SYSTEM_PROMPT, OFFER_MEMO_TIERS, offerMemoFacts, offerMemoFallback } from './offer-memo';
import { ContractClauseRetriever } from './contract-clause-retriever.service';
import { AGREEMENT_GAP_SYSTEM_PROMPT, OFFER_ADVISOR_SYSTEM_PROMPT, OFFER_COMPARISON_SYSTEM_PROMPT, PARTNERSHIP_REVIEW_SYSTEM_PROMPT } from './offer-advisor-prompt';
import { AssetPartnershipsService } from '../asset-partnerships/asset-partnerships.service';

export interface RagSearchResult { id: string; documentId: string; content: string; title: string; sourceType: string; scope: string; pageStart?: number | null; pageEnd?: number | null; paragraphRefs?: string[]; effectiveFrom?: string | null; retrieval?: 'keyword' | 'vector' | 'hybrid'; score?: number }

/**
 * The review stage (other than this one, and other than the sponsor's DRAFT hand-over) that this person
 * already decided in the analysis's history, or null. Re-deciding the same stage after changes is allowed.
 */
export function otherStageDecidedBy(history: unknown[], userId: string, stage: string): string | null {
  for (const entry of history) {
    if (!entry || typeof entry !== 'object') continue;
    const { reviewerId, stage: decided } = entry as { reviewerId?: unknown; stage?: unknown };
    if (reviewerId === userId && typeof decided === 'string' && decided !== stage && decided !== 'DRAFT') return decided;
  }
  return null;
}

/** Earlier messages sent to the model with a chat question; AI_CHAT_HISTORY_MESSAGES overrides the default of 4 (two turns). */
export function chatHistoryMessages(): number {
  const value = Number(process.env.AI_CHAT_HISTORY_MESSAGES);
  return Number.isInteger(value) && value >= 0 ? value : 4;
}

/** A history message cut to about this many characters, at a word boundary. */
export function shortenForHistory(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), limit * 0.8)).trimEnd()}…`;
}

/** Evidence states a human reviewer can still verify (ProjectsService.verifyEvidence). */
const EVIDENCE_AWAITING_VERIFICATION = ['AI_PRECHECKED', 'REQUIRES_REVIEW', 'UPLOADED'];
/** "Finance Officer" → Finance_Officer, the role names notifications are addressed to. */
const toPrismaRoles = (roles: readonly string[]) => roles.filter((role) => role !== 'Super Admin').map((role) => role.replace(/ /g, '_') as PrismaUserRole);

/**
 * AI steps the platform's own process needs: the sponsor's feasibility analysis, contract advice and agreement
 * checks, and the asset partnership advisers. They cost credits but are never locked by the membership plan.
 */
const REQUIRED_WORK_FEATURES: ReadonlySet<string> = new Set(['project_feasibility', 'contract_advisor', 'agreement_gap_scan', 'agreement_generation', 'asset_advisor', 'asset_offer_advisor', 'offer_comparison', 'partnership_review_assistant']);

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly membership: MembershipService,
    private readonly contractRetriever: ContractClauseRetriever,
    private readonly embeddings: RagEmbeddingService,
    @Inject('AI_PROVIDER') private readonly provider: AiProvider,
    // Optional so the AI service still builds where assets are not wired in (tests, worker).
    @Optional() private readonly assets?: AssetsService,
    @Optional() private readonly partnerships?: AssetPartnershipsService,
    @Optional() private readonly preparedAnswers?: PreparedAnswersService,
    @Optional() private readonly notifications?: NotificationService,
    // Services of modules that themselves depend on the AI module (agreements) are looked up when needed.
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  /**
   * Knowledge-base assistant. Answers only from approved RAG sources (GLOBAL,
   * the user's country, and the project when given); every citation is
   * validated server-side and stored with a snapshot in AiCitation. When
   * nothing relevant is retrieved the model is not called and no credits are used.
   * Nothing is written to the conversation and no credits are charged until an
   * answer exists, so a failed request leaves no orphan question behind.
   */
  async chat(actor: AuthenticatedUser, input: ChatDto) {
    // The whole question, searching and waiting for the model included, must be answered before the browser gives up.
    const deadline = chatDeadline();
    const scope = scopeOf(actor);
    const existing = input.conversationId ? await this.prisma.aiConversation.findFirst({ where: { id: input.conversationId, ...scope } }) : null;
    if (input.conversationId && !existing) throw new NotFoundException('AI conversation not found in the current tenant');
    const conversationId = existing?.id ?? randomUUID();

    // Project access errors must surface; other retrieval failures degrade to "no sources".
    if (input.projectId) {
      const project = await this.prisma.project.findUnique({ where: { projectId: input.projectId } });
      if (!project) throw new NotFoundException('Project not found in the current tenant');
      assertTenantScope(actor, project, 'Project');
      this.assertProjectSponsorScope(actor, project.projectSponsorId);
    }
    // "Summarize this page": the page's purpose and the asker's work waiting on it, from the database; the model cannot see the screen.
    if (!input.projectId && isPageSummaryQuestion(input.message)) {
      const language = detectLanguage(input.message);
      const page = input.page ?? null;
      const sections = page ? pageWorkSections(page, actor.role) : [];
      const queue = sections.length ? workQueueAnswer(await Promise.all(sections.map((section) => this.loadWorkSection(actor, section, null, input.message, language))), [], language) : null;
      return this.factListAnswer(actor, input, existing?.id ?? null, conversationId, 'PAGE_SUMMARY', pageSummaryAnswer(page, queue, language));
    }
    // "List the open pools" / "senaraikan projek saya": answered from the database, no model and no credits.
    const factKind = input.projectId ? null : detectFactListIntent(input.message, actor.role);
    if (factKind) return this.factListAnswer(actor, input, existing?.id ?? null, conversationId, factKind);

    // "Apa itu zakat?": an approved prepared answer is served at once, without the model or credits.
    let queryVector: number[] | null = null;
    if (this.preparedAnswers && !input.projectId && !input.skipPrepared) {
      const preparedAnswers = this.preparedAnswers;
      const prepared = await preparedAnswers.findMatch(actor, input.message).catch((error: unknown) => {
        this.logger.warn(`Prepared answer lookup failed: ${error instanceof Error ? error.message : String(error)}`);
        return { answer: null, vector: null } as const;
      });
      if (prepared.answer) return preparedAnswers.serve(actor, input, existing?.id ?? null, conversationId, prepared.answer, prepared.match);
      queryVector = prepared.vector;
    }

    const language = questionLanguage(input.message);
    const sourceLimit = Number(process.env.AI_CHAT_MAX_SOURCES) || 4;
    // "According to FAS 16...": answer from FAS 16 only. When the search did not bring it, look for it by name; when the
    // knowledge base has none of the standards named, say so rather than answer from another standard.
    const standards = namedStandards(input.message);
    let missingStandards: string[] = [];
    const platformQuestion = !standards.length && !input.projectId && isPlatformQuestion(input.message);
    let found = platformQuestion ? [] : await this.searchDocuments(actor, { query: input.message, projectId: input.projectId, limit: sourceLimit, ...(queryVector ? { embedding: queryVector } : {}) }).catch(() => [] as RagSearchResult[]);
    // "What does a Finance Officer do?" / "Di mana saya semak KYC?": answered from the platform guides only, never
    // from the AAOIFI standards. The guide of the role named comes first, else the asker's own.
    let platformGuideMissing = false;
    if (platformQuestion) {
      const named = namedGuides(input.message);
      const ownGuide = guideForRole(actor.role);
      const roleQueries = (named.length ? named : ownGuide ? [ownGuide] : []).map((guide) => `${guide} ${input.message}`);
      const searches = await Promise.all([input.message, ...roleQueries].map((query, index) => this.searchDocuments(actor, { query, documentCategory: PLATFORM_GUIDE_CATEGORY, limit: sourceLimit * 2, ...(index === 0 && queryVector ? { embedding: queryVector } : {}) }).catch(() => [] as RagSearchResult[])));
      found = rankGuideSources(searches.flat(), named, ownGuide, sourceLimit);
      platformGuideMissing = !found.length;
    }
    if (standards.length) {
      const isNamed = (result: RagSearchResult) => standards.some((standard) => sourceIsStandard(result, standard));
      if (!found.some(isNamed)) {
        const byName = await Promise.all(standards.map((standard) => this.searchDocuments(actor, { query: `${standard} ${input.message}`, projectId: input.projectId, limit: sourceLimit }).catch(() => [] as RagSearchResult[])));
        found = [...new Map(byName.flat().filter(isNamed).map((result) => [result.id, result])).values()].slice(0, sourceLimit);
        if (!found.length) missingStandards = standards;
      } else {
        found = found.filter(isNamed);
      }
    }
    const sources = labelSources(found);
    // Only the last turns, shortened: on a CPU model every token of history costs reading time (about 10 tokens a
    // second), and a long conversation made questions run past the timeout.
    const history = existing
      ? (await this.prisma.aiMessage.findMany({ where: { conversationId }, orderBy: { createdAt: 'desc' }, take: chatHistoryMessages(), select: { role: true, content: true } }))
        .reverse()
        .map((message) => ({ role: message.role === 'assistant' ? 'assistant' as const : 'user' as const, content: shortenForHistory(message.content, message.role === 'assistant' ? 600 : 400) }))
      : [];

    let grounded: GroundedAnswer;
    let runId: string | null = null;
    if (!sources.length) {
      grounded = missingStandards.length ? standardsMissingAnswer(missingStandards, language) : platformGuideMissing ? platformGuideMissingAnswer(language) : localisedNoSources(language);
    } else {
      // The model answers one question at a time and a few more wait their turn (model-gate.ts); past that, say so now.
      if (chatQueueFull()) throw new HttpException(MODEL_BUSY_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
      // Reject unentitled or empty wallets up front; the charge itself happens only after a successful answer.
      await this.membership.assertCanConsume(actor, 'SIMPLE_QUERY');
      // A new conversation does not exist yet; the run is linked when the answer is saved.
      const run = await this.prisma.aiRun.create({ data: { requestId: randomUUID(), featureKey: 'chat', action: 'GROUNDED_ANSWER', userId: actor.userId, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, conversationId: existing?.id ?? null, input: { question: input.message, projectId: input.projectId ?? null, sources: sources.map(({ label, result }) => ({ label, chunkId: result.id, documentId: result.documentId, title: result.title, scope: result.scope, pageStart: result.pageStart ?? null, pageEnd: result.pageEnd ?? null, retrieval: result.retrieval ?? null, score: result.score ?? null })) }, status: 'RUNNING', provider: this.provider.providerName, model: this.provider.modelName } });
      runId = run.id;
      await this.audit.recordActor(actor, { action: 'ai.request', resourceType: 'AiRun', resourceId: run.id, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { featureKey: 'chat', sourceCount: sources.length } });
      try {
        const raw = await this.provider.chat({
          question: input.message,
          history,
          language,
          deadline,
          sources: sources.map(({ label, result }) => ({ label, title: result.title, scope: result.scope, sourceType: result.sourceType, pages: this.pageRange(result), paragraphRefs: result.paragraphRefs ?? [], effectiveFrom: result.effectiveFrom ?? null, text: result.content })),
        });
        grounded = groundAnswer(raw, sources);
        await this.prisma.aiRun.update({ where: { id: run.id }, data: { status: 'COMPLETED', completedAt: new Date(), output: { raw, groundingStatus: grounded.groundingStatus, confidence: grounded.confidence, citedLabels: grounded.citations.map((citation) => citation.label), droppedLabels: grounded.droppedLabels, unsupportedSentences: grounded.unsupportedSentences } as unknown as Prisma.InputJsonValue } });
      } catch (error) {
        if (error instanceof ModelBusyError) {
          await this.prisma.aiRun.update({ where: { id: run.id }, data: { status: 'FAILED', output: { error: 'AI model busy', reason: 'Waited too long for the model' } } });
          throw new HttpException(MODEL_BUSY_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
        }
        const reason = error instanceof Error ? error.message.slice(0, 300) : 'unknown error';
        this.logger.warn(`AI chat run ${run.id} failed: ${reason}`);
        await this.prisma.aiRun.update({ where: { id: run.id }, data: { status: 'FAILED', output: { error: 'AI provider failed', reason } } });
        throw new ServiceUnavailableException('AI provider is unavailable. Check that the configured Ollama or OpenAI endpoint is running.');
      }
    }

    // Question, answer and credit charge are saved together or not at all. Explicit
    // timestamps keep the question ordered before the answer within one transaction.
    const askedAt = new Date();
    const { message, charge } = await this.prisma.$transaction(async (tx) => {
      if (existing) await tx.aiConversation.update({ where: { id: conversationId }, data: { updatedAt: askedAt } });
      else await tx.aiConversation.create({ data: { id: conversationId, ...scope, title: input.message.slice(0, 80) } });
      await tx.aiMessage.create({ data: { conversationId, role: 'user', content: input.message, createdAt: askedAt } });
      if (runId && !existing) await tx.aiRun.update({ where: { id: runId }, data: { conversationId } });
      const charge = runId ? await this.membership.consumeCredits(actor, 'SIMPLE_QUERY', conversationId, tx) : null;
      const message = await tx.aiMessage.create({
        data: {
          conversationId,
          createdAt: new Date(askedAt.getTime() + 1),
          role: 'assistant',
          content: grounded.answer,
          metadata: { question: input.message, runId, groundingStatus: grounded.groundingStatus, confidence: grounded.confidence, limitations: grounded.limitations, unsupportedSentences: grounded.unsupportedSentences, droppedLabels: grounded.droppedLabels, sourceCount: sources.length },
          citations: {
            create: grounded.citations.map((citation) => ({
              marker: citation.marker,
              sourceLabel: citation.label,
              chunkId: citation.source.id,
              documentId: citation.source.documentId,
              documentTitle: citation.source.title,
              sourceType: citation.source.sourceType,
              scope: citation.source.scope,
              pageStart: citation.source.pageStart ?? null,
              pageEnd: citation.source.pageEnd ?? null,
              paragraphRefs: citation.source.paragraphRefs ?? [],
              quote: citation.quote,
              quoteVerified: citation.quoteVerified,
              excerpt: citation.source.content,
              retrievalScore: citation.source.score ?? null,
            })),
          },
        },
        include: { citations: { orderBy: { marker: 'asc' } } },
      });
      return { message, charge };
    });
    if (charge) await this.membership.recordCreditAudit(actor, 'SIMPLE_QUERY', charge, conversationId);
    await this.audit.recordActor(actor, { action: 'ai.chat.answer', resourceType: 'AiMessage', resourceId: message.id, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { conversationId, runId, groundingStatus: grounded.groundingStatus, citationCount: grounded.citations.length, citedDocuments: [...new Set(grounded.citations.map((citation) => citation.source.documentId))] } });
    return { conversationId, runId, message };
  }

  /**
   * Prepares a knowledge-base answer for staff to approve: the same retrieval, model and grounding checks as the
   * chat, run once now so the chat can serve the answer later without waiting. No credits are charged.
   */
  async prepareAnswer(actor: AuthenticatedUser, input: PrepareAnswerDto, replaceId?: string) {
    const preparedAnswers = this.preparedAnswers;
    if (!preparedAnswers) throw new ServiceUnavailableException('Prepared answers are not available here.');
    preparedAnswers.assertManager(actor);
    const question = input.question.trim();
    const sources = labelSources(await this.searchDocuments(actor, { query: question, limit: Number(process.env.AI_CHAT_MAX_SOURCES) || 4 }));
    if (!sources.length) throw new BadRequestException('No approved knowledge-base document matches this question. Add and approve the document that answers it, then prepare the answer again.');
    if (chatQueueFull()) throw new HttpException(MODEL_BUSY_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
    const run = await this.prisma.aiRun.create({ data: { requestId: randomUUID(), featureKey: 'prepared_answer', action: 'GROUNDED_ANSWER', userId: actor.userId, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, input: { question, sources: sources.map(({ label, result }) => ({ label, chunkId: result.id, documentId: result.documentId, title: result.title, scope: result.scope, retrieval: result.retrieval ?? null, score: result.score ?? null })) }, status: 'RUNNING', provider: this.provider.providerName, model: this.provider.modelName } });
    let grounded: GroundedAnswer;
    try {
      const raw = await this.provider.chat({
        question,
        history: [],
        language: questionLanguage(question),
        sources: sources.map(({ label, result }) => ({ label, title: result.title, scope: result.scope, sourceType: result.sourceType, pages: this.pageRange(result), paragraphRefs: result.paragraphRefs ?? [], effectiveFrom: result.effectiveFrom ?? null, text: result.content })),
      });
      grounded = groundAnswer(raw, sources);
      await this.prisma.aiRun.update({ where: { id: run.id }, data: { status: 'COMPLETED', completedAt: new Date(), output: { raw, groundingStatus: grounded.groundingStatus, citedLabels: grounded.citations.map((citation) => citation.label) } as unknown as Prisma.InputJsonValue } });
    } catch (error) {
      if (error instanceof ModelBusyError) {
        await this.prisma.aiRun.update({ where: { id: run.id }, data: { status: 'FAILED', output: { error: 'AI model busy', reason: 'Waited too long for the model' } } });
        throw new HttpException(MODEL_BUSY_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
      }
      const reason = error instanceof Error ? error.message.slice(0, 300) : 'unknown error';
      this.logger.warn(`Prepared answer run ${run.id} failed: ${reason}`);
      await this.prisma.aiRun.update({ where: { id: run.id }, data: { status: 'FAILED', output: { error: 'AI provider failed', reason } } });
      throw new ServiceUnavailableException('AI provider is unavailable. Check that the configured Ollama or OpenAI endpoint is running.');
    }
    return preparedAnswers.saveDraft(actor, { question, alternatives: input.alternatives ?? [], grounded, runId: run.id, replaceId });
  }

  /** Answers a fact-list question from the database and saves it in the conversation; nothing is charged. */
  private async factListAnswer(actor: AuthenticatedUser, input: ChatDto, existingId: string | null, conversationId: string, kind: FactListKind | 'PAGE_SUMMARY', answered?: FactAnswer) {
    const result = answered ?? await this.loadFactList(actor, kind as FactListKind, detectLanguage(input.message), input.message);
    const askedAt = new Date();
    const message = await this.prisma.$transaction(async (tx) => {
      if (existingId) await tx.aiConversation.update({ where: { id: conversationId }, data: { updatedAt: askedAt } });
      else await tx.aiConversation.create({ data: { id: conversationId, ...scopeOf(actor), title: input.message.slice(0, 80) } });
      await tx.aiMessage.create({ data: { conversationId, role: 'user', content: input.message, createdAt: askedAt } });
      return tx.aiMessage.create({
        data: { conversationId, createdAt: new Date(askedAt.getTime() + 1), role: 'assistant', content: result.answer, metadata: { question: input.message, runId: null, kind: 'FACT_LIST', facts: result.facts } as unknown as Prisma.InputJsonValue },
        include: { citations: { orderBy: { marker: 'asc' } } },
      });
    });
    await this.audit.recordActor(actor, { action: 'ai.chat.fact_list', resourceType: 'AiMessage', resourceId: message.id, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { conversationId, kind, itemIds: result.facts.items.map((item) => item.id) } });
    return { conversationId, runId: null, message };
  }

  private async loadFactList(actor: AuthenticatedUser, kind: FactListKind, language: FactLanguage, message = ''): Promise<FactAnswer> {
    // A named asset, project or pool narrows the figures to it.
    if (kind === 'MY_EARNINGS') return earningsAnswer(focusEarnings(await this.loadEarnings(actor), message), language);
    if (kind === 'MY_WORK_QUEUE') {
      const { sections, notMine } = requestedSections(message, actor.role);
      const olderThan = olderThanDays(message);
      return workQueueAnswer(await Promise.all(sections.map((section) => this.loadWorkSection(actor, section, olderThan, message, language))), notMine, language, olderThan);
    }
    if (kind === 'MY_MEMBERSHIP') {
      const status = await this.membership.getMembershipStatus(actor);
      const credits = await this.membership.getCreditSummary(actor);
      return membershipAnswer({
        planName: status.planName, lifecycleStatus: status.lifecycleStatus, billingInterval: status.billingInterval,
        currentPeriodEnd: status.currentPeriodEnd, daysRemaining: status.daysRemaining, graceEndsAt: status.graceEndsAt,
        pendingPayments: status.pendingMembershipPayments, creditExempt: credits.creditExempt, availableCredits: credits.availableBalance,
        allowanceRemaining: credits.allowanceRemaining, paidCredits: credits.additionalCredits, resetDate: credits.resetDate,
      }, language);
    }
    if (kind === 'ASSET_MATCHES') {
      // The needs an owner may answer (as in Asset Partnerships): open, in their country, of another organisation's
      // project that is still running; matched to the assets they hold (an asset manager: their organisation's).
      const owner = actor.role === 'Asset Owner' ? { ownerUserId: actor.userId } : { organisationId: actor.organisationId };
      const [needs, assets] = await Promise.all([
        this.prisma.projectAssetNeed.findMany({
          where: { countryNodeId: actor.countryNodeId, status: 'OPEN', organisationId: { not: actor.organisationId }, project: { archivedAt: null, status: { notIn: CLOSED_PROJECT_STATUSES } } },
          orderBy: { createdAt: 'desc' },
          take: 30,
          select: {
            id: true, title: true, assetType: true, quantity: true, startDate: true, endDate: true, location: true, preferredAkad: true,
            project: { select: { projectName: true, organisation: { select: { name: true } } } },
            engagements: { where: { ownerOrganisationId: actor.organisationId, status: { notIn: ['DECLINED', 'WITHDRAWN', 'REJECTED'] } }, orderBy: { updatedAt: 'desc' }, take: 1, select: { status: true } },
          },
        }),
        this.prisma.asset.findMany({ where: { ...owner, countryNodeId: actor.countryNodeId }, take: 100, select: { id: true, name: true, assetType: true, status: true, intendedUse: true } }),
      ]);
      return assetMatchesAnswer(needs.map((need) => ({
        id: need.id, title: need.title, projectName: need.project.projectName, pdpName: need.project.organisation.name, assetType: need.assetType, quantity: need.quantity,
        startDate: need.startDate, endDate: need.endDate, location: need.location, preferredAkad: need.preferredAkad, myOfferStatus: need.engagements[0]?.status ?? null,
      })), assets, language);
    }
    if (kind === 'OPEN_POOLS') {
      // The pools an investor can invest in: OPEN, in their country, project neither archived nor suspended.
      const pools = await this.prisma.wealthPool.findMany({
        where: { status: 'OPEN', countryNodeId: actor.countryNodeId, project: { archivedAt: null, suspendedAt: null } },
        take: 50,
        select: { poolId: true, poolName: true, investmentStructure: true, currency: true, indicativeExpectedReturn: true, closesAt: true, project: { select: { projectName: true, fundingRequired: true } } },
      });
      const raised = await this.raisedByPool(pools.map((pool) => pool.poolId));
      return openPoolsAnswer(pools.map((pool) => ({ poolId: pool.poolId, poolName: pool.poolName, projectName: pool.project.projectName, investmentStructure: pool.investmentStructure, currency: pool.currency, indicativeExpectedReturn: Number(pool.indicativeExpectedReturn), targetAmount: Number(pool.project.fundingRequired), raisedAmount: raised.get(pool.poolId) ?? 0, closesAt: pool.closesAt })), language);
    }
    if (kind === 'MY_PROJECTS') {
      // A sponsor sees the projects they sponsor; a project manager those of their organisation.
      const owner = actor.role === 'Project Sponsor' ? { projectSponsorId: actor.userId } : { organisationId: actor.organisationId };
      const projects = await this.prisma.project.findMany({
        where: { ...owner, countryNodeId: actor.countryNodeId, archivedAt: null },
        orderBy: { updatedAt: 'desc' },
        take: 30,
        select: { projectId: true, projectCode: true, projectName: true, status: true, fundingRequired: true, suspendedAt: true, countryNode: { select: { currency: true } }, pools: { select: { poolId: true, poolName: true, status: true }, orderBy: { createdAt: 'asc' } } },
      });
      const raised = await this.raisedByPool(projects.flatMap((project) => project.pools.map((pool) => pool.poolId)));
      const named = namedRows(message, projects, (project) => project.projectName) ?? projects;
      return projectsAnswer(named.map((project) => ({ projectId: project.projectId, projectCode: project.projectCode, projectName: project.projectName, status: project.status, fundingRequired: Number(project.fundingRequired), currency: project.countryNode?.currency ?? 'MYR', suspended: !!project.suspendedAt, pools: project.pools.map((pool) => ({ ...pool, raisedAmount: raised.get(pool.poolId) ?? 0 })) })), language);
    }
    // An asset owner sees the assets they own; an asset manager those of their organisation.
    const owner = actor.role === 'Asset Owner' ? { ownerUserId: actor.userId } : { organisationId: actor.organisationId };
    // "List only verified assets": the statuses asked for; a named asset narrows the list to it.
    const statusFilter = assetStatusFilter(message);
    const found = await this.prisma.asset.findMany({
      where: { ...owner, countryNodeId: actor.countryNodeId, status: statusFilter ? { in: statusFilter.statuses } : { not: 'WITHDRAWN' } },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      select: { id: true, name: true, assetType: true, status: true, estimatedValue: true, currency: true, intendedUse: true, offeredToPdp: true },
    });
    const assets = (namedRows(message, found, (asset) => asset.name) ?? found).slice(0, 30);
    // Income per asset: approved leases (count and monthly rent) and rent paid and confirmed (PAID).
    const leases = assets.length ? await this.prisma.assetLease.findMany({
      where: { assetId: { in: assets.map((asset) => asset.id) }, status: { in: ['APPROVED', 'ENDED'] } },
      select: { assetId: true, status: true, monthlyRent: true, payments: { where: { status: 'PAID' }, select: { amount: true } } },
    }) : [];
    const income = new Map<string, { activeLeases: number; monthlyRent: number; rentReceived: number }>();
    for (const lease of leases) {
      const entry = income.get(lease.assetId) ?? { activeLeases: 0, monthlyRent: 0, rentReceived: 0 };
      if (lease.status === 'APPROVED') { entry.activeLeases += 1; entry.monthlyRent += Number(lease.monthlyRent); }
      entry.rentReceived += lease.payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
      income.set(lease.assetId, entry);
    }
    return assetsAnswer(assets.map((asset) => ({ ...asset, estimatedValue: Number(asset.estimatedValue), ...(income.get(asset.id) ?? { activeLeases: 0, monthlyRent: 0, rentReceived: 0 }) })), language, new Date(), filterLabel(statusFilter, language));
  }

  /**
   * One work queue of a reviewer, with the scope and the "not your own" rules of the screen that decides it:
   * the total waiting and the oldest few. A project, pool or asset named in the question narrows the list to it.
   */
  private async loadWorkSection(actor: AuthenticatedUser, section: WorkSection, olderThan: number | null, message: string, language: FactLanguage): Promise<WorkQueueSection> {
    const SHOWN = 5;
    const before = olderThan !== null ? new Date(Date.now() - olderThan * 24 * 60 * 60 * 1000) : null;
    const until = (field: string) => (before ? { [field]: { lte: before } } : {});
    const ms = language === 'ms';
    const country = actor.role === 'Super Admin' ? {} : { countryNodeId: actor.countryNodeId };
    const notOwnOrganisation = actor.role === 'Super Admin' ? {} : { organisationId: { not: actor.organisationId } };
    const narrow = <T>(rows: T[], name: (row: T) => string) => (namedRows(message, rows, name) ?? rows);
    const done = <T>(rows: T[], task: (row: T) => WorkTask): WorkQueueSection => ({ section, total: rows.length, tasks: rows.slice(0, SHOWN).map(task) });

    if (section === 'FEASIBILITY') {
      // The same queue as My reviews: the stage waiting for this reviewer, and evidence files to verify.
      const queue = await this.feasibilityReviewQueue(actor);
      const reviews = narrow(queue.reviews, (row) => row.projectName).filter((row) => !before || new Date(row.since) <= before);
      const evidence = !before ? narrow(queue.evidence, (row) => row.projectName) : [];
      const tasks: WorkTask[] = [
        ...reviews.sort((a, b) => a.since.localeCompare(b.since)).map((row) => ({ id: row.runId, ref: `${row.projectName} (${row.projectCode})`, since: new Date(row.since), state: row.stageLabel, fields: [] as Array<[string, string]> })),
        ...evidence.map((row) => ({ id: `evidence-${row.projectId}`, ref: `${row.projectName} (${row.projectCode})`, since: null, state: ms ? 'Sahkan bukti' : 'Verify evidence', fields: [[ms ? 'Fail' : 'Files', row.items.map((item) => item.fileName ?? item.evidenceType.replaceAll('_', ' ')).join(', ')]] as Array<[string, string]> })),
      ];
      return { section, total: tasks.length, tasks: tasks.slice(0, SHOWN) };
    }
    if (section === 'PARTNERSHIPS') {
      // Accepted partnerships of other organisations, at the step this reviewer gives: Legal, then Shariah.
      const legal = LEGAL_REVIEWERS.has(actor.role);
      const shariah = SHARIAH_REVIEWERS.has(actor.role);
      const rows = (await this.partnerships?.listEngagements(actor) ?? [])
        .filter((row) => row.canReview && ((legal && !row.legalApprovedAt) || (shariah && !row.shariahApprovedAt)))
        .filter((row) => !before || new Date(row.updatedAt) <= before)
        .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
      return done(narrow(rows, (row) => `${row.asset.name} ${row.project.projectName}`), (row) => ({
        id: row.id, ref: `${row.asset.name} → ${row.project.projectName}`, since: new Date(row.updatedAt),
        state: row.legalApprovedAt ? (ms ? 'Kelulusan Shariah' : 'Shariah approval') : row.shariahApprovedAt ? (ms ? 'Kelulusan Legal' : 'Legal approval') : (ms ? 'Legal dan Shariah' : 'Legal and Shariah'),
        fields: [[ms ? 'Akad' : 'Contract', row.akad === 'IJARAH' ? 'Ijarah' : 'Musharakah']],
      }));
    }
    if (section === 'AGREEMENTS') {
      // As My reviews: agreements with an action open to this reviewer, or signed copies to check.
      const service = this.agreementService();
      const rows = (service ? await service.list(actor) : [])
        .filter((row) => row.availableActions.length > 0 || row.signedCopyToCheck)
        .filter((row) => !before || row.updatedAt <= before)
        .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());
      return done(narrow(rows, (row) => `${row.title ?? ''} ${row.subject?.asset ?? ''} ${row.subject?.context ?? ''}`), (row) => ({
        id: row.id, ref: `${row.title ?? row.contractType} ${row.contractNumber}`, since: row.updatedAt,
        state: [...row.availableActions.map((action) => action.label), ...(row.signedCopyToCheck ? [ms ? 'Semak salinan bertandatangan' : 'Check the signed copies'] : [])].join(' / '),
        fields: [],
      }));
    }
    if (section === 'KYB') {
      // Organisation KYB and PDP applications of the reviewer's country, never their own organisation or application.
      const [organisations, applications] = await Promise.all([
        this.prisma.organisation.findMany({ where: { ...country, kybStatus: 'SUBMITTED', id: { not: actor.organisationId }, ...until('kybSubmittedAt') }, orderBy: { kybSubmittedAt: 'asc' }, take: 200, select: { id: true, name: true, registrationNumber: true, kybSubmittedAt: true } }),
        this.prisma.pdpApplication.findMany({ where: { ...(actor.role === 'Super Admin' ? {} : { countryCode: actor.countryNodeId.replace(/^CN-/, '') }), status: 'SUBMITTED', userId: { not: actor.userId }, ...until('submittedAt') }, orderBy: { submittedAt: 'asc' }, take: 200, select: { id: true, applicationNumber: true, organisationName: true, pdpType: true, submittedAt: true } }),
      ]);
      const tasks: WorkTask[] = [
        ...narrow(organisations, (row) => row.name).map((row) => ({ id: row.id, ref: row.name, since: row.kybSubmittedAt, state: 'KYB', fields: [[ms ? 'No. pendaftaran' : 'Registration no.', row.registrationNumber ?? '-']] as Array<[string, string]> })),
        ...narrow(applications, (row) => row.organisationName).map((row) => ({ id: row.id, ref: row.organisationName, since: row.submittedAt, state: 'PDP', fields: [[ms ? 'Permohonan' : 'Application', `${row.applicationNumber} · ${row.pdpType}`]] as Array<[string, string]> })),
      ].sort((a, b) => (a.since?.getTime() ?? 0) - (b.since?.getTime() ?? 0));
      return { section, total: tasks.length, tasks: tasks.slice(0, SHOWN) };
    }
    if (section === 'TRANCHES') {
      // As FundingService.queue: Finance approves (PENDING), the Country Admin releases (APPROVED), the Super Admin both;
      // never a request the asker made, nor one they approved themselves.
      const statuses = actor.role === 'Super Admin' ? ['PENDING', 'APPROVED'] : actor.role === 'Finance Officer' ? ['PENDING'] : ['APPROVED'];
      const found = await this.prisma.fundingRequest.findMany({ where: { ...country, ...notOwnOrganisation, status: { in: statuses }, requestedBy: { not: actor.userId }, OR: [{ approvedBy: null }, { approvedBy: { not: actor.userId } }], ...until('requestedAt') }, orderBy: { requestedAt: 'asc' }, take: 200, select: { fundingRequestId: true, projectId: true, requestedAmount: true, currency: true, status: true, requestedAt: true, approvedAt: true, milestoneId: true } });
      const projects = new Map((await this.prisma.project.findMany({ where: { projectId: { in: [...new Set(found.map((row) => row.projectId))] } }, select: { projectId: true, projectName: true } })).map((project) => [project.projectId, project.projectName]));
      const milestones = new Map((await this.prisma.projectMilestone.findMany({ where: { id: { in: found.map((row) => row.milestoneId).filter((id): id is string => !!id) } }, select: { id: true, title: true } })).map((milestone) => [milestone.id, milestone.title]));
      return done(narrow(found, (row) => projects.get(row.projectId) ?? ''), (row) => ({
        id: row.fundingRequestId, ref: projects.get(row.projectId) ?? row.projectId, since: row.approvedAt ?? row.requestedAt,
        state: row.status === 'PENDING' ? (ms ? 'Luluskan' : 'Approve') : (ms ? 'Keluarkan dana' : 'Release the funds'),
        fields: [[ms ? 'Jumlah' : 'Amount', money(row.currency, Number(row.requestedAmount))], ...(row.milestoneId && milestones.get(row.milestoneId) ? [['Tranche', milestones.get(row.milestoneId)!] as [string, string]] : [])],
      }));
    }
    if (section === 'REPORTS') {
      // As PerformanceReportsService.queue: submitted reports of other organisations in the auditor's country.
      const found = await this.prisma.projectPerformanceReport.findMany({ where: { status: 'SUBMITTED', organisationId: { not: actor.organisationId }, ...country, ...until('submittedAt') }, orderBy: { submittedAt: 'asc' }, take: 200, select: { id: true, projectId: true, quarter: true, year: true, submittedAt: true } });
      const projects = new Map((await this.prisma.project.findMany({ where: { projectId: { in: [...new Set(found.map((row) => row.projectId))] } }, select: { projectId: true, projectName: true } })).map((project) => [project.projectId, project.projectName]));
      return done(narrow(found, (row) => projects.get(row.projectId) ?? ''), (row) => ({ id: row.id, ref: projects.get(row.projectId) ?? row.projectId, since: row.submittedAt, state: `Q${row.quarter} ${row.year}`, fields: [] }));
    }
    if (section === 'SHARIAH_BOARD') {
      // As ShariahService.centralMalaysia: the Malaysia node's reviews; only a PROPOSED review takes a decision.
      if (actor.role !== 'Super Admin' && actor.countryNodeId !== 'CN-MYS') return { section, total: 0, tasks: [] };
      const found = await this.prisma.shariahReview.findMany({ where: { countryNodeId: 'CN-MYS', status: 'PROPOSED', ...notOwnOrganisation, ...until('createdAt') }, orderBy: { createdAt: 'asc' }, take: 200, select: { id: true, projectId: true, proposedContract: true, createdAt: true } });
      const projects = new Map((await this.prisma.project.findMany({ where: { projectId: { in: [...new Set(found.map((row) => row.projectId))] } }, select: { projectId: true, projectName: true } })).map((project) => [project.projectId, project.projectName]));
      return done(narrow(found, (row) => projects.get(row.projectId) ?? ''), (row) => ({ id: row.id, ref: projects.get(row.projectId) ?? row.projectId, since: row.createdAt, fields: [[ms ? 'Akad dicadangkan' : 'Proposed contract', row.proposedContract]] }));
    }
    if (section === 'LEASES') {
      // As LeasingService.review: accepted leases of other organisations, at the approval this reviewer gives; the
      // Legal and Shariah approvals come from different people. The Super Admin may give either.
      const legal = LEGAL_REVIEWERS.has(actor.role) && (actor.role === 'Super Admin' || !SHARIAH_REVIEWERS.has(actor.role));
      const shariah = SHARIAH_REVIEWERS.has(actor.role);
      const tracks = [
        ...(legal ? [{ legalApprovedBy: null, OR: [{ shariahApprovedBy: null }, { shariahApprovedBy: { not: actor.userId } }] }] : []),
        ...(shariah ? [{ shariahApprovedBy: null, OR: [{ legalApprovedBy: null }, { legalApprovedBy: { not: actor.userId } }] }] : []),
      ];
      if (!tracks.length) return { section, total: 0, tasks: [] };
      const found = await this.prisma.assetLease.findMany({ where: { ...country, status: 'ACCEPTED', ownerOrganisationId: { not: actor.organisationId }, tenantOrganisationId: { not: actor.organisationId }, OR: tracks, ...until('updatedAt') }, orderBy: { updatedAt: 'asc' }, take: 200, select: { id: true, monthlyRent: true, intendedUse: true, legalApprovedBy: true, shariahApprovedBy: true, updatedAt: true, unit: { select: { label: true, asset: { select: { name: true, currency: true } } } } } });
      return done(narrow(found, (row) => row.unit.asset.name), (row) => ({
        id: row.id, ref: `${row.unit.label}, ${row.unit.asset.name}`, since: row.updatedAt,
        state: row.legalApprovedBy ? (ms ? 'Kelulusan Shariah' : 'Shariah approval') : row.shariahApprovedBy ? (ms ? 'Kelulusan Legal' : 'Legal approval') : (ms ? 'Legal dan Shariah' : 'Legal and Shariah'),
        fields: [[ms ? 'Sewa bulanan' : 'Monthly rent', money(row.unit.asset.currency, Number(row.monthlyRent))], [ms ? 'Kegunaan' : 'Use', row.intendedUse || '-']],
      }));
    }
    if (section === 'COLLECTIONS') {
      // The owner's team (RentCollectionService): the Asset Owner acts on any case; others on the cases of their duty
      // (COLLECTION before the Legal stage, LEGAL after it) or assigned to them.
      const duties = new Set((await this.prisma.organisationDuty.findMany({ where: { organisationId: actor.organisationId, userId: actor.userId }, select: { duty: true } })).map((row) => String(row.duty)));
      const mine = actor.role === 'Asset Owner' ? {} : { OR: [{ assignedUserId: actor.userId }, ...(duties.has('LEGAL') ? [{ stage: 'LEGAL' }] : []), ...(duties.has('COLLECTION') ? [{ stage: { in: ['OPEN', 'REMINDER_1', 'REMINDER_2', 'REMINDER_3'] } }] : [])] };
      const found = await this.prisma.rentCollectionCase.findMany({ where: { ownerOrganisationId: actor.organisationId, countryNodeId: actor.countryNodeId, stage: { in: ['OPEN', 'REMINDER_1', 'REMINDER_2', 'REMINDER_3', 'LEGAL'] }, ...mine, ...until('createdAt') }, orderBy: { actionDueAt: 'asc' }, take: 300, select: { id: true, leaseId: true, period: true, amount: true, currency: true, stage: true, actionDueAt: true, createdAt: true, itemKind: true } });
      const leases = new Map((await this.prisma.assetLease.findMany({ where: { id: { in: [...new Set(found.map((row) => row.leaseId))] } }, select: { id: true, unit: { select: { label: true, asset: { select: { name: true } } } } } })).map((lease) => [lease.id, `${lease.unit.label}, ${lease.unit.asset.name}`]));
      return done(narrow(found, (row) => leases.get(row.leaseId) ?? ''), (row) => ({
        id: row.id, ref: `${leases.get(row.leaseId) ?? row.leaseId} · ${row.period}`, since: row.createdAt, state: row.stage === 'LEGAL' ? 'Legal' : row.stage.replace('_', ' ').toLowerCase(),
        fields: [[ms ? 'Tertunggak' : 'Unpaid', `${money(row.currency, Number(row.amount))}${row.itemKind === 'RENT' ? '' : ` (${row.itemKind.toLowerCase()})`}`], [ms ? 'Tindakan seterusnya' : 'Next action due', row.actionDueAt.toISOString().slice(0, 10)]],
      }));
    }
    if (section === 'KYC') {
      const rows = await this.prisma.kycApplication.findMany({ where: { status: 'SUBMITTED', ...kycReviewScope(actor), userId: { not: actor.userId }, ...until('submittedAt') }, orderBy: [{ submittedAt: 'asc' }, { createdAt: 'asc' }], take: 200, select: { id: true, applicationNumber: true, submittedAt: true, createdAt: true, kycLevel: true, idDocumentType: true, checkRecommendation: true } });
      // Identity data stays on the review screen: the chat shows the application number, not the applicant.
      return done(rows, (row) => ({ id: row.id, ref: row.applicationNumber, since: row.submittedAt ?? row.createdAt, fields: [[ms ? 'Dokumen' : 'Document', row.idDocumentType], [ms ? 'Tahap' : 'Level', row.kycLevel ?? '-'], [ms ? 'Cadangan semakan' : 'Check result', row.checkRecommendation ?? '-']] }));
    }
    if (section === 'ADDRESS') {
      const rows = await this.prisma.kycAddressChange.findMany({ where: { status: 'PENDING', ...kycReviewScope(actor), userId: { not: actor.userId }, ...until('createdAt') }, orderBy: { createdAt: 'asc' }, take: 200, select: { id: true, requestNumber: true, createdAt: true, application: { select: { applicationNumber: true } } } });
      return done(rows, (row) => ({ id: row.id, ref: row.requestNumber, since: row.createdAt, fields: [['KYC', row.application.applicationNumber]] }));
    }
    if (section === 'ASSETS') {
      const found = await this.prisma.asset.findMany({ where: { status: 'SUBMITTED', ...country, organisationId: { not: actor.organisationId }, ownerUserId: { not: actor.userId }, ...until('submittedAt') }, orderBy: [{ submittedAt: 'asc' }, { createdAt: 'asc' }], take: 200, select: { id: true, name: true, assetType: true, location: true, estimatedValue: true, currency: true, submittedAt: true, createdAt: true } });
      return done(narrow(found, (row) => row.name), (row) => ({ id: row.id, ref: row.name, since: row.submittedAt ?? row.createdAt, fields: [[ms ? 'Jenis' : 'Type', row.assetType], [ms ? 'Lokasi' : 'Location', row.location || '-'], [ms ? 'Nilai anggaran' : 'Estimated value', money(row.currency, Number(row.estimatedValue))]] }));
    }
    if (section === 'CAPITAL') {
      // As CapitalTakafulService.queue: proof to check (EVIDENCE_SUBMITTED), then the deposit to record (EVIDENCED).
      const found = await this.prisma.projectCapitalCommitment.findMany({ where: { ...country, ...notOwnOrganisation, status: { in: ['EVIDENCE_SUBMITTED', 'EVIDENCED'] }, ...until('updatedAt') }, orderBy: { updatedAt: 'asc' }, take: 200, select: { id: true, partyName: true, amount: true, currency: true, status: true, updatedAt: true, project: { select: { projectName: true } } } });
      return done(narrow(found, (row) => row.project.projectName), (row) => ({ id: row.id, ref: row.project.projectName, since: row.updatedAt, state: row.status === 'EVIDENCED' ? (ms ? 'Rekod setoran' : 'Record the deposit') : (ms ? 'Semak bukti' : 'Check the proof'), fields: [[ms ? 'Penaja' : 'Sponsor', row.partyName], [ms ? 'Jumlah' : 'Amount', money(row.currency, Number(row.amount))]] }));
    }
    if (section === 'TAKAFUL') {
      const found = await this.prisma.takafulPolicy.findMany({ where: { ...country, ...notOwnOrganisation, status: 'SUBMITTED', ...until('createdAt') }, orderBy: { createdAt: 'asc' }, take: 200, select: { id: true, coverType: true, provider: true, policyNumber: true, sumCovered: true, currency: true, conventional: true, createdAt: true, project: { select: { projectName: true } } } });
      return done(narrow(found, (row) => row.project.projectName), (row) => ({ id: row.id, ref: row.project.projectName, since: row.createdAt, fields: [[ms ? 'Perlindungan' : 'Cover', `${row.coverType}${row.conventional ? (ms ? ' (insurans konvensional)' : ' (conventional insurance)') : ''}`], [ms ? 'Penyedia' : 'Provider', `${row.provider} ${row.policyNumber}`.trim()], [ms ? 'Jumlah dilindungi' : 'Sum covered', money(row.currency, Number(row.sumCovered))]] }));
    }
    if (section === 'ORDERS') {
      // As InvestmentsService.settlementQueue: Finance works across its country, other settlement staff in their organisation.
      const scope = actor.role === 'Super Admin' ? {} : actor.role === 'Finance Officer' ? { countryNodeId: actor.countryNodeId } : tenantScopeFilter(actor);
      const found = await this.prisma.investmentOrder.findMany({ where: { ...scope, status: 'PENDING', investorUserId: { not: actor.userId }, ...until('createdAt') }, orderBy: { createdAt: 'asc' }, take: 200, select: { id: true, orderNumber: true, amount: true, currency: true, createdAt: true, pool: { select: { poolName: true } } } });
      return done(narrow(found, (row) => row.pool.poolName), (row) => ({ id: row.id, ref: row.orderNumber, since: row.createdAt, fields: [['Pool', row.pool.poolName], [ms ? 'Jumlah' : 'Amount', money(row.currency, Number(row.amount))]] }));
    }
    if (section === 'PAYOUT_ACCOUNTS') {
      const rows = await this.prisma.payoutDestination.findMany({ where: { ...settlementScopeFilter(actor), status: 'PENDING_VERIFICATION', ownerUserId: { not: actor.userId }, ...until('createdAt') }, orderBy: { createdAt: 'asc' }, take: 200, select: { id: true, provider: true, maskedReference: true, createdAt: true } });
      return done(rows, (row) => ({ id: row.id, ref: `${row.provider} ${row.maskedReference ?? ''}`.trim(), since: row.createdAt, fields: [] }));
    }
    if (section === 'DISTRIBUTIONS') {
      // Calculated (to submit), pending approval by someone other than its creator, approved (to pay out).
      const rows = await this.prisma.distribution.findMany({ where: { ...settlementScopeFilter(actor), OR: [{ status: 'CALCULATED' }, { status: 'PENDING_APPROVAL', createdBy: { not: actor.userId } }, { status: 'APPROVED', kind: 'PROFIT' }], ...until('createdAt') }, orderBy: { createdAt: 'asc' }, take: 200, select: { id: true, poolId: true, periodName: true, totalAmount: true, currency: true, status: true, createdAt: true } });
      const pools = await this.prisma.wealthPool.findMany({ where: { poolId: { in: [...new Set(rows.map((row) => row.poolId).filter((id): id is string => !!id))] } }, select: { poolId: true, poolName: true } });
      const poolName = new Map(pools.map((pool) => [pool.poolId, pool.poolName]));
      const state = { CALCULATED: ms ? 'Hantar untuk kelulusan' : 'Submit for approval', PENDING_APPROVAL: ms ? 'Luluskan' : 'Approve', APPROVED: ms ? 'Bayar' : 'Pay out' } as Record<string, string>;
      return done(narrow(rows, (row) => (row.poolId && poolName.get(row.poolId)) || ''), (row) => ({ id: row.id, ref: `${(row.poolId && poolName.get(row.poolId)) || row.poolId || '-'} · ${row.periodName}`, since: row.createdAt, state: state[row.status], fields: [[ms ? 'Jumlah' : 'Amount', money(row.currency, Number(row.totalAmount))]] }));
    }
    // Payouts: queued to send to the bank, or sent and waiting to be confirmed against the bank statement.
    const rows = await this.prisma.payoutInstruction.findMany({ where: { status: { in: ['QUEUED', 'SUBMITTED'] }, allocation: { distribution: settlementScopeFilter(actor) }, ...until('createdAt') }, orderBy: { createdAt: 'asc' }, take: 200, select: { id: true, amount: true, currency: true, status: true, createdAt: true, submittedAt: true, allocation: { select: { distribution: { select: { periodName: true } } } } } });
    return done(rows, (row) => ({ id: row.id, ref: `${money(row.currency, Number(row.amount))} · ${row.allocation.distribution.periodName}`, since: row.submittedAt ?? row.createdAt, state: row.status === 'QUEUED' ? (ms ? 'Hantar ke bank' : 'Send to bank') : (ms ? 'Sahkan dengan penyata' : 'Confirm against statement'), fields: [] }));
  }

  /** The agreement service, when its module is loaded (not in tests or the worker). */
  private agreementService(): AgreementGenerationService | null {
    try {
      return this.moduleRef?.get<AgreementGenerationService>(AGREEMENT_QUEUE, { strict: false }) ?? null;
    } catch {
      return null;
    }
  }

  /** The asker's own income: profit distributed to them, rent from their assets, or their projects' results. */
  private async loadEarnings(actor: AuthenticatedUser): Promise<EarningsFacts> {
    const now = new Date();
    const year = now.getUTCFullYear();
    const yearStart = new Date(Date.UTC(year, 0, 1));
    const role = INVESTOR_ROLES.has(actor.role) ? 'INVESTOR' as const : ASSET_OWNER_ROLES.has(actor.role) ? 'ASSET_OWNER' as const : 'SPONSOR' as const;

    // Profit distributed to this user from approved distributions, by pool. Owners and sponsors may hold a pool share too.
    const allocations = await this.prisma.distributionAllocation.findMany({
      // Costs paid back to a PDP are not profit.
      where: { beneficiaryUserId: actor.userId, recipientType: { not: 'PDP_COSTS' }, distribution: { status: { in: EARNED_DISTRIBUTION_STATUSES } } },
      select: { amount: true, currency: true, createdAt: true, distribution: { select: { poolId: true, projectId: true } }, payoutInstruction: { select: { status: true } } },
    });
    const contributions = role === 'INVESTOR'
      ? await this.prisma.investmentContribution.findMany({ where: { investorUserId: actor.userId, status: 'POSTED' }, select: { poolId: true, projectId: true, amount: true, currency: true } })
      : [];
    const pools = new Map<string, PoolEarning>();
    const poolEntry = (key: string, currency: string) => {
      const entry = pools.get(key) ?? { poolId: key, poolName: key, currency, invested: 0, earned: 0, earnedThisYear: 0, paid: 0 };
      pools.set(key, entry);
      return entry;
    };
    for (const contribution of contributions) poolEntry(contribution.poolId ?? contribution.projectId, contribution.currency).invested += Number(contribution.amount);
    for (const allocation of allocations) {
      const entry = poolEntry(allocation.distribution.poolId ?? allocation.distribution.projectId, allocation.currency);
      const amount = Number(allocation.amount);
      entry.earned += amount;
      if (allocation.createdAt >= yearStart) entry.earnedThisYear += amount;
      if (allocation.payoutInstruction?.status === 'SETTLED') entry.paid += amount;
    }
    if (pools.size) {
      const keys = [...pools.keys()];
      const [poolNames, projectNames] = await Promise.all([
        this.prisma.wealthPool.findMany({ where: { poolId: { in: keys } }, select: { poolId: true, poolName: true } }),
        this.prisma.project.findMany({ where: { projectId: { in: keys } }, select: { projectId: true, projectName: true } }),
      ]);
      for (const pool of poolNames) pools.get(pool.poolId)!.poolName = pool.poolName;
      for (const project of projectNames) pools.get(project.projectId)!.poolName = project.projectName;
    }
    const facts: EarningsFacts = { role, year, distributions: [...pools.values()], rent: [], projects: [] };

    if (role === 'ASSET_OWNER') {
      // Rent from the assets the owner holds (an asset manager: their organisation's), on approved or ended leases.
      const owner = actor.role === 'Asset Owner' ? { ownerUserId: actor.userId } : { organisationId: actor.organisationId };
      const assets = await this.prisma.asset.findMany({ where: { ...owner, countryNodeId: actor.countryNodeId }, take: 100, select: { id: true, name: true, currency: true } });
      const leases = assets.length ? await this.prisma.assetLease.findMany({
        where: { assetId: { in: assets.map((asset) => asset.id) }, status: { in: ['APPROVED', 'ENDED'] } },
        select: { assetId: true, status: true, monthlyRent: true, payments: { select: { amount: true, status: true, dueDate: true, paidAt: true, confirmedAt: true } } },
      }) : [];
      const rent = new Map<string, AssetRent>(assets.map((asset) => [asset.id, { assetId: asset.id, assetName: asset.name, currency: asset.currency, received: 0, receivedThisYear: 0, awaitingConfirmation: 0, overdue: 0, overdueCount: 0, activeLeases: 0, monthlyRent: 0 }]));
      for (const lease of leases) {
        const entry = rent.get(lease.assetId)!;
        if (lease.status === 'APPROVED') { entry.activeLeases += 1; entry.monthlyRent += Number(lease.monthlyRent); }
        for (const payment of lease.payments) {
          const amount = Number(payment.amount);
          if (payment.status === 'PAID') {
            entry.received += amount;
            if ((payment.paidAt ?? payment.confirmedAt ?? payment.dueDate) >= yearStart) entry.receivedThisYear += amount;
          } else if (payment.status === 'RECORDED') entry.awaitingConfirmation += amount;
          else if (payment.status === 'DUE' && payment.dueDate < now) { entry.overdue += amount; entry.overdueCount += 1; }
        }
      }
      facts.rent = [...rent.values()];
    }

    if (role === 'SPONSOR') {
      const owner = actor.role === 'Project Sponsor' ? { projectSponsorId: actor.userId } : { organisationId: actor.organisationId };
      const projects = await this.prisma.project.findMany({
        where: { ...owner, countryNodeId: actor.countryNodeId, archivedAt: null },
        take: 30,
        select: { projectId: true, projectName: true, countryNode: { select: { currency: true } } },
      });
      const ids = projects.map((project) => project.projectId);
      const [raised, distributions] = ids.length ? await Promise.all([
        this.prisma.investmentContribution.groupBy({ by: ['projectId'], where: { projectId: { in: ids }, status: 'POSTED' }, _sum: { amount: true } }),
        this.prisma.distribution.findMany({ where: { projectId: { in: ids }, status: { in: EARNED_DISTRIBUTION_STATUSES } }, select: { projectId: true, kind: true, netProfit: true, totalAmount: true } }),
      ]) : [[], []];
      const raisedBy = new Map(raised.map((row) => [row.projectId, Number(row._sum.amount ?? 0)]));
      facts.projects = projects.map((project): ProjectEarning => {
        const periods = distributions.filter((distribution) => distribution.projectId === project.projectId);
        return {
          projectId: project.projectId,
          projectName: project.projectName,
          currency: project.countryNode?.currency ?? 'MYR',
          raised: raisedBy.get(project.projectId) ?? 0,
          periods: periods.length,
          lossPeriods: periods.filter((period) => period.kind !== 'PROFIT').length,
          netProfit: periods.reduce((sum, period) => sum + Number(period.netProfit ?? 0), 0),
          distributedToInvestors: periods.filter((period) => period.kind === 'PROFIT').reduce((sum, period) => sum + Number(period.totalAmount), 0),
        };
      });
    }
    return facts;
  }

  private async raisedByPool(poolIds: string[]): Promise<Map<string, number>> {
    if (!poolIds.length) return new Map();
    const rows = await this.prisma.investmentContribution.groupBy({ by: ['poolId'], where: { poolId: { in: poolIds }, status: 'POSTED' }, _sum: { amount: true } });
    return new Map(rows.flatMap((row) => (row.poolId ? [[row.poolId, Number(row._sum.amount ?? 0)] as [string, number]] : [])));
  }

  listConversations(actor: AuthenticatedUser) {
    return this.prisma.aiConversation.findMany({
      where: { userId: actor.userId, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, status: 'ACTIVE' },
      orderBy: { updatedAt: 'desc' },
      take: 30,
      select: { id: true, title: true, createdAt: true, updatedAt: true, _count: { select: { messages: true } } },
    });
  }

  /**
   * AI adviser on how to structure a registered asset (Ijarah, Musharakah, Murabahah). It gets the
   * asset's facts and the platform's rule-based guidance, never the owner's name or documents.
   */
  async assetAdvisor(actor: AuthenticatedUser, assetId: string, question?: string) {
    if (!this.assets) throw new ServiceUnavailableException('Asset registration is not available.');
    const context = await this.assets.adviserContext(actor, assetId);
    const shariahRules = await this.contractRetriever.retrieveShariahRules(actor, { contractType: context.asset.intendedUse === 'UNDECIDED' ? 'IJARAH' : context.asset.intendedUse });
    const prompt = question?.trim() || 'Which Islamic contract suits this asset, what must the owner do under it, and what is still missing? Build on the supplied guidance; do not contradict its Shariah constraints.';
    return this.run(actor, 'asset_advisor', 'RECOMMEND_CONTRACT', prompt, { ...context, shariahRules });
  }

  /** The asset's facts and Shariah guidance plus the project need it is offered for, with instructions of its own. */
  async assetOfferAdvisor(actor: AuthenticatedUser, needId: string, assetId: string) {
    if (!this.assets) throw new ServiceUnavailableException('Asset registration is not available.');
    const context = await this.assets.adviserContext(actor, assetId);
    const need = await this.prisma.projectAssetNeed.findFirst({ where: { id: needId, countryNodeId: actor.countryNodeId, status: 'OPEN' }, include: { project: { select: { projectName: true, sector: true, organisation: { select: { name: true } } } } } });
    if (!need) throw new NotFoundException('This project need is no longer open.');
    const prompt = 'Suggest the akad, indicative terms and points to watch for offering this asset to this project need.';
    return this.run(actor, 'asset_offer_advisor', 'RECOMMEND_CONTRACT', prompt, {
      ...context,
      need: {
        title: need.title, assetType: need.assetType, quantity: need.quantity, location: need.location,
        startDate: need.startDate?.toISOString().slice(0, 10) ?? null, endDate: need.endDate?.toISOString().slice(0, 10) ?? null,
        preferredAkad: need.preferredAkad, project: need.project.projectName, sector: need.project.sector, deliveryPartner: need.project.organisation.name,
      },
    }, undefined, OFFER_ADVISOR_SYSTEM_PROMPT);
  }

  /**
   * Explains the platform's scored comparison of offers for a need. Offers go to the model as
   * "Offer A, B…" with their figures only: no owner names and nothing about other projects but a level.
   */
  async explainOfferComparison(actor: AuthenticatedUser, needId: string) {
    if (!this.partnerships) throw new ServiceUnavailableException('Asset partnerships are not available.');
    const comparison = await this.partnerships.compareOffers(actor, needId);
    const live = comparison.offers.filter((offer) => offer.live && offer.score);
    if (live.length < 2) throw new BadRequestException('There is nothing to compare yet: at least two open offers are needed.');
    const labels = new Map(live.map((offer, index) => [offer.id, `Offer ${String.fromCharCode(65 + index)}`]));
    const termsOf = (offer: { terms: unknown }) => (offer.terms ?? {}) as { profitSharePct?: number; contributionValue?: number; currency?: string };
    const prompt = 'Explain how these offers compare and what the delivery partner should check before deciding.';
    const run = await this.run(actor, 'offer_comparison', 'COMPARE_OFFERS', prompt, {
      subjectId: needId,
      need: { title: comparison.need.title, assetType: comparison.need.assetType, quantity: comparison.need.quantity, startDate: comparison.need.startDate, endDate: comparison.need.endDate, preferredAkad: comparison.need.preferredAkad, alreadyHeld: comparison.held },
      weights: comparison.weights,
      awaitingVerification: comparison.awaitingVerification,
      offers: live.map((offer) => ({
        label: labels.get(offer.id), akad: offer.akad, assetType: offer.asset.assetType, region: offer.asset.region, status: offer.status,
        months: offer.metrics.months, monthlyRent: offer.metrics.monthlyRent, totalRent: offer.metrics.totalRent, profitSharePct: termsOf(offer).profitSharePct ?? null, contributionValue: termsOf(offer).contributionValue ?? null, currency: termsOf(offer).currency ?? null,
        coveragePct: offer.metrics.coveragePct, documentIssues: offer.documentIssues, underFinancing: offer.asset.isEncumbered, demand: offer.demand, score: offer.score,
      })),
    }, undefined, OFFER_COMPARISON_SYSTEM_PROMPT);
    return { ...run, labels: Object.fromEntries(labels) };
  }

  /**
   * Helps the Legal or Shariah reviewer of an accepted partnership: a summary of the platform's checks,
   * questions for the parties and a draft review note. It never approves, and never suggests approval
   * while a check fails.
   */
  async partnershipReviewAssistant(actor: AuthenticatedUser, engagementId: string, requestedTrack?: 'LEGAL' | 'SHARIAH') {
    if (!this.partnerships) throw new ServiceUnavailableException('Asset partnerships are not available.');
    const { checks } = await this.partnerships.reviewChecks(actor, engagementId);
    const engagement = await this.partnerships.getEngagement(actor, engagementId);
    const track = requestedTrack ?? (['Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee'].includes(actor.role) ? 'SHARIAH' : 'LEGAL');
    const mine = checks.filter((check) => check.track === track || check.track === 'BOTH');
    const failing = mine.filter((check) => check.status === 'FAIL').length;
    const prompt = `Help the ${track === 'LEGAL' ? 'Legal' : 'Shariah'} reviewer decide on this asset partnership.`;
    const run = await this.run(actor, 'partnership_review_assistant', 'REVIEW_PARTNERSHIP', prompt, {
      subjectId: engagementId,
      reviewerTrack: track,
      akad: engagement.akad, terms: engagement.terms, startDate: engagement.startDate, endDate: engagement.endDate,
      asset: { type: engagement.asset.assetType, region: engagement.asset.region },
      project: { name: engagement.project.projectName, sector: engagement.project.sector },
      need: engagement.need ? { title: engagement.need.title, quantity: engagement.need.quantity } : null,
      partiesSaid: ((engagement.history ?? []) as Array<{ party?: string; action?: string; note?: string }>).filter((entry) => entry.note).slice(-4).map((entry) => ({ party: entry.party, action: entry.action, note: entry.note })),
      checks: mine.filter((check) => check.status !== 'PASS').map(({ label, status, detail }) => ({ label, status, detail })),
      checksPassed: mine.filter((check) => check.status === 'PASS').map((check) => check.label),
    }, undefined, PARTNERSHIP_REVIEW_SYSTEM_PROMPT.replace('{TRACK}', track === 'LEGAL' ? 'Legal' : 'Shariah'));
    // The model may not suggest approving what the platform's checks fail.
    const recommendation = (run.output?.recommendation ?? {}) as Record<string, unknown>;
    if (failing && String(recommendation.suggestedDecision ?? '').toUpperCase() === 'APPROVE') recommendation.suggestedDecision = 'REQUEST_CHANGES';
    return { ...run, track, failing };
  }

  async contractAdvisor(actor: AuthenticatedUser, input: ContractAdvisorDto) {
    const project = await this.prisma.project.findUnique({ where: { projectId: input.projectId }, include: { countryNode: { select: { currency: true } } } });
    if (!project) throw new NotFoundException('Project not found in the current tenant');
    assertTenantScope(actor, project, 'Project');
    this.assertProjectSponsorScope(actor, project.projectSponsorId);
    assertProjectUnlocked(project, 'Contract structure advisory');

    const ragResults = await this.searchDocuments(actor, { projectId: project.projectId, query: project.proposedShariahContract, limit: 5 });
    const contractKnowledge = await this.contractRetriever.retrieveClauses(actor, { contractType: project.proposedShariahContract, industry: project.sector, purpose: input.context || project.description });
    const shariahRules = await this.contractRetriever.retrieveShariahRules(actor, { contractType: project.proposedShariahContract });
    const evidenceDocuments = await this.prisma.ragDocument.findMany({
      where: { projectId: project.projectId, status: 'ACTIVE' },
      select: { metadata: true },
    });
    const evidenceTypes = new Set(evidenceDocuments.map((document) => {
      const metadata = document.metadata && typeof document.metadata === 'object' ? document.metadata as Record<string, unknown> : {};
      return metadata.verificationStatus === 'DEMO_VERIFIED' || metadata.verificationStatus === 'VERIFIED'
        ? metadata.evidenceType
        : undefined;
    }));
    return this.run(actor, 'contract_advisor', 'RECOMMEND_CONTRACT', input.context || project.description, {
      projectId: project.projectId,
      projectCode: project.projectCode,
      projectName: project.projectName,
      sector: project.sector,
      fundingRequired: project.fundingRequired.toString(),
      currency: project.countryNode.currency,
      proposedShariahContract: project.proposedShariahContract,
      status: project.status,
      evidence: {
        projectDocumentCount: evidenceDocuments.length,
        hasVerifiedCashflowEvidence: evidenceTypes.has('cashflow'),
        hasVerifiedAssetBackingEvidence: evidenceTypes.has('asset_backing'),
        legitimacyStatus: evidenceTypes.has('corporate_kyb') && evidenceTypes.has('due_diligence') ? 'DEMO_VERIFIED' : 'UNVERIFIED',
      },
      ragSources: this.toRagSources(ragResults),
      contractClauses: contractKnowledge.clauses,
      contractKnowledgeSources: contractKnowledge.sources,
      shariahRules,
    });
  }

  /** Every completed contract advice for the project, newest first, numbered as versions (1 = the first). */
  async contractAdviceHistory(actor: AuthenticatedUser, projectId: string) {
    const project = await this.prisma.project.findUnique({ where: { projectId }, select: { projectId: true, organisationId: true, countryNodeId: true, status: true } });
    if (!project) throw new NotFoundException('Project not found.');
    assertProjectAccess(actor, project);
    const where = { featureKey: 'contract_advisor', status: 'COMPLETED', input: { path: ['projectId'], equals: projectId } };
    const [total, runs] = await Promise.all([this.prisma.aiRun.count({ where }), this.prisma.aiRun.findMany({ where, orderBy: { createdAt: 'desc' }, take: 50 })]);
    return runs.map((run, index) => ({ ...run, version: total - index }));
  }

  async contractDraft(actor: AuthenticatedUser, input: ContractDraftDto) {
    const project = await this.prisma.project.findUnique({
      where: { projectId: input.projectId },
      include: {
        countryNode: { select: { currency: true } },
        projectSponsor: { select: { name: true } },
      },
    });
    if (!project) throw new NotFoundException('Project not found in the current tenant');
    assertTenantScope(actor, project, 'Project');
    this.assertProjectSponsorScope(actor, project.projectSponsorId);
    assertProjectUnlocked(project, 'Contract drafting');

    const contractType = input.contractType || project.proposedShariahContract;
    return this.run(actor, 'contract_draft', 'GENERATE_DRAFT_TERMS', project.description, {
      projectId: project.projectId,
      projectName: project.projectName,
      contractType,
      capital: project.fundingRequired.toString(),
      currency: project.countryNode.currency,
      sponsorName: project.projectSponsor.name,
      sector: project.sector,
      status: project.status,
    });
  }

  async shariah(actor: AuthenticatedUser, input: ShariahAnalyzeDto) {
    let projectContext: Record<string, unknown> = {};
    const project = await this.prisma.project.findUnique({ where: { projectId: input.projectId } });
    if (!project) throw new NotFoundException('Project not found in the current tenant');
    assertTenantScope(actor, project, 'Project');
    this.assertProjectSponsorScope(actor, project.projectSponsorId);
    projectContext = {
      projectId: project.projectId,
      projectName: project.projectName,
      sector: project.sector,
      fundingRequired: project.fundingRequired.toString(),
      projectStatus: project.status,
    };
    const ragResults = await this.searchDocuments(actor, { projectId: project.projectId, query: input.proposedContract, limit: 5 });
    const contractKnowledge = await this.contractRetriever.retrieveClauses(actor, { contractType: input.proposedContract, purpose: input.terms });
    const shariahRules = await this.contractRetriever.retrieveShariahRules(actor, { contractType: input.proposedContract });
    return this.run(actor, 'shariah_assistant', 'ANALYZE_SHARIAH', input.terms, {
      ...input,
      ...projectContext,
      ragSources: this.toRagSources(ragResults),
      contractClauses: contractKnowledge.clauses,
      contractKnowledgeSources: contractKnowledge.sources,
      shariahRules,
    });
  }

  /**
   * An investor's own check of a pool they can see: a risk check (Plus) or a due diligence report (Professional).
   * Charged as RISK_ANALYSIS or DUE_DILIGENCE, so the membership plan decides who may run it.
   */
  async investorPoolReview(actor: AuthenticatedUser, poolId: string, kind: PoolReviewKind, lang: ReviewLanguage = 'en') {
    if (!INVESTOR_ROLES.has(actor.role)) throw new ForbiddenException('Pool checks are for investors.');
    const pool = await this.prisma.wealthPool.findUnique({ where: { poolId } });
    if (!pool) throw new NotFoundException('Pool not found');
    assertCanViewPool(actor, pool);
    const { facts, checks } = await poolReviewFacts(this.prisma, poolId, kind, lang);
    const prompt = kind === 'RISK_CHECK' ? 'Give a short risk check of this pool for an investor deciding whether to invest.' : 'Give a due diligence report on this pool and its project for an investor deciding whether to invest.';
    const run = await this.run(actor, POOL_REVIEW_FEATURE[kind], kind === 'RISK_CHECK' ? 'POOL_RISK_CHECK' : 'POOL_DUE_DILIGENCE', prompt, { subjectId: poolId, poolId, kind, facts, checks, lang }, undefined, POOL_REVIEW_SYSTEM_PROMPT + replyLanguageRule(lang), { maxTokens: kind === 'RISK_CHECK' ? 500 : 800, fallback: () => poolReviewFallback(checks, lang) });
    return this.poolReviewResult(run, kind);
  }

  /** The investor's last check of the pool, to read again without paying. */
  async latestInvestorPoolReview(actor: AuthenticatedUser, poolId: string, kind: PoolReviewKind) {
    const runs = await this.prisma.aiRun.findMany({ where: { userId: actor.userId, featureKey: POOL_REVIEW_FEATURE[kind], status: 'COMPLETED' }, orderBy: { createdAt: 'desc' }, take: 30 });
    const run = runs.find((item) => (item.input as { poolId?: string } | null)?.poolId === poolId);
    return run ? this.poolReviewResult(run, kind) : null;
  }

  private poolReviewResult(run: { id: string; createdAt: Date; input: unknown; output: unknown }, kind: PoolReviewKind) {
    const input = (run.input ?? {}) as { facts?: unknown; checks?: unknown };
    return { id: run.id, kind, createdAt: run.createdAt, facts: input.facts ?? {}, checks: input.checks ?? [], output: run.output };
  }

  /** AI offer memo draft for the sponsor's own project: PDP Professional and Apex. */
  async offerMemoDraft(actor: AuthenticatedUser, projectId: string, lang: ReviewLanguage = 'en') {
    const project = await this.assertOfferMemoAccess(actor, projectId);
    const { facts, sections } = await offerMemoFacts(this.prisma, project.projectId, lang);
    const run = await this.run(actor, OFFER_MEMO_FEATURE, 'DRAFT_OFFER_MEMO', 'Draft an offer memo for investors from these project facts.', { subjectId: project.projectId, projectId: project.projectId, facts, sections, lang }, undefined, OFFER_MEMO_SYSTEM_PROMPT + replyLanguageRule(lang), { maxTokens: 1500, fallback: () => offerMemoFallback(sections, lang) });
    return this.offerMemoResult(run);
  }

  /** The sponsor's last memo draft of the project, to read again without paying. */
  async latestOfferMemo(actor: AuthenticatedUser, projectId: string) {
    const project = await this.assertOfferMemoAccess(actor, projectId);
    const runs = await this.prisma.aiRun.findMany({ where: { featureKey: OFFER_MEMO_FEATURE, organisationId: project.organisationId, status: 'COMPLETED' }, orderBy: { createdAt: 'desc' }, take: 30 });
    const run = runs.find((item) => (item.input as { projectId?: string } | null)?.projectId === project.projectId);
    return run ? this.offerMemoResult(run) : null;
  }

  private async assertOfferMemoAccess(actor: AuthenticatedUser, projectId: string) {
    const project = await this.prisma.project.findUnique({ where: { projectId } });
    if (!project) throw new NotFoundException('Project not found in the current tenant');
    assertTenantScope(actor, project, 'Project');
    this.assertProjectSponsorScope(actor, project.projectSponsorId);
    if (!SPONSOR_PLAN_ROLES.has(actor.role)) throw new ForbiddenException('The offer memo draft is for the project\'s sponsor.');
    const plan = await this.membership.planFor(actor);
    if (!OFFER_MEMO_TIERS.includes(plan.tier)) throw new ForbiddenException('The AI offer memo draft is part of PDP Professional Sponsor and PDP Apex & GLC Sponsor. Upgrade on the Membership page.');
    return project;
  }

  private offerMemoResult(run: { id: string; createdAt: Date; input: unknown; output: unknown }) {
    const input = (run.input ?? {}) as { sections?: MemoSection[]; lang?: ReviewLanguage };
    const output = (run.output ?? {}) as { recommendation?: { summary?: string }; reasoningSummary?: { concerns?: string[] } };
    return { id: run.id, createdAt: run.createdAt, summary: output.recommendation?.summary ?? '', missing: output.reasoningSummary?.concerns ?? [], sections: memoSections(run.output, input.sections ?? [], input.lang === 'ms' ? 'ms' : 'en') };
  }

  dueDiligence(actor: AuthenticatedUser, input: DueDiligenceDto) {
    return this.run(actor, 'due_diligence_assistant', 'ANALYZE_DUE_DILIGENCE', input.content || '', input as unknown as Record<string, unknown>);
  }

  retrieveContractClauses(actor: AuthenticatedUser, input: ContractRetrievalDto) { return this.contractRetriever.retrieveClauses(actor, input); }
  validateContractRules(actor: AuthenticatedUser, input: ShariahValidationDto) { return this.contractRetriever.validateShariahRules(actor, input, input.context || {}); }

  /** Gaps in an agreement's text, from the text and the platform's checks (built by the agreement service). */
  agreementGapScan(actor: AuthenticatedUser, context: { subjectId: string; contractType: string; checks: unknown[]; text: string }) {
    return this.run(actor, 'agreement_gap_scan', 'SCAN_AGREEMENT_GAPS', `Find gaps in this ${context.contractType} agreement before it is approved.`, context, undefined, AGREEMENT_GAP_SYSTEM_PROMPT);
  }

  generateAgreementSections(actor: AuthenticatedUser, input: { contractType: string; jurisdiction: string; jurisdictionProfile: unknown; projectId?: string; wizardData: Record<string, unknown>; clauses: unknown[]; shariahRules: unknown[] }) {
    return this.run(actor, 'agreement_generation', 'GENERATE_AGREEMENT_SECTIONS', `Draft structured ${input.contractType} agreement sections from the approved clauses and wizard facts. Do not invent parties, amounts, dates, ownership, guarantees, or Shariah approvals.`, input as unknown as Record<string, unknown>);
  }

  async scanProjectDueDiligence(actor: AuthenticatedUser, projectId: string) {
    const project = await this.prisma.project.findUnique({ where: { projectId }, include: { documents: true } });
    if (!project) throw new NotFoundException('Project not found in the current tenant');
    assertTenantScope(actor, project, 'Project');
    this.assertProjectSponsorScope(actor, project.projectSponsorId);
    await this.membership.consumeCredits(actor, 'DUE_DILIGENCE', projectId);

    const text = project.documents.map((document) => `${document.fileName}\n${document.extractedText}`).join('\n').toLowerCase();
    const documents = project.documents;
    const required = [
      { label: 'Independent Land Appraisal Report', terms: ['land appraisal', 'independent appraisal', 'valuation report'] },
      { label: 'Environmental & Sustainability Certificate', terms: ['environmental', 'rspo', 'sustainability certificate'] },
      { label: 'Audited Financial Statements', terms: ['audited financial', 'auditor report', 'financial statements'] },
    ];
    const missingDocuments = required.filter((item) => !item.terms.some((term) => text.includes(term))).map((item) => ({ title: item.label, status: 'MISSING' }));
    const findings: { title: string; description: string; severity: 'LOW' | 'MEDIUM' | 'HIGH'; mitigation: string }[] = [];
    const revenueMatch = text.match(/(?:revenue|turnover)[^\n%]{0,80}(\d{2,3})\s*%/i);
    if (revenueMatch && Number(revenueMatch[1]) >= 30) findings.push({ title: 'Revenue growth requires verification', description: `A revenue growth figure of ${revenueMatch[1]}% was detected in submitted evidence.`, severity: 'HIGH', mitigation: 'Verify assumptions against audited accounts, capex schedule, and customer contracts.' });
    const concentrationMatch = text.match(/(?:single supplier|vendor concentration|one supplier)[^\n%]{0,80}(\d{2,3})\s*%/i);
    if (concentrationMatch && Number(concentrationMatch[1]) >= 50) findings.push({ title: 'Supplier concentration requires verification', description: `A supplier concentration figure of ${concentrationMatch[1]}% was detected in submitted evidence.`, severity: 'MEDIUM', mitigation: 'Verify supplier ownership, registration, related-party exposure, and alternative suppliers.' });
    if (!documents.length) findings.push({ title: 'No project evidence uploaded', description: 'The project has no uploaded documents available for due diligence.', severity: 'HIGH', mitigation: 'Upload corporate, financial, asset, legal, and environmental evidence before approval.' });
    const confidenceScore = Math.max(0, Math.min(100, documents.length * 20 - missingDocuments.length * 15 - findings.length * 10));
    const scan = await this.prisma.projectDueDiligenceScan.create({ data: { projectId, organisationId: project.organisationId, countryNodeId: project.countryNodeId, requestedBy: actor.userId, confidenceScore, missingDocuments, findings, completedAt: new Date() } });
    await this.audit.recordActor(actor, { action: 'project.due_diligence.scan', resourceType: 'Project', resourceId: projectId, organisationId: project.organisationId, countryNodeId: project.countryNodeId, metadata: { scanId: scan.id, missingCount: missingDocuments.length, findingCount: findings.length } });
    return scan;
  }

  async latestProjectDueDiligence(actor: AuthenticatedUser, projectId: string) {
    const project = await this.prisma.project.findUnique({ where: { projectId } });
    if (!project) throw new NotFoundException('Project not found in the current tenant');
    assertTenantScope(actor, project, 'Project');
    return this.prisma.projectDueDiligenceScan.findFirst({ where: { projectId, organisationId: project.organisationId, countryNodeId: project.countryNodeId }, orderBy: { createdAt: 'desc' } });
  }

  async analyzeProjectDocument(actor: AuthenticatedUser, projectId: string, documentId: string) {
    const document = await this.prisma.projectDocument.findFirst({ where: { id: documentId, projectId }, include: { project: true } });
    if (!document) throw new NotFoundException('Project document not found');
    assertTenantScope(actor, document.project, 'Project document');
    this.assertProjectSponsorScope(actor, document.project.projectSponsorId);
    const requirement = await this.prisma.projectEvidenceRequirement.findFirst({ where: { projectId, uploadedDocumentId: documentId, organisationId: document.organisationId, countryNodeId: document.countryNodeId } });
    // Analysing evidence rewrites its verification status, so it is locked after approval;
    // other project documents can still be analysed as a report.
    if (requirement) assertProjectUnlocked(document.project, 'Re-analysing project evidence');
    // Charge credits before any state change so an insufficient balance cannot
    // leave the requirement in AI_PROCESSING or the AiRun in RUNNING.
    const charge = await this.membership.consumeCredits(actor, 'PROJECT_SUMMARY', documentId);
    if (requirement) await this.prisma.projectEvidenceRequirement.update({ where: { id: requirement.id }, data: { status: 'AI_PROCESSING', verificationStatus: 'AI_PROCESSING' } });
    const aiRun = await this.prisma.aiRun.create({ data: { requestId: randomUUID(), featureKey: 'project_evidence_verification', action: 'ANALYZE_PROJECT_EVIDENCE', userId: actor.userId, organisationId: document.organisationId, countryNodeId: document.countryNodeId, input: { projectId, documentId, evidenceType: requirement?.evidenceType || null, fileName: document.fileName }, output: { charge: { cost: charge.cost ?? 0, usageTransactionId: charge.usageTransactionId ?? null, exempt: 'exempt' in charge && charge.exempt === true } }, status: 'RUNNING', provider: this.provider.providerName, model: this.provider.modelName } });
    await this.audit.recordActor(actor, { action: 'ai.request', resourceType: 'AiRun', resourceId: aiRun.id, organisationId: document.organisationId, countryNodeId: document.countryNodeId, metadata: { featureKey: aiRun.featureKey, documentId } });
    const failVerification = async (reason: string, missingFields: string[]) => {
      await this.prisma.aiRun.update({ where: { id: aiRun.id }, data: { status: 'FAILED', output: { error: reason }, completedAt: new Date() } });
      if (requirement) await this.prisma.projectEvidenceRequirement.update({ where: { id: requirement.id }, data: { status: 'REQUIRES_REVIEW', verificationStatus: 'REQUIRES_REVIEW', verificationResult: { validationResult: reason, missingFields } } });
    };
    let extractedContent = document.extractedText.trim();
    if (!extractedContent && /\.(xlsx|xls)$/i.test(document.fileName)) {
      try {
        const workbook = XLSX.read(document.fileContent, { type: 'buffer' });
        extractedContent = workbook.SheetNames.map((sheetName) => `Sheet: ${sheetName}\n${XLSX.utils.sheet_to_csv(workbook.Sheets[sheetName])}`).join('\n').trim();
      } catch {
        await failVerification('The spreadsheet could not be read.', ['Readable spreadsheet content']);
        throw new BadRequestException('The spreadsheet could not be read. Upload a valid XLSX file.');
      }
      await this.prisma.projectDocument.update({ where: { id: documentId }, data: { extractedText: extractedContent, extractionStatus: extractedContent.length >= 20 ? 'EXTRACTED' : 'FAILED', extractionError: extractedContent.length >= 20 ? null : 'The spreadsheet contains insufficient extractable content.' } });
    } else if (!extractedContent && /\.csv$/i.test(document.fileName)) {
      extractedContent = Buffer.from(document.fileContent).toString('utf8').trim();
      await this.prisma.projectDocument.update({ where: { id: documentId }, data: { extractedText: extractedContent, extractionStatus: extractedContent.length >= 20 ? 'EXTRACTED' : 'FAILED', extractionError: extractedContent.length >= 20 ? null : 'The CSV contains insufficient extractable content.' } });
    }
    if (!extractedContent) {
      await failVerification('OCR required before analysis.', ['Extractable document text']);
      throw new BadRequestException('The document has no extractable text. OCR is required before analysis.');
    }
    const content = extractedContent;
    const result = {
      documentName: document.fileName,
      parties: Array.from(new Set((content.match(/\b[A-Z][A-Za-z&,. ]{2,60}(?:Berhad|Ltd|Limited|Sdn Bhd|LLC)\b/g) || []).slice(0, 10))),
      importantDates: (content.match(/\b(?:\d{4}[-/]\d{2}[-/]\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b/g) || []).slice(0, 10),
      extractedFigures: (content.match(/(?:MYR|RM|USD|EUR|GBP)\s?[\d,]+(?:\.\d+)?(?:\s?million|\s?billion)?/gi) || []).slice(0, 20),
      keyTerms: (content.match(/(?:Mudarabah|Musharakah|Ijarah|Wakalah|Sukuk|profit sharing|management fee|distribution cycle|maturity date)/gi) || []).slice(0, 20),
      source: 'PROJECT_DOCUMENT_TEXT',
      requiresHumanReview: true,
    };
    const confidenceScore = result.parties.length || result.importantDates.length || result.extractedFigures.length || result.keyTerms.length ? 70 : 20;
    // Match document content only; the file name is user-controlled and must not satisfy verification.
    const lowerContent = content.toLowerCase();
    const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const financialEvidence = {
      revenueAssumptions: lines.filter((line) => /revenue|income|sales|turnover/i.test(line)).slice(0, 10),
      costAssumptions: lines.filter((line) => /cost|expense|opex|capex/i.test(line)).slice(0, 10),
      cashInflows: lines.filter((line) => /cash\s?inflow|receipts|cash generated|collections/i.test(line)).slice(0, 10),
      cashOutflows: lines.filter((line) => /cash\s?outflow|payments|disbursement|cash spent/i.test(line)).slice(0, 10),
      projectionPeriod: (content.match(/(?:\d+\s*(?:year|month)s?|FY\s?\d{2,4}|20\d{2}\s?[-–]\s?20\d{2})/gi) || []).slice(0, 10),
    };
    // Each evidence type must show every listed element (any synonym, matched as a
    // word prefix) plus type-specific substance. VERIFIED still only means
    // "ready for human verification" — it is never an approval.
    const hasNumbers = (content.match(/\d[\d,]*(?:\.\d+)?/g) || []).length >= 5;
    const evidenceChecks: Record<string, Array<{ field: string; terms: string[] } | { field: string; test: () => boolean }>> = {
      FINANCIAL_MODEL: [
        { field: 'Revenue assumptions', terms: ['revenue', 'sales', 'turnover'] },
        { field: 'Cost assumptions', terms: ['cost', 'expense', 'opex', 'capex'] },
        { field: 'Profitability measure', terms: ['profit', 'net income', 'ebitda', 'margin'] },
        { field: 'Numeric projections', test: () => hasNumbers },
      ],
      CASHFLOW_FORECAST: [
        { field: 'Cashflow statement', terms: ['cashflow', 'cash flow'] },
        { field: 'Cash inflows', terms: ['inflow', 'receipts', 'collections', 'cash generated'] },
        { field: 'Cash outflows', terms: ['outflow', 'payments', 'disbursement', 'cash spent'] },
        { field: 'Projection period', test: () => financialEvidence.projectionPeriod.length > 0 },
        { field: 'Numeric projections', test: () => hasNumbers },
      ],
      ASSET_VALUATION: [
        { field: 'Valuation or appraisal', terms: ['valuation', 'appraisal', 'valuer'] },
        { field: 'Stated value', terms: ['market value', 'asset value', 'valued at', 'fair value', 'appraised value'] },
        { field: 'Monetary figure', test: () => result.extractedFigures.length > 0 },
      ],
      LEGAL_OWNERSHIP: [
        { field: 'Title or registration instrument', terms: ['title deed', 'certificate of title', 'land title', 'grant', 'registration'] },
        { field: 'Owner identification', terms: ['owner', 'ownership', 'proprietor', 'registered to'] },
      ],
    };
    const containsTerm = (term: string) => new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(lowerContent);
    const missingFields = requirement ? (evidenceChecks[requirement.evidenceType] || []).filter((check) => 'terms' in check ? !check.terms.some(containsTerm) : !check.test()).map((check) => check.field) : [];
    // Re-check the stored bytes against the upload hash, and re-inspect the PDF (older uploads were never inspected).
    const otherProjectCount = document.sha256 ? (await this.prisma.projectDocument.findMany({ where: { sha256: document.sha256, projectId: { not: projectId } }, select: { projectId: true }, distinct: ['projectId'] })).length : 0;
    const integrity = withStoredChecks(inspectDocument(document.fileContent), { storedSha256: document.sha256, otherProjectCount });
    await this.prisma.projectDocument.update({ where: { id: documentId }, data: { integrity: integrity as unknown as Prisma.InputJsonValue, ...(document.sha256 ? {} : { sha256: integrity.sha256 }) } });
    const integrityFlags = integrity.flags;
     const finalStatus = requirement && confidenceScore >= 70 && missingFields.length === 0 && integrityFlags.length === 0 ? 'AI_PRECHECKED' : 'REQUIRES_REVIEW';
    const enrichedResult = { ...result, financialEvidence, integrity };
    const analysis = await this.prisma.projectDocumentAnalysis.create({ data: { documentId, projectId, organisationId: document.organisationId, countryNodeId: document.countryNodeId, analysedBy: actor.userId, confidenceScore, result: enrichedResult } });
    await this.prisma.aiRun.update({ where: { id: aiRun.id }, data: { status: 'COMPLETED', output: { analysisId: analysis.id, evidenceType: requirement?.evidenceType || null, extractedInformation: enrichedResult, missingFields, integrityFlags, verificationStatus: finalStatus }, completedAt: new Date() } });
    await this.audit.recordActor(actor, { action: 'ai.response', resourceType: 'AiRun', resourceId: aiRun.id, organisationId: document.organisationId, countryNodeId: document.countryNodeId, metadata: { featureKey: aiRun.featureKey, confidenceScore, verificationStatus: finalStatus, integrityFlags: integrityFlags.map((flag) => flag.code), requiresHumanReview: true } });
    if (requirement) {
       await this.prisma.projectEvidenceRequirement.update({ where: { id: requirement.id }, data: { status: finalStatus, verificationStatus: finalStatus, confidenceScore, verificationResult: { analysisId: analysis.id, extractedInformation: enrichedResult, validationResult: finalStatus === 'AI_PRECHECKED' ? 'AI pre-check completed. Human verification is required.' : 'Human verification required.', missingFields, integrityFlags } } });
    }
    await this.audit.recordActor(actor, { action: 'project.document.analyze', resourceType: 'ProjectDocument', resourceId: documentId, organisationId: document.organisationId, countryNodeId: document.countryNodeId, metadata: { analysisId: analysis.id, confidenceScore } });
    // Evidence of a submitted project goes to the verifiers at once; a draft's evidence waits until it is sent to review.
    if (requirement && document.project.status !== 'DRAFT') await this.notifyEvidenceToVerify(document.project, `doc:${documentId}`, actor.userId).catch(() => undefined);
     return { ...analysis, ...enrichedResult, missingFields, integrityFlags, validationResult: finalStatus === 'AI_PRECHECKED' ? 'AI pre-check completed. Human verification is required.' : 'Human verification required.', verificationStatus: finalStatus, confidence: { level: confidenceScore >= 70 ? 'MEDIUM' : 'LOW', scorePercent: confidenceScore, disclaimer: 'Text extraction is advisory and requires legal, financial, compliance, and Shariah verification.' } };
  }

  analyzeProjectFeasibility(actor: AuthenticatedUser, input: { projectId: string; project: Record<string, unknown>; documents: Array<Record<string, unknown>>; financialAnalysis: Record<string, unknown>; riskAnalysis: Record<string, unknown> }, included = false) {
    // The platform calculates every figure itself; the model only comments on them. A short context and a short
    // answer keep a CPU model inside the request timeout, and if it still fails the analysis stands on the figures.
    return this.run(actor, 'project_feasibility', 'ANALYZE_PROJECT_FEASIBILITY', 'Assess the supplied project facts and extracted evidence. Do not invent financial figures, documents, assumptions, approvals, or returns. Return a cautious recommendation that identifies missing evidence and requires human review.', feasibilityModelContext(input), undefined, undefined, {
      maxTokens: 450,
      fallback: () => feasibilityFallback(input),
      included,
    });
  }


  async runProjectFeasibility(actor: AuthenticatedUser, projectId: string) {
    const project = await this.prisma.project.findUnique({ where: { projectId }, include: { documents: { select: { id: true, fileName: true, extractedText: true, extractionStatus: true, createdAt: true } }, evidenceRequirements: true, milestones: { select: { title: true, completionPct: true, status: true } } } });
    if (!project) throw new NotFoundException('Project not found in the current tenant');
    assertTenantScope(actor, project, 'Project');
    this.assertProjectSponsorScope(actor, project.projectSponsorId);
    assertProjectUnlocked(project, 'Re-running the feasibility analysis');
    const financialAnalysis = this.buildFinancialAnalysis(project, project.documents.map((document) => document.extractedText).join('\n'));
    const evidenceIntelligence = this.buildEvidenceIntelligence(project, project.documents, financialAnalysis, project.evidenceRequirements);
    const projectRiskAssessment = this.buildProjectRiskAssessment(financialAnalysis, evidenceIntelligence, project.milestones);
    const projectFeasibility = this.buildProjectFeasibilityScore(financialAnalysis, evidenceIntelligence, projectRiskAssessment, project.milestones);
    const riskAnalysis = { ...this.buildFeasibilityRiskAnalysis(project, project.documents, project.evidenceRequirements), projectRiskAssessment };
    const shariahAssessment = this.buildShariahStructureAssessment(project.proposedShariahContract, project, project.documents);
    const included = await this.feasibilityRunIncluded(projectId, actor);
    const aiRun = await this.analyzeProjectFeasibility(actor, { projectId, project: { projectId, projectCode: project.projectCode, projectName: project.projectName, description: project.description, sector: project.sector, totalProjectCost: project.totalProjectCost.toString(), sponsorContribution: project.sponsorContribution.toString(), fundingRequired: project.fundingRequired.toString(), proposedShariahContract: project.proposedShariahContract, status: project.status, milestones: project.milestones }, documents: project.documents.map(({ extractedText, ...document }) => ({ ...document, textLength: extractedText.length })), financialAnalysis, riskAnalysis }, included);
    const investmentReadiness = this.buildInvestmentReadiness(evidenceIntelligence, financialAnalysis, projectRiskAssessment, shariahAssessment, projectFeasibility);
    const confidence = { level: evidenceIntelligence.scorePercent >= 70 ? 'MEDIUM' : 'LOW', scorePercent: evidenceIntelligence.scorePercent, disclaimer: 'Confidence reflects evidence quality and completeness, not project viability.', reasons: evidenceIntelligence.confidenceReasons };
    const output = { ...(aiRun.output || {}), evidenceIntelligence, projectFeasibility, confidence, investmentReadiness, shariahAssessment, humanReviewRequired: true, recommendation: { ...((aiRun.output?.recommendation || {}) as Record<string, unknown>), financialAnalysis, riskAnalysis, evidenceIntelligence, projectFeasibility, confidence, investmentReadiness, shariahAssessment, humanReviewRequired: true, requiresHumanReview: true, disclaimer: 'Assessment uses tenant-scoped project fields and extracted document evidence. It is not legal, financial, investment, or Shariah approval.' } } as Prisma.InputJsonValue;
    const history = [{ stage: 'DRAFT', reviewerId: actor.userId, reviewerRole: 'AI System', date: new Date().toISOString(), decision: 'AI_RECOMMENDATION', comment: 'AI analysis generated. Human review required; no funding approval was granted.' }];
    const updated = await this.prisma.aiRun.update({ where: { id: aiRun.id }, data: { output, reviewStage: 'DRAFT', reviewHistory: history } });
    const revision = await this.prisma.$transaction(async (tx) => {
      // The project row lock serialises concurrent analyses, so each reads the true latest revision number.
      await this.lockProject(tx, projectId);
      // The analysis takes minutes: if the project was approved meanwhile, this run must not replace the approved
      // revision (it would cancel the Investment Committee's approval and block pooling). Checked under the lock.
      const now = await tx.project.findUniqueOrThrow({ where: { projectId }, select: { status: true } });
      if (isProjectLocked(now.status)) throw new ConflictException(`The project became ${now.status.replaceAll('_', ' ')} while this analysis ran, so the approved analysis stays. A Country Admin must reopen the project to analyse it again.`);
      const previousRevision = await tx.projectFeasibilityRevision.findFirst({ where: { projectId }, orderBy: { revisionNumber: 'desc' }, select: { id: true, revisionNumber: true } });
      const created = await tx.projectFeasibilityRevision.create({ data: { projectId, organisationId: project.organisationId, countryNodeId: project.countryNodeId, aiRunId: updated.id, revisionNumber: (previousRevision?.revisionNumber || 0) + 1, supersedesRevisionId: previousRevision?.id, createdBy: actor.userId } });
      await tx.projectApproval.updateMany({ where: { projectId, status: { in: ['PENDING', 'APPROVED', 'REJECTED', 'REQUEST_CHANGES'] } }, data: { status: 'SUPERSEDED', supersededAt: new Date() } });
      return created;
    });
    await this.audit.recordActor(actor, { action: 'project.feasibility.analyze', resourceType: 'Project', resourceId: projectId, organisationId: project.organisationId, countryNodeId: project.countryNodeId, metadata: { aiRunId: updated.id, documentCount: project.documents.length, reviewStage: 'DRAFT' } });
    await this.audit.recordActor(actor, { action: 'project.feasibility.analysis_refreshed', resourceType: 'AiRun', resourceId: updated.id, organisationId: project.organisationId, countryNodeId: project.countryNodeId, metadata: { projectId, source: 'LATEST_PROJECT_DOCUMENTS', evidenceRequirementCount: project.evidenceRequirements.length, evidenceReadinessScore: evidenceIntelligence.scorePercent } });
    return { ...updated, revisionId: revision.id, revisionNumber: revision.revisionNumber, project: { projectId, projectCode: project.projectCode, projectName: project.projectName, sector: project.sector, fundingRequired: project.fundingRequired, status: project.status }, financialAnalysis, riskAnalysis, evidenceIntelligence, projectFeasibility, confidence, investmentReadiness, shariahAssessment, humanReviewRequired: true, reviewStage: 'DRAFT', roleResponsibility: this.reviewResponsibility('DRAFT') };
  }

  async latestProjectFeasibility(actor: AuthenticatedUser, projectId: string) { const project = await this.prisma.project.findUnique({ where: { projectId }, include: { documents: { select: { fileName: true, extractedText: true, extractionStatus: true } }, evidenceRequirements: true } }); if (!project) throw new NotFoundException('Project not found in the current tenant'); assertProjectAccess(actor, project); const run = await this.currentFeasibilityRun(project); if (!run) return null; const storedOutput = run.output as { recommendation?: { financialAnalysis?: Record<string, unknown>; riskAnalysis?: Record<string, unknown>; evidenceIntelligence?: Record<string, unknown>; confidence?: Record<string, unknown>; investmentReadiness?: Record<string, unknown>; shariahAssessment?: Record<string, unknown> }; evidenceIntelligence?: Record<string, unknown>; confidence?: Record<string, unknown>; investmentReadiness?: Record<string, unknown>; shariahAssessment?: Record<string, unknown>; humanReviewRequired?: boolean } | null; const recommendation = storedOutput?.recommendation; const financialAnalysis = recommendation?.financialAnalysis || {}; const evidenceIntelligence = recommendation?.evidenceIntelligence || storedOutput?.evidenceIntelligence || this.buildEvidenceIntelligence(project, project.documents, financialAnalysis, project.evidenceRequirements); const confidence = recommendation?.confidence || storedOutput?.confidence || { level: Number(evidenceIntelligence.scorePercent || 0) >= 70 ? 'MEDIUM' : 'LOW', scorePercent: evidenceIntelligence.scorePercent || 0, disclaimer: 'Confidence reflects evidence quality and completeness, not project viability.', reasons: evidenceIntelligence.confidenceReasons || [] }; const riskAnalysis = recommendation?.riskAnalysis || {}; const investmentReadiness = recommendation?.investmentReadiness || storedOutput?.investmentReadiness || this.buildInvestmentReadiness(evidenceIntelligence, financialAnalysis, (riskAnalysis as { projectRiskAssessment?: unknown }).projectRiskAssessment || []); const shariahAssessment = recommendation?.shariahAssessment || storedOutput?.shariahAssessment || this.buildShariahStructureAssessment(project.proposedShariahContract, project, project.documents); const { revision, ...runFields } = run; return { ...runFields, analysisRunning: await this.runningProjectAnalysis(project.projectId, project.countryNodeId), nextRunFree: await this.feasibilityRunIncluded(project.projectId, actor), revisionId: revision?.id, revisionNumber: revision?.revisionNumber, project: { projectId: project.projectId, projectCode: project.projectCode, projectName: project.projectName, sector: project.sector, fundingRequired: project.fundingRequired, status: project.status }, financialAnalysis, riskAnalysis, evidenceIntelligence, confidence, investmentReadiness, shariahAssessment, humanReviewRequired: storedOutput?.humanReviewRequired !== false, reviewStage: run.reviewStage, roleResponsibility: this.reviewResponsibility(run.reviewStage) }; }

  /**
   * The Investment Committee approves a feasibility analysis, so every project needs one: the first of each project
   * version (none yet, or none since the project was last reopened) is free. A run that fell back without the AI's
   * comments does not use it up. Later runs cost credits.
   */
  private async feasibilityRunIncluded(projectId: string, actor: AuthenticatedUser) {
    // PDP Professional adds free re-runs per project version; PDP Apex makes every run free (null).
    const reruns = (await this.membership.planFor(actor)).freeFeasibilityReruns;
    if (reruns === null) return true;
    const reopened = await this.prisma.projectLifecycleEvent.findFirst({ where: { projectId, note: { startsWith: 'Reopened:' } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
    const revisions = await this.prisma.projectFeasibilityRevision.findMany({ where: { projectId, ...(reopened && { createdAt: { gt: reopened.createdAt } }) }, select: { aiRun: { select: { output: true } } } });
    return revisions.filter((revision) => (revision.aiRun?.output as { aiNarrative?: string } | null)?.aiNarrative !== 'UNAVAILABLE').length < 1 + reruns;
  }

  /**
   * The analysis everyone reviews: the run behind the project's latest revision. A run that failed (e.g. the AI
   * provider timed out) or never got a revision is skipped, so it cannot hide the reviewed revision behind an
   * empty DRAFT that refuses every review with "revision is missing".
   */
  private async currentFeasibilityRun(project: { projectId: string; organisationId: string; countryNodeId: string }) {
    const revision = await this.prisma.projectFeasibilityRevision.findFirst({ where: { projectId: project.projectId, organisationId: project.organisationId, countryNodeId: project.countryNodeId }, orderBy: { revisionNumber: 'desc' }, include: { aiRun: true } });
    if (revision) {
      const { aiRun, ...revisionFields } = revision;
      return { ...aiRun, revision: revisionFields };
    }
    // Analyses from before revisions were recorded: the latest that completed.
    const runs = await this.prisma.aiRun.findMany({ where: { featureKey: 'project_feasibility', organisationId: project.organisationId, countryNodeId: project.countryNodeId, status: 'COMPLETED' }, orderBy: { createdAt: 'desc' }, take: 25 });
    const legacy = runs.find((item) => (item.input as { projectId?: string }).projectId === project.projectId);
    return legacy ? { ...legacy, revision: null } : null;
  }

  async reviewProjectFeasibility(actor: AuthenticatedUser, projectId: string, runId: string, input: { reviewStage: string; decision: string; comment: string; supportingEvidence?: string[] }) {
    const project = await this.prisma.project.findUnique({ where: { projectId } });
    if (!project) throw new NotFoundException('Project not found in the current tenant');
    // Reviewers of the project's country decide on it; the stage's role list decides who acts at each stage.
    assertProjectAccess(actor, project);
    const run = await this.prisma.aiRun.findFirst({ where: { id: runId, featureKey: 'project_feasibility', organisationId: project.organisationId, countryNodeId: project.countryNodeId } });
    if (!run || (run.input as { projectId?: string }).projectId !== projectId) throw new NotFoundException('Project feasibility run not found');
    if (!input.comment?.trim()) throw new BadRequestException('A review comment is required.');
    // A decision is for the newest analysis: while one is still being made (e.g. after an evidence upload), wait for it.
    const running = await this.runningProjectAnalysis(projectId, project.countryNodeId);
    if (running) throw new ConflictException(`An AI analysis of this project is still running (started ${formatLocalDateTime(new Date(running.startedAt), project.countryNodeId)}). Wait for it to finish, reload, and decide on the newest analysis.`);

    const nextStage: Record<string, string> = { DRAFT: 'FINANCE_REVIEW', FINANCE_REVIEW: 'RISK_REVIEW', RISK_REVIEW: 'COMPLIANCE_REVIEW', COMPLIANCE_REVIEW: 'SHARIAH_REVIEW', SHARIAH_REVIEW: 'INVESTMENT_COMMITTEE_REVIEW' };
    // The sponsor's own organisation never decides a review stage of its own project (segregation of duties).
    if (!FEASIBILITY_REVIEWER_ROLES[run.reviewStage as FeasibilityReviewStage]?.includes(actor.role)) throw new ForbiddenException('Your role cannot perform this feasibility review stage.');
    // DRAFT is the sponsor sending the analysis to review; every later stage is decided from outside the project's organisation.
    if (run.reviewStage !== 'DRAFT' && actor.organisationId === project.organisationId) {
      throw new ForbiddenException('You belong to the organisation running this project, so a reviewer from another organisation must decide this stage.');
    }
    // Reviewers only see submitted projects, so the analysis goes to Finance once the project itself is submitted.
    if (run.reviewStage === 'DRAFT' && project.status === 'DRAFT') throw new ConflictException('Submit the project for review first (project roadmap: Project submitted for review); Finance cannot see a draft project.');
    // The Investment Committee's decision is the last one: it approves, rejects or returns the project.
    const isFinalCommitteeReview = run.reviewStage === DECIDING_REVIEW_STAGE;
    const accepted = ['ACCEPTED', 'ACCEPTED_WITH_CONDITIONS'].includes(input.decision);
    const targetStage = isFinalCommitteeReview || !accepted ? run.reviewStage : nextStage[run.reviewStage];
    if (!targetStage || (accepted && !isFinalCommitteeReview && ![run.reviewStage, targetStage].includes(input.reviewStage)) || (!accepted && input.reviewStage !== run.reviewStage) || (isFinalCommitteeReview && input.reviewStage !== run.reviewStage)) throw new BadRequestException(`Invalid feasibility review transition from ${run.reviewStage} to ${input.reviewStage}`);
    const reviewStatus = input.decision === 'REJECTED' ? 'REJECTED' : input.decision === 'REQUEST_CHANGES' ? 'REQUEST_CHANGES' : 'APPROVED';
    const reviewEntry = { stage: run.reviewStage, reviewerId: actor.userId, reviewer: actor.userId, reviewerName: actor.name, reviewerRole: actor.role, date: new Date().toISOString(), status: reviewStatus, decision: input.decision, comment: input.comment.trim(), supportingEvidence: input.supportingEvidence || [] };
    const updated = await this.prisma.$transaction(async (tx) => {
      // Checks run under the project lock, so a concurrent re-analysis or review cannot slip in between.
      await this.lockProject(tx, projectId);
      const revision = await tx.projectFeasibilityRevision.findUnique({ where: { aiRunId: run.id } });
      if (!revision) throw new ConflictException('Feasibility analysis revision is missing; review cannot be recorded.');
      const currentRevision = await tx.projectFeasibilityRevision.findFirst({ where: { projectId, organisationId: project.organisationId, countryNodeId: project.countryNodeId }, orderBy: { revisionNumber: 'desc' }, select: { id: true } });
      if (currentRevision?.id !== revision.id) throw new ConflictException('This analysis revision is superseded; review the latest revision instead.');
      if (isFinalCommitteeReview && await tx.projectApproval.findFirst({ where: { revisionId: revision.id, stage: DECIDING_REVIEW_STAGE, status: { not: 'SUPERSEDED' } }, select: { id: true } })) {
        throw new ConflictException('The Investment Committee decision is already recorded for this revision. Run a new feasibility analysis to decide again.');
      }
      // Re-read under the lock: the stage must still be the one this review was validated against,
      // and the history must include any decision recorded meanwhile.
      const fresh = await tx.aiRun.findUniqueOrThrow({ where: { id: run.id }, select: { reviewStage: true, reviewHistory: true } });
      if (fresh.reviewStage !== run.reviewStage) throw new ConflictException('This review stage was just decided by someone else. Reload and try again.');
      const history = Array.isArray(fresh.reviewHistory) ? fresh.reviewHistory : [];
      // One person decides at most one stage of an analysis, so a stand-in (e.g. the Country Admin) cannot pass several alone.
      const decidedElsewhere = otherStageDecidedBy(history, actor.userId, run.reviewStage);
      if (decidedElsewhere) throw new ForbiddenException(`You already decided the ${decidedElsewhere.replace(/_/g, ' ').toLowerCase()} stage of this analysis; another person must decide this one.`);
      const updatedRun = await tx.aiRun.update({ where: { id: run.id }, data: { reviewStage: targetStage, reviewHistory: [...history, reviewEntry] } });
      // One active decision per stage: a new decision replaces an earlier one (e.g. after REQUEST_CHANGES).
      await tx.projectApproval.updateMany({ where: { revisionId: revision.id, stage: run.reviewStage, status: { not: 'SUPERSEDED' } }, data: { status: 'SUPERSEDED', supersededAt: new Date() } });
      await tx.projectApproval.create({ data: { projectId, revisionId: revision.id, organisationId: project.organisationId, countryNodeId: project.countryNodeId, stage: run.reviewStage, status: reviewStatus, decision: input.decision, reviewerId: actor.userId, reviewerRole: actor.role, comment: input.comment.trim(), supportingEvidence: input.supportingEvidence || [] } });
      if (isFinalCommitteeReview) {
        await tx.project.update({ where: { projectId }, data: { status: input.decision === 'REJECTED' ? 'REJECTED' : input.decision === 'REQUEST_CHANGES' ? 'DUE_DILIGENCE' : 'APPROVED' } });
      }
      return updatedRun;
    });
    await this.audit.recordActor(actor, { action: 'project.feasibility.review_decision', resourceType: 'AiRun', resourceId: run.id, organisationId: project.organisationId, countryNodeId: project.countryNodeId, metadata: { projectId, reviewStage: run.reviewStage, targetStage, reviewerId: actor.userId, reviewerRole: actor.role, status: reviewStatus, decision: input.decision, comment: input.comment, supportingEvidence: input.supportingEvidence || [], aiRecommendationIsNotApproval: true } });
    await this.notifyFeasibilityDecision(project, run.id, run.reviewStage, targetStage, input.decision, actor);
    return { ...updated, humanReviewRequired: true, finalHumanDecisionRecorded: isFinalCommitteeReview, reviewStatus, aiRecommendationIsNotApproval: true, roleResponsibility: this.reviewResponsibility(targetStage) };
  }

  /**
   * An AI analysis of the project still being made: the feasibility analysis, or the check of an uploaded evidence
   * file (which is followed by a new analysis). Runs older than the stuck-run limit are ignored, so a crashed run
   * cannot block the reviews; the sweeper marks those failed.
   */
  private async runningProjectAnalysis(projectId: string, countryNodeId: string): Promise<{ startedAt: string; kind: 'FEASIBILITY' | 'EVIDENCE' } | null> {
    const since = new Date(Date.now() - (Number(process.env.AI_RUN_STUCK_MINUTES) || 15) * 60_000);
    const run = await this.prisma.aiRun.findFirst({ where: { featureKey: { in: ['project_feasibility', 'project_evidence_verification'] }, status: 'RUNNING', countryNodeId, createdAt: { gte: since }, input: { path: ['projectId'], equals: projectId } }, orderBy: { createdAt: 'desc' }, select: { featureKey: true, createdAt: true } });
    return run ? { startedAt: run.createdAt.toISOString(), kind: run.featureKey === 'project_feasibility' ? 'FEASIBILITY' : 'EVIDENCE' } : null;
  }

  /**
   * After a stage is decided: the next stage's reviewers are told it waits for them (and, when the sponsor sends the
   * analysis to review, the evidence verifiers about files still to verify); a rejection, a request for changes or the
   * committee's decision goes back to the sponsor. Never throws: the decision is already recorded.
   */
  private async notifyFeasibilityDecision(project: { projectId: string; projectName: string; projectSponsorId: string; organisationId: string; countryNodeId: string }, runId: string, fromStage: string, toStage: string, decision: string, actor: AuthenticatedUser) {
    if (!this.notifications) return;
    try {
      const scope = { countryNodeId: project.countryNodeId };
      if (toStage !== fromStage) {
        await this.notifications.notifyRoles(toPrismaRoles(FEASIBILITY_REVIEWER_ROLES[toStage as FeasibilityReviewStage] || []), scope, {
          type: 'PROJECT_REVIEW', title: 'Project review to decide',
          message: `${project.projectName} is waiting for the ${FEASIBILITY_STAGE_LABELS[toStage] || toStage} decision. Open AI Wealth Engine › Project Feasibility › Human Review Workflow.`,
          resourceType: 'ProjectFeasibility', resourceId: project.projectId, dedupeKey: `feasibility-stage:${runId}:${toStage}`,
        }, actor.userId);
        if (fromStage === 'DRAFT') await this.notifyEvidenceToVerify(project, `run:${runId}`, actor.userId);
        return;
      }
      const outcome: Record<string, string> = { ACCEPTED: 'approved', ACCEPTED_WITH_CONDITIONS: 'approved with conditions', REJECTED: 'rejected', REQUEST_CHANGES: 'changes requested' };
      await this.notifications.notifyUsers([project.projectSponsorId], {
        type: 'PROJECT_REVIEW', title: 'Project review decision',
        message: `${project.projectName}: ${FEASIBILITY_STAGE_LABELS[fromStage] || fromStage} decision recorded (${outcome[decision] || decision}). Open AI Wealth Engine › Project Feasibility to read the comment.`,
        resourceType: 'Project', resourceId: project.projectId, dedupeKey: `feasibility-decision:${runId}:${fromStage}:${Date.now()}`,
      });
    } catch (error) {
      this.logger.warn(`Could not notify the feasibility review of ${project.projectId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Tells the evidence verifiers of the country how many of the project's uploaded files still wait for a human check. */
  private async notifyEvidenceToVerify(project: { projectId: string; projectName: string; countryNodeId: string }, key: string, exceptUserId?: string) {
    if (!this.notifications) return;
    const count = await this.prisma.projectEvidenceRequirement.count({ where: { projectId: project.projectId, uploadedDocumentId: { not: null }, status: { in: EVIDENCE_AWAITING_VERIFICATION } } });
    if (!count) return;
    await this.notifications.notifyRoles(toPrismaRoles(EVIDENCE_NOTIFY_ROLES), { countryNodeId: project.countryNodeId }, {
      type: 'PROJECT_REVIEW', title: 'Project evidence to verify',
      message: `${project.projectName}: ${count} evidence file(s) to verify. Open AI Wealth Engine › Project Feasibility › Evidence › Human Evidence Verification.`,
      resourceType: 'ProjectEvidence', resourceId: project.projectId, dedupeKey: `evidence-to-verify:${project.projectId}:${key}`,
    }, exceptUserId);
  }

  /**
   * What waits for this reviewer on the dashboard: projects of their country (not their own organisation's) whose
   * current feasibility stage their role decides and that nobody decided yet, and uploaded evidence not yet verified.
   */
  async feasibilityReviewQueue(actor: AuthenticatedUser) {
    const stages: string[] = FEASIBILITY_REVIEW_STAGES.filter((stage) => stage !== 'DRAFT' && FEASIBILITY_REVIEWER_ROLES[stage].includes(actor.role));
    const verifies = actor.role !== 'Super Admin' && EVIDENCE_VERIFIER_ROLES.includes(actor.role);
    if (!stages.length && !verifies) return { reviews: [], evidence: [] };
    const projects = await this.prisma.project.findMany({ where: { countryNodeId: actor.countryNodeId, organisationId: { not: actor.organisationId }, status: { notIn: ['DRAFT', ...LOCKED_PROJECT_STATUSES] } }, select: { projectId: true, projectCode: true, projectName: true, status: true }, orderBy: { updatedAt: 'desc' }, take: 200 });
    if (!projects.length) return { reviews: [], evidence: [] };
    const ids = projects.map((project) => project.projectId);
    const byId = new Map(projects.map((project) => [project.projectId, project]));
    const reviews: Array<{ projectId: string; projectCode: string; projectName: string; projectStatus: string; runId: string; stage: string; stageLabel: string; since: string }> = [];
    if (stages.length) {
      const revisions = await this.prisma.projectFeasibilityRevision.findMany({ where: { projectId: { in: ids } }, orderBy: { revisionNumber: 'desc' }, select: { projectId: true, aiRun: { select: { id: true, reviewStage: true, reviewHistory: true, createdAt: true } } } });
      const seen = new Set<string>();
      for (const revision of revisions) {
        if (seen.has(revision.projectId)) continue;
        seen.add(revision.projectId);
        const run = revision.aiRun;
        if (!run?.reviewStage || !stages.includes(run.reviewStage)) continue;
        const history = Array.isArray(run.reviewHistory) ? run.reviewHistory as Array<{ stage?: string; date?: string }> : [];
        // Already decided at this stage (changes requested or rejected): it waits for the sponsor, not a reviewer.
        if (history.some((entry) => entry?.stage === run.reviewStage)) continue;
        if (otherStageDecidedBy(history, actor.userId, run.reviewStage)) continue;
        const project = byId.get(revision.projectId)!;
        reviews.push({ projectId: project.projectId, projectCode: project.projectCode, projectName: project.projectName, projectStatus: project.status, runId: run.id, stage: run.reviewStage, stageLabel: FEASIBILITY_STAGE_LABELS[run.reviewStage] || run.reviewStage, since: history.at(-1)?.date ?? run.createdAt.toISOString() });
      }
    }
    const evidence: Array<{ projectId: string; projectCode: string; projectName: string; items: Array<{ evidenceType: string; status: string; documentId: string | null; fileName: string | null }> }> = [];
    if (verifies) {
      const requirements = await this.prisma.projectEvidenceRequirement.findMany({ where: { projectId: { in: ids }, uploadedDocumentId: { not: null }, status: { in: EVIDENCE_AWAITING_VERIFICATION } }, orderBy: { updatedAt: 'desc' }, select: { projectId: true, evidenceType: true, status: true, uploadedDocument: { select: { id: true, fileName: true } } } });
      const grouped = new Map<string, (typeof evidence)[number]>();
      for (const requirement of requirements) {
        const project = byId.get(requirement.projectId)!;
        const group = grouped.get(project.projectId) ?? { projectId: project.projectId, projectCode: project.projectCode, projectName: project.projectName, items: [] };
        group.items.push({ evidenceType: requirement.evidenceType, status: requirement.status, documentId: requirement.uploadedDocument?.id ?? null, fileName: requirement.uploadedDocument?.fileName ?? null });
        grouped.set(project.projectId, group);
      }
      evidence.push(...grouped.values());
    }
    return { reviews, evidence };
  }

  private async lockProject(tx: Prisma.TransactionClient, projectId: string) {
    await tx.$queryRaw(Prisma.sql`SELECT "projectId" FROM "Project" WHERE "projectId" = ${projectId} FOR UPDATE`);
  }

  private reviewResponsibility(stage: string) {
    const responsibilities: Record<string, string[]> = {
      FINANCE_REVIEW: ['NPV', 'IRR', 'DSCR', 'Cashflow'],
      RISK_REVIEW: ['Risk flags', 'Stress scenarios'],
      COMPLIANCE_REVIEW: ['Documents', 'Regulatory requirements'],
      SHARIAH_REVIEW: ['Contract structure', 'Shariah concerns'],
      INVESTMENT_COMMITTEE_REVIEW: ['Final human investment decision'],
    };
    return responsibilities[stage] || ['Project submission and readiness for formal review'];
  }

  private buildFinancialAnalysis(project: { totalProjectCost: Prisma.Decimal; sponsorContribution: Prisma.Decimal; fundingRequired: Prisma.Decimal }, text: string) {
    const facts = this.extractFinancialFacts(text);
    const initialInvestment = facts.capex ?? Number(project.fundingRequired);
    const cashFlows = facts.cashFlows;
    const npv = cashFlows.length && facts.discountRate !== null ? cashFlows.reduce((sum, cashFlow, index) => sum + cashFlow / Math.pow(1 + facts.discountRate!, index + 1), -initialInvestment) : null;
    const irr = cashFlows.length >= 2 ? this.calculateIrr([-initialInvestment, ...cashFlows]) : null;
    const dscr = facts.debtService && facts.operatingCashflow ? facts.operatingCashflow / facts.debtService : null;
    const roi = cashFlows.length && initialInvestment > 0 ? ((cashFlows.reduce((sum, cashFlow) => sum + cashFlow, 0) - initialInvestment) / initialInvestment) * 100 : null;
    const paybackPeriod = this.calculatePaybackPeriod(cashFlows, initialInvestment);
    const profitMargin = facts.revenue !== null && facts.opex !== null && facts.revenue > 0 ? ((facts.revenue - facts.opex) / facts.revenue) * 100 : null;
    const financialFeasibility = npv !== null && irr !== null && npv > 0 && irr >= 0 && (dscr === null || dscr >= 1) ? 'FEASIBLE_FOR_HUMAN_REVIEW' : npv === null || irr === null ? 'REQUIRES_ADDITIONAL_INFORMATION' : 'NOT_FINANCIALLY_FEASIBLE';
    return {
      projectInputs: { totalProjectCost: project.totalProjectCost.toString(), sponsorContribution: project.sponsorContribution.toString(), fundingRequired: project.fundingRequired.toString() },
      assumptions: { capex: facts.capex, opex: facts.opex, revenue: facts.revenue, discountRate: facts.discountRate, debtService: facts.debtService, source: facts.source },
      cashflow: { annualOperatingCashflow: facts.operatingCashflow, debtService: facts.debtService, extractedCashFlows: cashFlows, source: facts.source },
      npv, irr, dscr, roi, paybackPeriod, profitMargin, discountRate: facts.discountRate, fundingReadiness: financialFeasibility, financialFeasibility,
      scenarios: this.buildScenarioAnalysis(cashFlows, initialInvestment, facts),
      source: 'PROJECT_FIELDS_AND_EXTRACTED_DOCUMENT_TEXT',
    };
  }

  private buildShariahStructureAssessment(contractType: string, project: { description: string; sponsorContribution: Prisma.Decimal; projectSponsorId: string }, documents: Array<{ fileName: string; extractedText: string; extractionStatus: string }>) {
    const structure = ['Ijarah', 'Musharakah', 'Mudarabah', 'Wakalah', 'Sukuk'].find((item) => item.toLowerCase() === contractType.trim().toLowerCase()) || contractType || 'Unspecified';
    const text = documents.map((document) => document.extractedText).join('\n').toLowerCase();
    const has = (terms: string[]) => terms.some((term) => text.includes(term));
    const checksByStructure: Record<string, Array<{ label: string; complete: boolean; required: string }>> = {
      Musharakah: [
        { label: 'Partner relationship identified', complete: Boolean(project.projectSponsorId), required: 'Identify all Musharakah partners and their legal capacity.' },
        { label: 'Capital contribution concept identified', complete: Number(project.sponsorContribution) > 0, required: 'Document each partner contribution and funding source.' },
        { label: 'Profit sharing ratio', complete: has(['profit sharing ratio', 'profit-sharing ratio', 'profit split']), required: 'Provide the agreed profit-sharing ratio and calculation basis.' },
        { label: 'Loss allocation basis', complete: has(['loss sharing', 'loss allocation']), required: 'Confirm loss allocation follows contributed capital and applicable Shariah rules.' },
      ],
      Mudarabah: [
        { label: 'Capital provider identified', complete: has(['rab al mal', 'capital provider', 'investor']), required: 'Identify the Rabb al-Mal and document capital authority.' },
        { label: 'Mudarib identified', complete: has(['mudarib', 'manager', 'operator']), required: 'Identify the Mudarib and management mandate.' },
        { label: 'Profit sharing ratio', complete: has(['profit sharing ratio', 'profit-sharing ratio', 'profit split']), required: 'Provide a pre-agreed percentage profit-sharing ratio.' },
        { label: 'Loss treatment', complete: has(['loss treatment', 'capital loss']), required: 'Document capital loss treatment and negligence boundaries.' },
      ],
      Ijarah: [
        { label: 'Underlying asset identified', complete: has(['asset', 'equipment', 'property', 'land']), required: 'Identify the leased asset and evidence ownership or usufruct rights.' },
        { label: 'Ownership evidence', complete: has(['title deed', 'ownership document', 'certificate of title']), required: 'Provide title and ownership evidence before lease execution.' },
        { label: 'Lease term and rental basis', complete: has(['lease term', 'rental amount', 'rent schedule']), required: 'Provide lease tenor, rental schedule, maintenance, and risk terms.' },
      ],
      Wakalah: [
        { label: 'Mandate and investment scope', complete: has(['wakalah', 'mandate', 'investment parameters']), required: 'Define the agency mandate, investment universe, and restrictions.' },
        { label: 'Principal and agent identified', complete: has(['principal', 'agent', 'wakil']), required: 'Identify principal and Wakil legal entities.' },
        { label: 'Fee and incentive disclosed', complete: has(['agency fee', 'wakalah fee', 'incentive']), required: 'Document agency fee, incentive, and expense treatment.' },
      ],
      Sukuk: [
        { label: 'Underlying asset or activity identified', complete: has(['sukuk', 'underlying asset', 'project asset']), required: 'Identify the eligible underlying asset or activity.' },
        { label: 'Ownership and investor rights', complete: has(['beneficial ownership', 'certificate holder', 'investor rights']), required: 'Document ownership, beneficial rights, and recourse limitations.' },
        { label: 'Cashflow and redemption terms', complete: has(['redemption', 'distribution', 'periodic payment']), required: 'Provide distribution, maturity, redemption, and default terms.' },
      ],
    };
    const checks = checksByStructure[structure] || [{ label: 'Proposed Structure Detected', complete: false, required: 'Confirm the proposed structure and provide the approved term sheet.' }];
    const missing = checks.filter((check) => !check.complete).map((check) => check.required);
    const assessment = checks.filter((check) => check.complete).map((check) => check.label);
    const status = missing.length ? 'REQUIRES_INFORMATION' : 'READY_FOR_SHARIAH_REVIEW';
    return { structure, reviewTitle: `${structure} Review`, suitability: missing.length ? 'REQUIRES_SHARIAH_REVIEW' : 'READY_FOR_SHARIAH_REVIEW', checks: checks.map((check) => ({ label: check.label, status: check.complete ? 'COMPLETE' : 'MISSING' })), assessment, requiredInformation: missing, missingInformation: missing, potentialConcerns: missing.length ? ['The proposed structure is detected but cannot be treated as Shariah-approved until the missing information is independently reviewed.', ...missing] : ['Confirm asset ownership, risk allocation, profit treatment, and prohibited elements during formal Shariah review.'], status, statusFlow: ['DETECTED', 'REQUIRES_INFORMATION', 'READY_FOR_SHARIAH_REVIEW', 'REVIEWED_BY_SHARIAH_REVIEWER'], humanReviewStatus: 'NOT_REVIEWED', humanReviewRequired: true, disclaimer: 'AI assessment is not a Shariah ruling or approval. Final determination requires qualified Shariah review.' };
  }

  private buildFeasibilityRiskAnalysis(project: { description: string; status: string }, documents: Array<{ fileName: string; extractedText: string; extractionStatus: string }>, evidenceRequirements: Array<{ evidenceType: string; uploadedDocumentId?: string | null }> = []) { const text = documents.map((document) => document.extractedText).join('\n').toLowerCase(); const missingEvidence = missingFeasibilityEvidence(text, evidenceRequirements); const riskFlags = [...(missingEvidence.length ? [{ title: 'Missing evidence', severity: 'HIGH', description: `Missing: ${missingEvidence.join(', ')}` }] : []), ...(documents.some((document) => document.extractionStatus === 'FAILED') ? [{ title: 'Document extraction failure', severity: 'HIGH', description: 'One or more uploaded documents could not be reliably extracted.' }] : [])]; return { riskFlags, missingEvidence, keyAssumptions: [{ name: 'Project description', value: project.description }, { name: 'Project lifecycle status', value: project.status }, { name: 'Uploaded document count', value: documents.length }], sourceDocuments: documents.map((document) => document.fileName) }; }

  private buildProjectFeasibilityScore(financialAnalysis: Record<string, any>, evidenceIntelligence: Record<string, any>, projectRiskAssessment: { overallLevel: string }, milestones: Array<{ title: string; completionPct: number; status: string }>) {
    const hasCoverage = (key: string, status = 'COMPLETED') => evidenceIntelligence.coverage?.some((item: { key: string; status: string }) => item.key === key && item.status === status);
    const financialAvailable = financialAnalysis.npv !== null && financialAnalysis.irr !== null && hasCoverage('financial_model') && hasCoverage('cashflow_projection');
    const operationalAvailable = milestones.length > 0 && hasCoverage('project_information') && hasCoverage('sector_classification');
    if (!financialAvailable || !operationalAvailable) return { available: false, score: null, status: 'REQUIRES_ADDITIONAL_INFORMATION', components: { financialFeasibility: null, marketAssumptions: null, executionReadiness: null, riskExposure: null }, reason: 'Project Feasibility Score is withheld until sufficient financial and operational evidence is submitted.' };
    const marketScore = hasCoverage('market_study') ? 25 : 0;
    const score = Math.round(35 + marketScore + (operationalAvailable ? 20 : 0) + (projectRiskAssessment.overallLevel === 'LOW' ? 25 : projectRiskAssessment.overallLevel === 'MEDIUM' ? 15 : 0));
    return { available: true, score, status: score >= 70 ? 'SUFFICIENT_FEASIBILITY_EVIDENCE' : 'REQUIRES_ADDITIONAL_INFORMATION', components: { financialFeasibility: 35, marketAssumptions: marketScore, executionReadiness: 20, riskExposure: projectRiskAssessment.overallLevel === 'LOW' ? 25 : projectRiskAssessment.overallLevel === 'MEDIUM' ? 15 : 0 }, reason: 'Score reflects financial feasibility, market assumptions, execution readiness, and risk exposure. It is not an investment approval.' };
  }

  private buildEvidenceIntelligence(project: { description: string; sector: string; fundingRequired: Prisma.Decimal; totalProjectCost: Prisma.Decimal; sponsorContribution: Prisma.Decimal; proposedShariahContract: string }, documents: Array<{ fileName: string; extractedText: string; extractionStatus: string }>, financialAnalysis: Record<string, unknown>, requirements: Array<{ evidenceType: string; status: string; uploadedDocumentId: string | null }> = []) {
    const text = documents.map((document) => `${document.fileName}\n${document.extractedText}`).join('\n').toLowerCase();
    const hasAny = (terms: string[]) => terms.some((term) => text.includes(term));
    // Per evidence type: once dedicated evidence has been uploaded, only its
    // verification result counts; otherwise fall back to scanning all documents.
    const evidenceAvailable = (type: string, fallback: () => boolean) => {
      const uploaded = requirements.find((item) => item.evidenceType === type && item.uploadedDocumentId);
      return uploaded ? uploaded.status === 'VERIFIED' : fallback();
    };
    const hasFinancialModel = evidenceAvailable('FINANCIAL_MODEL', () => hasAny(['financial model', 'income statement', 'profit and loss', 'financial projection', 'audited financial']));
    const hasCashflowProjection = evidenceAvailable('CASHFLOW_FORECAST', () => Array.isArray((financialAnalysis.cashflow as { extractedCashFlows?: unknown[] } | undefined)?.extractedCashFlows) && ((financialAnalysis.cashflow as { extractedCashFlows?: unknown[] }).extractedCashFlows?.length || 0) >= 2);
    const hasAssetValuation = evidenceAvailable('ASSET_VALUATION', () => hasAny(['valuation report', 'asset valuation', 'asset appraisal', 'land appraisal', 'property valuation']));
    const hasLegalOwnership = evidenceAvailable('LEGAL_OWNERSHIP', () => hasAny(['legal ownership', 'land title', 'title deed', 'ownership document', 'certificate of title']));
    const hasBusinessPlan = hasAny(['business plan', 'feasibility study']) || Boolean(project.description.trim());
    const hasMarketStudy = hasAny(['market study', 'market analysis', 'market demand', 'offtake', 'customer research']);
    // Stored as the akad's name, sometimes with a description: "Musharakah (Partnership)".
    const hasShariahStructure = Boolean(project.proposedShariahContract && ['ijarah', 'musharakah', 'mudarabah', 'wakalah', 'sukuk', 'murabahah', 'istisna'].some((akad) => project.proposedShariahContract.toLowerCase().includes(akad)));
    const coverage = [
      { key: 'project_information', label: 'Project Information', status: project.description.trim() ? 'COMPLETED' : 'PENDING', importance: 'High', requiredAction: project.description.trim() ? 'Review project information.' : 'Add complete project information.' },
      { key: 'sector_classification', label: 'Sector Classification', status: project.sector.trim() ? 'COMPLETED' : 'PENDING', importance: 'Medium', requiredAction: project.sector.trim() ? 'Review sector classification.' : 'Specify the operating sector.' },
      { key: 'funding_requirement', label: 'Funding Requirement', status: Number(project.fundingRequired) > 0 ? 'COMPLETED' : 'PENDING', importance: 'Critical', requiredAction: Number(project.fundingRequired) > 0 ? 'No action required.' : 'Provide the requested funding amount.' },
      { key: 'proposed_shariah_structure', label: 'Proposed Shariah Structure', status: hasShariahStructure ? 'COMPLETED' : 'PENDING', importance: 'Critical', requiredAction: hasShariahStructure ? 'Submit the structure for Shariah review.' : 'Confirm the proposed Ijarah, Musharakah, Mudarabah, Wakalah, or Sukuk structure.' },
      { key: 'financial_model', label: 'Financial Model', status: hasFinancialModel ? 'COMPLETED' : 'PENDING', importance: 'Critical', requiredAction: hasFinancialModel ? 'No action required.' : 'Upload a complete historical and projected financial model.' },
      { key: 'cashflow_projection', label: 'Cashflow Projection', status: hasCashflowProjection ? 'COMPLETED' : 'PENDING', importance: 'Critical', requiredAction: hasCashflowProjection ? 'Review cashflow assumptions.' : 'Upload a 5-year cashflow projection with assumptions.' },
      { key: 'asset_valuation', label: 'Asset Valuation', status: hasAssetValuation ? 'COMPLETED' : 'PENDING', importance: 'High', requiredAction: hasAssetValuation ? 'No action required.' : 'Submit an independent asset valuation report.' },
      { key: 'legal_ownership', label: 'Legal Ownership Documents', status: hasLegalOwnership ? 'COMPLETED' : 'PENDING', importance: 'High', requiredAction: hasLegalOwnership ? 'No action required.' : 'Provide title, ownership, and legal registration evidence.' },
      { key: 'market_study', label: 'Market Study', status: hasMarketStudy ? 'COMPLETED' : 'PENDING', importance: 'High', requiredAction: hasMarketStudy ? 'Review market assumptions.' : 'Upload market demand, customer, pricing, and offtake evidence.' },
    ];
    const matrix = [
      { evidence: 'Business Plan', status: hasBusinessPlan ? 'AVAILABLE' : 'MISSING', priority: hasBusinessPlan ? 'Medium' : 'Critical', requiredAction: hasBusinessPlan ? 'No action required.' : 'Upload the business plan and market rationale.' },
      { evidence: 'Financial Model', status: hasFinancialModel ? 'AVAILABLE' : 'MISSING', priority: 'Critical', requiredAction: hasFinancialModel ? 'No action required.' : 'Upload a complete financial model.' },
      { evidence: 'Cashflow Forecast', status: hasCashflowProjection ? 'AVAILABLE' : 'MISSING', priority: 'Critical', requiredAction: hasCashflowProjection ? 'Review' : 'Upload' },
      { evidence: 'Valuation Report', status: hasAssetValuation ? 'AVAILABLE' : 'MISSING', priority: 'High', requiredAction: hasAssetValuation ? 'Review' : 'Upload' },
      { evidence: 'Legal Documents', status: hasLegalOwnership ? 'AVAILABLE' : 'MISSING', priority: 'High', requiredAction: hasLegalOwnership ? 'No action required.' : 'Submit ownership, title, and registration documents.' },
      { evidence: 'Market Study', status: hasMarketStudy ? 'AVAILABLE' : 'MISSING', priority: 'High', requiredAction: hasMarketStudy ? 'Review' : 'Upload' },
    ];
    const weights = { projectData: 30, requiredDocuments: 25, financialAssumptions: 30, supportingEvidence: 15 };
    const projectDataScore = [project.description.trim(), project.sector.trim(), Number(project.fundingRequired) > 0, Number(project.totalProjectCost) > 0, Number(project.sponsorContribution) >= 0].filter(Boolean).length / 5 * weights.projectData;
    const documentScore = matrix.filter((item) => item.status === 'AVAILABLE').length / matrix.length * weights.requiredDocuments;
    const financialScore = (hasFinancialModel ? 15 : 0) + (hasCashflowProjection ? 15 : 0);
    const supportingScore = documents.length > 0 && documents.every((document) => document.extractionStatus !== 'FAILED') ? weights.supportingEvidence : documents.length ? Math.round(weights.supportingEvidence / 2) : 0;
    const scorePercent = Math.round(projectDataScore + documentScore + financialScore + supportingScore);
    const confidenceReasons = [
      `${documents.length} project document${documents.length === 1 ? '' : 's'} available for assessment.`,
      ...(hasFinancialModel ? [] : ['No financial model submitted.']),
      ...(hasCashflowProjection ? [] : ['No complete cashflow projection submitted.']),
      ...(hasAssetValuation ? [] : ['No asset valuation evidence submitted.']),
      ...(hasLegalOwnership ? [] : ['No legal ownership documents submitted.']),
      ...(hasMarketStudy ? [] : ['No market study or historical market evidence submitted.']),
    ];
    return { scorePercent, status: scorePercent >= 70 ? 'SUFFICIENT_EVIDENCE' : 'INSUFFICIENT_EVIDENCE', weights, components: { projectData: Math.round(projectDataScore), requiredDocuments: Math.round(documentScore), financialAssumptions: financialScore, supportingEvidence: supportingScore }, contributions: { projectData: Math.round(projectDataScore), requiredDocuments: Math.round(documentScore), financialAssumptions: financialScore, supportingEvidence: supportingScore }, coverage, matrix, nextActions: coverage.filter((item) => item.status === 'PENDING').map((item) => item.requiredAction).filter((action) => action !== 'No action required.').slice(0, 5), confidenceReasons, methodology: 'Evidence Readiness evaluates data completeness, document availability, and supporting evidence quality before financial feasibility assessment. It does not indicate whether the project is financially good or bad.', disclaimer: 'Evidence readiness measures the quality and completeness of submitted evidence. It does not indicate project viability, approval, or investment suitability.' };
  }
  private buildProjectRiskAssessment(financialAnalysis: Record<string, any>, evidenceIntelligence: Record<string, any>, milestones: Array<{ title: string; completionPct: number; status: string }>) {
    const matrix = evidenceIntelligence.matrix as Array<{ evidence: string; status: string }>;
    const available = (name: string) => matrix.some((item) => item.evidence === name && item.status === 'AVAILABLE');
    const missingEvidence = matrix.filter((item) => item.status !== 'AVAILABLE').map((item) => item.evidence);
    const financialInputsMissing = ['Financial Model', 'Cashflow Forecast'].filter((item) => missingEvidence.includes(item));
    const informationRiskLevel = missingEvidence.some((item) => ['Financial Model', 'Cashflow Forecast', 'Valuation Report', 'Legal Documents'].includes(item)) ? 'HIGH' : missingEvidence.length ? 'MEDIUM' : 'LOW';
    const informationReason = missingEvidence.length ? `Missing submitted evidence: ${missingEvidence.join(', ')}.` : 'Required project evidence is available for assessment.';
    const informationImpact = missingEvidence.length ? 'Project, financial, ownership, or market viability cannot be fully assessed until the missing evidence is verified.' : 'No material information availability constraint was identified.';
    const informationMitigation = missingEvidence.length ? `Upload and verify: ${missingEvidence.join(', ')}.` : 'Maintain current evidence and refresh documents when assumptions change.';
    const financialMetricRisk = financialAnalysis.dscr !== null && financialAnalysis.dscr < 1;
    const risks = [
      { type: 'INFORMATION', category: 'Information Availability Risk', level: informationRiskLevel, reason: informationReason, description: informationReason, impact: informationImpact, mitigation: informationMitigation, mitigationAction: informationMitigation },
      { type: 'PROJECT', category: 'Market Risk', level: 'MEDIUM', reason: financialAnalysis.assumptions?.revenue === null ? 'Revenue assumptions require market evidence.' : 'Revenue assumptions require validation against market demand and offtake evidence.', description: financialAnalysis.assumptions?.revenue === null ? 'Revenue assumptions require market evidence.' : 'Revenue assumptions require validation against market demand and offtake evidence.', impact: 'Revenue shortfall could reduce cash generation and debt repayment capacity.', mitigation: 'Submit customer, pricing, offtake, and market validation evidence.', mitigationAction: 'Submit customer, pricing, offtake, and market validation evidence.' },
      { type: 'PROJECT', category: 'Financial Risk', level: financialMetricRisk ? 'HIGH' : 'MEDIUM', reason: financialMetricRisk ? 'Debt service coverage is below the minimum assessed threshold.' : 'No adverse financial metric has been identified from the available inputs.', description: financialMetricRisk ? 'Debt service coverage is below the minimum assessed threshold.' : 'No adverse financial metric has been identified from the available inputs.', impact: 'Weak debt service coverage may impair repayment capacity.', mitigation: 'Review pricing, costs, leverage, repayment structure, and downside sensitivity.', mitigationAction: 'Review pricing, costs, leverage, repayment structure, and downside sensitivity.' },
      { type: 'PROJECT', category: 'Execution Risk', level: milestones.length && milestones.every((milestone) => milestone.completionPct >= 0) ? 'MEDIUM' : 'HIGH', reason: milestones.length ? 'Execution milestones are present but require delivery monitoring.' : 'No project execution milestones were submitted.', description: milestones.length ? 'Execution milestones are present but require delivery monitoring.' : 'No project execution milestones were submitted.', impact: 'Delays may increase costs and defer revenue generation.', mitigation: 'Provide a dated implementation plan, owners, dependencies, and completion evidence.', mitigationAction: 'Provide a dated implementation plan, owners, dependencies, and completion evidence.' },
      { type: 'PROJECT', category: 'Operational Risk', level: 'MEDIUM', reason: financialAnalysis.assumptions?.opex === null ? 'Operating expense assumptions require operational validation.' : 'Operating costs require validation against operating capacity and supplier assumptions.', description: financialAnalysis.assumptions?.opex === null ? 'Operating expense assumptions require operational validation.' : 'Operating costs require validation against operating capacity and supplier assumptions.', impact: 'Higher operating costs could reduce profit margin and cashflow.', mitigation: 'Submit an OPEX schedule, supplier quotations, staffing plan, and operating controls.', mitigationAction: 'Submit an OPEX schedule, supplier quotations, staffing plan, and operating controls.' },
      { type: 'PROJECT', category: 'Regulatory Risk', level: 'MEDIUM', reason: available('Legal Documents') ? 'Legal evidence is available for human compliance review.' : 'Regulatory exposure remains unverified until ownership and registration evidence is reviewed.', description: available('Legal Documents') ? 'Legal evidence is available for human compliance review.' : 'Regulatory exposure remains unverified until ownership and registration evidence is reviewed.', impact: 'Unresolved ownership or regulatory matters may prevent approval or funding.', mitigation: 'Submit title, ownership, registration, permits, and compliance evidence for review.', mitigationAction: 'Submit title, ownership, registration, permits, and compliance evidence for review.' },
    ];
    return { overallLevel: risks.filter((risk) => risk.type === 'PROJECT').some((risk) => risk.level === 'HIGH') ? 'HIGH' : risks.some((risk) => risk.level === 'MEDIUM') ? 'MEDIUM' : 'LOW', risks, projectRisks: risks.filter((risk) => risk.type === 'PROJECT'), informationRisks: risks.filter((risk) => risk.type === 'INFORMATION'), informationInputsMissing: financialInputsMissing, requiresHumanReview: true };
  }

  private buildInvestmentReadiness(evidenceIntelligence: Record<string, any>, financialAnalysis: Record<string, any>, projectRiskAssessment: any, shariahAssessment: Record<string, any> = { requiredInformation: ['Shariah assessment not available in this stored run.'] }, projectFeasibility: Record<string, any> = { available: false }) {
    const complianceStatus = evidenceIntelligence.matrix?.some((item: { evidence: string; status: string }) => item.evidence === 'Legal Documents' && item.status === 'AVAILABLE') ? 'PENDING_HUMAN_COMPLIANCE_REVIEW' : 'INCOMPLETE';
    const financialStatus = financialAnalysis.financialFeasibility;
    const shariahComplete = shariahAssessment.requiredInformation?.length === 0;
    const criticalBlocker = financialStatus === 'NOT_FINANCIALLY_FEASIBLE' || projectRiskAssessment.overallLevel === 'HIGH';
    const complete = evidenceIntelligence.scorePercent >= 70 && financialStatus === 'FEASIBLE_FOR_HUMAN_REVIEW' && projectRiskAssessment.overallLevel !== 'HIGH' && complianceStatus !== 'INCOMPLETE' && shariahComplete && projectFeasibility.available;
    const status = complete ? 'GREEN' : criticalBlocker ? 'RED' : 'YELLOW';
    const label = status === 'GREEN' ? 'Ready for Investment Review' : status === 'RED' ? 'Not Ready' : 'Requires Additional Information';
    const reasons = [
      { category: 'Evidence', status: evidenceIntelligence.scorePercent >= 70 ? 'COMPLETE' : 'INCOMPLETE', detail: evidenceIntelligence.status },
      { category: 'Financial', status: financialStatus === 'FEASIBLE_FOR_HUMAN_REVIEW' ? 'READY' : 'REQUIRES_ADDITIONAL_INFORMATION', detail: financialStatus || 'Not assessed' },
      { category: 'Risk', status: projectRiskAssessment.overallLevel, detail: projectRiskAssessment.overallLevel === 'HIGH' ? 'Critical project risk requires review.' : 'No critical project risk identified.' },
      { category: 'Compliance', status: complianceStatus === 'INCOMPLETE' ? 'INCOMPLETE' : 'PENDING_HUMAN_REVIEW', detail: complianceStatus },
    ];
    const reviewCanProceedAfter = [
      { requirement: 'Financial model uploaded', complete: evidenceIntelligence.matrix?.some((item: { evidence: string; status: string }) => item.evidence === 'Financial Model' && item.status === 'AVAILABLE') },
      { requirement: 'Cashflow forecast uploaded', complete: evidenceIntelligence.matrix?.some((item: { evidence: string; status: string }) => item.evidence === 'Cashflow Forecast' && item.status === 'AVAILABLE') },
      { requirement: 'Legal documents uploaded', complete: evidenceIntelligence.matrix?.some((item: { evidence: string; status: string }) => item.evidence === 'Legal Documents' && item.status === 'AVAILABLE') },
    ];
    const recommendedNextStep = financialStatus !== 'FEASIBLE_FOR_HUMAN_REVIEW' ? 'Complete financial evidence submission before financial assessment.' : complianceStatus === 'INCOMPLETE' ? 'Submit and verify legal ownership documents before compliance review.' : !shariahComplete ? 'Complete the missing Shariah information before qualified Shariah review.' : 'Proceed to the next authorised human review stage.';
    return { status, label, category: status, reasons, reviewCanProceedAfter, recommendedNextStep, evidenceStatus: evidenceIntelligence.status, financialStatus, riskLevel: projectRiskAssessment.overallLevel, complianceStatus, shariahStatus: shariahComplete ? 'INFORMATION_COMPLETE_PENDING_REVIEW' : 'INFORMATION_INCOMPLETE', requiresHumanReview: true, disclaimer: 'AI recommends a readiness status only. It does not approve investment, provide investment advice, or replace authorised human finance, risk, compliance, and Shariah review.' };
  }

  private extractFinancialFacts(text: string) {
    return extractFinancialFacts(text);
  }


  private buildScenarioAnalysis(cashFlows: number[], initialInvestment: number, facts: { discountRate: number | null; scenarioAdjustments: { downside: number | null; upside: number | null } }) {
    const calculate = (name: string, adjustment: number | null) => {
      if (name !== 'Base Case' && adjustment === null) return { name, status: 'REQUIRES_INPUT', adjustmentPercent: null, npv: null, irr: null, roi: null, paybackPeriod: null };
      const adjustedCashFlows = adjustment === null ? cashFlows : cashFlows.map((cashFlow) => cashFlow * (1 + adjustment));
      return { name, status: adjustedCashFlows.length >= 2 && facts.discountRate !== null ? 'CALCULATED' : 'REQUIRES_INPUT', adjustmentPercent: adjustment === null ? 0 : adjustment * 100, npv: adjustedCashFlows.length && facts.discountRate !== null ? adjustedCashFlows.reduce((sum, cashFlow, index) => sum + cashFlow / Math.pow(1 + facts.discountRate!, index + 1), -initialInvestment) : null, irr: adjustedCashFlows.length >= 2 ? this.calculateIrr([-initialInvestment, ...adjustedCashFlows]) : null, roi: adjustedCashFlows.length && initialInvestment > 0 ? ((adjustedCashFlows.reduce((sum, cashFlow) => sum + cashFlow, 0) - initialInvestment) / initialInvestment) * 100 : null, paybackPeriod: this.calculatePaybackPeriod(adjustedCashFlows, initialInvestment) };
    };
    return [calculate('Base Case', null), calculate('Downside Case', facts.scenarioAdjustments.downside), calculate('Upside Case', facts.scenarioAdjustments.upside)];
  }

  private calculatePaybackPeriod(cashFlows: number[], initialInvestment: number) { if (initialInvestment <= 0) return null; let cumulative = 0; for (let index = 0; index < cashFlows.length; index += 1) { const previous = cumulative; cumulative += cashFlows[index]; if (cumulative >= initialInvestment && cashFlows[index] > 0) return index + (initialInvestment - previous) / cashFlows[index]; } return null; }
  private calculateIrr(cashFlows: number[]) { let low = -0.99; let high = 10; for (let iteration = 0; iteration < 100; iteration += 1) { const rate = (low + high) / 2; const value = cashFlows.reduce((sum, cashFlow, index) => sum + cashFlow / Math.pow(1 + rate, index), 0); if (value > 0) low = rate; else high = rate; } return (low + high) / 2; }

  async reviewDecision(actor: AuthenticatedUser, runId: string, input: AiDecisionDto) {
    const run = await this.prisma.aiRun.findFirst({ where: { id: runId, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId } });
    if (!run) throw new NotFoundException('AI run not found in the current tenant');
    if (!run.output) throw new BadRequestException('AI run has no completed output');
    if (await this.prisma.aiDecision.findUnique({ where: { runId } })) throw new BadRequestException('AI run already has a human decision');

    const decision = await this.prisma.aiDecision.create({
      data: { runId, decision: input.decision, justification: input.justification, reviewerId: actor.userId, reviewerRole: actor.role },
    });
    await this.audit.recordActor(actor, { action: 'ai.human_decision', resourceType: 'AiRun', resourceId: runId, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { decision: input.decision, justification: input.justification } });
    return decision;
  }

  getConversation(actor: AuthenticatedUser, id: string) {
    return this.prisma.aiConversation.findFirst({
      where: { id, userId: actor.userId, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId },
      include: { messages: { orderBy: { createdAt: 'asc' }, include: { citations: { orderBy: { marker: 'asc' }, include: { document: { select: { supersededById: true } } } } } }, runs: { include: { decision: true }, orderBy: { createdAt: 'asc' } } },
    });
  }

  async listRagCountries() {
    return this.prisma.countryNode.findMany({ where: { status: 'ACTIVE' }, select: { code: true, name: true }, orderBy: { name: 'asc' } });
  }

  async listRagDocuments(actor: AuthenticatedUser, filter: { scope?: string; projectId?: string; approvalStatus?: string }) {
    if (!isRagManager(actor.role)) throw new ForbiddenException('Only knowledge-base managers can list documents.');
    const documents = await this.prisma.ragDocument.findMany({
      where: {
        AND: [
          ragManagementWhere(actor),
          filter.scope ? { scope: filter.scope } : {},
          filter.projectId ? { projectId: filter.projectId } : {},
          filter.approvalStatus ? { approvalStatus: filter.approvalStatus } : {},
        ],
      },
      select: { id: true, scope: true, countryNodeId: true, organisationId: true, projectId: true, title: true, sourceType: true, documentCategory: true, contractType: true, authority: true, jurisdiction: true, approvalStatus: true, status: true, metadata: true, supersededById: true, supersededAt: true, effectiveFrom: true, supersededBy: { select: { id: true, title: true } }, uploadedBy: true, reviewedBy: true, reviewedAt: true, approvedBy: true, approvedAt: true, reviewComment: true, createdAt: true, _count: { select: { chunks: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const cited = documents.length ? await this.prisma.$queryRaw<Array<{ documentId: string; answers: number }>>(Prisma.sql`
      SELECT "documentId", COUNT(DISTINCT "messageId")::int AS answers FROM "AiCitation"
      WHERE "documentId" IN (${Prisma.join(documents.map((document) => document.id))}) GROUP BY "documentId"`) : [];
    return documents.map(({ _count, ...document }) => ({ ...document, chunkCount: _count.chunks, citedInAnswers: cited.find((row) => row.documentId === document.id)?.answers ?? 0 }));
  }

  async createDocument(actor: AuthenticatedUser, input: RagDocumentDto, prepared?: { chunks: RagChunkInput[]; source?: Prisma.InputJsonObject }) {
    const scope: RagScope = input.scope || (input.projectId ? 'PROJECT' : 'COUNTRY');
    let target: { organisationId: string; countryNodeId: string; projectId: string | null };
    if (scope === 'PROJECT') {
      if (!input.projectId) throw new BadRequestException('A project must be selected for PROJECT scope.');
      const project = await this.prisma.project.findUnique({ where: { projectId: input.projectId } });
      if (!project) throw new NotFoundException('Project not found in the current tenant');
      assertTenantScope(actor, project, 'Project');
      target = { organisationId: project.organisationId, countryNodeId: project.countryNodeId, projectId: project.projectId };
    } else {
      if (input.projectId) throw new BadRequestException(`${scope} documents cannot be linked to a project.`);
      const countryNodeId = scope === 'COUNTRY' ? input.countryNodeId || actor.countryNodeId : actor.countryNodeId;
      const country = await this.prisma.countryNode.findUnique({ where: { code: countryNodeId }, select: { status: true } });
      if (!country || country.status !== 'ACTIVE') throw new BadRequestException('Target country node is not an active D-8 member state.');
      target = { organisationId: actor.organisationId, countryNodeId, projectId: null };
    }
    if (!canManageRagScope(actor, scope, target.countryNodeId)) throw new ForbiddenException(`Your role cannot add ${scope} knowledge${scope === 'GLOBAL' ? '' : ' for this country'}.`);
    const chunks = prepared?.chunks ?? chunkText(cleanPages([input.content])[0]);
    if (!chunks.length) throw new BadRequestException('The document has no usable text after cleanup.');
    const contentHash = createHash('sha256').update(input.content).digest('hex');
    let document;
    try {
      document = await this.prisma.ragDocument.create({
        // Always DRAFT: content reaches the LLM only after review and approval by other people.
        data: {
          scope, scopeKey: ragScopeKey(scope, target), ...target, uploadedBy: actor.userId, title: input.title, sourceType: input.sourceType, documentCategory: input.documentCategory, contractType: input.contractType, authority: input.authority, jurisdiction: input.jurisdiction, industry: input.industry, approvalStatus: 'DRAFT', contentHash, effectiveFrom: input.effectiveFrom ? new Date(input.effectiveFrom) : null,
          metadata: { source: prepared?.source ?? { type: 'TEXT' }, chunking: { strategy: 'line-aware', size: 1200, overlap: 200, chunkCount: chunks.length } },
          chunks: { create: chunks.map((chunk) => ({ chunkIndex: chunk.chunkIndex, content: chunk.content, metadata: chunk.metadata })) },
        },
        select: { id: true, scope: true, countryNodeId: true, organisationId: true, projectId: true, title: true, sourceType: true, approvalStatus: true, status: true, createdAt: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException(`This document already exists in the ${scope} knowledge base.`);
      throw error;
    }
    const embedding = await this.embedDocumentChunks(document.id);
    await this.audit.recordActor(actor, { action: 'ai.rag.document_create', resourceType: 'RagDocument', resourceId: document.id, organisationId: target.organisationId, countryNodeId: target.countryNodeId, metadata: { title: input.title, scope, projectId: target.projectId, chunkCount: chunks.length, embeddingStatus: embedding.status } });
    return { ...document, chunkCount: chunks.length, embedding };
  }

  async reviewRagDocument(actor: AuthenticatedUser, id: string, input: RagReviewDto) {
    const document = await this.prisma.ragDocument.findUnique({ where: { id } });
    if (!document) throw new NotFoundException('Knowledge-base document not found');
    if (!canManageRagScope(actor, document.scope as RagScope, document.countryNodeId)) throw new ForbiddenException('Your role cannot review this knowledge-base document.');
    const problem = assertRagTransition(document, input.decision, actor.userId);
    if (problem) throw new BadRequestException(problem);
    const now = new Date();
    const updated = await this.prisma.ragDocument.update({
      where: { id },
      data: {
        approvalStatus: input.decision,
        reviewComment: input.comment?.trim() || null,
        ...(input.decision === 'REVIEWED' ? { reviewedBy: actor.userId, reviewedAt: now } : {}),
        ...(input.decision === 'APPROVED' ? { approvedBy: actor.userId, approvedAt: now } : {}),
      },
      select: { id: true, scope: true, approvalStatus: true, reviewedBy: true, approvedBy: true, reviewComment: true },
    });
    // Approved content must be searchable semantically: retry any chunks the provider missed at upload.
    const embedding = input.decision === 'APPROVED' ? await this.embedDocumentChunks(id) : undefined;
    await this.audit.recordActor(actor, { action: `ai.rag.document_${input.decision.toLowerCase()}`, resourceType: 'RagDocument', resourceId: id, organisationId: document.organisationId, countryNodeId: document.countryNodeId, metadata: { scope: document.scope, from: document.approvalStatus, to: input.decision, comment: input.comment || null, embeddingStatus: embedding?.status ?? null } });
    return { ...updated, ...(embedding ? { embedding } : {}) };
  }

  /**
   * Marks a document as replaced by a newer approved version (or restores it
   * with supersededById = null). Superseded documents stay for audit and
   * existing citations but are excluded from retrieval.
   */
  async supersedeRagDocument(actor: AuthenticatedUser, id: string, input: RagSupersedeDto) {
    const document = await this.prisma.ragDocument.findUnique({ where: { id } });
    if (!document) throw new NotFoundException('Knowledge-base document not found');
    if (!canManageRagScope(actor, document.scope as RagScope, document.countryNodeId)) throw new ForbiddenException('Your role cannot manage this knowledge-base document.');
    const replacementId = input.supersededById || null;
    if (replacementId) {
      if (replacementId === id) throw new BadRequestException('A document cannot supersede itself.');
      const replacement = await this.prisma.ragDocument.findUnique({ where: { id: replacementId } });
      if (!replacement) throw new NotFoundException('Replacement document not found');
      if (!canManageRagScope(actor, replacement.scope as RagScope, replacement.countryNodeId)) throw new ForbiddenException('Your role cannot use this replacement document.');
      if (replacement.approvalStatus !== 'APPROVED' || replacement.status !== 'ACTIVE' || replacement.supersededById) throw new BadRequestException('The replacement must be an active, approved, current document.');
    }
    const updated = await this.prisma.ragDocument.update({
      where: { id },
      data: { supersededById: replacementId, supersededAt: replacementId ? new Date() : null },
      select: { id: true, supersededById: true, supersededAt: true, supersededBy: { select: { id: true, title: true } } },
    });
    await this.audit.recordActor(actor, { action: replacementId ? 'ai.rag.document_superseded' : 'ai.rag.document_restored', resourceType: 'RagDocument', resourceId: id, organisationId: document.organisationId, countryNodeId: document.countryNodeId, metadata: { scope: document.scope, supersededById: replacementId, previousSupersededById: document.supersededById } });
    return updated;
  }

  /**
   * Knowledge-base maintenance for the documents the actor manages:
   * 1. rebuilds legacy documents (fixed 1,200-character slices, no chunk
   *    metadata) with the current cleanup and line-aware chunking;
   * 2. generates embeddings for every chunk that has none.
   */
  async backfillRagEmbeddings(actor: AuthenticatedUser) {
    if (!['Super Admin', 'AI Administrator'].includes(actor.role)) throw new ForbiddenException('Only Super Admin or AI Administrator can backfill embeddings.');
    const scopeSql = actor.role === 'Super Admin' ? Prisma.empty : Prisma.sql`AND (d."scope" = 'GLOBAL' OR d."countryNodeId" = ${actor.countryNodeId})`;
    const legacy = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT DISTINCT c."documentId" AS id FROM "RagChunk" c
      INNER JOIN "RagDocument" d ON d."id" = c."documentId"
      WHERE c."metadata" IS NULL AND d."status" = 'ACTIVE' ${scopeSql}`);
    const rebuilt: Array<{ documentId: string; chunksBefore: number; chunksAfter: number }> = [];
    for (const document of legacy) {
      const result = await this.rebuildLegacyChunks(document.id);
      if (result) rebuilt.push({ documentId: document.id, ...result });
    }
    const documents: Array<{ documentId: string } & Awaited<ReturnType<AiService['embedDocumentChunks']>>> = [];
    if (this.embeddings.enabled) {
      const candidates = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT DISTINCT c."documentId" AS id FROM "RagChunk" c
        INNER JOIN "RagDocument" d ON d."id" = c."documentId"
        WHERE c."embedding" IS NULL AND d."status" = 'ACTIVE' ${scopeSql}`);
      for (const candidate of candidates) documents.push({ documentId: candidate.id, ...(await this.embedDocumentChunks(candidate.id)) });
    }
    await this.audit.recordActor(actor, { action: 'ai.rag.embedding_backfill', resourceType: 'RagDocument', resourceId: actor.organisationId, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { model: this.embeddings.model || null, rebuiltDocuments: rebuilt.length, embeddedDocuments: documents.length } });
    return { enabled: this.embeddings.enabled, model: this.embeddings.model || null, rebuilt, documents };
  }

  /**
   * Legacy chunks were plain consecutive 1,200-character slices, so joining
   * them in order restores the original text exactly. Returns null when the
   * document is not a legacy document (any chunk already has metadata).
   */
  private async rebuildLegacyChunks(documentId: string): Promise<{ chunksBefore: number; chunksAfter: number } | null> {
    const chunks = await this.prisma.ragChunk.findMany({ where: { documentId }, orderBy: { chunkIndex: 'asc' }, select: { content: true, metadata: true } });
    if (!chunks.length || chunks.some((chunk) => chunk.metadata !== null)) return null;
    const rebuilt = chunkText(cleanPages([chunks.map((chunk) => chunk.content).join('')])[0]);
    if (!rebuilt.length) return null;
    const document = await this.prisma.ragDocument.findUnique({ where: { id: documentId }, select: { metadata: true } });
    const metadata = document?.metadata && typeof document.metadata === 'object' && !Array.isArray(document.metadata) ? document.metadata as Prisma.JsonObject : {};
    await this.prisma.$transaction([
      this.prisma.ragChunk.deleteMany({ where: { documentId } }),
      this.prisma.ragChunk.createMany({ data: rebuilt.map((chunk) => ({ documentId, chunkIndex: chunk.chunkIndex, content: chunk.content, metadata: chunk.metadata })) }),
      this.prisma.ragDocument.update({ where: { id: documentId }, data: { metadata: { ...metadata, chunking: { strategy: 'line-aware', size: 1200, overlap: 200, chunkCount: rebuilt.length, rebuiltFromLegacy: true, rebuiltAt: new Date().toISOString() } } } }),
    ]);
    return { chunksBefore: chunks.length, chunksAfter: rebuilt.length };
  }

  /**
   * Embeds chunks that have no vector yet and records the outcome on the
   * document. Never throws: without embeddings, keyword retrieval still works.
   */
  private async embedDocumentChunks(documentId: string): Promise<{ status: 'COMPLETE' | 'PARTIAL' | 'UNAVAILABLE' | 'DISABLED'; model: string | null; embeddedChunks: number; totalChunks: number }> {
    const totalChunks = await this.prisma.ragChunk.count({ where: { documentId } });
    let status: 'COMPLETE' | 'PARTIAL' | 'UNAVAILABLE' | 'DISABLED' = 'DISABLED';
    if (this.embeddings.enabled) {
      const pending = await this.prisma.$queryRaw<Array<{ id: string; content: string }>>(Prisma.sql`
        SELECT "id", "content" FROM "RagChunk" WHERE "documentId" = ${documentId} AND "embedding" IS NULL ORDER BY "chunkIndex"`);
      const vectors = pending.length ? await this.embeddings.embed(pending.map((chunk) => chunk.content)) : [];
      if (vectors) {
        await this.prisma.$transaction(pending.map((chunk, index) => this.prisma.$executeRaw(Prisma.sql`
          UPDATE "RagChunk" SET "embedding" = ${RagEmbeddingService.toVectorLiteral(vectors[index])}::vector WHERE "id" = ${chunk.id}`)));
      }
      const [{ missing }] = await this.prisma.$queryRaw<Array<{ missing: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS missing FROM "RagChunk" WHERE "documentId" = ${documentId} AND "embedding" IS NULL`);
      status = missing === 0 ? 'COMPLETE' : missing < totalChunks ? 'PARTIAL' : 'UNAVAILABLE';
      const result = { status, model: this.embeddings.model, embeddedChunks: totalChunks - missing, totalChunks };
      const document = await this.prisma.ragDocument.findUnique({ where: { id: documentId }, select: { metadata: true } });
      const metadata = document?.metadata && typeof document.metadata === 'object' && !Array.isArray(document.metadata) ? document.metadata as Prisma.JsonObject : {};
      await this.prisma.ragDocument.update({ where: { id: documentId }, data: { metadata: { ...metadata, embedding: { ...result, updatedAt: new Date().toISOString() } } } });
      return result;
    }
    return { status, model: null, embeddedChunks: 0, totalChunks };
  }

  async uploadPdf(actor: AuthenticatedUser, metadata: RagUploadMetadataDto, file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('A PDF file is required');
    // Page-aware extraction that removes overlaid duplicate text, running headers and TOC leaders.
    const pages = cleanPages(await extractPdfPages(readPdfPageItems, file.buffer));
    const content = pages.filter(Boolean).join('\n\n').trim();
    if (content.length < 20) throw new BadRequestException('The PDF contains no extractable text. Scanned PDFs require OCR before upload.');

    const title = file.originalname.replace(/\.pdf$/i, '').trim() || 'Uploaded PDF document';
    return this.createDocument(
      actor,
      { ...metadata, title: metadata.title || title, sourceType: metadata.sourceType || 'PDF_DOCUMENT', content } as RagDocumentDto,
      { chunks: chunkPages(pages), source: { type: 'PDF', fileName: file.originalname, pageCount: pages.length, nonEmptyPages: pages.filter(Boolean).length } },
    );
  }

  /**
   * Retrieval for users and the LLM: APPROVED documents only, GLOBAL + the
   * relevant country + (with a project) that project's own documents.
   * Keyword search expands Islamic-finance spelling variants and ranks by
   * relevance; when embeddings are available it is fused with vector search
   * using Reciprocal Rank Fusion.
   */
  async searchDocuments(actor: AuthenticatedUser, input: RagSearchDto): Promise<RagSearchResult[]> {
    const limit = input.limit || 5;
    let project: { projectId: string; countryNodeId: string } | undefined;
    if (input.projectId) {
      const found = await this.prisma.project.findUnique({ where: { projectId: input.projectId } });
      if (!found) throw new NotFoundException('Project not found in the current tenant');
      assertTenantScope(actor, found, 'Project');
      this.assertProjectSponsorScope(actor, found.projectSponsorId);
      project = { projectId: found.projectId, countryNodeId: found.countryNodeId };
    }
    const documentFilter: Prisma.RagDocumentWhereInput = { status: 'ACTIVE', approvalStatus: 'APPROVED', supersededById: null, ...(input.documentCategory ? { documentCategory: input.documentCategory } : {}), ...(input.contractType ? { contractType: input.contractType } : {}), ...(input.authority ? { authority: input.authority } : {}), ...(input.jurisdiction ? { jurisdiction: input.jurisdiction } : {}), ...(input.industry ? { industry: input.industry } : {}) };
    const toPages = (metadata: unknown) => {
      const value = metadata && typeof metadata === 'object' ? metadata as { pageStart?: number | null; pageEnd?: number | null; paragraphRefs?: string[] } : {};
      return { pageStart: value.pageStart ?? null, pageEnd: value.pageEnd ?? null, paragraphRefs: value.paragraphRefs ?? [] };
    };

    const expanded = expandQuery(input.query);
    const candidates = await this.prisma.ragChunk.findMany({
      where: { OR: queryVariants(expanded).map((variant) => ({ content: { contains: variant, mode: 'insensitive' as const } })), document: { AND: [ragVisibilityWhere(actor, project), documentFilter] } },
      take: 300,
      include: { document: { select: { title: true, sourceType: true, scope: true, effectiveFrom: true } } },
    });
    const keywordRanked: RagSearchResult[] = candidates
      .map((chunk) => ({ id: chunk.id, documentId: chunk.documentId, content: chunk.content, title: chunk.document.title, sourceType: chunk.document.sourceType, scope: chunk.document.scope, effectiveFrom: chunk.document.effectiveFrom?.toISOString() ?? null, ...toPages(chunk.metadata), score: scoreChunk(chunk.content, expanded) }))
      .filter((result) => (result.score ?? 0) >= MIN_KEYWORD_SCORE)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

    if (input.embedding?.length && input.embedding.length !== RAG_EMBEDDING_DIMENSIONS) throw new BadRequestException(`Query embedding must have ${RAG_EMBEDDING_DIMENSIONS} dimensions.`);
    const queryVector = input.embedding?.length ? input.embedding : (await this.embeddings.embed([input.query]))?.[0];
    let vectorRanked: RagSearchResult[] = [];
    if (queryVector) {
      const metadataSql = Prisma.sql`
        AND (${input.documentCategory || null}::text IS NULL OR d."documentCategory" = ${input.documentCategory})
        AND (${input.contractType || null}::text IS NULL OR d."contractType" = ${input.contractType})
        AND (${input.authority || null}::text IS NULL OR d."authority" = ${input.authority})
        AND (${input.jurisdiction || null}::text IS NULL OR d."jurisdiction" = ${input.jurisdiction})
        AND (${input.industry || null}::text IS NULL OR d."industry" = ${input.industry})`;
      const rows = await this.prisma.$queryRaw<Array<{ id: string; documentId: string; content: string; title: string; sourceType: string; scope: string; effectiveFrom: Date | null; metadata: unknown; score: number }>>(Prisma.sql`
        SELECT c."id", c."documentId", c."content", c."metadata", d."title", d."sourceType", d."scope", d."effectiveFrom",
          1 - (c."embedding" <=> ${RagEmbeddingService.toVectorLiteral(queryVector)}::vector) AS score
        FROM "RagChunk" c
        INNER JOIN "RagDocument" d ON d."id" = c."documentId"
         WHERE d."status" = 'ACTIVE'
           AND d."approvalStatus" = 'APPROVED'
           AND d."supersededById" IS NULL
           ${ragVisibilitySql(actor, project)}
           ${metadataSql}
           AND c."embedding" IS NOT NULL
        ORDER BY c."embedding" <=> ${RagEmbeddingService.toVectorLiteral(queryVector)}::vector
        LIMIT ${Math.max(limit * 4, 20)}
      `);
      // Nearest neighbours always exist; below this cosine similarity they are unrelated
      // (nomic-embed-text on FAS 1: relevant questions >= 0.63, unrelated <= 0.45).
      const minSimilarity = Number(process.env.RAG_MIN_VECTOR_SIMILARITY) || 0.55;
      vectorRanked = rows
        .map(({ metadata, score, effectiveFrom, ...row }) => ({ ...row, effectiveFrom: effectiveFrom ? new Date(effectiveFrom).toISOString() : null, ...toPages(metadata), score: Number(score) }))
        .filter((result) => result.score >= minSimilarity);
    }

    // Reciprocal Rank Fusion (k = 60) of the keyword and vector rankings.
    const fused = new Map<string, RagSearchResult & { fusedScore: number }>();
    for (const [list, retrieval] of [[keywordRanked, 'keyword'], [vectorRanked, 'vector']] as const) {
      list.forEach((result, rank) => {
        const existing = fused.get(result.id);
        const contribution = 1 / (60 + rank + 1);
        if (existing) { existing.fusedScore += contribution; existing.retrieval = 'hybrid'; } else fused.set(result.id, { ...result, retrieval, fusedScore: contribution });
      });
    }
    const results = [...fused.values()]
      .sort((a, b) => b.fusedScore - a.fusedScore)
      .slice(0, limit)
      .map(({ fusedScore, ...result }) => ({ ...result, score: Number(fusedScore.toFixed(5)) }));
    await this.audit.recordActor(actor, { action: 'ai.rag.search', resourceType: 'RagDocument', resourceId: actor.organisationId, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { query: input.query, projectId: project?.projectId ?? null, mode: queryVector ? 'hybrid' : 'keyword', keywordMatches: keywordRanked.length, vectorMatches: vectorRanked.length, resultCount: results.length } });
    return results;
  }

  /**
   * One AI call, charged and audited. With `options.fallback`, a provider failure does not fail the caller: the
   * run completes with the fallback (marked aiNarrative UNAVAILABLE) and the credits are still returned.
   */
  private async run(actor: AuthenticatedUser, featureKey: string, action: string, prompt: string, context: Record<string, unknown>, conversationId?: string, systemPrompt?: string, options: { maxTokens?: number; fallback?: (reason: string) => AiProviderResponse; included?: boolean } = {}) {
    const operationKey = featureKey === 'contract_draft' ? 'CONTRACT_ANALYSIS' : featureKey === 'contract_advisor' || featureKey === 'asset_advisor' || featureKey === 'asset_offer_advisor' || featureKey === 'offer_comparison' || featureKey === 'partnership_review_assistant' || featureKey === 'agreement_gap_scan' ? 'CONTRACT_ANALYSIS' : featureKey === 'due_diligence_assistant' || featureKey === 'investor_pool_due_diligence' ? 'DUE_DILIGENCE' : featureKey === 'investor_pool_risk' ? 'RISK_ANALYSIS' : featureKey === 'project_feasibility' ? 'FULL_PROJECT_INTELLIGENCE' : featureKey === 'chat' ? 'SIMPLE_QUERY' : featureKey === 'shariah_assistant' ? 'RISK_ANALYSIS' : 'PROJECT_SUMMARY';
    const charge = await this.membership.consumeCredits(actor, operationKey, String(context.projectId || context.subjectId || featureKey), undefined, { requiredWork: REQUIRED_WORK_FEATURES.has(featureKey), included: options.included });
    const requestId = randomUUID();
    const run = await this.prisma.aiRun.create({ data: { requestId, featureKey, action, userId: actor.userId, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, conversationId, input: context as Prisma.InputJsonValue, output: { charge: { cost: charge.cost ?? 0, usageTransactionId: charge.usageTransactionId ?? null, exempt: 'exempt' in charge && charge.exempt === true } }, status: 'RUNNING', provider: this.provider.providerName, model: this.provider.modelName } });
    await this.audit.recordActor(actor, { action: 'ai.request', resourceType: 'AiRun', resourceId: run.id, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { featureKey, requestId } });
    try {
      const output = this.applyEvidenceGuard(featureKey, context, await this.provider.generate({ featureKey, action, prompt, context, systemPrompt, maxTokens: options.maxTokens }));
      const completed = await this.prisma.aiRun.update({ where: { id: run.id }, data: { status: 'COMPLETED', output: output as unknown as Prisma.InputJsonValue, completedAt: new Date() } });
      await this.audit.recordActor(actor, { action: 'ai.response', resourceType: 'AiRun', resourceId: run.id, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { featureKey, provider: this.provider.providerName, requiresHumanReview: output.requiresHumanReview } });
      return { ...completed, output };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`AI run ${run.id} (${featureKey}) failed: ${reason.slice(0, 300)}`);
      if (options.fallback) {
        const output = { ...options.fallback(reason), aiNarrative: 'UNAVAILABLE', providerFailure: reason.slice(0, 300) };
        const completed = await this.prisma.aiRun.update({ where: { id: run.id }, data: { status: 'COMPLETED', output: output as unknown as Prisma.InputJsonValue, completedAt: new Date() } });
        await this.membership.refundFailedUse(actor, charge, `AIRUN-${run.id}`).catch((refundError) => this.logger.error(`Credit refund for AiRun ${run.id} failed: ${refundError instanceof Error ? refundError.message : refundError}`));
        await this.audit.recordActor(actor, { action: 'ai.fallback', resourceType: 'AiRun', resourceId: run.id, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { featureKey, reason: reason.slice(0, 300) } });
        return { ...completed, output };
      }
      await this.prisma.aiRun.update({ where: { id: run.id }, data: { status: 'FAILED', output: { error: 'AI provider failed', reason: reason.slice(0, 500) } } });
      // The user is not charged for an answer they did not get.
      const refunded = await this.membership.refundFailedUse(actor, charge, `AIRUN-${run.id}`).then(() => true, (refundError) => { this.logger.error(`Credit refund for AiRun ${run.id} failed: ${refundError instanceof Error ? refundError.message : refundError}`); return false; });
      throw new ServiceUnavailableException(`The AI adviser did not answer in time or is unavailable.${refunded ? ' Your credits were returned.' : ''} Try again later.`);
    }
  }

  private applyEvidenceGuard(featureKey: string, context: Record<string, unknown>, output: Awaited<ReturnType<AiProvider['generate']>>) {
    if (featureKey !== 'contract_advisor') return output;
    const evidence = context.evidence && typeof context.evidence === 'object' ? context.evidence as Record<string, unknown> : {};
    const documentCount = typeof evidence.projectDocumentCount === 'number' ? evidence.projectDocumentCount : 0;
    const missingEvidence = documentCount === 0 || evidence.hasVerifiedCashflowEvidence !== true || evidence.hasVerifiedAssetBackingEvidence !== true;
    if (!missingEvidence) return output;

    const concern = documentCount === 0
      ? 'No project documents were retrieved. The project basis, cashflows, assets, and legitimacy are unverified.'
      : 'Verified cashflow and asset-backing evidence is incomplete. No structure can be recommended from the available evidence.';
    return {
      ...output,
      recommendation: {
        ...output.recommendation,
        primaryStructure: 'Review Required',
        secondaryStructure: 'No recommendation until evidence is verified.',
        rationale: 'The system cannot recommend an Islamic contract because the selected project does not have sufficient verified evidence. A proposed contract and funding amount are not proof of viability or legitimacy.',
        keyConsiderations: [concern, 'Verify sponsor identity, ownership, source of funds, financial model, asset title, permits, and independent due diligence.'],
        disclaimer: 'This is an evidence-gap result, not a contract recommendation. Authorised legal, financial, compliance, and Shariah review is mandatory.',
      },
      confidence: {
        level: 'LOW' as const,
        scorePercent: 0,
        disclaimer: 'Confidence is zero because the project evidence is insufficient for a reliable recommendation.',
      },
      reasoningSummary: {
        positiveFactors: [],
        concerns: [concern, 'Do not approve, fund, or execute based on the current project record.'],
      },
      riskFlags: [
        ...output.riskFlags,
        { title: 'Insufficient Project Evidence', description: concern, severity: 'CRITICAL' as const },
      ],
      limitations: [
        ...output.limitations,
        'The project record does not contain verified cashflow, asset-backing, ownership, or legitimacy evidence.',
      ],
      requiresHumanReview: true,
    };
  }

  /** Compact, citable RAG context for the LLM. */
  private toRagSources(results: RagSearchResult[]) {
    return results.map((result) => ({ title: result.title, sourceType: result.sourceType, scope: result.scope, pages: this.pageRange(result), paragraphRefs: result.paragraphRefs, effectiveFrom: result.effectiveFrom ?? null, content: result.content }));
  }

  private pageRange(result: Pick<RagSearchResult, 'pageStart' | 'pageEnd'>): string | null {
    if (!result.pageStart) return null;
    return result.pageEnd && result.pageEnd !== result.pageStart ? `${result.pageStart}-${result.pageEnd}` : `${result.pageStart}`;
  }

  private assertProjectSponsorScope(actor: AuthenticatedUser, projectSponsorId: string) {
    if (actor.role === 'Project Sponsor' && projectSponsorId !== actor.userId) {
      throw new ForbiddenException('Project is not assigned to this sponsor');
    }
  }
}
