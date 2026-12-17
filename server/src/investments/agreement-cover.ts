import { PrismaService } from '../prisma.service';
import { agreementStatus, InvestmentAgreementStatus } from './investment-agreement';

/**
 * One signed investment agreement per investor, pool and akad terms version. The agreement covers the order it was
 * signed for and every later order of the same investor in the same pool under the same akad terms, so a top-up
 * needs only the online acceptance of the akad terms (recorded with each order). When the pool's akad terms change
 * (a new version), the next order needs a new signed agreement.
 */
export interface CoverOrder {
  id: string;
  orderNumber: string;
  investorUserId: string;
  poolId: string;
  akadTermsId: string | null;
  createdAt: Date;
  status: string;
  agreementRequired: boolean;
}
export interface CoverCopy { status: string }
export interface AgreementCover { status: InvestmentAgreementStatus; coveredBy: string | null }

/** Orders that can carry or share an agreement: not cancelled, placed under the agreement rules, with akad terms. */
const counts = (order: CoverOrder) => order.status !== 'CANCELLED' && order.agreementRequired && Boolean(order.akadTermsId);
const sameAgreement = (a: CoverOrder, b: CoverOrder) => a.id !== b.id && a.investorUserId === b.investorUserId && a.poolId === b.poolId && a.akadTermsId === b.akadTermsId;

/**
 * Where an order's agreement stands, given the investor's other orders in the same pool (with their copies):
 * - its own signed copy accepted: ACCEPTED;
 * - another order's agreement for the same pool and akad terms accepted: COVERED (no new agreement);
 * - its own copy with Legal or rejected: WITH_LEGAL or REJECTED, as before;
 * - an earlier order for the same pool and akad terms still has its agreement in progress: COVERED_PENDING
 *   (the investor signs that one; this order is covered once Legal accepts it);
 * - otherwise this is the first order: TO_UPLOAD.
 */
export function agreementCover(order: CoverOrder, copies: CoverCopy[], others: Array<CoverOrder & { copies: CoverCopy[] }>): AgreementCover {
  const own = agreementStatus(order, copies);
  if (own === 'ACCEPTED' || own === 'NOT_REQUIRED' || !counts(order)) return { status: own, coveredBy: null };
  const siblings = others.filter((other) => counts(other) && sameAgreement(order, other)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const accepted = siblings.find((other) => other.copies.some((copy) => copy.status === 'ACCEPTED'));
  if (accepted) return { status: 'COVERED', coveredBy: accepted.orderNumber };
  if (own !== 'TO_UPLOAD') return { status: own, coveredBy: null };
  const lead = siblings.find((other) => other.createdAt < order.createdAt);
  if (lead) return { status: 'COVERED_PENDING', coveredBy: lead.orderNumber };
  return { status: own, coveredBy: null };
}

/** True when Finance may confirm the order's payment as far as the agreement goes. */
export const agreementSettled = (status: InvestmentAgreementStatus) => status === 'ACCEPTED' || status === 'COVERED' || status === 'NOT_REQUIRED';


/**
 * Works out the agreement status of a batch of orders, loading each investor's other orders in the same pools once.
 * Returns a map from order id to its cover.
 */
export async function loadAgreementCover(prisma: PrismaService, orders: Array<CoverOrder & { agreementCopies?: CoverCopy[] }>): Promise<Map<string, AgreementCover>> {
  const result = new Map<string, AgreementCover>();
  const needed = orders.filter(counts);
  const others = needed.length
    ? await prisma.investmentOrder.findMany({
      where: { investorUserId: { in: [...new Set(needed.map((o) => o.investorUserId))] }, poolId: { in: [...new Set(needed.map((o) => o.poolId))] }, status: { not: 'CANCELLED' }, agreementRequired: true },
      select: { id: true, orderNumber: true, investorUserId: true, poolId: true, akadTermsId: true, createdAt: true, status: true, agreementRequired: true, agreementCopies: { select: { status: true } } },
    })
    : [];
  const siblings = others.map(({ agreementCopies, ...rest }) => ({ ...rest, copies: agreementCopies }));
  for (const order of orders) result.set(order.id, agreementCover(order, order.agreementCopies ?? [], siblings));
  return result;
}
