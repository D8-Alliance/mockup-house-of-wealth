import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AiPreparedAnswer, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/identity.service';
import { PrismaService } from '../prisma.service';
import type { GroundedAnswer } from './ai-citations';
import { bestPreparedMatch, PREPARED_ANSWER_MANAGERS, PreparedCitation, PreparedDecision, PreparedMatch, PreparedStatus, phrasingsOf, reviewBlocker, storedVectors, toPreparedCitations } from './ai-prepared-answers';
import { scopeOf } from './ai.types';
import { RagEmbeddingService } from './rag-embedding.service';
import { ragVisibilityWhere } from './rag-scope';

const MAX_CANDIDATES = 500;

/** Prepared answers: listing, review, and serving them in the chat. Preparing one (which needs the model) is in AiService. */
@Injectable()
export class PreparedAnswersService {
  private readonly logger = new Logger(PreparedAnswersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly embeddings: RagEmbeddingService,
  ) {}

  assertManager(actor: AuthenticatedUser): void {
    if (!PREPARED_ANSWER_MANAGERS.includes(actor.role)) throw new ForbiddenException('Only knowledge-base managers can manage prepared answers.');
  }

  /** Super Admin sees every country's answers; other managers their own country's. */
  private managementWhere(actor: AuthenticatedUser): Prisma.AiPreparedAnswerWhereInput {
    return actor.role === 'Super Admin' ? {} : { countryNodeId: actor.countryNodeId };
  }

  async list(actor: AuthenticatedUser, status?: PreparedStatus) {
    this.assertManager(actor);
    const answers = await this.prisma.aiPreparedAnswer.findMany({
      where: { ...this.managementWhere(actor), ...(status ? { status } : {}) },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
      take: 300,
      omit: { questionEmbeddings: true },
    });
    // A cited document that has since been superseded, withdrawn or unapproved stops the answer being served.
    const documentIds = [...new Set(answers.flatMap((answer) => this.citationsOf(answer).map((citation) => citation.documentId)))];
    const current = new Set((await this.prisma.ragDocument.findMany({
      where: { id: { in: documentIds }, status: 'ACTIVE', approvalStatus: 'APPROVED', supersededById: null },
      select: { id: true },
    })).map((document) => document.id));
    return answers.map((answer) => {
      const citations = this.citationsOf(answer);
      return { ...answer, citations, outdatedDocuments: [...new Set(citations.filter((citation) => !current.has(citation.documentId)).map((citation) => citation.documentTitle))] };
    });
  }

  async saveDraft(actor: AuthenticatedUser, input: { question: string; alternatives: string[]; grounded: GroundedAnswer; runId: string; replaceId?: string }) {
    const data = {
      question: input.question.trim(),
      alternatives: phrasingsOf(input.question, input.alternatives).slice(1),
      answer: input.grounded.answer,
      citations: toPreparedCitations(input.grounded.citations) as unknown as Prisma.InputJsonValue,
      groundingStatus: input.grounded.groundingStatus,
      confidence: input.grounded.confidence as unknown as Prisma.InputJsonValue,
      limitations: input.grounded.limitations,
      sourceRunId: input.runId,
      status: 'DRAFT',
      questionEmbeddings: Prisma.DbNull,
      reviewedBy: null,
      reviewedAt: null,
      reviewComment: null,
    };
    let saved: AiPreparedAnswer;
    if (input.replaceId) {
      const existing = await this.findManaged(actor, input.replaceId);
      if (!['DRAFT', 'REJECTED'].includes(existing.status)) throw new BadRequestException('Only a draft or rejected answer can be prepared again; retire an approved answer first.');
      // Whoever prepares it again is its preparer, so they in turn cannot approve it.
      saved = await this.prisma.aiPreparedAnswer.update({ where: { id: existing.id }, data: { ...data, createdBy: actor.userId } });
    } else {
      saved = await this.prisma.aiPreparedAnswer.create({ data: { ...data, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, createdBy: actor.userId } });
    }
    await this.audit.recordActor(actor, { action: input.replaceId ? 'ai.prepared_answer.regenerate' : 'ai.prepared_answer.create', resourceType: 'AiPreparedAnswer', resourceId: saved.id, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { question: saved.question, runId: input.runId, groundingStatus: saved.groundingStatus, citationCount: input.grounded.citations.length } });
    return { ...saved, questionEmbeddings: undefined, citations: this.citationsOf(saved), outdatedDocuments: [] as string[] };
  }

  /** Alternatives can change at any time (an approved answer's vectors are rebuilt); the question only on a draft. */
  async update(actor: AuthenticatedUser, id: string, input: { question?: string; alternatives?: string[] }) {
    const existing = await this.findManaged(actor, id);
    if (input.question !== undefined && input.question.trim() !== existing.question && existing.status !== 'DRAFT') throw new BadRequestException('The question of an approved answer cannot change; add it as an alternative instead.');
    const question = input.question?.trim() || existing.question;
    const alternatives = phrasingsOf(question, input.alternatives ?? existing.alternatives).slice(1);
    const questionEmbeddings = existing.status === 'APPROVED' ? await this.vectorsFor([question, ...alternatives]) : null;
    const saved = await this.prisma.aiPreparedAnswer.update({
      where: { id },
      data: { question, alternatives, ...(existing.status === 'APPROVED' ? { questionEmbeddings: questionEmbeddings ?? Prisma.DbNull } : {}) },
      omit: { questionEmbeddings: true },
    });
    await this.audit.recordActor(actor, { action: 'ai.prepared_answer.update', resourceType: 'AiPreparedAnswer', resourceId: id, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { question, alternatives } });
    return { ...saved, citations: this.citationsOf(saved) };
  }

  async review(actor: AuthenticatedUser, id: string, decision: PreparedDecision, comment?: string) {
    const existing = await this.findManaged(actor, id);
    const citations = this.citationsOf(existing);
    const blocker = reviewBlocker({ status: existing.status, createdBy: existing.createdBy, groundingStatus: existing.groundingStatus, citationCount: citations.length }, actor.userId, decision);
    if (blocker) throw new BadRequestException(blocker);
    // Vectors let reworded questions match; without embeddings only the exact phrasings do.
    const questionEmbeddings = decision === 'APPROVED' ? await this.vectorsFor(phrasingsOf(existing.question, existing.alternatives)) : null;
    const saved = await this.prisma.aiPreparedAnswer.update({
      where: { id },
      data: { status: decision, reviewedBy: actor.userId, reviewedAt: new Date(), reviewComment: comment?.trim() || null, ...(decision === 'APPROVED' ? { questionEmbeddings: questionEmbeddings ?? Prisma.DbNull } : {}) },
      omit: { questionEmbeddings: true },
    });
    await this.audit.recordActor(actor, { action: `ai.prepared_answer.${decision.toLowerCase()}`, resourceType: 'AiPreparedAnswer', resourceId: id, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { question: existing.question, comment: comment ?? null, embedded: Boolean(questionEmbeddings) } });
    return { ...saved, citations };
  }

  /**
   * The approved answer for a chat message, if one matches and every document it cites is still approved, current
   * and visible to the person asking. Also returns the message's embedding, so retrieval need not compute it again.
   */
  async findMatch(actor: AuthenticatedUser, message: string): Promise<{ answer: AiPreparedAnswer; match: PreparedMatch } | { answer: null; vector: number[] | null }> {
    const candidates = await this.prisma.aiPreparedAnswer.findMany({
      where: { status: 'APPROVED' },
      orderBy: { reviewedAt: 'desc' },
      take: MAX_CANDIDATES,
      select: { id: true, question: true, alternatives: true, questionEmbeddings: true },
    });
    if (!candidates.length) return { answer: null, vector: null };
    const prepared = candidates.map((candidate) => ({ id: candidate.id, phrasings: phrasingsOf(candidate.question, candidate.alternatives), vectors: storedVectors(candidate.questionEmbeddings) }));
    let match = bestPreparedMatch(message, null, prepared);
    let vector: number[] | null = null;
    if (!match && prepared.some((candidate) => candidate.vectors)) {
      vector = (await this.embeddings.embed([message]))?.[0] ?? null;
      match = bestPreparedMatch(message, vector, prepared);
    }
    if (!match) return { answer: null, vector };
    const answer = await this.prisma.aiPreparedAnswer.findUnique({ where: { id: match.id } });
    if (!answer || !(await this.citationsServable(actor, this.citationsOf(answer)))) return { answer: null, vector };
    return { answer, match };
  }

  /** Saves the question and the prepared answer in the conversation, with its citations; nothing is charged. */
  async serve(actor: AuthenticatedUser, input: { message: string }, existingId: string | null, conversationId: string, answer: AiPreparedAnswer, match: PreparedMatch) {
    const citations = this.citationsOf(answer);
    const askedAt = new Date();
    const message = await this.prisma.$transaction(async (tx) => {
      if (existingId) await tx.aiConversation.update({ where: { id: conversationId }, data: { updatedAt: askedAt } });
      else await tx.aiConversation.create({ data: { id: conversationId, ...scopeOf(actor), title: input.message.slice(0, 80) } });
      await tx.aiMessage.create({ data: { conversationId, role: 'user', content: input.message, createdAt: askedAt } });
      await tx.aiPreparedAnswer.update({ where: { id: answer.id }, data: { timesServed: { increment: 1 }, lastServedAt: askedAt } });
      return tx.aiMessage.create({
        data: {
          conversationId,
          createdAt: new Date(askedAt.getTime() + 1),
          role: 'assistant',
          content: answer.answer,
          metadata: {
            question: input.message, runId: null, kind: 'PREPARED', preparedAnswerId: answer.id, preparedQuestion: answer.question,
            matchedVia: match.via, matchScore: Math.round(match.score * 1000) / 1000, approvedAt: answer.reviewedAt?.toISOString() ?? null,
            groundingStatus: answer.groundingStatus, confidence: answer.confidence, limitations: answer.limitations, sourceCount: citations.length,
          } as unknown as Prisma.InputJsonValue,
          citations: { create: citations.map((citation) => ({ ...citation, paragraphRefs: citation.paragraphRefs })) },
        },
        include: { citations: { orderBy: { marker: 'asc' } } },
      });
    });
    await this.audit.recordActor(actor, { action: 'ai.chat.prepared_answer', resourceType: 'AiMessage', resourceId: message.id, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { conversationId, preparedAnswerId: answer.id, matchedVia: match.via, matchScore: match.score, citedDocuments: [...new Set(citations.map((citation) => citation.documentId))] } });
    return { conversationId, runId: null, message };
  }

  private async findManaged(actor: AuthenticatedUser, id: string): Promise<AiPreparedAnswer> {
    this.assertManager(actor);
    const answer = await this.prisma.aiPreparedAnswer.findFirst({ where: { id, ...this.managementWhere(actor) } });
    if (!answer) throw new NotFoundException('Prepared answer not found');
    return answer;
  }

  private citationsOf(answer: Pick<AiPreparedAnswer, 'citations'>): PreparedCitation[] {
    return Array.isArray(answer.citations) ? answer.citations as unknown as PreparedCitation[] : [];
  }

  /** Every cited document approved, current and visible to this person, and every cited passage still stored. */
  private async citationsServable(actor: AuthenticatedUser, citations: PreparedCitation[]): Promise<boolean> {
    if (!citations.length) return false;
    const documentIds = [...new Set(citations.map((citation) => citation.documentId))];
    const chunkIds = [...new Set(citations.map((citation) => citation.chunkId))];
    const [documents, chunks] = await Promise.all([
      this.prisma.ragDocument.count({ where: { id: { in: documentIds }, status: 'ACTIVE', approvalStatus: 'APPROVED', supersededById: null, ...ragVisibilityWhere(actor) } }),
      this.prisma.ragChunk.count({ where: { id: { in: chunkIds } } }),
    ]);
    return documents === documentIds.length && chunks === chunkIds.length;
  }

  private async vectorsFor(phrasings: string[]): Promise<number[][] | null> {
    const vectors = await this.embeddings.embed(phrasings);
    if (!vectors && this.embeddings.enabled) this.logger.warn('Prepared answer saved without question embeddings; only exact phrasings will match it.');
    return vectors;
  }
}
