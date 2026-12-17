import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Response } from 'express';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/identity.service';
import { detectDocumentType } from '../kyc/kyc.service';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma.service';
import { loadAgreementCover } from './agreement-cover';
import { buildInvestmentAgreement, investmentAgreementNumber, renderInvestmentAgreementPdf } from './investment-agreement';
import { ORDER_DETAIL_ROLES } from './investments.service';

/** Sends a generated or uploaded agreement PDF to open in the browser. */
export const sendPdf = (response: Response, result: { filename: string; buffer: Buffer }) => response.set({ 'Content-Type': 'application/pdf', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `inline; filename="${result.filename}"` }).send(result.buffer);

const SIGNED_COPY_MAX_BYTES = 20 * 1024 * 1024;
/** Who checks an investor's signed agreement: a Legal Officer of the pool's country outside the organisation running it. */
export const INVESTMENT_AGREEMENT_CHECKERS = ['Legal Officer', 'Super Admin'] as const;

/** Why this person may not check the order's signed copy, or null when they may. */
export function agreementCheckBlocker(actor: AuthenticatedUser, order: { investorUserId: string; organisationId: string; countryNodeId: string }): string | null {
  if (!(INVESTMENT_AGREEMENT_CHECKERS as readonly string[]).includes(actor.role)) return 'Only a Legal Officer checks signed investment agreements.';
  if (order.investorUserId === actor.userId) return 'You cannot check your own investment agreement.';
  if (actor.role === 'Super Admin') return null;
  if (actor.countryNodeId !== order.countryNodeId) return 'This investment is outside your country.';
  if (actor.organisationId === order.organisationId) return 'Your organisation runs this pool, so a Legal Officer outside it must check the agreement.';
  return null;
}

/**
 * The investor's investment agreement for each order: the platform generates it, the investor signs it on paper
 * and uploads the scan, and a Legal Officer checks the scan. Finance confirms the payment only after that
 * (InvestmentsService.settle).
 */
@Injectable()
export class InvestmentAgreementsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, @Optional() private readonly notifications?: NotificationService) {}

  /** The order, if this person may see its agreement: the investor, the platform's order staff and Legal of its country. */
  private async visibleOrder(actor: AuthenticatedUser, orderId: string) {
    const order = await this.prisma.investmentOrder.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Investment order not found.');
    if (order.investorUserId === actor.userId) return order;
    const staff = ORDER_DETAIL_ROLES.has(actor.role) && (actor.role === 'Super Admin' || actor.countryNodeId === order.countryNodeId);
    if (staff || agreementCheckBlocker(actor, order) === null) return order;
    throw new NotFoundException('Investment order not found.');
  }

  /** The agreement for the order as a PDF to print and sign, filled in from the order, the pool and the investor's KYC. */
  async agreementPdf(actor: AuthenticatedUser, orderId: string) {
    const order = await this.visibleOrder(actor, orderId);
    if (!order.akadTermsId) throw new BadRequestException('This order has no akad terms, so it has no investment agreement.');
    const [terms, pool, kyc, account] = await Promise.all([
      this.prisma.poolAkadTerms.findUniqueOrThrow({ where: { id: order.akadTermsId } }),
      this.prisma.wealthPool.findUniqueOrThrow({ where: { poolId: order.poolId }, include: { project: { select: { projectName: true } }, organisation: { select: { name: true, registrationNumber: true, registeredAddress: true } }, countryNode: { select: { name: true } } } }),
      this.prisma.kycApplication.findFirst({ where: { userId: order.investorUserId, status: 'APPROVED' }, orderBy: { createdAt: 'desc' }, select: { fullName: true, idDocumentType: true, idDocumentNumberLast4: true, residentialAddress: true } }),
      this.prisma.collectionAccount.findUnique({ where: { countryNodeId: order.countryNodeId } }),
    ]);
    const investorName = kyc?.fullName || (await this.prisma.user.findUnique({ where: { id: order.investorUserId }, select: { name: true } }))?.name || 'Investor';
    const layout = buildInvestmentAgreement({
      orderNumber: order.orderNumber,
      orderPlacedAt: order.createdAt,
      amount: Number(order.amount),
      currency: order.currency,
      investor: { name: investorName, idDocumentType: kyc?.idDocumentType ?? '', idLast4: kyc?.idDocumentNumberLast4 ?? null, address: kyc?.residentialAddress ?? '' },
      manager: { name: pool.organisation.name, registrationNumber: pool.organisation.registrationNumber, address: pool.organisation.registeredAddress },
      pool: { name: pool.poolName, minimumRaise: pool.minimumRaise === null ? null : Number(pool.minimumRaise), closesAt: pool.closesAt, indicativeExpectedReturn: Number(pool.indicativeExpectedReturn) },
      projectName: pool.project.projectName,
      countryName: pool.countryNode.name,
      akad: { type: terms.akadType, version: terms.version, investorProfitSharePct: Number(terms.investorProfitSharePct), termsText: terms.termsText, termsHash: terms.termsHash },
      trustAccount: account ? { bankName: account.bankName, accountName: account.accountName, accountNumber: account.accountNumber } : null,
    });
    const buffer = await renderInvestmentAgreementPdf(layout, order.orderNumber);
    return { filename: `${investmentAgreementNumber(order.orderNumber)}.pdf`, buffer };
  }

  /** The order's uploaded copies, newest first, without the files. */
  async copies(actor: AuthenticatedUser, orderId: string) {
    const order = await this.visibleOrder(actor, orderId);
    const copies = await this.prisma.investmentAgreementCopy.findMany({ where: { orderId }, orderBy: { uploadedAt: 'desc' }, omit: { pdf: true } });
    const cover = (await loadAgreementCover(this.prisma, [{ ...order, agreementCopies: copies }])).get(order.id);
    return { orderId, agreementNumber: investmentAgreementNumber(order.orderNumber), status: cover!.status, coveredBy: cover!.coveredBy, canCheck: copies.some((copy) => copy.status === 'PENDING') && agreementCheckBlocker(actor, order) === null, copies };
  }

  /** The investor uploads the scan of the agreement they signed on paper; one copy waits for Legal at a time. */
  async uploadSignedCopy(actor: AuthenticatedUser, orderId: string, file: Express.Multer.File | undefined) {
    const order = await this.prisma.investmentOrder.findUnique({ where: { id: orderId }, include: { pool: { select: { poolName: true } } } });
    if (!order || order.investorUserId !== actor.userId) throw new NotFoundException('Investment order not found.');
    if (order.status !== 'PENDING') throw new BadRequestException('The signed agreement is uploaded while the order is waiting for payment.');
    // A later order in a pool the investor already signed for is covered by that agreement.
    const cover = (await loadAgreementCover(this.prisma, [{ ...order, agreementCopies: await this.prisma.investmentAgreementCopy.findMany({ where: { orderId }, orderBy: { uploadedAt: 'desc' }, select: { status: true } }) }])).get(orderId);
    if (cover?.status === 'COVERED') throw new BadRequestException(`Your signed agreement for this pool (order ${cover.coveredBy}) already covers this order; there is nothing to upload.`);
    if (cover?.status === 'COVERED_PENDING') throw new BadRequestException(`Upload the signed agreement on order ${cover.coveredBy}; it covers this order too.`);
    if (!file?.buffer?.length) throw new BadRequestException('Choose the PDF of the signed agreement.');
    if (file.size > SIGNED_COPY_MAX_BYTES) throw new BadRequestException('The file is larger than 20 MB. Scan in black and white or at a lower resolution.');
    if (detectDocumentType(file.buffer) !== 'application/pdf') throw new BadRequestException('The signed agreement must be a PDF: scan every page into one PDF file.');
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const fileName = (file.originalname || `${investmentAgreementNumber(order.orderNumber)}-signed.pdf`).replace(/[^\w.\- ]/g, '_').slice(0, 120);
    const copy = await this.prisma.$transaction(async (tx) => {
      if (await tx.investmentAgreementCopy.count({ where: { orderId, status: { in: ['PENDING', 'ACCEPTED'] } } })) throw new ConflictException('Your signed agreement is already with Legal or accepted.');
      const created = await tx.investmentAgreementCopy.create({ data: { orderId, countryNodeId: order.countryNodeId, fileName, pdf: new Uint8Array(file.buffer), sha256, uploadedBy: actor.userId }, omit: { pdf: true } });
      await this.audit.recordActor(actor, { action: 'investment.agreement.uploaded', resourceType: 'InvestmentOrder', resourceId: orderId, organisationId: order.organisationId, countryNodeId: order.countryNodeId, metadata: { copyId: created.id, sha256, fileName } }, tx);
      return created;
    });
    await this.notifyLegal(order, copy.id);
    return this.copies(actor, orderId);
  }

  /** The file of one uploaded copy, for whoever can see the order's agreement. */
  async copyFile(actor: AuthenticatedUser, orderId: string, copyId: string) {
    const order = await this.visibleOrder(actor, orderId);
    const copy = await this.prisma.investmentAgreementCopy.findFirst({ where: { id: copyId, orderId }, select: { fileName: true, pdf: true } });
    if (!copy) throw new NotFoundException('Signed copy not found.');
    await this.audit.recordActor(actor, { action: 'investment.agreement.opened', resourceType: 'InvestmentOrder', resourceId: orderId, organisationId: order.organisationId, countryNodeId: order.countryNodeId, metadata: { copyId } });
    return { filename: copy.fileName, buffer: Buffer.from(copy.pdf) };
  }

  /** Signed copies waiting for this Legal Officer, oldest first. */
  async queue(actor: AuthenticatedUser) {
    if (!(INVESTMENT_AGREEMENT_CHECKERS as readonly string[]).includes(actor.role)) throw new ForbiddenException('Only a Legal Officer checks signed investment agreements.');
    const scope = actor.role === 'Super Admin' ? {} : { countryNodeId: actor.countryNodeId, order: { organisationId: { not: actor.organisationId }, investorUserId: { not: actor.userId } } };
    const copies = await this.prisma.investmentAgreementCopy.findMany({
      where: { status: 'PENDING', ...scope },
      orderBy: { uploadedAt: 'asc' },
      take: 100,
      omit: { pdf: true },
      include: { order: { select: { id: true, orderNumber: true, amount: true, currency: true, investorUserId: true, createdAt: true, pool: { select: { poolName: true, project: { select: { projectName: true } } } } } } },
    });
    const investors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(copies.map((copy) => copy.order.investorUserId))] } }, select: { id: true, name: true } });
    const names = new Map(investors.map((investor) => [investor.id, investor.name]));
    return copies.map((copy) => ({ ...copy, agreementNumber: investmentAgreementNumber(copy.order.orderNumber), investorName: names.get(copy.order.investorUserId) ?? null }));
  }

  /**
   * Legal's check of the signed copy against the generated agreement. Accepted: Finance may confirm the payment.
   * Rejected, with the reason: the investor signs again if needed and uploads a new copy.
   */
  async decide(actor: AuthenticatedUser, copyId: string, input: { decision: 'ACCEPT' | 'REJECT'; note?: string; confirmed?: boolean }) {
    const copy = await this.prisma.investmentAgreementCopy.findUnique({ where: { id: copyId }, omit: { pdf: true }, include: { order: { include: { pool: { select: { poolName: true } } } } } });
    if (!copy || copy.status !== 'PENDING') throw new BadRequestException('This signed agreement is not waiting for a check.');
    const blocked = agreementCheckBlocker(actor, copy.order);
    if (blocked) throw new ForbiddenException(blocked);
    if (copy.order.status !== 'PENDING') throw new BadRequestException(`The order is ${copy.order.status.toLowerCase()}, so its agreement no longer needs checking.`);
    const accept = input.decision === 'ACCEPT';
    const note = input.note?.trim() || null;
    if (!accept && (!note || note.length < 5)) throw new BadRequestException('Say what is wrong with the signed agreement, so the investor can fix it.');
    if (accept && !input.confirmed) throw new BadRequestException('Confirm every page is there, matches the agreement for this order, and is signed by the investor and a witness.');
    await this.prisma.$transaction(async (tx) => {
      const decided = await tx.investmentAgreementCopy.updateMany({ where: { id: copyId, status: 'PENDING' }, data: { status: accept ? 'ACCEPTED' : 'REJECTED', reviewedBy: actor.userId, reviewedByName: actor.name, reviewedAt: new Date(), reviewNote: note } });
      if (!decided.count) throw new ConflictException('Someone else checked this signed agreement first. Reload.');
      await this.audit.recordActor(actor, { action: accept ? 'investment.agreement.accepted' : 'investment.agreement.rejected', resourceType: 'InvestmentOrder', resourceId: copy.orderId, organisationId: copy.order.organisationId, countryNodeId: copy.order.countryNodeId, metadata: { copyId, sha256: copy.sha256, note } }, tx);
    });
    const order = copy.order;
    await this.notifications?.notifyUsers([order.investorUserId], accept
      ? { type: 'INVESTMENT', title: 'Investment agreement accepted', message: `Legal accepted your signed agreement for order ${order.orderNumber} (${order.pool.poolName}). Your investment counts once Finance confirms your transfer.`, resourceType: 'InvestmentOrder', resourceId: order.id, dedupeKey: `investment-agreement:${copyId}:accepted` }
      : { type: 'INVESTMENT', title: 'Signed agreement not accepted', message: `Legal could not accept your signed agreement for order ${order.orderNumber}: ${note}. Sign it again if needed and upload the new scan.`, resourceType: 'InvestmentOrder', resourceId: order.id, dedupeKey: `investment-agreement:${copyId}:rejected` });
    if (accept) {
      await this.notifications?.notifyRoles(['Finance_Officer'], { countryNodeId: order.countryNodeId }, { type: 'SETTLEMENT', title: 'Investment agreement accepted', message: `Order ${order.orderNumber} (${order.pool.poolName}) has its signed agreement accepted. Confirm the payment once the transfer is in the trust account.`, resourceType: 'InvestmentOrder', resourceId: order.id, dedupeKey: `investment-agreement:${copyId}:finance` });
    }
    return this.copies(actor, copy.orderId);
  }

  /** Tells the country's Legal Officers outside the organisation running the pool that a signed agreement waits. */
  private async notifyLegal(order: { id: string; orderNumber: string; organisationId: string; countryNodeId: string; investorUserId: string; pool: { poolName: string } }, copyId: string) {
    if (!this.notifications) return;
    const officers = await this.prisma.userRoleAssignment.findMany({ where: { role: 'Legal_Officer', isActive: true, countryNodeId: order.countryNodeId, organisationId: { not: order.organisationId }, userId: { not: order.investorUserId } }, select: { userId: true, organisationId: true } });
    await Promise.all([...new Map(officers.map((officer) => [officer.userId, officer])).values()].map((officer) => this.notifications!.enqueue({
      recipientUserId: officer.userId, organisationId: officer.organisationId, countryNodeId: order.countryNodeId, type: 'AGREEMENT',
      title: 'Investment agreement to check', message: `An investor uploaded the signed agreement for order ${order.orderNumber} (${order.pool.poolName}). Check it against the agreement for the order.`,
      resourceType: 'InvestmentOrder', resourceId: order.id, dedupeKey: `investment-agreement:${copyId}:legal:${officer.userId}`,
    }).catch(() => undefined)));
  }
}
