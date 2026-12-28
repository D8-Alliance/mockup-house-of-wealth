import { apiFetch } from './apiFetch';
import { authService } from '../auth/services/authService';
import { PDPApplication } from '../pdp/pdpTypes';
import { AdminAIAnalyticsSummary } from '../ai/monetisation/aiMonetisationTypes';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || `http://${window.location.hostname}:3001`;

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  // Keycloak tokens last 5 minutes; a phone app back from the background may hold an expired one.
  await authService.ensureFreshSession().catch(() => false);
  const token = authService.getAuthState().session?.token;
  const isFormData = options.body instanceof FormData;
  let response: Response;
  try {
    response = await apiFetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error(`Backend API tidak dapat dicapai di ${API_BASE_URL}. Pastikan server sedang berjalan.`);
  }

  if (!response.ok) {
    const text = await response.text();
    // Nest and demo mode send {"message": "..."}; throw the readable message, so screens that show
    // error.message directly do not print raw JSON. apiErrorMessage() accepts both forms.
    let message = text;
    try {
      const parsed = JSON.parse(text) as { message?: string | string[] };
      if (Array.isArray(parsed.message)) message = parsed.message.join('; ');
      else if (typeof parsed.message === 'string') message = parsed.message;
    } catch {
      // Not JSON: keep the text as it is.
    }
    throw new Error(message || `API request failed with status ${response.status}`);
  }

  // Nest sends an empty body when a handler returns null (e.g. "no KYC application yet").
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

export interface BackendFinancialAccount {
  id: string;
  accountCode: string;
  accountType: string;
  ownerType: string;
  ownerId: string;
  currency: string;
  status: string;
}

export interface BackendLedgerTransaction {
  id: string;
  transactionNumber: string;
  transactionType: string;
  referenceType: string;
  referenceId: string;
  currency: string;
  description: string;
  status: string;
  createdAt: string;
  entries: Array<{ id: string; accountId: string; direction: 'DEBIT' | 'CREDIT'; amount: string | number; currency: string; description?: string | null; account?: { accountCode: string; ownerType: string; ownerId: string } }>;
}

export interface BackendInvestmentOrder {
  id: string;
  orderNumber: string;
  poolId: string;
  projectId: string;
  investorUserId: string;
  amount: string | number;
  currency: string;
  status: string;
  createdAt: string;
  settledAt?: string | null;
  cancelledAt?: string | null;
  paymentReference?: string | null;
  /** The investor's organisation is in the same corporate group as the organisation running the project. */
  relatedParty?: boolean;
  /** The pool's name, sent with the investor's own orders (a full pool is no longer listed to them). */
  pool?: { poolName: string };
  /** When the investor accepted the akad terms, and the terms themselves (sent with an investor's own orders). */
  akadAcceptedAt?: string | null;
  akadTerms?: { id: string; version: number; akadType: string; investorProfitSharePct: number | string; termsText: string; termsHash: string } | null;
  /** True for orders placed since investment agreements exist: the investor uploads the signed agreement. */
  agreementRequired?: boolean;
  /** The investment agreement the investor signs on paper: NOT_REQUIRED for orders placed before agreements existed. */
  agreementStatus?: InvestmentAgreementStatus;
  /** Why Legal did not accept the latest signed copy. */
  agreementNote?: string | null;
  /** The order whose signed agreement covers this one (COVERED or COVERED_PENDING). */
  agreementCoveredBy?: string | null;
}

/** COVERED: the investor's accepted agreement on an earlier order in the same pool, under the same akad terms, covers
 * this order; COVERED_PENDING: that agreement is still being signed or checked. */
export type InvestmentAgreementStatus = 'NOT_REQUIRED' | 'TO_UPLOAD' | 'WITH_LEGAL' | 'REJECTED' | 'ACCEPTED' | 'COVERED' | 'COVERED_PENDING';

export interface InvestmentAgreementCopy {
  id: string;
  orderId: string;
  fileName: string;
  sha256: string;
  uploadedAt: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
}

export interface InvestmentAgreementCopies {
  orderId: string;
  agreementNumber: string;
  status: InvestmentAgreementStatus;
  canCheck: boolean;
  copies: InvestmentAgreementCopy[];
}

/** A signed investment agreement waiting for a Legal Officer. */
export interface InvestmentAgreementQueueItem extends InvestmentAgreementCopy {
  agreementNumber: string;
  investorName: string | null;
  order: { id: string; orderNumber: string; amount: number | string; currency: string; createdAt: string; pool: { poolName: string; project: { projectName: string } } };
}

/** A beneficiary as the server keeps it; the identity number comes back masked only. */
export interface BackendBeneficiary {
  id: string;
  name: string;
  relation: string;
  distributionType: string;
  allocationPercent: number | null;
  email: string | null;
  phone: string | null;
  identityNumberMasked: string | null;
  payoutMethod: string;
  isPrimary: boolean;
  hibahIjabAt: string | null;
  hibahQabulStatus: 'AWAITING' | 'ACCEPTED' | 'DECLINED' | null;
  hibahQabulAt: string | null;
  /** The qabul link: when it was last sent and until when it works; who answered, and whether as guardian. */
  hibahQabulSentAt?: string | null;
  hibahQabulExpiresAt?: string | null;
  hibahQabulBy?: string | null;
  hibahQabulAsGuardian?: boolean | null;
  /** A wasiyyah that holds only if the other heirs agree after the death. */
  heirConsentRequired?: boolean;
}

/** The owner's executor (wasi) or administrator (server/src/estate). */
export interface EstateExecutorInput { name: string; kind: 'INDIVIDUAL' | 'AMANAH_RAYA' | 'TRUST_COMPANY' | 'LAWYER'; relation?: string; email?: string; phone?: string; identityNumber?: string; isPrimary?: boolean }
export interface EstateExecutor extends Omit<EstateExecutorInput, 'identityNumber'> { id: string; identityNumberMasked: string | null; isPrimary: boolean; relation?: string; email?: string; phone?: string }

export interface EstateSettlementPlan { holdings: Array<{ poolId: string; recipients: Array<{ userId: string; sharePct: number }> }>; note: string }
export type EstateCaseStatus = 'REPORTED' | 'REJECTED' | 'DEATH_VERIFIED' | 'DOCUMENTS_VERIFIED' | 'PLAN_SUBMITTED' | 'SETTLED';
export interface EstateCaseSummary { id: string; caseNumber: string; deceasedUserId: string; deceasedName: string; countryNodeId: string; status: EstateCaseStatus; dateOfDeath: string; reporterName: string; reporterRelation: string; createdAt: string; settledAt: string | null }
export interface EstateCaseFile extends Omit<EstateCaseSummary, 'deceasedName'> {
  reporterKind: string; reporterEmail: string | null; reporterPhone: string | null; rejectedReason: string | null;
  planBy: string | null; plan: EstateSettlementPlan | null;
  history: Array<{ at: string; byName: string; action: string; note?: string }>;
  documents: Array<{ id: string; documentType: string; fileName: string; fileSize: number; sha256: string; uploadedBy: string; createdAt: string }>;
  consents: Array<{ id: string; beneficiaryId: string; heirName: string; heirRelation: string; decision: string; note: string; createdAt: string }>;
  deceased: { id: string; name: string; email: string; frozen: boolean; deceasedAt: string | null } | null;
  instructions: null | {
    framework: string | null;
    beneficiaries: Array<{ id: string; name: string; relation: string; distributionType: string; allocationPercent: number | null; email: string | null; phone: string | null; identityNumberMasked: string | null; payoutMethod: string; hibahQabulStatus: string | null; heirConsentRequired: boolean }>;
    executors: Array<{ id: string; name: string; kind: string; relation: string | null; email: string | null; phone: string | null; identityNumberMasked: string | null; isPrimary: boolean }>;
  };
  holdings: Array<{ poolId: string; poolName: string; poolStatus: string; currency: string; capital: number; profitUnpaid: number }>;
  estateAccounts: Array<{ id: string; provider: string; maskedReference: string; accountHolder: string | null; status: string; currency: string | null }>;
}

/** What the hibah recipient sees on the qabul link (no sign-in). */
export interface HibahOffer {
  donorName: string;
  recipientName: string;
  relation: string;
  allocationPercent: number | null;
  ijabAt: string | null;
  status: 'AWAITING' | 'ACCEPTED' | 'DECLINED';
  expiresAt: string | null;
}

export interface SaveBeneficiaryInput {
  name: string;
  relation: string;
  distributionType: string;
  allocationPercent?: number;
  email?: string;
  phone?: string;
  /** Left out on an edit to keep the stored number. */
  identityNumber?: string;
  payoutMethod: string;
  isPrimary?: boolean;
  ijabConfirmed?: boolean;
  /** Wasiyyah to a faraid heir or above one-third: kept only if the heirs agree after death. */
  heirConsentAcknowledged?: boolean;
}

/** An investor transfer waiting for Finance to match it to the bank. */
export interface SettlementQueueOrder extends BackendInvestmentOrder {
  investorName: string | null;
  pool: { poolName: string; project: { projectName: string } };
}

/** A settled order in a pool that missed its minimum, waiting for Finance to return the money. */
export interface RefundQueueOrder extends BackendInvestmentOrder {
  investorName: string | null;
  pool: { poolName: string; minimumRaise: number | string | null; project: { projectName: string } };
}

export interface BackendPoolAkadTerms {
  id: string;
  version: number;
  akadType: string;
  investorProfitSharePct: number | string;
  termsText: string;
  createdAt: string;
}

/** A pool with what it has raised so far, and its current akad terms. */
export interface BackendPoolDetail extends BackendPool {
  raisedAmount: number;
  /** Confirmed money from entities of the project organisation's own corporate group. */
  relatedPartyAmount?: number;
  targetAmount: number;
  akadTerms: BackendPoolAkadTerms | null;
}

export interface BackendNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  resourceType?: string | null;
  resourceId?: string | null;
  readAt?: string | null;
  createdAt: string;
}

export const apiClient = {
  getDashboardSummary: () => request<DashboardSummary>('/dashboard/summary'),
  getNetworkOverview: () => request<NetworkOverview>('/dashboard/network'),
  getFinancialAccounts: () => request<BackendFinancialAccount[]>('/financial/accounts'),
  getFinancialAccountBalance: (accountId: string) => request<{ accountId: string; accountCode: string; currency: string; balance: number; debit: number; credit: number }>(`/financial/accounts/${encodeURIComponent(accountId)}/balance`),
  getFinancialLedger: () => request<BackendLedgerTransaction[]>('/financial/ledger'),
  transferFinancialAccounts: (input: { sourceAccountId: string; destinationAccountId: string; amount: number; description: string; idempotencyKey: string }) => request<BackendLedgerTransaction>('/financial/transfers', { method: 'POST', body: JSON.stringify(input) }),
  getInvestmentOrders: () => request<BackendInvestmentOrder[]>('/investments/orders'),
  /** The signed-in investor's holding in each pool (server/src/investments/positions.ts). */
  getInvestmentPositions: () => request<InvestorPosition[]>('/investments/positions'),
  /** Where the investor transfers the money for their order: the country's trust account and the reference. */
  getPaymentInstructions: (orderId: string) => request<PaymentInstructions>(`/investments/orders/${encodeURIComponent(orderId)}/payment-instructions`),
  /** The investor's profit from each distribution period, and whether it has been paid out. */
  getMyDistributions: () => request<InvestorDistribution[]>('/investments/distributions'),
  /** The platform's trust account per country (Super Admin all; Country Admin and finance staff their own). */
  getCollectionAccounts: () => request<CollectionAccountView[]>('/collection-accounts'),
  saveCollectionAccount: (countryNodeId: string, input: { bankName: string; accountName: string; accountNumber: string; swiftCode?: string; instructions?: string }) => request<CollectionAccountView>(`/collection-accounts/${encodeURIComponent(countryNodeId)}`, { method: 'PUT', body: JSON.stringify(input) }),
  // Direct leasing (Ijarah) of units of verified assets, without a project.
  getMyLeasableUnits: () => request<{ assets: LeasableAsset[]; units: MyLeasableUnit[] }>('/leasing/my-units'),
  createLeasableUnit: (input: LeasableUnitInput) => request<LeasableUnitView>('/leasing/units', { method: 'POST', body: JSON.stringify(input) }),
  updateLeasableUnit: (id: string, input: Partial<Omit<LeasableUnitInput, 'assetId' | 'currency'>> & { status?: 'LISTED' | 'WITHDRAWN' }) => request<LeasableUnitView>(`/leasing/units/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }),
  getAvailableUnits: () => request<AvailableUnit[]>('/leasing/units'),
  getLeases: () => request<AssetLeaseView[]>('/leasing/leases'),
  getLease: (id: string) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}`),
  requestLease: (input: { unitId: string; startDate: string; termMonths: number; monthlyRent?: number; intendedUse: string; tenantActivity: string; shariahDeclaration: boolean; message?: string }) => request<AssetLeaseView>('/leasing/leases', { method: 'POST', body: JSON.stringify(input) }),
  respondLease: (id: string, input: { action: 'ACCEPT' | 'DECLINE' | 'COUNTER'; monthlyRent?: number; depositAmount?: number; utilityDepositAmount?: number; renovationDepositAmount?: number; startDate?: string; termMonths?: number; note?: string; confirmed?: boolean; shariahDeclaration?: boolean }) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/respond`, { method: 'POST', body: JSON.stringify(input) }),
  withdrawLease: (id: string, note?: string) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/withdraw`, { method: 'POST', body: JSON.stringify({ note }) }),
  reviewLease: (id: string, input: { decision: 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES'; note: string; track?: 'LEGAL' | 'SHARIAH' }) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/review`, { method: 'POST', body: JSON.stringify(input) }),
  recordLeaseRent: (id: string, period: string, input: { reference: string; paidAt?: string }) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/payments/${encodeURIComponent(period)}`, { method: 'POST', body: JSON.stringify(input) }),
  /** The owner drafts (or, after changes were requested, revises) the Ijarah agreement of an approved lease. */
  draftLeaseAgreement: (leaseId: string) => request<{ contract: { id: string; contractNumber: string } }>('/contract-intelligence/agreements/lease-drafts', { method: 'POST', body: JSON.stringify({ leaseId }) }),
  recordLeaseDeposit: (id: string, input: { reference: string; receivedAt?: string }) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/deposit`, { method: 'POST', body: JSON.stringify(input) }),
  refundLeaseDeposit: (id: string, input: { kind: DepositKind; deductions: Array<{ reason: string; amount: number }>; reference: string; paidAt?: string }) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/deposit/refund`, { method: 'POST', body: JSON.stringify(input) }),
  renewLease: (id: string, input: { termMonths: number; monthlyRent?: number; message?: string; shariahDeclaration: true }) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/renew`, { method: 'POST', body: JSON.stringify(input) }),
  offerLeaseRenewal: (id: string, input: { termMonths: number; monthlyRent?: number; message?: string }) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/offer-renewal`, { method: 'POST', body: JSON.stringify(input) }),
  addLeaseUtilityCharge: (id: string, input: { period: string; kind: UtilityChargeKind; amount: number; billReference: string; dueDate?: string }) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/utilities`, { method: 'POST', body: JSON.stringify(input) }),
  recordLeaseUtilityPayment: (id: string, chargeId: string, input: { reference: string; paidAt?: string }) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/utilities/${encodeURIComponent(chargeId)}/paid`, { method: 'POST', body: JSON.stringify(input) }),
  removeLeaseUtilityCharge: (id: string, chargeId: string, note: string) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/utilities/${encodeURIComponent(chargeId)}/remove`, { method: 'POST', body: JSON.stringify({ note }) }),
  getUtilityDepositRules: () => request<UtilityDepositRules>('/leasing/utility-deposit-rules'),
  setUtilityDepositRule: (input: { state: string; months: number }) => request<UtilityDepositRules>('/leasing/utility-deposit-rules', { method: 'PUT', body: JSON.stringify(input) }),
  removeUtilityDepositRule: (state: string) => request<UtilityDepositRules>(`/leasing/utility-deposit-rules/${encodeURIComponent(state)}`, { method: 'DELETE' }),
  endLease: (id: string, note: string) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/end`, { method: 'POST', body: JSON.stringify({ note }) }),
  createInvestmentOrder: (input: { poolId: string; amount: number; currency: string; idempotencyKey: string; akadTermsId: string; acceptAkad: true }) => request<BackendInvestmentOrder>('/investments/orders', { method: 'POST', body: JSON.stringify(input) }),
  getSettlementQueue: () => request<SettlementQueueOrder[]>('/investments/settlement-queue'),
  getRefundQueue: () => request<RefundQueueOrder[]>('/investments/refund-queue'),
  refundInvestmentOrder: (id: string, paymentReference: string) => request<BackendInvestmentOrder>(`/investments/orders/${encodeURIComponent(id)}/refund`, { method: 'POST', body: JSON.stringify({ paymentReference }) }),
  settleInvestmentOrder: (id: string, paymentReference: string) => request<BackendInvestmentOrder>(`/investments/orders/${encodeURIComponent(id)}/settle`, { method: 'POST', body: JSON.stringify({ paymentReference }) }),
  cancelInvestmentOrder: (id: string, reason?: string) => request<BackendInvestmentOrder>(`/investments/orders/${encodeURIComponent(id)}/cancel`, { method: 'PATCH', body: JSON.stringify({ reason }) }),
  /** Opens the order's investment agreement (PDF) to print and sign. */
  openInvestmentAgreement: (orderId: string) => openAuthenticatedFile(`/investments/orders/${encodeURIComponent(orderId)}/agreement`),
  getInvestmentAgreementCopies: (orderId: string) => request<InvestmentAgreementCopies>(`/investments/orders/${encodeURIComponent(orderId)}/agreement/copies`),
  uploadInvestmentAgreement: (orderId: string, file: File) => { const body = new FormData(); body.append('file', file, file.name); return request<InvestmentAgreementCopies>(`/investments/orders/${encodeURIComponent(orderId)}/agreement/copies`, { method: 'POST', body }); },
  openInvestmentAgreementCopy: (orderId: string, copyId: string) => openAuthenticatedFile(`/investments/orders/${encodeURIComponent(orderId)}/agreement/copies/${encodeURIComponent(copyId)}/file`),
  /** Legal Officer: signed investment agreements to check, and the files to compare. */
  getInvestmentAgreementQueue: () => request<InvestmentAgreementQueueItem[]>('/investment-agreements/queue'),
  openInvestmentAgreementForCheck: (orderId: string) => openAuthenticatedFile(`/investment-agreements/orders/${encodeURIComponent(orderId)}/agreement`),
  openInvestmentAgreementCopyForCheck: (orderId: string, copyId: string) => openAuthenticatedFile(`/investment-agreements/orders/${encodeURIComponent(orderId)}/copies/${encodeURIComponent(copyId)}/file`),
  decideInvestmentAgreement: (copyId: string, input: { decision: 'ACCEPT' | 'REJECT'; note?: string; confirmed?: boolean }) => request<InvestmentAgreementCopies>(`/investment-agreements/${encodeURIComponent(copyId)}/decision`, { method: 'POST', body: JSON.stringify(input) }),
  getNotifications: () => request<BackendNotification[]>('/notifications'),
  /** The server answers with a bare number; older builds answered { count }. */
  getUnreadNotificationCount: async () => { const result = await request<number | { count: number }>('/notifications/unread-count'); return { count: typeof result === 'number' ? result : Number(result?.count ?? 0) }; },
  markNotificationRead: (id: string) => request<BackendNotification>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
  markAllNotificationsRead: () => request<{ count: number }>('/notifications/read-all', { method: 'POST' }),
  getMembershipCreditSummary: () => request<BackendCreditSummary>('/membership/me/credits'),
  /** What each AI tool costs in credits, as the server charges it. */
  getAiCapabilityPricing: () => request<Array<{ operationKey: string; featureType: string; operationName: string; creditsRequired: number }>>('/membership/ai-capabilities'),
  getMembershipCreditUsage: () => request<BackendCreditTransaction[]>('/membership/me/credits/usage'),
  getMembershipTransactions: () => request<BackendTransaction[]>('/membership/me/transactions'),
  downloadTransactionReceipt: async (transactionId: string) => {
    const token = authService.getAuthState().session?.token; const response = await apiFetch(`${API_BASE_URL}/membership/me/transactions/${encodeURIComponent(transactionId)}/receipt`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) throw new Error(await response.text() || 'Receipt is unavailable.'); const blobUrl = URL.createObjectURL(await response.blob()); const link = document.createElement('a'); link.href = blobUrl; link.download = response.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/i)?.[1] || 'receipt.pdf'; link.click(); URL.revokeObjectURL(blobUrl);
  },
  consumeMembershipCredits: (operationKey: string, targetEntity?: string) => request<BackendCreditTransaction>('/membership/me/credits/consume', { method: 'POST', body: JSON.stringify({ operationKey, targetEntity }) }),
  topUpMembershipCredits: (packageId: string, paymentMethod: string) => request<{ transaction?: BackendCreditTransaction; balance?: BackendCreditSummary; paymentUrl?: string; paymentId?: string; status?: string }>('/membership/me/credits/top-up', { method: 'POST', body: JSON.stringify({ packageId, paymentMethod }) }),
  verifyMembershipPayment: (paymentId: string) => request<{ status: 'PAID' | 'FAILED' | 'PENDING'; paymentId: string; productType: string }>(`/membership/me/payments/${encodeURIComponent(paymentId)}/verify`, { method: 'POST' }),
  getAdminCreditAnalytics: () =>request<{ summary: AdminAIAnalyticsSummary; transactions: BackendCreditTransaction[] }>('/membership/admin/credits/analytics'),
  getProjects: () => request<BackendProject[]>('/projects'),
  getBeneficiaries: () => request<BackendBeneficiary[]>('/estate/beneficiaries'),
  createBeneficiary: (input: SaveBeneficiaryInput) => request<BackendBeneficiary>('/estate/beneficiaries', { method: 'POST', body: JSON.stringify(input) }),
  updateBeneficiary: (id: string, input: SaveBeneficiaryInput) => request<BackendBeneficiary>(`/estate/beneficiaries/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) }),
  setPrimaryBeneficiary: (id: string) => request<BackendBeneficiary[]>(`/estate/beneficiaries/${encodeURIComponent(id)}/primary`, { method: 'POST' }),
  /** A new one-time qabul link for a hibah recipient; emailed when email is set up, and returned once to share. */
  requestHibahQabul: (id: string) => request<{ token: string; expiresAt: string; emailed: boolean }>(`/estate/beneficiaries/${encodeURIComponent(id)}/qabul-request`, { method: 'POST' }),
  getEstateExecutors: () => request<EstateExecutor[]>('/estate/executors'),
  saveEstateExecutor: (input: EstateExecutorInput, id?: string) => request<EstateExecutor>(id ? `/estate/executors/${encodeURIComponent(id)}` : '/estate/executors', { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) }),
  deleteEstateExecutor: (id: string) => request<{ id: string }>(`/estate/executors/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** No sign-in: a recorded executor or beneficiary reports a death with the death certificate. */
  reportDeath: async (fields: Record<string, string>, certificate: File) => {
    const body = new FormData();
    Object.entries(fields).forEach(([key, value]) => { if (value) body.append(key, value); });
    body.append('file', certificate);
    const response = await apiFetch(`${API_BASE_URL}/estate/death-reports`, { method: 'POST', body });
    const result = await response.json().catch(() => null) as { message?: string | string[]; received?: boolean } | null;
    if (!response.ok) throw new Error((Array.isArray(result?.message) ? result?.message.join(' ') : result?.message) || 'The report could not be sent.');
    return result as { received: boolean; message: string };
  },
  getEstateCases: () => request<EstateCaseSummary[]>('/estate/cases'),
  getEstateCase: (id: string) => request<EstateCaseFile>(`/estate/cases/${encodeURIComponent(id)}`),
  decideEstateDeath: (id: string, decision: 'VERIFY' | 'REJECT', note: string) => request<EstateCaseFile>(`/estate/cases/${encodeURIComponent(id)}/death`, { method: 'POST', body: JSON.stringify({ decision, note }) }),
  uploadEstateDocument: (id: string, documentType: string, file: File) => { const body = new FormData(); body.append('file', file); return request<EstateCaseFile>(`/estate/cases/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentType)}`, { method: 'POST', body }); },
  downloadEstateDocument: (id: string, documentId: string) => openAuthenticatedFile(`/estate/cases/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}/download`),
  verifyEstateDocuments: (id: string, note: string) => request<EstateCaseFile>(`/estate/cases/${encodeURIComponent(id)}/documents-verified`, { method: 'POST', body: JSON.stringify({ note }) }),
  recordHeirConsent: (id: string, input: { beneficiaryId: string; heirName: string; heirRelation: string; decision: 'CONSENTED' | 'REFUSED'; note?: string }) => request<EstateCaseFile>(`/estate/cases/${encodeURIComponent(id)}/heir-consents`, { method: 'POST', body: JSON.stringify(input) }),
  addEstateAccount: (id: string, input: { provider: string; destinationType: 'BANK_ACCOUNT'; reference: string; accountHolder: string; currency?: string }) => request<EstateCaseFile>(`/estate/cases/${encodeURIComponent(id)}/estate-account`, { method: 'POST', body: JSON.stringify(input) }),
  findEstateRecipients: (id: string, q: string) => request<Array<{ id: string; name: string; email: string; kycApproved: boolean }>>(`/estate/cases/${encodeURIComponent(id)}/recipients?q=${encodeURIComponent(q)}`),
  submitEstatePlan: (id: string, plan: EstateSettlementPlan) => request<EstateCaseFile>(`/estate/cases/${encodeURIComponent(id)}/plan`, { method: 'PUT', body: JSON.stringify(plan) }),
  decideEstatePlan: (id: string, decision: 'APPROVE' | 'RETURN', note: string) => request<EstateCaseFile>(`/estate/cases/${encodeURIComponent(id)}/plan/decision`, { method: 'POST', body: JSON.stringify({ decision, note }) }),
  getHibahOffer: (token: string) => request<HibahOffer>(`/estate/hibah/${encodeURIComponent(token)}`),
  answerHibah: (token: string, input: { decision: 'ACCEPT' | 'DECLINE'; fullName: string; identityLast4: string; asGuardian?: boolean }) => request<{ status: 'ACCEPTED' | 'DECLINED'; answeredAt: string }>(`/estate/hibah/${encodeURIComponent(token)}`, { method: 'POST', body: JSON.stringify(input) }),
  deleteBeneficiary: (id: string) => request<{ id: string }>(`/estate/beneficiaries/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getPools: () => request<BackendPool[]>('/pools'),
  getPool: (poolId: string) => request<BackendPoolDetail>(`/pools/${encodeURIComponent(poolId)}`),
  setPoolStatus: (poolId: string, status: 'OPEN' | 'PAUSED' | 'FULL' | 'CLOSED', note?: string) => request<BackendPool>(`/pools/${encodeURIComponent(poolId)}/status`, { method: 'PATCH', body: JSON.stringify({ status, note }) }),
  createPool: (input: { projectId: string; poolName: string; currency: string; indicativeExpectedReturn: number; organisationId: string; countryNodeId: string; akadType: 'MUDARABAH' | 'MUSHARAKAH' | 'WAKALAH' | 'IJARAH'; investorProfitSharePct: number; minimumRaise?: number; closesAt?: string }) => request<BackendPool>('/pools', { method: 'POST', body: JSON.stringify(input) }),
  /** One governance sign-off on a DRAFT pool; the fourth makes it APPROVED. */
  signOffPool: (poolId: string, step: PoolSignOffStep) => request<BackendPool>(`/pools/${encodeURIComponent(poolId)}/sign-offs/${step}`, { method: 'POST' }),
  /** Opens an APPROVED pool to investors. */
  openPool: (poolId: string) => request<BackendPool>(`/pools/${encodeURIComponent(poolId)}/open`, { method: 'POST' }),
  getFundingRequests: (projectId: string) => request<BackendFundingRequest[]>(`/funding/requests/${encodeURIComponent(projectId)}`),
  requestTrancheRelease: (projectId: string, milestoneId: string) => request<{ requestId: string; status: string }>(`/funding/projects/${encodeURIComponent(projectId)}/requests`, { method: 'POST', body: JSON.stringify({ milestoneId }) }),
  getFundingQueue: () => request<BackendFundingRequest[]>('/funding/queue'),
  approveFundingRequest: (id: string) => request<{ requestId: string; status: string }>(`/funding/requests/${encodeURIComponent(id)}/approve`, { method: 'POST' }),
  rejectFundingRequest: (id: string, note: string) => request<{ requestId: string; status: string }>(`/funding/requests/${encodeURIComponent(id)}/reject`, { method: 'POST', body: JSON.stringify({ note }) }),
  disburseFundingRequest: (id: string) => request<{ requestId: string; status: string }>(`/funding/requests/${encodeURIComponent(id)}/disburse`, { method: 'POST' }),
  getDistributions: () => request<BackendDistribution[]>('/distributions'),
  analyzeProjectFeasibility: (projectId: string) => request<BackendFeasibilityAssessment>(`/ai/projects/${encodeURIComponent(projectId)}/feasibility/analyze`, { method: 'POST' }),
  getLatestProjectFeasibility: (projectId: string) => request<BackendFeasibilityAssessment | null>(`/ai/projects/${encodeURIComponent(projectId)}/feasibility/latest`),
  reviewProjectFeasibility: (projectId: string, runId: string, input: { reviewStage: string; decision: string; comment: string; supportingEvidence?: string[] }) => request<BackendFeasibilityAssessment & { reviewStatus?: string; roleResponsibility?: string[]; aiRecommendationIsNotApproval?: boolean }>(`/ai/projects/${encodeURIComponent(projectId)}/feasibility/${encodeURIComponent(runId)}/review`, { method: 'POST', body: JSON.stringify(input) }),
  runProjectDueDiligence: (projectId: string) => request<BackendDueDiligenceScan>('/ai/projects/due-diligence/scan', { method: 'POST', body: JSON.stringify({ projectId }) }),
  getLatestProjectDueDiligence: (projectId: string) => request<BackendDueDiligenceScan | null>(`/ai/projects/${encodeURIComponent(projectId)}/due-diligence/latest`),
  analyzeProjectDocument: (projectId: string, documentId: string) => request<BackendDocumentAnalysis>(`/ai/projects/${encodeURIComponent(projectId)}/documents/${encodeURIComponent(documentId)}/analyze`, { method: 'POST' }),
  getProjectLifecycle: (projectId: string) => request<BackendProjectLifecycle>(`/projects/${encodeURIComponent(projectId)}/lifecycle`),
  /** Corrects a draft project's details (refused once it is submitted for review). */
  updateProjectDetails: (projectId: string, input: { projectName?: string; description?: string; sector?: string; sponsorEntityType?: string; proposedShariahContract?: string; totalProjectCost?: number; fundingRequired?: number; expectedYieldPct?: number; tenureMonths?: number; location?: string }) => request<BackendProject>(`/projects/${encodeURIComponent(projectId)}`, { method: 'PATCH', body: JSON.stringify(input) }),
  updateProjectStatus: (projectId: string, input: { status: string; note?: string }) => request<BackendProject>(`/projects/${encodeURIComponent(projectId)}/status`, { method: 'POST', body: JSON.stringify(input) }),
  getProjectSafeguards: (projectId: string) => request<ProjectSafeguards>(`/projects/${encodeURIComponent(projectId)}/safeguards`),
  setProjectRiskFlags: (projectId: string, input: { hasSiteWork: boolean; hasWorkers: boolean }) => request<ProjectSafeguards>(`/projects/${encodeURIComponent(projectId)}/safeguards/risk-flags`, { method: 'PUT', body: JSON.stringify(input) }),
  pledgeCapital: (projectId: string, input: { source: CapitalSource; partyName: string; amount: number }) => request<ProjectSafeguards>(`/projects/${encodeURIComponent(projectId)}/capital`, { method: 'POST', body: JSON.stringify(input) }),
  removeCapital: (projectId: string, commitmentId: string) => request<ProjectSafeguards>(`/projects/${encodeURIComponent(projectId)}/capital/${encodeURIComponent(commitmentId)}`, { method: 'DELETE' }),
  uploadCapitalEvidence: (projectId: string, commitmentId: string, file: File) => { const body = new FormData(); body.append('file', file, file.name); return request<ProjectSafeguards>(`/projects/${encodeURIComponent(projectId)}/capital/${encodeURIComponent(commitmentId)}/evidence`, { method: 'POST', body }); },
  reviewCapital: (projectId: string, commitmentId: string, input: { decision: 'VERIFY' | 'REJECT'; note: string }) => request<ProjectSafeguards>(`/projects/${encodeURIComponent(projectId)}/capital/${encodeURIComponent(commitmentId)}/review`, { method: 'POST', body: JSON.stringify(input) }),
  recordCapitalDeposit: (projectId: string, commitmentId: string, reference: string) => request<ProjectSafeguards>(`/projects/${encodeURIComponent(projectId)}/capital/${encodeURIComponent(commitmentId)}/deposit`, { method: 'POST', body: JSON.stringify({ reference }) }),
  downloadCapitalEvidence: (projectId: string, commitmentId: string) => openAuthenticatedFile(`/projects/${encodeURIComponent(projectId)}/capital/${encodeURIComponent(commitmentId)}/evidence`),
  addTakafulPolicy: (projectId: string, input: TakafulPolicyInput, file: File) => { const body = new FormData(); Object.entries(input).forEach(([key, value]) => { if (value !== undefined && value !== '') body.append(key, String(value)); }); body.append('file', file, file.name); return request<ProjectSafeguards>(`/projects/${encodeURIComponent(projectId)}/takaful`, { method: 'POST', body }); },
  reviewTakafulPolicy: (projectId: string, policyId: string, input: { decision: 'VERIFY' | 'REJECT'; note: string }) => request<ProjectSafeguards>(`/projects/${encodeURIComponent(projectId)}/takaful/${encodeURIComponent(policyId)}/review`, { method: 'POST', body: JSON.stringify(input) }),
  downloadTakafulPolicy: (projectId: string, policyId: string) => openAuthenticatedFile(`/projects/${encodeURIComponent(projectId)}/takaful/${encodeURIComponent(policyId)}/document`),
  getSafeguardQueue: () => request<SafeguardQueue>('/safeguards/queue'),
  getProjectRoadmap: (projectId: string) => request<ProjectRoadmapStep[]>(`/projects/${encodeURIComponent(projectId)}/roadmap`),
  createProjectMilestone: (projectId: string, input: { title: string; targetDate: string; disbursementAmount: number }) => request<BackendProjectMilestone>(`/projects/${encodeURIComponent(projectId)}/milestones`, { method: 'POST', body: JSON.stringify(input) }),
  deleteProjectMilestone: (projectId: string, milestoneId: string) => request<{ id: string }>(`/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestoneId)}`, { method: 'DELETE' }),
  updateProjectMilestone: (projectId: string, milestoneId: string, input: { completionPct?: number; status?: string; shariahSignoff?: boolean; auditorSignoff?: boolean }) => request(`/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestoneId)}`, { method: 'PATCH', body: JSON.stringify(input) }),
  createProject: (input: CreateProjectInput) => request<BackendProject>('/projects', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  getProjectDocuments: (projectId: string) => request<BackendProjectDocument[]>(`/projects/${encodeURIComponent(projectId)}/documents`),
  getProjectEvidenceRequirements: (projectId: string) => request<BackendEvidenceRequirement[]>(`/projects/${encodeURIComponent(projectId)}/evidence/requirements`),
  uploadProjectEvidence: (projectId: string, evidenceType: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<BackendEvidenceRequirement>(`/projects/${encodeURIComponent(projectId)}/evidence/${encodeURIComponent(evidenceType)}/upload`, { method: 'POST', body: formData });
  },
  verifyProjectEvidence: (projectId: string, evidenceType: string) => request<BackendEvidenceRequirement>(`/projects/${encodeURIComponent(projectId)}/evidence/${encodeURIComponent(evidenceType)}/verify`, { method: 'POST' }),
  reopenProject: (projectId: string, reason: string) => request<BackendProject>(`/projects/${encodeURIComponent(projectId)}/reopen`, { method: 'POST', body: JSON.stringify({ reason }) }),
  registerDemoUser: (input: { name: string; email: string; organisation: string; countryNodeId: string; role: string }) => request<{ userId: string; organisationId: string; organisationName: string; countryNodeId: string; role: string; email: string; name: string }>('/auth/demo-register', { method: 'POST', body: JSON.stringify(input) }),
  getProjectTeam: (projectId: string) => request<BackendProjectTeamMember[]>(`/projects/${encodeURIComponent(projectId)}/team`),
  getProjectTeamCandidates: (projectId: string) => request<ProjectTeamCandidate[]>(`/projects/${encodeURIComponent(projectId)}/team/candidates`),
  addProjectTeamMember: (projectId: string, input: { userId: string; projectRole: string }) => request<BackendProjectTeamMember>(`/projects/${encodeURIComponent(projectId)}/team`, {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  removeProjectTeamMember: (projectId: string, memberId: string) => request<{ success: boolean }>(`/projects/${encodeURIComponent(projectId)}/team/${encodeURIComponent(memberId)}`, { method: 'DELETE' }),
  getProjectAnnouncements: (projectId: string) => request<BackendProjectAnnouncement[]>(`/projects/${encodeURIComponent(projectId)}/announcements`),
  createProjectAnnouncement: (projectId: string, input: CreateProjectAnnouncementInput) => request<BackendProjectAnnouncement>(`/projects/${encodeURIComponent(projectId)}/announcements`, {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  getPromotionPackages: (projectId: string) => request<BackendPromotionPackage[]>(`/projects/${encodeURIComponent(projectId)}/promotions/packages`),
  draftOfferMemo: (projectId: string, lang: 'en' | 'ms' = 'en') => request<OfferMemo>(`/ai/projects/${encodeURIComponent(projectId)}/offer-memo?lang=${lang}`, { method: 'POST' }),
  getLatestOfferMemo: (projectId: string) => request<OfferMemo | null>(`/ai/projects/${encodeURIComponent(projectId)}/offer-memo/latest`),
  getProjectFundingAnalytics: (projectId: string) => request<ProjectFundingAnalytics>(`/projects/${encodeURIComponent(projectId)}/funding-analytics`),
  getProjectPromotions: (projectId: string) => request<BackendProjectPromotion[]>(`/projects/${encodeURIComponent(projectId)}/promotions`),
  createProjectPromotion: (projectId: string, input: CreateProjectPromotionInput) => request<BackendProjectPromotion>(`/projects/${encodeURIComponent(projectId)}/promotions`, {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  confirmProjectPromotionPayment: (projectId: string, campaignId: string) => request<BackendProjectPromotion>(`/projects/${encodeURIComponent(projectId)}/promotions/${encodeURIComponent(campaignId)}/payment/confirm`, { method: 'POST' }),
  downloadPromotionReceipt: async (projectId: string, campaignId: string) => {
    const token = authService.getAuthState().session?.token;
    const response = await apiFetch(`${API_BASE_URL}/projects/${encodeURIComponent(projectId)}/promotions/${encodeURIComponent(campaignId)}/receipt`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) throw new Error(await response.text() || 'Promotion receipt is unavailable.');
    const blobUrl = URL.createObjectURL(await response.blob()); const link = document.createElement('a'); link.href = blobUrl; link.download = response.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/i)?.[1] || 'promotion-receipt.pdf'; link.click(); URL.revokeObjectURL(blobUrl);
  },
  uploadProjectDocument: (projectId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<BackendProjectDocument>(`/projects/${encodeURIComponent(projectId)}/documents`, { method: 'POST', body: formData });
  },
  /** Opens a project document (e.g. uploaded evidence) in a new tab to read. */
  openProjectDocument: (projectId: string, documentId: string) => openAuthenticatedFile(`/projects/${encodeURIComponent(projectId)}/documents/${encodeURIComponent(documentId)}/download`),
  /** Feasibility review stages and evidence verifications waiting for the signed-in reviewer. */
  getFeasibilityReviewQueue: () => request<FeasibilityReviewQueue>('/ai/feasibility/review-queue'),
  getDocumentVault: () => request<VaultDocumentRow[]>('/projects/document-vault'),
  deleteProjectDocument: (projectId: string, documentId: string) => request<{ id: string }>(`/projects/${encodeURIComponent(projectId)}/documents/${encodeURIComponent(documentId)}`, { method: 'DELETE' }),
  downloadProjectDocument: async (projectId: string, documentId: string) => {
    const token = authService.getAuthState().session?.token;
    const response = await apiFetch(`${API_BASE_URL}/projects/${encodeURIComponent(projectId)}/documents/${encodeURIComponent(documentId)}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) throw new Error(await response.text() || `Document download failed with status ${response.status}`);
    const blobUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = response.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/i)?.[1] || 'project-document.pdf';
    link.click();
    URL.revokeObjectURL(blobUrl);
  },
  getCurrentUser: () => request<BackendUser>('/users/me'),
  getCurrentAccess: () => request<BackendAccess>('/users/me/access'),
  updateMyProfile: (input: { phone?: string; pushToken?: string; avatarUrl?: string; timezone?: string; bio?: string; preferences?: ProfilePreferences }) => request<BackendUser>('/users/me/profile', { method: 'PATCH', body: JSON.stringify(input) }),
  getPrivacyConsent: () => request<{ currentVersion: string; accepted: boolean; acceptedAt: string | null }>('/users/me/privacy-consent'),
  acceptPrivacyNotice: (version: string) => request<{ currentVersion: string; accepted: boolean; acceptedAt: string | null }>('/users/me/privacy-consent', { method: 'POST', body: JSON.stringify({ version }) }),
  getMyPayoutAccounts: () => request<PayoutAccount[]>('/users/me/payout-accounts'),
  addMyPayoutAccount: (input: NewPayoutAccount) => request<PayoutAccount>('/users/me/payout-accounts', { method: 'POST', body: JSON.stringify(input) }),
  setDefaultPayoutAccount: (id: string) => request<PayoutAccount[]>(`/users/me/payout-accounts/${encodeURIComponent(id)}/default`, { method: 'PATCH' }),
  removeMyPayoutAccount: (id: string) => request<PayoutAccount[]>(`/users/me/payout-accounts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Bank accounts of a beneficiary the investor named for a profit share: part of their profit is paid there. */
  getBeneficiaryPayoutAccounts: (beneficiaryId: string) => request<PayoutAccount[]>(`/users/me/payout-accounts/beneficiaries/${encodeURIComponent(beneficiaryId)}`),
  addBeneficiaryPayoutAccount: (beneficiaryId: string, input: NewPayoutAccount) => request<PayoutAccount>(`/users/me/payout-accounts/beneficiaries/${encodeURIComponent(beneficiaryId)}`, { method: 'POST', body: JSON.stringify(input) }),
  removeBeneficiaryPayoutAccount: (beneficiaryId: string, id: string) => request<PayoutAccount[]>(`/users/me/payout-accounts/beneficiaries/${encodeURIComponent(beneficiaryId)}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** The platform fee: a % of the net profit to share. Anyone can read it; a Super Admin changes it. */
  getPlatformFee: () => request<{ platformFeePct: number }>('/settlement/platform-fee'),
  setPlatformFee: (platformFeePct: number) => request<{ platformFeePct: number }>('/settlement/platform-fee', { method: 'PUT', body: JSON.stringify({ platformFeePct }) }),
  /** Settlement review: every payout account in the operator's scope, masked. */
  getPayoutAccountsForReview: () => request<PayoutAccountForReview[]>('/distributions/payout-destinations'),
  verifyPayoutAccount: (id: string) => request<PayoutAccountForReview>(`/distributions/payout-destinations/${encodeURIComponent(id)}/verify`, { method: 'POST' }),
  // Settlement (Settlement Officer, Super Admin): project income, distributions and payouts.
  // Problem projects (Super Admin, Country Admin): archive, restore, suspend, resume, each with a reason.
  getManagedProjects: () => request<ManagedProject[]>('/project-admin/projects'),
  manageProject: (projectId: string, action: 'archive' | 'restore' | 'suspend' | 'resume', reason: string) => request<unknown>(`/project-admin/projects/${encodeURIComponent(projectId)}/${action}`, { method: 'POST', body: JSON.stringify({ reason }) }),
  getSettlementPools: () => request<SettlementPool[]>('/distributions/pools'),
  getSettlementDistributions: () => request<SettlementDistribution[]>('/distributions'),
  /** Income with the bank's proof; it waits for a second Settlement Officer to confirm it. (The mini-app still calls it without a file until it is updated.) */
  recordPoolIncome: (input: { poolId: string; amount: number; reference: string; receivedAt?: string; note?: string }, proof?: File) => {
    const body = new FormData();
    Object.entries(input).forEach(([key, value]) => { if (value !== undefined && value !== '') body.append(key, String(value)); });
    if (proof) body.append('file', proof, proof.name);
    return request<{ receiptId: string; poolId: string; incomeRecorded: number; profitPaidOut: number; available: number }>('/distributions/pool-income', { method: 'POST', body });
  },
  getPoolIncome: (poolId?: string) => request<PoolIncomeReceipt[]>(`/distributions/pool-income${poolId ? `?poolId=${encodeURIComponent(poolId)}` : ''}`),
  confirmPoolIncome: (id: string) => request<unknown>(`/distributions/pool-income/${encodeURIComponent(id)}/confirm`, { method: 'POST' }),
  rejectPoolIncome: (id: string, reason: string) => request<unknown>(`/distributions/pool-income/${encodeURIComponent(id)}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  openPoolIncomeProof: (id: string) => openAuthenticatedFile(`/distributions/pool-income/${encodeURIComponent(id)}/proof`),
  // Pools with akad terms are shared by quarter, from the project's verified performance report. The typed figures are kept for the mini-app until it is updated.
  previewDistribution: (input: { poolId: string; year?: number; quarter?: number; periodName?: string; grossRevenue?: number; eligibleCosts?: number }) => request<DistributionPreview>('/distributions/preview', { method: 'POST', body: JSON.stringify(input) }),
  createDistribution: (input: { projectId: string; poolId: string; organisationId: string; countryNodeId: string; currency: string; periodName: string; year?: number; quarter?: number; grossRevenue?: number; eligibleCosts?: number; totalAmount: number; allocations: Array<{ beneficiaryUserId: string; destinationId: string; amount: number }> }) => request<SettlementDistribution>('/distributions', { method: 'POST', body: JSON.stringify(input) }),
  recordPeriodResult: (input: { projectId: string; poolId: string; organisationId: string; countryNodeId: string; currency: string; periodName?: string; year?: number; quarter?: number; grossRevenue?: number; eligibleCosts?: number }) => request<SettlementDistribution>('/distributions/period-results', { method: 'POST', body: JSON.stringify(input) }),
  submitDistribution: (id: string) => request<SettlementDistribution>(`/distributions/${encodeURIComponent(id)}/submit`, { method: 'POST' }),
  approveDistribution: (id: string, comment?: string) => request<SettlementDistribution>(`/distributions/${encodeURIComponent(id)}/approve`, { method: 'POST', body: JSON.stringify({ comment }) }),
  rejectDistribution: (id: string, comment: string) => request<SettlementDistribution>(`/distributions/${encodeURIComponent(id)}/reject`, { method: 'POST', body: JSON.stringify({ comment }) }),
  processDistribution: (id: string) => request<SettlementDistribution>(`/distributions/${encodeURIComponent(id)}/process`, { method: 'POST' }),
  submitPayout: (payoutId: string, providerReference: string) => request<unknown>(`/distributions/payouts/${encodeURIComponent(payoutId)}/submit`, { method: 'POST', body: JSON.stringify({ providerReference }) }),
  /** Needs the bank's proof of payment, and a different officer from the one who marked it sent. (The mini-app still calls it without a file until it is updated.) */
  settlePayout: (payoutId: string, proof?: File) => { const body = new FormData(); if (proof) body.append('file', proof, proof.name); return request<unknown>(`/distributions/payouts/${encodeURIComponent(payoutId)}/settle`, { method: 'POST', body }); },
  openPayoutProof: (payoutId: string) => openAuthenticatedFile(`/distributions/payouts/${encodeURIComponent(payoutId)}/proof`),
  releaseHeldShare: (allocationId: string) => request<unknown>(`/distributions/allocations/${encodeURIComponent(allocationId)}/release`, { method: 'POST' }),
  matchBankStatement: (input: { csv: string; currency: string }) => request<BankStatementMatch>('/distributions/payouts/statement-match', { method: 'POST', body: JSON.stringify(input) }),
  settleFromStatement: (input: { items: Array<{ payoutId: string; line: number; description?: string }>; statementName?: string }) => request<{ settled: string[]; failed: Array<{ payoutId: string; reason: string }> }>('/distributions/payouts/statement-settle', { method: 'POST', body: JSON.stringify(input) }),
  failPayout: (payoutId: string, reason: string) => request<unknown>(`/distributions/payouts/${encodeURIComponent(payoutId)}/fail`, { method: 'POST', body: JSON.stringify({ reason }) }),
  retryPayout: (payoutId: string) => request<unknown>(`/distributions/payouts/${encodeURIComponent(payoutId)}/retry`, { method: 'POST' }),
  getUsers: () => request<BackendUser[]>('/users'),
  getOrganisationDirectory: () => request<OrganisationDirectoryRow[]>('/organisations'),
  getContractTemplates: () => request<ContractTemplateRow[]>('/contract-intelligence/templates'),
  getHealth: () => request<{ status: string; service: string; time: string }>('/health'),
  getWorkflowPipelines: () => request<WorkflowPipeline[]>('/dashboard/workflows'),
  getServerPermissions: () => request<Array<{ role: string; permissions: Record<string, string[]> }>>('/dashboard/permissions'),
  getPlatformRevenue: () => request<PlatformRevenue>('/membership/admin/revenue'),
  getSiteContent: (editor: boolean) => request<Record<string, unknown>>(editor ? '/site-content/editor' : '/site-content'),
  /** Public: the newest pools open for investment, for the landing page. */
  getPublicOpenPools: () => request<PublicOpenPool[]>('/public/open-pools'),
  /** Public: each active country node with live counts, for the Member States and About pages. */
  getPublicNetwork: () => request<Array<{ countryNodeId: string; countryName: string; currency: string; regulatoryProfile: string; status: string; flagUrl: string; activeOrganisationsCount: number; activeProjectsCount: number; activePoolsCount: number; activeUsersCount: number }>>('/public/network'),
  saveSiteContent: (entries: Record<string, unknown>) => request<Record<string, unknown>>('/site-content', { method: 'PUT', body: JSON.stringify({ entries }) }),
  getCountryNodeList: () => request<CountryNodeRow[]>('/country-nodes'),
  createCountryNode: (input: { code: string; name: string; currency: string; timezone: string; regulatoryProfile: string }) => request<CountryNodeRow>('/country-nodes', { method: 'POST', body: JSON.stringify(input) }),
  setCountryNodeStatus: (code: string, status: 'ACTIVE' | 'SUSPENDED', reason: string) => request<CountryNodeRow & { peopleAffected?: number }>(`/country-nodes/${encodeURIComponent(code)}/status`, { method: 'PATCH', body: JSON.stringify({ status, reason }) }),
  /** The platform's prohibited-activity categories and words, which every country's own words are added to. */
  getProhibitedActivities: () => request<Array<{ label: string; terms: string[] }>>('/prohibited-activities'),
  setCountryProhibitedActivities: (code: string, terms: string[], reason: string) => request<{ code: string; prohibitedActivityTerms: string[] }>(`/country-nodes/${encodeURIComponent(code)}/prohibited-activities`, { method: 'PATCH', body: JSON.stringify({ terms, reason }) }),
  createOrganisation: (input: { name: string; countryNodeId?: string; entityType?: OrganisationEntityType; registrationNumber?: string }) => request<OrganisationDirectoryRow>('/organisations', { method: 'POST', body: JSON.stringify(input) }),
  setOrganisationStatus: (id: string, status: 'ACTIVE' | 'SUSPENDED', reason: string) => request<{ id: string; status: string; peopleAffected?: number }>(`/organisations/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ status, reason }) }),
  moveUserToOrganisation: (userId: string, organisationId: string, reason: string) => request<{ userId: string; organisationId: string; organisationName: string; rolesMoved: number }>(`/users/${encodeURIComponent(userId)}/organisation`, { method: 'POST', body: JSON.stringify({ organisationId, reason }) }),
  updateUserStatus: (userId: string, status: string) => request<BackendUser>(`/users/${userId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  }),
  // The reason is kept in the audit log; the web asks for it, the mini-app does not send one yet.
  assignRole: (userId: string, role: string, organisationId: string, countryNodeId: string, reason?: string) =>
    request(`/users/${userId}/roles`, {
      method: 'POST',
      body: JSON.stringify({ role, organisationId, countryNodeId, ...(reason ? { reason } : {}) }),
    }),
  revokeRole: (userId: string, role: string, organisationId: string, countryNodeId: string, reason?: string) =>
    request(`/users/${userId}/roles/${encodeURIComponent(role)}/orgs/${organisationId}/countries/${countryNodeId}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`, {
      method: 'DELETE',
    }),
  upgradeMembership: (input: { planId: string; billingInterval: 'monthly' | 'annual'; paymentMethod: string; creditsToApply?: number }) =>
    request('/membership/me/upgrade', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  getMembershipStatus: () => request<BackendMembershipStatus>('/membership/me'),
  /** lang: the language of the check sentences and the AI comment. */
  runPoolReview: (poolId: string, kind: PoolReviewKind, lang: 'en' | 'ms' = 'en') => request<PoolReview>(`/ai/pools/${encodeURIComponent(poolId)}/${kind === 'RISK_CHECK' ? 'risk-check' : 'due-diligence'}?lang=${lang}`, { method: 'POST' }),
  getLatestPoolReview: (poolId: string, kind: PoolReviewKind) => request<PoolReview | null>(`/ai/pools/${encodeURIComponent(poolId)}/reviews/latest?kind=${kind}`),
  getPaymentOptions: () => request<{ simulatedPaymentsAllowed: boolean }>('/membership/payment-options'),
  getProjectPerformanceReports: (projectId: string) => request<PerformanceReport[]>(`/performance-reports/projects/${encodeURIComponent(projectId)}`),
  savePerformanceReport: (projectId: string, year: number, quarter: number, input: PerformanceReportInput) => request<PerformanceReport>(`/performance-reports/projects/${encodeURIComponent(projectId)}/${year}/${quarter}`, { method: 'PUT', body: JSON.stringify(input) }),
  submitPerformanceReport: (projectId: string, year: number, quarter: number) => request<PerformanceReport>(`/performance-reports/projects/${encodeURIComponent(projectId)}/${year}/${quarter}/submit`, { method: 'POST' }),
  getPerformanceReportQueue: () => request<PerformanceReport[]>('/performance-reports/queue'),
  reviewPerformanceReport: (id: string, input: { decision: 'VERIFY' | 'RETURN'; note: string }) => request<PerformanceReport>(`/performance-reports/${encodeURIComponent(id)}/review`, { method: 'POST', body: JSON.stringify(input) }),
  getMyPerformanceReports: () => request<PerformanceReport[]>('/performance-reports/mine'),
  getGovernanceDashboard:<T,>(kind: 'compliance' | 'audit' | 'finance' | 'security') => request<T>(`/governance/dashboards/${kind}`),
  getGovernanceReports: () => request<Array<{ key: string; label: string; description: string }>>('/governance/reports'),
  downloadGovernanceReport: async (key: string) => {
    const token = authService.getAuthState().session?.token;
    const response = await apiFetch(`${API_BASE_URL}/governance/reports/${encodeURIComponent(key)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) throw new Error(await response.text() || `Report export failed with status ${response.status}`);
    const blobUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = response.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/i)?.[1] || `${key}.csv`;
    link.click();
    URL.revokeObjectURL(blobUrl);
  },
  getRisks: () => request<RiskItem[]>('/governance/risks'),
  saveRisk: (input: RiskInput, id?: string) => request<RiskItem>(id ? `/governance/risks/${encodeURIComponent(id)}` : '/governance/risks', { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) }),
  getIncidents: () => request<IncidentRecord[]>('/governance/incidents'),
  createIncident: (input: { countryNodeId?: string; title: string; category: string; severity: string; description: string; occurredAt: string }) => request<IncidentRecord>('/governance/incidents', { method: 'POST', body: JSON.stringify(input) }),
  updateIncident: (id: string, input: { status: string; note: string }) => request<IncidentRecord>(`/governance/incidents/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }),
  getFatwas: () => request<FatwaRecord[]>('/governance/fatwas'),
  saveFatwa: (input: FatwaInput, id?: string) => request<FatwaRecord>(id ? `/governance/fatwas/${encodeURIComponent(id)}` : '/governance/fatwas', { method: id ? 'PUT' : 'POST', body: JSON.stringify(input) }),
  getApprovalMatrix: () => request<Array<{ process: string; step: string; roles: string[]; rules: string[] }>>('/governance/approval-matrix'),
  getFeeSchedule: () => request<FeeSchedule>('/governance/fees'),
  getCountryRules: () => request<CountryRules>('/governance/country-rules'),
  getAuditEvents: (query: AuditEventQuery) => request<AuditEventPage>(`/admin/audit/events?${auditQueryString(query)}`),
  exportAuditEvents: async (query: AuditEventQuery) => {
    const token = authService.getAuthState().session?.token;
    const response = await apiFetch(`${API_BASE_URL}/admin/audit/events/export?${auditQueryString(query)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) throw new Error(await response.text() || `Audit export failed with status ${response.status}`);
    const blobUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = response.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/i)?.[1] || 'audit-events.csv';
    link.click();
    URL.revokeObjectURL(blobUrl);
  },
  getHashChainIntegrity: () => request<HashChainReport>('/admin/audit/integrity'),
  sealHashChains: () => request<HashChainReport>('/admin/audit/integrity/seal', { method: 'POST' }),
  cancelMembershipPayment: (paymentId: string) => request<{ status: string; paymentId: string }>(`/membership/me/payments/${encodeURIComponent(paymentId)}/cancel`, { method: 'POST' }),
  savePdpDraft: async (payload: Partial<PDPApplication>, id?: string) => {
    const response = await request<BackendPdpApplication>(id ? `/pdp/applications/${id}` : '/pdp/applications', {
      method: id ? 'PATCH' : 'POST',
      body: JSON.stringify({
        id,
        countryCode: payload.countryCode,
        countryName: payload.countryName,
        pdpType: payload.pdpType,
        organisationName: payload.organisationName,
        userEmail: payload.userEmail,
        payload,
      }),
    });
    return mapPdpApplication(response);
  },
  /** The signed-in user's own PDP applications, newest first. */
  getMyPdpApplications: async () => (await request<BackendPdpApplication[]>('/pdp/applications/mine')).map(mapPdpApplication),
  /** KYB reviewers: applications from their country (every country for the Super Admin). */
  getPdpReviewQueue: async (status = 'SUBMITTED') => (await request<BackendPdpApplication[]>(`/pdp/applications?status=${encodeURIComponent(status)}`)).map(mapPdpApplication),
  reviewPdpApplication: async (id: string, decision: PdpKybDecision, justification: string) => mapPdpApplication(await request<BackendPdpApplication>(`/pdp/applications/${encodeURIComponent(id)}/kyb-review`, { method: 'POST', body: JSON.stringify({ decision, justification }) })),
  submitPdpApplication: async (id: string) => {
    const response = await request<BackendPdpApplication>(`/pdp/applications/${id}/submit`, { method: 'POST' });
    return mapPdpApplication(response);
  },
  createShariahReview: (input: CreateShariahReviewInput) => request<ShariahReview>('/shariah/reviews', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  getShariahReviews: () => request<ShariahReview[]>('/shariah/reviews'),
  getCentralMalaysiaShariahReviews: () => request<ShariahReview[]>('/shariah/reviews/central/malaysia'),
  getShariahNotifications: () => request<ShariahNotification[]>('/shariah/reviews/notifications'),
  revertShariahReview: (id: string) => request<ShariahReview>(`/shariah/reviews/${id}/revert`, { method: 'POST' }),
  resubmitShariahReview: (id: string, input: CreateShariahReviewInput) => request<ShariahReview>(`/shariah/reviews/${id}/resubmit`, { method: 'POST', body: JSON.stringify(input) }),
  getShariahReview: (id: string) => request<ShariahReview>(`/shariah/reviews/${id}`),
  submitShariahDecision: (id: string, input: ShariahDecisionInput) => request<ShariahReview>(`/shariah/reviews/${id}/decisions`, {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  getRoleAvailability: () => request<RoleAvailabilityEntry[]>('/roles/availability'),
  updateRoleAvailability: (role: string, enabled: boolean) => request<RoleAvailabilityEntry>(`/admin/roles/${encodeURIComponent(role)}/availability`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  }),
  getFeatureModules: () => request<FeatureModule[]>('/admin/modules'),
  updateFeatureModule: (moduleKey: string, mode: FeatureModuleMode) => request<FeatureModule>(`/admin/modules/${moduleKey}`, {
    method: 'PATCH',
    body: JSON.stringify({ mode }),
  }),
  getAiServers: () => request<AiServerList>('/admin/ai-servers'),
  setActiveAiServer: (key: string) => request<AiServerList>('/admin/ai-servers/active', {
    method: 'PUT',
    body: JSON.stringify({ key }),
  }),
  aiChat: (input: { message: string; conversationId?: string; projectId?: string; page?: string; skipPrepared?: boolean }) => request<BackendAiChatResponse>('/ai/chat', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  listCitations: (filter: CitationAuditFilter & { page?: number; pageSize?: number } = {}) => request<CitationAuditPage>(`/ai/citations${citationQuery(filter)}`),
  getCitationSummary: (filter: Pick<CitationAuditFilter, 'countryNodeId' | 'from' | 'to'> = {}) => request<CitationAuditSummary>(`/ai/citations/summary${citationQuery(filter)}`),
  reviewCitation: (id: string, input: { status: CitationReviewStatus; comment?: string }) => request<BackendAiCitation>(`/ai/citations/${encodeURIComponent(id)}/review`, {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  exportCitationsCsv: async (filter: CitationAuditFilter = {}) => {
    const token = authService.getAuthState().session?.token;
    const response = await apiFetch(`${API_BASE_URL}/ai/citations/export${citationQuery(filter)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) throw new Error(await response.text() || 'Citation export failed.');
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = response.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/i)?.[1] || 'citation-audit.csv';
    link.click();
    URL.revokeObjectURL(url);
    return Number(response.headers.get('x-row-count') || 0);
  },
  listAiConversations: () => request<BackendAiConversationSummary[]>('/ai/conversations'),
  getAiConversation: (id: string) => request<BackendAiConversation>(`/ai/conversations/${encodeURIComponent(id)}`),
  supersedeRagDocument: (id: string, supersededById: string | null) => request<BackendRagDocument>(`/ai/rag/documents/${encodeURIComponent(id)}/supersede`, {
    method: 'POST',
    body: JSON.stringify({ supersededById }),
  }),
  listPreparedAnswers: (status?: PreparedAnswerStatus) => request<BackendPreparedAnswer[]>(`/ai/prepared-answers${status ? `?status=${status}` : ''}`),
  prepareAnswer: (input: { question: string; alternatives?: string[] }) => request<BackendPreparedAnswer>('/ai/prepared-answers', { method: 'POST', body: JSON.stringify(input) }),
  regeneratePreparedAnswer: (id: string, input: { question: string; alternatives?: string[] }) => request<BackendPreparedAnswer>(`/ai/prepared-answers/${encodeURIComponent(id)}/regenerate`, { method: 'POST', body: JSON.stringify(input) }),
  updatePreparedAnswer: (id: string, input: { question?: string; alternatives?: string[] }) => request<BackendPreparedAnswer>(`/ai/prepared-answers/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }),
  reviewPreparedAnswer: (id: string, input: { decision: 'APPROVED' | 'REJECTED' | 'RETIRED'; comment?: string }) => request<BackendPreparedAnswer>(`/ai/prepared-answers/${encodeURIComponent(id)}/review`, { method: 'POST', body: JSON.stringify(input) }),
  getRagCountries: () => request<BackendRagCountry[]>('/ai/rag/countries'),
  listRagDocuments: (filter: { scope?: RagScope; projectId?: string; approvalStatus?: string } = {}) => {
    const params = new URLSearchParams(Object.entries(filter).filter(([, value]) => Boolean(value)) as [string, string][]);
    return request<BackendRagDocument[]>(`/ai/rag/documents${params.size ? `?${params}` : ''}`);
  },
  backfillRagEmbeddings: () => request<{ enabled: boolean; model: string | null; rebuilt: Array<{ documentId: string; chunksBefore: number; chunksAfter: number }>; documents: Array<{ documentId: string } & RagEmbeddingStatus> }>('/ai/rag/embeddings/backfill', { method: 'POST' }),
  reviewRagDocument: (id: string, input: { decision: 'REVIEWED' | 'APPROVED' | 'REJECTED'; comment?: string }) => request<BackendRagDocument>(`/ai/rag/documents/${encodeURIComponent(id)}/review`, {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  createRagDocument: (input: RagDocumentMetadata & { title: string; sourceType: string; content: string }) => request<BackendRagDocument>('/ai/rag/documents', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  uploadRagPdf: (file: File, metadata: RagDocumentMetadata) => {
    const formData = new FormData();
    Object.entries(metadata).forEach(([key, value]) => { if (value) formData.append(key, value); });
    formData.append('file', file);
    return request<BackendRagDocument>('/ai/rag/documents/upload', { method: 'POST', body: formData });
  },
  searchRagDocuments: (input: { projectId?: string; query: string; limit?: number; documentCategory?: string; contractType?: string; authority?: string; jurisdiction?: string; industry?: string }) => request<BackendRagSearchResult[]>('/ai/rag/documents/search', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  analyzeContractAdvisor: (input: { projectId: string; proposedShariahContract: string; context?: string }) => request<BackendAiRun>('/ai/contract-advisor/analyze', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  generateContractDraft: (input: { projectId: string; contractType?: string }) => request<BackendAiRun>('/ai/contract-drafts/generate', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  /** The project's saved contract advice, newest first; version 1 is the first analysis. */
  getContractAdviceHistory: (projectId: string) => request<Array<BackendAiRun & { version: number }>>(`/ai/projects/${encodeURIComponent(projectId)}/contract-advice`),
  createAgreementDraft: (input: { contractType: string; projectName: string; jurisdiction: string; projectId?: string; engagementId?: string; wizardData: Record<string, unknown> }) => request<BackendAgreementDraft>('/contract-intelligence/agreements/drafts', { method: 'POST', body: JSON.stringify(input) }),
  listAgreements: () => request<AgreementSummary[]>('/contract-intelligence/agreements'),
  getAgreement: (id: string) => request<AgreementDetail>(`/contract-intelligence/agreements/${encodeURIComponent(id)}`),
  /** The agreement's history as a PDF: versions, parties, every step and who opened it. */
  downloadAgreementHistory: (id: string) => openAuthenticatedFile(`/contract-intelligence/agreements/${encodeURIComponent(id)}/history.pdf`),
  /** Agreements are signed on paper: a party uploads the scan of the signed approved version (one PDF). */
  uploadSignedAgreementCopy: (id: string, file: File) => { const body = new FormData(); body.append('file', file, file.name); return request<AgreementDetail>(`/contract-intelligence/agreements/${encodeURIComponent(id)}/signed-copies`, { method: 'POST', body }); },
  /** Opens an uploaded signed copy in a new tab. */
  viewSignedAgreementCopy: (id: string, copyId: string) => openAuthenticatedFile(`/contract-intelligence/agreements/${encodeURIComponent(id)}/signed-copies/${encodeURIComponent(copyId)}/file`),
  /** A Legal Officer accepts the signed copy (the agreement is executed) or rejects it with the reason. */
  decideSignedAgreementCopy: (id: string, copyId: string, input: { decision: 'ACCEPT' | 'REJECT'; note?: string; confirmed?: boolean }) => request<AgreementDetail>(`/contract-intelligence/agreements/${encodeURIComponent(id)}/signed-copies/${encodeURIComponent(copyId)}/decision`, { method: 'POST', body: JSON.stringify(input) }),
  getAgreementIntegrity: (id: string) => request<AgreementIntegrity>(`/contract-intelligence/agreements/${encodeURIComponent(id)}/integrity`),
  // Rent collection: the owner's team chases unpaid months (server/src/leasing/rent-collection.service.ts).
  getLeasingTeam: () => request<LeasingTeam>('/leasing/team'),
  setLeasingDuty: (input: { userId: string; duty: OrganisationDuty; on: boolean }) => request<LeasingTeam>('/leasing/team/duties', { method: 'POST', body: JSON.stringify(input) }),
  getCollectionTimings: () => request<CollectionTimingsView>('/leasing/team/timings'),
  setCollectionTimings: (input: CollectionTimings) => request<CollectionTimingsView>('/leasing/team/timings', { method: 'PUT', body: JSON.stringify(input) }),
  getCollectionCases: () => request<CollectionCase[]>('/leasing/collections'),
  getCollectionCase: (id: string) => request<CollectionCase>(`/leasing/collections/${encodeURIComponent(id)}`),
  sendCollectionReminder: (id: string, note?: string) => request<CollectionCase>(`/leasing/collections/${encodeURIComponent(id)}/remind`, { method: 'POST', body: JSON.stringify({ note }) }),
  addCollectionFollowUp: (id: string, input: { channel: string; note: string; promiseDate?: string }) => request<CollectionCase>(`/leasing/collections/${encodeURIComponent(id)}/follow-up`, { method: 'POST', body: JSON.stringify(input) }),
  assignCollectionCase: (id: string, userId: string) => request<CollectionCase>(`/leasing/collections/${encodeURIComponent(id)}/assign`, { method: 'POST', body: JSON.stringify({ userId }) }),
  escalateCollectionCase: (id: string, note: string) => request<CollectionCase>(`/leasing/collections/${encodeURIComponent(id)}/legal`, { method: 'POST', body: JSON.stringify({ note }) }),
  closeCollectionCase: (id: string, note: string) => request<CollectionCase>(`/leasing/collections/${encodeURIComponent(id)}/close`, { method: 'POST', body: JSON.stringify({ note }) }),
  downloadLegalPack: (id: string, lang: 'ms' | 'en') => saveAuthenticatedFile(`/leasing/collections/${encodeURIComponent(id)}/legal-pack?lang=${lang}`, `${id}-legal-pack.zip`),
  downloadReminderLetter: (id: string, number: number, lang: 'ms' | 'en') => openAuthenticatedFile(`/leasing/collections/${encodeURIComponent(id)}/letters/${number}?lang=${lang}`),
  confirmLeaseRent: (id: string, period: string) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/payments/${encodeURIComponent(period)}/confirm`, { method: 'POST' }),
  rejectLeaseRent: (id: string, period: string, reason: string) => request<AssetLeaseView>(`/leasing/leases/${encodeURIComponent(id)}/payments/${encodeURIComponent(period)}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  downloadLeaseStatement: (id: string, lang: 'ms' | 'en') => openAuthenticatedFile(`/leasing/leases/${encodeURIComponent(id)}/statement.pdf?lang=${lang}`),
  sendLeaseStatement: (id: string) => request<{ month: string; outstanding: number; currency: string; sentAt: string }>(`/leasing/leases/${encodeURIComponent(id)}/statement/send`, { method: 'POST' }),
  getLeaseReminderLetters: (leaseId: string) => request<Array<{ caseId: string; period: string; number: 1 | 2 | 3; sentAt: string; stage: CollectionStage }>>(`/leasing/leases/${encodeURIComponent(leaseId)}/reminder-letters`),
  downloadSignedAgreement: (id: string) => openAuthenticatedFile(`/contract-intelligence/agreements/${encodeURIComponent(id)}/signed.pdf`),
  downloadAgreementTimestamp: (id: string) => openAuthenticatedFile(`/contract-intelligence/agreements/${encodeURIComponent(id)}/timestamp.tsr`),
  /** A party agrees to the latest draft. */
  agreementPartyAction: (id: string, input: { action: 'CONSENT' }) => request<AgreementDetail>(`/contract-intelligence/agreements/${encodeURIComponent(id)}/party-action`, { method: 'POST', body: JSON.stringify(input) }),
  getAgreementChecks: (id: string) => request<{ agreementId: string; version: number; checks: AgreementTextCheck[] }>(`/contract-intelligence/agreements/${encodeURIComponent(id)}/checks`),
  scanAgreementGaps: (id: string) => request<BackendAiRun>(`/contract-intelligence/agreements/${encodeURIComponent(id)}/gap-scan`, { method: 'POST' }),
  reviewAgreement: (id: string, input: { reviewStatus: AgreementAction; note?: string; aiRunId?: string; overrideReason?: string }) => request(`/contract-intelligence/agreements/${encodeURIComponent(id)}/review`, { method: 'POST', body: JSON.stringify(input) }),
  /** Opens the agreement's PDF in a new tab to read (marked DRAFT until it is executed). */
  viewAgreementPdf: (id: string) => openAuthenticatedFile(`/contract-intelligence/agreements/${encodeURIComponent(id)}/download/pdf`),
  /** One click for the approved agreement: saves the PDF to print and opens it in a new tab to read. */
  openAndDownloadAgreementPdf: async (id: string) => {
    // The tab is opened before the download finishes, so the browser does not treat it as a pop-up.
    const tab = window.open('', '_blank');
    try {
      const token = authService.getAuthState().session?.token;
      const response = await apiFetch(`${API_BASE_URL}/contract-intelligence/agreements/${encodeURIComponent(id)}/download/pdf`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!response.ok) throw new Error(await response.text() || 'Agreement download failed.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = response.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/i)?.[1] || 'agreement.pdf';
      link.click();
      if (tab) tab.location.href = url; else window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      tab?.close();
      throw error;
    }
  },
  downloadAgreement: async (id: string, format: 'docx' | 'pdf') => { const token = authService.getAuthState().session?.token; const response = await apiFetch(`${API_BASE_URL}/contract-intelligence/agreements/${encodeURIComponent(id)}/download/${format}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }); if (!response.ok) throw new Error(await response.text() || 'Agreement download failed.'); const url = URL.createObjectURL(await response.blob()); const link = document.createElement('a'); link.href = url; link.download = response.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/i)?.[1] || `agreement.${format}`; link.click(); URL.revokeObjectURL(url); },
  analyzeShariah: (input: { proposedContract: string; terms: string; projectId: string }) => request<BackendAiRun>('/ai/shariah/analyze', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  analyzeDueDiligence: (input: { subjectType: string; subjectId: string; content?: string }) => request<BackendAiRun>('/ai/due-diligence/analyze', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  reviewAiDecision: (runId: string, input: { decision: 'ACCEPTED' | 'MODIFIED' | 'OVERRIDDEN' | 'REJECTED'; justification: string }) => request('/ai/decisions/' + runId + '/review', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  getMyKyc: () => request<KycApplication | null>('/kyc/me'),
  saveMyKycDraft: (input: KycDraftInput) => request<KycApplication>('/kyc/me', { method: 'PUT', body: JSON.stringify(input) }),
  uploadMyKycDocument: (documentType: KycDocumentType, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<KycDocument>(`/kyc/me/documents/${documentType}`, { method: 'POST', body: formData });
  },
  submitMyKyc: () => request<KycApplication>('/kyc/me/submit', { method: 'POST' }),
  downloadMyKycDocument: (documentId: string) => openAuthenticatedFile(`/kyc/me/documents/${encodeURIComponent(documentId)}/download`),
  // Address change after verification: applies when a KYC officer approves the proof of address.
  getMyAddressChanges: () => request<KycAddressChange[]>('/kyc/me/address-changes'),
  requestAddressChange: (newAddress: string, proof: File) => {
    const formData = new FormData();
    formData.append('newAddress', newAddress);
    formData.append('proof', proof);
    return request<KycAddressChange>('/kyc/me/address-changes', { method: 'POST', body: formData });
  },
  cancelAddressChange: (id: string) => request<KycAddressChange>(`/kyc/me/address-changes/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  downloadMyAddressProof: (id: string) => openAuthenticatedFile(`/kyc/me/address-changes/${encodeURIComponent(id)}/proof`),
  getAddressChangeQueue: (status: KycAddressChangeStatus = 'PENDING') => request<KycAddressChange[]>(`/kyc/address-changes?status=${status}`),
  downloadAddressProofForReview: (id: string) => openAuthenticatedFile(`/kyc/address-changes/${encodeURIComponent(id)}/proof`),
  reviewAddressChange: (id: string, input: { decision: 'APPROVED' | 'REJECTED'; comment: string }) => request<KycAddressChange>(`/kyc/address-changes/${encodeURIComponent(id)}/review`, { method: 'POST', body: JSON.stringify(input) }),
  getKycQueue: (status: KycReviewableStatus = 'SUBMITTED') => request<KycQueueItem[]>(`/kyc/applications?status=${status}`),
  getKycApplicationForReview: (id: string) => request<KycApplication>(`/kyc/applications/${encodeURIComponent(id)}`),
  // Asset registration: owners register and submit; Country Admins and Legal Officers verify.
  getAssets: (status?: AssetStatusCode) => request<RegisteredAsset[]>(`/assets${status ? `?status=${status}` : ''}`),
  getAsset: (id: string) => request<RegisteredAsset>(`/assets/${encodeURIComponent(id)}`),
  createAsset: (input: AssetInput) => request<RegisteredAsset>('/assets', { method: 'POST', body: JSON.stringify(input) }),
  updateAsset: (id: string, input: AssetInput) => request<RegisteredAsset>(`/assets/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }),
  uploadAssetDocument: (id: string, documentType: AssetDocumentType, file: File | Blob, location?: { latitude: number; longitude: number; accuracyMetres?: number }) => {
    const body = new FormData();
    body.append('file', file, file instanceof File ? file.name : 'site-photo.jpg');
    if (location) {
      body.append('latitude', String(location.latitude));
      body.append('longitude', String(location.longitude));
      if (location.accuracyMetres !== undefined) body.append('accuracyMetres', String(Math.round(location.accuracyMetres)));
    }
    return request<RegisteredAsset>(`/assets/${encodeURIComponent(id)}/documents/${documentType}`, { method: 'POST', body });
  },
  getMyOrganisationKyb: () => request<OrganisationKyb>('/organisations/me/kyb'),
  saveOrganisationDetails: (input: { registrationNumber: string; registeredAddress: string; entityType?: OrganisationEntityType; groupName?: string }) => request<OrganisationKyb>('/organisations/me/kyb', { method: 'PUT', body: JSON.stringify(input) }),
  /** The country's corporate groups (official name and other spellings), kept by the KYB reviewers. */
  getCorporateGroups: () => request<CorporateGroup[]>('/corporate-groups'),
  saveCorporateGroup: (input: { name: string; aliases: string[] }, id?: string) => request<CorporateGroup & { organisationsUpdated: number }>(id ? `/corporate-groups/${encodeURIComponent(id)}` : '/corporate-groups', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(input) }),
  deleteCorporateGroup: (id: string) => request<{ id: string }>(`/corporate-groups/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  uploadOrganisationKybDocument: (documentType: OrganisationKybDocumentType, file: File) => { const body = new FormData(); body.append('file', file, file.name); return request<OrganisationKyb>(`/organisations/me/kyb/documents/${documentType}`, { method: 'POST', body }); },
  removeOrganisationKybDocument: (documentId: string) => request<OrganisationKyb>(`/organisations/me/kyb/documents/${encodeURIComponent(documentId)}`, { method: 'DELETE' }),
  submitOrganisationKyb: () => request<OrganisationKyb>('/organisations/me/kyb/submit', { method: 'POST' }),
  getOrganisationKybQueue: (status: OrganisationKybStatus | 'ALL' = 'SUBMITTED') => request<OrganisationKyb[]>(`/organisations/kyb?status=${status}`),
  reviewOrganisationKyb: (organisationId: string, input: { decision: 'APPROVE' | 'REQUEST_CHANGES' | 'REJECT'; note: string }) => request<OrganisationKyb>(`/organisations/${encodeURIComponent(organisationId)}/kyb/review`, { method: 'POST', body: JSON.stringify(input) }),
  downloadOrganisationKybDocument: (organisationId: string, documentId: string) => openAuthenticatedFile(`/organisations/${encodeURIComponent(organisationId)}/kyb/documents/${encodeURIComponent(documentId)}/download`),
  removeAssetDocument: (id: string, documentId: string) => request<RegisteredAsset>(`/assets/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}`, { method: 'DELETE' }),
  downloadAssetDocument: (id: string, documentId: string) => openAuthenticatedFile(`/assets/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}/download`),
  getAssetStructuring: (id: string) => request<AssetStructuringGuidance>(`/assets/${encodeURIComponent(id)}/structuring`),
  /** AI suggestion while offering an asset to a project need: akad, indicative terms, points to watch. */
  /** AI explanation of the scored comparison of offers; offers are named Offer A, B… in the answer. */
  explainOfferComparison: (needId: string) => request<BackendAiRun & { labels: Record<string, string> }>(`/ai/asset-partnerships/needs/${encodeURIComponent(needId)}/compare-explain`, { method: 'POST' }),
  askOfferAdvisor: (needId: string, assetId: string) => request<BackendAiRun>(`/ai/asset-partnerships/needs/${encodeURIComponent(needId)}/advise`, { method: 'POST', body: JSON.stringify({ assetId }) }),
  askAssetAdvisor: (id: string, question?: string) => request<BackendAiRun>(`/ai/assets/${encodeURIComponent(id)}/advise`, { method: 'POST', body: JSON.stringify({ question }) }),
  submitAsset: (id: string) => request<RegisteredAsset>(`/assets/${encodeURIComponent(id)}/submit`, { method: 'POST', body: JSON.stringify({ ownership: true, halalUse: true, accuracy: true }) }),
  rerunAssetChecks: (id: string) => request<RegisteredAsset>(`/assets/${encodeURIComponent(id)}/checks/run`, { method: 'POST' }),
  setAssetListing: (assetId: string, input: AssetListingInput) => request<{ id: string; offeredToPdp: boolean; offerTerms: AssetOfferTerms | null }>(`/asset-partnerships/assets/${encodeURIComponent(assetId)}/listing`, { method: 'PUT', body: JSON.stringify(input) }),
  getListedAssets: (assetType?: AssetTypeCode) => request<ListedAsset[]>(`/asset-partnerships/listed-assets${assetType ? `?type=${assetType}` : ''}`),
  getAssetNeeds: () => request<ProjectAssetNeed[]>('/asset-partnerships/needs'),
  createAssetNeed: (input: AssetNeedInput) => request<ProjectAssetNeed>('/asset-partnerships/needs', { method: 'POST', body: JSON.stringify(input) }),
  setAssetNeedStatus: (id: string, status: 'OPEN' | 'CLOSED') => request<ProjectAssetNeed>(`/asset-partnerships/needs/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  getAssetEngagements: () => request<AssetEngagement[]>('/asset-partnerships/engagements'),
  getNeedOffers: (needId: string) => request<OfferComparison>(`/asset-partnerships/needs/${encodeURIComponent(needId)}/offers`),
  createAssetEngagement: (input: EngagementInput) => request<AssetEngagement>('/asset-partnerships/engagements', { method: 'POST', body: JSON.stringify(input) }),
  respondAssetEngagement: (id: string, input: { action: 'ACCEPT' | 'DECLINE' | 'COUNTER'; akad?: PartnershipAkad; terms?: EngagementTerms; startDate?: string; endDate?: string; note?: string; termsHash?: string; confirmed?: boolean }) => request<AssetEngagement>(`/asset-partnerships/engagements/${encodeURIComponent(id)}/respond`, { method: 'POST', body: JSON.stringify(input) }),
  getEngagementRecord: (id: string) => request<EngagementRecord>(`/asset-partnerships/engagements/${encodeURIComponent(id)}/record`),
  downloadEngagementRecord: (id: string) => openAuthenticatedFile(`/asset-partnerships/engagements/${encodeURIComponent(id)}/record.pdf`),
  markEngagementSeen: (id: string) => request<{ recorded: boolean }>(`/asset-partnerships/engagements/${encodeURIComponent(id)}/seen`, { method: 'POST' }),
  withdrawAssetEngagement: (id: string, note?: string) => request<AssetEngagement>(`/asset-partnerships/engagements/${encodeURIComponent(id)}/withdraw`, { method: 'POST', body: JSON.stringify({ note }) }),
  getPartnershipChecks: (id: string) => request<{ engagementId: string; checks: PartnershipReviewCheck[]; generatedAt: string }>(`/asset-partnerships/engagements/${encodeURIComponent(id)}/checks`),
  askPartnershipReviewAssistant: (id: string, track: 'LEGAL' | 'SHARIAH') => request<BackendAiRun & { track: string; failing: number }>(`/ai/asset-partnerships/engagements/${encodeURIComponent(id)}/review-assist`, { method: 'POST', body: JSON.stringify({ track }) }),
  reviewAssetEngagement: (id: string, input: { decision: 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES'; note: string; track?: 'LEGAL' | 'SHARIAH'; aiRunId?: string; overrideReason?: string }) => request<AssetEngagement>(`/asset-partnerships/engagements/${encodeURIComponent(id)}/review`, { method: 'POST', body: JSON.stringify(input) }),
  // A verified asset needs a reason; a draft does not (the mini-app withdraws drafts without one).
  withdrawAsset: (id: string, reason?: string) => request<RegisteredAsset>(`/assets/${encodeURIComponent(id)}/withdraw`, { method: 'POST', ...(reason ? { body: JSON.stringify({ reason }) } : {}) }),
  /** A verified asset back to draft, to change its value or details; it is reviewed again on resubmission. */
  reopenAsset: (id: string, reason: string) => request<RegisteredAsset>(`/assets/${encodeURIComponent(id)}/reopen`, { method: 'POST', body: JSON.stringify({ reason }) }),
  reviewAsset: (id: string, decision: 'VERIFIED' | 'CHANGES_REQUESTED' | 'REJECTED', note: string) => request<RegisteredAsset>(`/assets/${encodeURIComponent(id)}/review`, { method: 'POST', body: JSON.stringify({ decision, note }) }),
  downloadKycDocumentForReview: (applicationId: string, documentId: string) => openAuthenticatedFile(`/kyc/applications/${encodeURIComponent(applicationId)}/documents/${encodeURIComponent(documentId)}/download`),
  reviewKycApplication: (id: string, input: { decision: KycDecision; comment: string; kycLevel?: KycLevel; acknowledgeWarnings?: boolean; overrideReason?: string }) => request<KycApplication>(`/kyc/applications/${encodeURIComponent(id)}/review`, { method: 'POST', body: JSON.stringify(input) }),
  rerunKycChecks: (id: string) => request<KycApplication>(`/kyc/applications/${encodeURIComponent(id)}/checks/run`, { method: 'POST' }),
  // Face verification (camera liveness prototype).
  getMyLiveness: () => request<LivenessSession | null>('/kyc/me/liveness'),
  startLiveness: () => request<LivenessSession>('/kyc/me/liveness/sessions', { method: 'POST' }),
  submitLivenessFrame: (sessionId: string, step: LivenessStep, frame: Blob) => {
    const body = new FormData();
    body.append('frame', frame, 'frame.jpg');
    return request<LivenessFrameResult>(`/kyc/me/liveness/sessions/${encodeURIComponent(sessionId)}/steps/${step}`, { method: 'POST', body });
  },
  getKycLivenessForReview: (applicationId: string) => request<LivenessReview | null>(`/kyc/applications/${encodeURIComponent(applicationId)}/liveness`),
  /** Object URL of a captured liveness frame (the caller revokes it). */
  getKycLivenessFrameUrl: async (applicationId: string, frameId: string) => {
    const token = authService.getAuthState().session?.token;
    const response = await apiFetch(`${API_BASE_URL}/kyc/applications/${encodeURIComponent(applicationId)}/liveness/frames/${encodeURIComponent(frameId)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) throw new Error(await response.text() || 'Frame is unavailable.');
    return URL.createObjectURL(await response.blob());
  },
};

/** Fetches a protected file with the bearer token and saves it under the server's file name (for zips and other files a tab cannot show). */
async function saveAuthenticatedFile(path: string, fallbackName: string) {
  const token = authService.getAuthState().session?.token;
  const response = await apiFetch(`${API_BASE_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new Error(await response.text() || 'File is unavailable.');
  const blobUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = response.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/i)?.[1] || fallbackName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

/**
 * Fetches a protected file with the bearer token and opens it in a new tab. The tab is opened before the fetch, so
 * the browser does not block it as a pop-up, and without "noopener": a tab opened that way cannot read this page's
 * blob URL, and Edge and Chrome then fail it as a download ("Check internet connection"). If no tab opens, the file
 * is saved instead.
 */
async function openAuthenticatedFile(path: string) {
  const tab = window.open('', '_blank');
  try {
    const token = authService.getAuthState().session?.token;
    const response = await apiFetch(`${API_BASE_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) throw new Error(await response.text() || 'File is unavailable.');
    const blobUrl = URL.createObjectURL(await response.blob());
    if (tab) {
      tab.location.href = blobUrl;
    } else {
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = response.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/i)?.[1] || 'document';
      link.click();
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } catch (error) {
    tab?.close();
    throw error;
  }
}

/** Server errors arrive as Nest JSON bodies; this pulls out the human-readable message. */
export function apiErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(error.message) as { message?: string | string[] };
    if (Array.isArray(parsed.message)) return parsed.message.join('; ');
    return parsed.message || fallback;
  } catch {
    return error.message || fallback;
  }
}

export type KycStatus = 'DRAFT' | 'SUBMITTED' | 'RESUBMISSION_REQUIRED' | 'APPROVED' | 'REJECTED';
export type KycReviewableStatus = Exclude<KycStatus, 'DRAFT'>;
export type KycDocumentType = 'ID_FRONT' | 'ID_BACK' | 'PASSPORT' | 'SELFIE' | 'PROOF_OF_ADDRESS';
export type KycIdDocumentType = 'NATIONAL_ID' | 'PASSPORT';
export type KycLevel = 'LEVEL_1' | 'LEVEL_2' | 'LEVEL_3';
export type KycDecision = 'APPROVED' | 'REJECTED' | 'RESUBMISSION_REQUIRED';

export interface KycDraftInput {
  fullName?: string;
  dateOfBirth?: string;
  nationality?: string;
  idDocumentType?: KycIdDocumentType;
  idDocumentNumber?: string;
  idDocumentExpiry?: string;
  residentialAddress?: string;
}

export interface KycDocument {
  id: string;
  documentType: KycDocumentType;
  fileName: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
  createdAt: string;
}

export interface KycReviewRecord {
  id: string;
  reviewerId: string;
  reviewerRole: string;
  decision: KycDecision;
  kycLevel: KycLevel | null;
  comment: string;
  createdAt: string;
}

export interface KycApplication {
  id: string;
  applicationNumber: string;
  userId: string;
  userEmail: string;
  countryNodeId: string;
  fullName: string;
  dateOfBirth: string | null;
  nationality: string;
  idDocumentType: KycIdDocumentType | '';
  idDocumentNumber: string;
  idDocumentExpiry: string | null;
  residentialAddress: string;
  status: KycStatus;
  kycLevel: KycLevel | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewComment: string | null;
  documents: KycDocument[];
  requiredDocuments: KycDocumentType[];
  missing?: string[];
  reviews?: KycReviewRecord[];
  // Officer views only: advisory output of the automated checks.
  checkRecommendation?: KycCheckRecommendation | null;
  checkReasons?: string[];
  checksUpdatedAt?: string | null;
  checks?: KycCheckResult[];
}

export type KycCheckRecommendation = 'CLEAR' | 'ATTENTION' | 'ADVERSE' | 'PENDING';
export type KycCheckStatus = 'PASS' | 'FAIL' | 'REVIEW' | 'PENDING' | 'ERROR' | 'SKIPPED';

/** One compared field of an automated check; INFO rows explain without raising an issue. */
export type AssetTypeCode = 'LAND' | 'BUILDING' | 'MACHINERY' | 'VEHICLE' | 'EQUIPMENT' | 'OTHER';
export type AssetStatusCode = 'DRAFT' | 'SUBMITTED' | 'CHANGES_REQUESTED' | 'VERIFIED' | 'REJECTED' | 'WITHDRAWN';
export type AssetIntendedUse = 'IJARAH' | 'MUSHARAKAH' | 'MURABAHAH' | 'UNDECIDED';
export type AssetDocumentType = 'OWNERSHIP' | 'OFFICIAL_SEARCH' | 'QUIT_RENT' | 'SERIAL_PLATE' | 'DOSH_CERTIFICATE' | 'INSPECTION' | 'ROAD_TAX' | 'ASSESSMENT' | 'COMPLETION_CERT' | 'TENANCY' | 'VALUATION' | 'INSURANCE' | 'SITE_PHOTO' | 'PHOTO' | 'OTHER';

/** What a land title says (Malaysia). */
export interface LandDetailsInput {
  titleType?: 'GRN' | 'GM' | 'PN' | 'PM' | 'HSD' | 'HSM';
  titleNumber?: string;
  lotNumber?: string;
  mukim?: string;
  district?: string;
  state?: string;
  areaValue?: number;
  areaUnit?: 'HECTARE' | 'ACRE' | 'SQ_METRE' | 'SQ_FEET';
  landUseCategory?: 'AGRICULTURE' | 'BUILDING' | 'INDUSTRY' | 'OTHER';
  tenure?: 'FREEHOLD' | 'LEASEHOLD';
  leaseExpiry?: string;
  ownershipShare?: string;
  malayReserve?: boolean;
  restrictions?: string;
}

/** A heavy vehicle, as on its JPJ ownership certificate (VOC). */
export interface VehicleDetailsInput {
  registrationNumber?: string;
  chassisNumber?: string;
  engineNumber?: string;
  make?: string;
  model?: string;
  yearOfManufacture?: number;
  category?: 'LORRY' | 'PRIME_MOVER' | 'TRAILER' | 'TANKER' | 'BUS' | 'OTHER';
  roadTaxExpiry?: string;
  insuranceExpiry?: string;
  inspectionExpiry?: string;
  permitNumber?: string;
  hirePurchase?: boolean;
}

/** Machinery or equipment, as on its purchase invoice and serial plate. */
export interface MachineDetailsInput {
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
  yearOfManufacture?: number;
  purchaseDate?: string;
  operatingHours?: number;
  requiresDoshCertificate?: boolean;
  doshCertificateNumber?: string;
  doshCertificateExpiry?: string;
  hirePurchase?: boolean;
}

/** A building on its own title, a strata parcel, or a parcel under a master title. */
export interface BuildingDetailsInput {
  titleKind?: 'INDIVIDUAL' | 'STRATA' | 'MASTER_TITLE';
  titleNumber?: string;
  lotNumber?: string;
  mukim?: string;
  district?: string;
  state?: string;
  strataTitleNumber?: string;
  parcelNumber?: string;
  storey?: string;
  buildingName?: string;
  buildingUse?: 'RESIDENTIAL' | 'COMMERCIAL' | 'INDUSTRIAL' | 'MIXED';
  floorArea?: number;
  floorAreaUnit?: 'SQ_METRE' | 'SQ_FEET';
  yearCompleted?: number;
  completionCertificateNumber?: string;
  hasTenants?: boolean;
  tenantActivity?: string;
}

/** Whatever details were saved for the asset's type. */
export type AssetDetailsInput = LandDetailsInput & VehicleDetailsInput & MachineDetailsInput & Omit<BuildingDetailsInput, keyof LandDetailsInput>;

export interface AssetInput {
  assetType: AssetTypeCode;
  name: string;
  description?: string;
  location?: string;
  titleReference?: string;
  estimatedValue: number;
  currency: string;
  valuationDate?: string;
  valuerName?: string;
  isEncumbered?: boolean;
  encumbranceNote?: string;
  intendedUse?: AssetIntendedUse;
  latitude?: number;
  longitude?: number;
  land?: LandDetailsInput;
  vehicle?: VehicleDetailsInput;
  machine?: MachineDetailsInput;
  building?: BuildingDetailsInput;
}

export type PartnershipAkad = 'IJARAH' | 'MUSHARAKAH';
export type PreferredAkad = PartnershipAkad | 'EITHER';

/** What an owner is open to when offering an asset to delivery partners. */
export interface AssetOfferTerms {
  preferredAkad: PreferredAkad;
  availableFrom: string | null;
  availableUntil: string | null;
  indicativeTerms: string;
  note: string;
}
export interface AssetListingInput extends Partial<Omit<AssetOfferTerms, 'availableFrom' | 'availableUntil'>> {
  offered: boolean;
  availableFrom?: string;
  availableUntil?: string;
}

/** A verified asset offered to delivery partners, without identifiers or the owner's name. */
export interface ListedAsset {
  id: string;
  assetType: AssetTypeCode;
  name: string;
  region: string;
  details: Partial<AssetDetailsInput>;
  intendedUse: AssetIntendedUse;
  isEncumbered: boolean;
  offerTerms: AssetOfferTerms | null;
  committed: { startDate: string; endDate: string }[];
}

export interface AssetNeedInput {
  projectId: string;
  assetType: AssetTypeCode;
  title: string;
  description?: string;
  quantity: number;
  startDate?: string;
  endDate?: string;
  location?: string;
  preferredAkad?: PreferredAkad;
}

export interface ProjectAssetNeed extends Omit<AssetNeedInput, 'startDate' | 'endDate'> {
  id: string;
  organisationId: string;
  countryNodeId: string;
  startDate: string | null;
  endDate: string | null;
  status: 'OPEN' | 'FILLED' | 'CLOSED';
  createdAt: string;
  project: { projectCode: string; projectName: string; sector: string; status: string; organisationName: string };
  approvedCount: number;
  offerCount?: number;
  myEngagementIds?: string[];
}

/** Ijarah: rent (ujrah), monthly or for the whole period, and who keeps the asset running day to day. Musharakah: the asset's agreed value and the owner's profit share. */
export interface EngagementTerms {
  rentAmount?: number;
  rentFrequency?: 'MONTHLY' | 'WHOLE_PERIOD';
  upkeepBy?: 'OWNER' | 'LESSEE';
  contributionValue?: number;
  profitSharePct?: number;
  /** Musharakah: the delivery partner's capital contribution. */
  pdpContributionValue?: number;
  currency?: string;
}

export interface EngagementInput {
  assetId: string;
  needId?: string;
  projectId?: string;
  akad: PartnershipAkad;
  terms: EngagementTerms;
  startDate: string;
  endDate: string;
  message?: string;
}

export type EngagementStatus = 'PROPOSED' | 'ACCEPTED' | 'APPROVED' | 'DECLINED' | 'WITHDRAWN' | 'REJECTED';

export interface EngagementHistoryEntry {
  at: string;
  by: string;
  byName: string;
  party: 'OWNER' | 'PDP' | 'REVIEW';
  action: string;
  note?: string;
  akad?: PartnershipAkad;
  terms?: EngagementTerms;
  startDate?: string;
  endDate?: string;
  /** Review decisions: the platform checks that failed or warned when the reviewer decided. */
  checks?: { fail: string[]; warn: string[] };
  /** ACCEPTED: what the party confirmed, and the fingerprint of the terms accepted. */
  statement?: string;
  acceptedTermsHash?: string;
  /** Review decisions drafted with the AI review assistant, and the asset's documents (SHA-256) at the time. */
  aiAssisted?: { runId: string };
  documents?: Array<{ type: string; fileName: string; sha256: string }>;
  /** An approval given despite failed checks, an AI suggestion against it, or a note reading as a refusal, and why. */
  override?: { grounds: string[]; reason: string };
}

/** The history checked against the audit log, and when each party saw the other side's changes. */
export interface EngagementRecord {
  engagementId: string;
  entries: Array<EngagementHistoryEntry & { hash: string; verification: 'VERIFIED' | 'LEGACY' | 'MISMATCH' }>;
  views: Array<{ at: string; byName: string; party: 'OWNER' | 'PDP' | null; entryIndex: number | null }>;
  fingerprint: string;
}

/** One of the platform's pre-approval checks on an accepted partnership. */
export interface PartnershipReviewCheck { key: string; track: 'LEGAL' | 'SHARIAH' | 'BOTH'; label: string; status: 'PASS' | 'WARN' | 'FAIL' | 'INFO'; detail: string }

/** Every offer for one need, with figures that make them comparable. */
export interface OfferComparison {
  need: { id: string; title: string; assetType: AssetTypeCode; quantity: number; status: string; startDate: string | null; endDate: string | null; location: string; preferredAkad: PreferredAkad };
  held: number;
  /** Fixed weights of the score, out of 100. */
  weights: Record<OfferScorePart, number>;
  /** Assets of this type still being verified in the country; they cannot be offered yet. */
  awaitingVerification: number;
  offers: Array<AssetEngagement & { metrics: { months: number; monthlyRent: number | null; totalRent: number | null; coveragePct: number | null }; documentIssues: number; demand: 'LOW' | 'MEDIUM' | 'HIGH'; live: boolean; score: { total: number; parts: Record<OfferScorePart, number> } | null }>;
}

export type OfferScorePart = 'rent' | 'coverage' | 'documents' | 'encumbrance' | 'availability';

export interface AssetEngagement {
  id: string;
  direction: 'OFFER' | 'REQUEST';
  status: EngagementStatus;
  awaiting: 'OWNER' | 'PDP' | 'REVIEW' | 'NONE';
  myParty: 'OWNER' | 'PDP' | null;
  canRespond: boolean;
  canWithdraw: boolean;
  canReview: boolean;
  akad: PartnershipAkad;
  terms: EngagementTerms;
  /** Fingerprint of the terms on the table; sent back on Accept so a party accepts exactly what it saw. */
  termsHash: string;
  startDate: string;
  endDate: string;
  asset: { id: string; assetType: AssetTypeCode; name: string; region: string; details: Partial<AssetDetailsInput> | null; isEncumbered: boolean; location?: string; titleReference?: string | null; estimatedValue?: number; currency?: string; encumbranceNote?: string | null };
  ownerOrganisationName: string | null;
  project: { projectId: string; projectCode: string; projectName: string; sector: string; status: string; organisationName: string };
  need: { id: string; title: string; quantity: number } | null;
  legalApprovedAt: string | null;
  shariahApprovedAt: string | null;
  /** The one agreement drafted for this partnership, once either side drafts it. */
  agreement?: { id: string; contractNumber: string; status: AgreementStatus } | null;
  history: EngagementHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

/** Which Islamic contracts suit an asset, from the platform's Shariah structuring rules. */
export interface AssetStructuringGuidance {
  options: { contract: 'IJARAH' | 'MUSHARAKAH' | 'MURABAHAH'; fit: 'RECOMMENDED' | 'POSSIBLE' | 'NOT_SUITABLE'; reasons: string[]; ownerDuties: string[]; needs: string[] }[];
  concerns: string[];
  basis: string;
}

export interface RegisteredAssetDocument {
  id: string;
  documentType: AssetDocumentType;
  fileName: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
  integrity?: { flags?: { code: string; message: string }[] } | null;
  /** Site photos: where the phone was when the photo was taken. */
  metadata?: { latitude?: number; longitude?: number; accuracyMetres?: number | null; capturedAt?: string } | null;
  createdAt: string;
}

/** An asset registered on the server (unlike the sample AssetItem used by older screens). */
export interface RegisteredAsset extends Omit<AssetInput, 'description' | 'location' | 'titleReference' | 'valuerName' | 'encumbranceNote' | 'valuationDate' | 'latitude' | 'longitude' | 'land' | 'vehicle' | 'machine' | 'building'> {
  latitude: number | null;
  longitude: number | null;
  /** Type-specific details: the land title, vehicle, machine or building details. */
  details: AssetDetailsInput | null;
  /** Automated document checks, run when the asset is submitted. */
  checkFindings: KycCheckFinding[] | null;
  checkedAt: string | null;
  /** Reviewers only: other owners' registrations of the same asset. */
  duplicates?: { id: string; status: AssetStatusCode; organisationName: string }[];
  id: string;
  organisationId: string;
  organisationName?: string;
  countryNodeId: string;
  ownerUserId: string;
  description: string;
  location: string;
  titleReference: string | null;
  valuationDate: string | null;
  valuerName: string | null;
  encumbranceNote: string | null;
  status: AssetStatusCode;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
  documents: RegisteredAssetDocument[];
  /** Offered to delivery partners (PDPs) in the same country. */
  offeredToPdp?: boolean;
  offerTerms?: AssetOfferTerms | null;
}

export interface KycCheckFinding {
  source: string;
  field: string;
  result: 'MATCH' | 'MISMATCH' | 'NOT_FOUND' | 'INFO';
  entered?: string;
  found?: string;
  note?: string;
}

export interface KycCheckResult {
  id: string;
  round: number;
  checkType: string;
  provider: string;
  providerVersion: string;
  status: KycCheckStatus;
  score: number | null;
  reasons: string[];
  findings?: KycCheckFinding[] | null;
  shadow: boolean;
  agree: boolean | null;
  latencyMs: number;
  createdAt: string;
  completedAt: string | null;
}

export type LivenessStep = 'ALIGN' | 'TURN_LEFT' | 'TURN_RIGHT' | 'LOOK_UP' | 'ID_CARD' | 'FACE_WITH_ID';

export interface LivenessResult {
  livenessPassed: boolean;
  failureReason?: string;
  /** Officer view only. */
  cardFaceSimilarity?: number | null;
  uploadedIdFaceSimilarity?: number | null;
  idNumberOnCard?: 'MATCH' | 'MISMATCH' | 'NOT_FOUND';
}

export interface LivenessSession {
  id: string;
  status: 'IN_PROGRESS' | 'PASSED' | 'FAILED' | 'EXPIRED';
  steps: LivenessStep[];
  currentStep: number;
  expiresAt: string;
  stepTimeLimitSeconds: number;
  completedAt: string | null;
  result: LivenessResult | null;
}

export interface LivenessFrameResult {
  accepted: boolean;
  message: string;
  metrics: Record<string, number | string | boolean>;
  session: LivenessSession;
}

export interface LivenessReview extends LivenessSession {
  frames: Array<{ id: string; step: LivenessStep; capturedAt: string; metrics: Record<string, unknown> }>;
}

export type KycAddressChangeStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export interface KycAddressChange {
  id: string;
  requestNumber: string;
  applicationId: string;
  userId: string;
  userEmail: string;
  countryNodeId: string;
  previousAddress: string;
  newAddress: string;
  status: KycAddressChangeStatus;
  proofFileName: string;
  proofFileSize: number;
  reviewedAt: string | null;
  reviewComment: string | null;
  createdAt: string;
  /** Reviewer list only. */
  application?: { applicationNumber: string; fullName: string };
}

export interface KycQueueItem {
  id: string;
  applicationNumber: string;
  userEmail: string;
  fullName: string;
  nationality: string;
  idDocumentType: KycIdDocumentType | '';
  idDocumentNumberMasked: string;
  countryNodeId: string;
  status: KycReviewableStatus;
  kycLevel: KycLevel | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  documentCount: number;
  checkRecommendation?: KycCheckRecommendation | null;
  checkReasons?: string[];
}

/** Per-country figures from /dashboard/network; money is in each country's own currency. */
export interface CountryNetworkRow {
  code: string;
  name: string;
  status: string;
  currency: string;
  organisations: number;
  users: number;
  projects: number;
  projectValue: number;
  pools: number;
  settled: number;
}

export interface NetworkOverview {
  source: 'database';
  countries: CountryNetworkRow[];
  totals: { activeCountries: number; countries: number; users: number; organisations: number; projects: number; pools: number };
  waiting: { settlements: number; trancheRequests: number; assetsToVerify: number; kybToReview: number };
}

export interface DashboardSummary {
  source: 'database';
  currency?: string;
  projectCount: number;
  totalProjectValue: number;
  fundingRequired: number;
  activePoolCount: number;
  contractCount: number;
  fundingRequestCount: number;
  fundingRequested: number;
}

export interface BackendAgreementDraft {
  contract: { id: string; contractNumber: string; contractType: string; status: string; title?: string; projectId?: string | null; amendsContractId?: string | null; versions?: Array<{ version: number }> };
  compliance: { status: string; checks: Array<{ label: string; pass: boolean; severity: string }> };
  sections: Array<{ number: string; title: string; paragraphs: string[] }>;
  variables: Record<string, string>;
}

export interface CreateShariahReviewInput {
  projectId: string;
  organisationId: string;
  countryNodeId: string;
  proposedContract: string;
  draftText?: string;
}

export interface ShariahDecisionInput {
  decision: 'ACCEPTED' | 'MODIFIED' | 'OVERRIDDEN' | 'REJECTED' | 'REQUEST_CHANGES';
  justification?: string;
}

export interface ShariahReview {
  id: string;
  projectId: string;
  organisationId: string;
  countryNodeId: string;
  proposedContract: string;
  status: 'PROPOSED' | 'UNDER_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED' | 'MODIFIED' | 'OVERRIDDEN' | 'REJECTED' | 'REVERTED';
  revision?: number;
  requestedChanges?: string | null;
  reviewedBy?: string;
  reviewedAt?: string;
  decisions: {
    id: string;
    decision: ShariahDecisionInput['decision'];
    justification?: string;
    actorId: string;
    actorRole: string;
    createdAt: string;
  }[];
  aiResult?: { draftText?: string; source?: string } | null;
  project?: BackendProject;
}

export interface ShariahNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  resourceType?: string | null;
  resourceId?: string | null;
  readAt?: string | null;
  createdAt: string;
}

/** A platform-wide role switch. Locked roles (Super Admin, Guest) cannot be disabled. */
export interface RoleAvailabilityEntry {
  role: string;
  enabled: boolean;
  locked: boolean;
  /** Why a locked role cannot be switched (static demo: no recorded screens). */
  note?: string;
}

/** An AI server listed in the backend's AI_SERVERS, with a live check (server/src/ai/ai-server.service.ts). */
export interface AiServerStatus {
  key: string;
  label: string;
  host: string;
  model: string;
  reasoningEffort: string | null;
  active: boolean;
  reachable: boolean;
  modelAvailable: boolean;
  responseMs: number | null;
  error: string | null;
}

export interface AiServerList {
  configured: boolean;
  activeKey: string;
  servers: AiServerStatus[];
}

export interface FeatureModule {
  moduleKey: string;
  name: string;
  description: string;
  mode: FeatureModuleMode;
  enabled: boolean;
  updatedBy?: string;
  updatedAt: string;
}

export type FeatureModuleMode = 'ACTIVE' | 'MANUAL_REVIEW' | 'DISABLED';

export interface BackendAiRun<T = Record<string, unknown>> {
  id: string;
  requestId: string;
  featureKey: string;
  status: string;
  provider: string;
  model: string;
  output?: T & {
    recommendation?: Record<string, unknown>;
    confidence?: ShariahConfidence;
    reasoningSummary?: { positiveFactors: string[]; concerns: string[] };
    riskFlags?: { title: string; description: string; severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' }[];
    dataSources?: string[];
    limitations?: string[];
    requiresHumanReview?: boolean;
  };
  createdAt: string;
}

interface ShariahConfidence {
  level: 'HIGH' | 'MEDIUM' | 'LOW';
  scorePercent: number;
  disclaimer: string;
}

/** Saved in the user's profile on the server. Unset notification channels count as on. */
export interface ProfilePreferences {
  preferredContracts?: string[];
  notifications?: { email?: boolean; push?: boolean; sms?: boolean };
  /** Islamic (faraid, wasiyyah, hibah) or Civil (a will): how the owner's estate instructions are read. */
  estateFramework?: 'Islamic' | 'Civil';
  /** The mini-app's language. */
  language?: 'en' | 'ms';
}

/** How to pay for an investment order (server/src/investments/investments.service.ts). */
export interface PaymentInstructions {
  orderId: string;
  orderNumber: string;
  status: string;
  amount: number;
  currency: string;
  reference: string;
  /** Null until Super Admin sets the country's trust account. */
  account: { bankName: string; accountName: string; accountNumber: string; swiftCode: string | null; instructions: string | null } | null;
}

export interface InvestorDistribution {
  id: string;
  poolId: string | null;
  poolName: string;
  periodName: string;
  amount: number;
  currency: string;
  earnedAt: string;
  paid: boolean;
  paidAt: string | null;
  /** Part of the investor's profit paid to a beneficiary they named, not to them. */
  toBeneficiary?: boolean;
}

export interface CollectionAccountView {
  countryNodeId: string;
  countryName: string;
  currency: string;
  account: { bankName: string; accountName: string; accountNumber: string; swiftCode: string | null; instructions: string | null; updatedAt: string } | null;
}

/** A bank account for receiving money. The full number is encrypted on the server; only the masked form comes back. */
export interface PayoutAccount {
  id: string;
  provider: string;
  destinationType: 'BANK_ACCOUNT' | 'DUITNOW_PROXY';
  maskedReference: string | null;
  accountHolder: string | null;
  currency: string | null;
  isDefault: boolean;
  status: 'PENDING_VERIFICATION' | 'VERIFIED';
  verifiedAt: string | null;
  createdAt: string;
}

/** A payout account as settlement operators review it; REMOVED ones are kept for past payouts. */
export interface PayoutAccountForReview extends Omit<PayoutAccount, 'status'> {
  ownerUserId: string;
  ownerName: string | null;
  /** Set for an account an investor added for their beneficiary: the name on it must be the beneficiary's. */
  estateBeneficiaryId?: string | null;
  beneficiaryName?: string | null;
  beneficiaryRelation?: string | null;
  status: 'PENDING_VERIFICATION' | 'VERIFIED' | 'REMOVED';
  verifiedBy: string | null;
  verifiedByName: string | null;
}

export interface NewPayoutAccount {
  provider: string;
  destinationType: 'BANK_ACCOUNT' | 'DUITNOW_PROXY';
  reference: string;
  accountHolder?: string;
  currency?: string;
  isDefault?: boolean;
}

export interface BackendUser {
  id: string;
  email: string;
  name: string;
  isActive: boolean;
  profile?: Record<string, unknown>;
  /** INDIVIDUAL, INSTITUTION, BANK, GOVERNMENT_AGENCY, REGULATOR or PLATFORM_STAFF. */
  userType?: string;
  /** The country the account was registered in; it never changes. */
  homeCountryNodeId?: string | null;
  /** A seeded demo persona (mock sign-in), not a real person from Keycloak. */
  demoAccount?: boolean;
  assignedRoles: { role: string; organisationId: string; organisationName?: string; countryNodeId: string }[];
  createdAt: string;
  updatedAt: string;
}

/** GLOBAL = all 9 D-8 country nodes, COUNTRY = one country node, PROJECT = one project. */
export type RagScope = 'GLOBAL' | 'COUNTRY' | 'PROJECT';

export interface RagDocumentMetadata {
  scope: RagScope;
  countryNodeId?: string;
  effectiveFrom?: string;
  projectId?: string;
  title?: string;
  sourceType?: string;
  documentCategory?: string;
  contractType?: string;
  authority?: string;
  jurisdiction?: string;
  industry?: string;
}

export interface RagEmbeddingStatus {
  status: 'COMPLETE' | 'PARTIAL' | 'UNAVAILABLE' | 'DISABLED';
  model: string | null;
  embeddedChunks: number;
  totalChunks: number;
}

/** Grounding of an assistant answer in approved knowledge-base sources (validated server-side). */
export type AiGroundingStatus = 'GROUNDED' | 'PARTIALLY_GROUNDED' | 'UNSUPPORTED' | 'NO_SOURCES';

export type CitationReviewStatus = 'UNREVIEWED' | 'CONFIRMED' | 'INCORRECT' | 'IRRELEVANT';

export interface CitationAuditFilter {
  documentId?: string;
  scope?: RagScope | '';
  countryNodeId?: string;
  groundingStatus?: AiGroundingStatus | '';
  quoteVerified?: 'true' | 'false' | '';
  reviewStatus?: CitationReviewStatus | '';
  from?: string;
  to?: string;
  search?: string;
}

const citationQuery = (filter: object) => {
  const params = new URLSearchParams(Object.entries(filter as Record<string, string | number | undefined>).filter(([, value]) => value !== undefined && value !== '').map(([key, value]) => [key, String(value)]));
  return params.size ? `?${params}` : '';
};

export interface CitationAuditItem extends BackendAiCitation {
  question: string | null;
  answer: string;
  answerCreatedAt: string;
  conversationId: string;
  messageId: string;
  groundingStatus: AiGroundingStatus | null;
  confidence: { level?: string; scorePercent?: number } | null;
  userId: string;
  organisationId: string;
  countryNodeId: string;
  documentStatus: string;
}

export interface CitationAuditPage {
  total: number;
  page: number;
  pageSize: number;
  canReview: boolean;
  items: CitationAuditItem[];
}

export interface CitationAuditSummary {
  countryNodeId: string | null;
  totalAnswers: number;
  grounding: Record<AiGroundingStatus, number>;
  totalCitations: number;
  unverifiedQuotes: number;
  reviews: Record<CitationReviewStatus, number>;
  topDocuments: Array<{ documentId: string | null; title: string; answers: number; citations: number; superseded: boolean }>;
}

export interface BackendAiCitation {
  id: string;
  marker: number;
  sourceLabel: string;
  chunkId: string | null;
  documentId: string | null;
  documentTitle: string;
  sourceType: string;
  scope: RagScope;
  pageStart: number | null;
  pageEnd: number | null;
  paragraphRefs: string[] | null;
  quote: string | null;
  quoteVerified: boolean;
  excerpt: string;
  retrievalScore: number | null;
  reviewStatus?: CitationReviewStatus;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewComment?: string | null;
  document?: { supersededById: string | null } | null;
  createdAt: string;
}

export interface AiFactItem { id: string; kind: 'POOL' | 'PROJECT' | 'ASSET' | 'SUMMARY' | 'NEED' | 'TASK'; title: string; subtitle?: string; status: string; fields: { label: string; value: string }[]; open?: { page: string; label: string } }
export interface AiFactList { kind: 'OPEN_POOLS' | 'MY_PROJECTS' | 'MY_ASSETS' | 'MY_EARNINGS' | 'ASSET_MATCHES' | 'MY_MEMBERSHIP' | 'MY_WORK_QUEUE'; items: AiFactItem[]; asOf: string }

export interface BackendAiMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  metadata?: {
    runId?: string | null;
    groundingStatus?: AiGroundingStatus;
    confidence?: { level: 'HIGH' | 'MEDIUM' | 'LOW'; scorePercent: number; disclaimer: string };
    limitations?: string[];
    unsupportedSentences?: string[];
    sourceCount?: number;
    /** FACT_LIST: answered from the database (open pools, my projects, my assets), not by the model; no credits. */
    /** PREPARED: an approved prepared answer, served without the model or credits. */
    kind?: 'FACT_LIST' | 'PREPARED';
    facts?: AiFactList;
    question?: string;
    preparedAnswerId?: string;
    preparedQuestion?: string;
    matchedVia?: 'TEXT' | 'EMBEDDING';
    matchScore?: number;
    approvedAt?: string | null;
  } | null;
  citations?: BackendAiCitation[];
  createdAt: string;
}

export type PreparedAnswerStatus = 'DRAFT' | 'APPROVED' | 'REJECTED' | 'RETIRED';
export interface PreparedCitation {
  marker: number;
  sourceLabel: string;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  sourceType: string;
  scope: RagScope;
  pageStart: number | null;
  pageEnd: number | null;
  paragraphRefs: string[];
  quote: string | null;
  quoteVerified: boolean;
  excerpt: string;
  retrievalScore: number | null;
}
export interface BackendPreparedAnswer {
  id: string;
  question: string;
  alternatives: string[] | null;
  answer: string;
  citations: PreparedCitation[];
  groundingStatus: AiGroundingStatus;
  confidence: { level: 'HIGH' | 'MEDIUM' | 'LOW'; scorePercent: number; disclaimer: string } | null;
  limitations: string[] | null;
  status: PreparedAnswerStatus;
  countryNodeId: string;
  createdBy: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewComment: string | null;
  timesServed: number;
  lastServedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Titles of cited documents no longer approved and current; the chat does not serve the answer while any remain. */
  outdatedDocuments?: string[];
}

export interface BackendAiChatResponse {
  conversationId: string;
  runId: string | null;
  message: BackendAiMessage;
}

export interface BackendAiConversationSummary {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
  _count: { messages: number };
}

export interface BackendAiConversation {
  id: string;
  title: string | null;
  messages: BackendAiMessage[];
}

export interface BackendRagCountry {
  code: string;
  name: string;
}

export interface BackendRagDocument {
  id: string;
  scope: RagScope;
  countryNodeId: string;
  organisationId: string;
  projectId?: string | null;
  title: string;
  sourceType: string;
  documentCategory?: string | null;
  contractType?: string | null;
  authority?: string | null;
  jurisdiction?: string | null;
  approvalStatus: 'DRAFT' | 'REVIEWED' | 'APPROVED' | 'REJECTED';
  status: string;
  uploadedBy: string;
  reviewedBy?: string | null;
  approvedBy?: string | null;
  reviewComment?: string | null;
  supersededById?: string | null;
  supersededAt?: string | null;
  supersededBy?: { id: string; title: string } | null;
  effectiveFrom?: string | null;
  chunkCount?: number;
  citedInAnswers?: number;
  embedding?: RagEmbeddingStatus;
  metadata?: { embedding?: RagEmbeddingStatus; source?: { type?: string; fileName?: string; pageCount?: number } } | null;
  createdAt: string;
  chunks?: { id: string; content: string; chunkIndex: number }[];
}

export interface BackendRagSearchResult {
  id: string;
  documentId: string;
  content: string;
  title: string;
  sourceType: string;
  scope: RagScope;
  pageStart?: number | null;
  pageEnd?: number | null;
  paragraphRefs?: string[];
  retrieval?: 'keyword' | 'vector' | 'hybrid';
  score?: number;
}

/** What waits for a project reviewer: feasibility stages their role decides, and uploaded evidence to verify. */
export interface FeasibilityReviewQueue {
  reviews: Array<{ projectId: string; projectCode: string; projectName: string; projectStatus: string; runId: string; stage: string; stageLabel: string; since: string }>;
  evidence: Array<{ projectId: string; projectCode: string; projectName: string; items: Array<{ evidenceType: string; status: string; documentId: string | null; fileName: string | null }> }>;
}

/** A project document as the Document Vault lists it: metadata only, the file is downloaded separately. */
export interface VaultDocumentRow {
  id: string;
  projectId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  extractionStatus: string;
  sha256?: string | null;
  uploadedBy: string;
  createdAt: string;
  countryNodeId: string;
  project: { projectName: string; projectCode: string };
}

/** Filters for GET /admin/audit/events; the server scopes the events to the caller's tenant. */
export interface AuditEventQuery {
  page?: number;
  limit?: number;
  action?: string;
  resourceType?: string;
  userId?: string;
  from?: string;
  to?: string;
}

export interface AuditEventRow {
  id: string;
  userId: string;
  userEmail?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  organisationId?: string | null;
  countryNodeId?: string | null;
  result: string;
  metadata: unknown;
  createdAt: string;
}

export interface AuditEventPage {
  data: AuditEventRow[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

const auditQueryString = (query: AuditEventQuery) => new URLSearchParams(Object.entries(query).filter(([, value]) => value !== undefined && value !== '').map(([key, value]) => [key, String(value)])).toString();

/** A country node as tenant administration lists it (server/src/tenant-admin). */
/** A corporate group of the country: its official name and the other ways it is written. */
export interface CorporateGroup { id: string; name: string; aliases: string[]; updatedAt?: string }

/** A pool open for investment as the public landing page shows it. */
export interface PublicOpenPool { poolId: string; poolName: string; projectName: string; sector: string; akad: string; indicativeExpectedReturn: number; currency: string; country: string; target: number; raised: number; closesAt: string | null }

export interface CountryNodeRow { code: string; name: string; currency: string; timezone: string; regulatoryProfile: string; status: string; /** The country's own prohibited-activity words, on top of the platform's list. */ prohibitedActivityTerms?: string[] }

export interface OrganisationDirectoryRow {
  id: string;
  name: string;
  countryNodeId: string;
  status: string;
  kybStatus: string;
  registrationNumber?: string | null;
  entityType?: string | null;
  groupName?: string | null;
  createdAt: string;
  users: number;
  projects: number;
  pools: number;
}

export interface ContractTemplateRow {
  id: string;
  contractType: string;
  templateName: string;
  jurisdiction: string;
  industry: string;
  version: number;
  status: string;
  approvalStatus: string;
  createdDate: string;
  clauses: Array<{ id: string }>;
}

export interface WorkflowPipeline {
  key: string;
  label: string;
  stages: Array<{ status: string; count: number }>;
}

/** Platform income from paid payment records (zakat excluded), in MYR. */
export interface PlatformRevenue {
  currency: 'MYR';
  totalMYR: number;
  byProduct: Array<{ productType: string; amountMYR: number; count: number }>;
  byMonth: Array<{ month: string; amountMYR: number }>;
  latest: Array<{ id: string; productType: string; productId: string; amountMYR: number; currency: string; provider: string; status: string; createdAt: string; paidAt?: string | null; organisationId: string; countryNodeId: string }>;
  activeMemberships: Array<{ tier: string; count: number }>;
  campaigns: Array<{ id: string; packageName: string; projectName: string; status: string; paymentStatus: string; paymentMethod: string; priceMYR: number; creditsCost: number; startDate: string; endDate?: string | null; views: number; clicks: number; investorLeads: number }>;
}

export type PoolSignOffStep = 'shariah' | 'compliance' | 'risk' | 'authorised';

export interface InvestorPosition {
  poolId: string;
  poolName: string;
  projectName: string;
  poolStatus: string;
  /** The project is suspended by an administrator while an issue is looked into. */
  projectSuspended?: boolean;
  /** The reason investors were told; set while the project is suspended. */
  projectSuspendedReason?: string | null;
  contract: string;
  currency: string;
  indicativeExpectedReturn: number;
  investorProfitSharePct: number | null;
  capital: number;
  pendingAmount: number;
  poolSharePct: number;
  profitEarned: number;
  profitPaid: number;
  returnPct: number;
  firstInvestedAt: string | null;
}

export interface BackendPool {
  poolId: string;
  /** The project is suspended by an administrator while an issue is looked into. */
  projectSuspended?: boolean;
  poolName: string;
  currency: string;
  investmentStructure: string;
  indicativeExpectedReturn: number | string;
  status: string;
  projectId: string;
  organisationId?: string;
  countryNodeId?: string;
  createdAt?: string;
  /** Sent with the pool list: the project's name, its funding target and the settled money raised so far. */
  projectName?: string;
  targetAmount?: number;
  raisedAmount?: number;
  /** Least the pool must raise by closesAt; below it investors are refunded in full. */
  minimumRaise?: number | string | null;
  closesAt?: string | null;
  /** How many investors hold confirmed capital in the pool (a total; who they are stays with the platform). */
  investorCount?: number;
  /** Governance sign-offs; null until signed. */
  shariahApprovedBy?: string | null;
  shariahApprovedAt?: string | null;
  complianceApprovedBy?: string | null;
  complianceApprovedAt?: string | null;
  riskApprovedBy?: string | null;
  riskApprovedAt?: string | null;
  authorisedApprovedBy?: string | null;
  authorisedApprovedAt?: string | null;
}

export interface BackendFundingRequest {
  fundingRequestId: string;
  projectId: string;
  poolId?: string | null;
  requestedAmount: number | string;
  currency: string;
  purpose: string;
  status: string;
  requestedAt: string;
  disbursedAt?: string | null;
  milestoneId?: string | null;
  decisionNote?: string | null;
  requestedBy?: string;
  approvedBy?: string | null;
  milestone?: { title: string; targetDate?: string | null } | null;
  project?: { projectName: string };
}

export interface BackendDistribution {
  id: string;
  projectId: string;
  poolId?: string | null;
  totalAmount: number | string;
  investorProfit?: number | string | null;
  currency: string;
  status: string;
  periodName: string;
  createdAt: string;
}

export interface BackendProject {
  projectId: string;
  projectCode: string;
  projectName: string;
  description: string;
  organisationId: string;
  countryNodeId: string;
  sector: string;
  fundingRequired: number | string;
  totalProjectCost?: number | string;
  sponsorContribution?: number | string;
  projectSponsorId?: string;
  createdAt?: string;
  updatedAt?: string;
  proposedShariahContract: string;
  status: string;
  sponsorEntityType?: string | null;
  expectedYieldPct?: number | string | null;
  tenureMonths?: number | null;
  location?: string | null;
  countryNode?: { currency: string };
  projectSponsor?: { name: string };
  organisation?: { name: string };
  /** Asset partnerships agreed for this project (accepted or approved); they fix its name, sector, akad and location. */
  assetEngagements?: Array<{ id: string }>;
  milestones?: BackendProjectMilestone[];
  documents?: BackendProjectDocument[];
}

export interface BackendFeasibilityAssessment {
  id: string;
  /** An AI analysis of the project still being made: review decisions wait for it. */
  analysisRunning?: { startedAt: string; kind: 'FEASIBILITY' | 'EVIDENCE' } | null;
  /** The next analysis is free: the first of this project version (none yet, or none since the last reopen). */
  nextRunFree?: boolean;
  requestId: string;
  project?: { projectId: string; projectCode: string; projectName: string; sector: string; fundingRequired: number | string; status: string };
  /** aiNarrative UNAVAILABLE: the model did not answer, so the run stands on the platform's calculated figures alone. */
  output?: { recommendation?: { financialAnalysis?: Record<string, unknown>; riskAnalysis?: Record<string, unknown>; [key: string]: unknown }; aiNarrative?: string };
  financialAnalysis: { npv: number | null; irr: number | null; dscr: number | null; roi: number | null; paybackPeriod: number | null; profitMargin: number | null; cashflow: Record<string, unknown>; fundingReadiness: string; assumptions?: Record<string, unknown>; scenarios?: Array<{ name: string; status: string; adjustmentPercent: number | null; npv: number | null; irr: number | null; roi: number | null; paybackPeriod: number | null }>; [key: string]: unknown };
  riskAnalysis: { riskFlags: Array<{ title: string; severity: string; description: string }>; missingEvidence: string[]; keyAssumptions: Array<{ name: string; value: unknown }>; projectRiskAssessment?: { overallLevel: string; risks: Array<{ type?: string; category: string; level: string; reason?: string; description: string; impact: string; mitigation?: string; mitigationAction?: string }>; requiresHumanReview: boolean }; [key: string]: unknown };
  evidenceIntelligence: {
    scorePercent: number;
    status: string;
    components: { projectData: number; requiredDocuments: number; financialAssumptions: number; supportingEvidence: number };
    weights?: { projectData: number; requiredDocuments: number; financialAssumptions: number; supportingEvidence: number };
    contributions?: { projectData: number; requiredDocuments: number; financialAssumptions: number; supportingEvidence: number };
    coverage: Array<{ key: string; label: string; status: string; importance: string; requiredAction: string }>;
    matrix: Array<{ evidence: string; status: string; priority: string; requiredAction: string }>;
    nextActions: string[];
    confidenceReasons: string[];
    disclaimer: string;
    methodology?: string;
  };
  confidence: { level: string; scorePercent: number; disclaimer: string; reasons: string[] };
  projectFeasibility?: { available: boolean; score: number | null; status: string; components: { financialFeasibility: number | null; marketAssumptions: number | null; executionReadiness: number | null; riskExposure: number | null }; reason: string };
  investmentReadiness: { status: string; category?: string; label: string; reasons?: Array<{ category: string; status: string; detail: string }>; reviewCanProceedAfter?: Array<{ requirement: string; complete: boolean }>; recommendedNextStep?: string; evidenceStatus: string; financialStatus: string; riskLevel: string; complianceStatus: string; shariahStatus?: string; requiresHumanReview: boolean; disclaimer: string };
  shariahAssessment: { structure: string; reviewTitle: string; suitability: string; checks: Array<{ label: string; status: string }>; assessment?: string[]; requiredInformation: string[]; missingInformation?: string[]; potentialConcerns: string[]; status: string; statusFlow?: string[]; humanReviewStatus?: string; disclaimer?: string; humanReviewRequired: boolean };
  humanReviewRequired: boolean;
  reviewStage: string;
  roleResponsibility?: string[];
  reviewHistory?: Array<{ stage: string; reviewerId?: string; reviewer?: string; reviewerName?: string; reviewerRole?: string; date?: string; status?: string; decision?: string; comment?: string; supportingEvidence?: string[]; actorId?: string; at?: string; note?: string | null }>;
}

export type CapitalSource = 'SPONSOR_CASH' | 'OTHER_FINANCING';
export type CoverType = 'ASSET_PROPERTY' | 'MACHINERY' | 'MOTOR' | 'CONTRACTORS_ALL_RISK' | 'PUBLIC_LIABILITY' | 'PERKESO' | 'CROP' | 'KEY_PERSON' | 'OTHER';
export type CoverState = 'COVERED' | 'EXPIRING' | 'PENDING_REVIEW' | 'NOT_STARTED' | 'INSUFFICIENT' | 'LAPSED' | 'MISSING';
export interface TakafulPolicyInput { coverType: CoverType; assetId?: string; provider: string; policyNumber: string; sumCovered: number; contribution?: number; startDate: string; endDate: string; lossPayee: string; conventional: boolean; shariahApprovalNote?: string }
/** A project's sponsor capital and takaful cover, and what they still block. */
export interface ProjectSafeguards {
  project: { projectId: string; projectName: string; status: string };
  facts: {
    currency: string; totalProjectCost: number; fundingRequired: number; hasSiteWork: boolean; hasWorkers: boolean;
    capital: { pct: number; required: number; pledged: number; evidenced: number; deposited: number };
    inKind: Array<{ engagementId: string; assetName: string; ownerName: string; value: number }>;
    pdpCash: number;
    rent: Array<{ engagementId: string; assetName: string; ownerName: string; total: number }>;
    allocatedToTranches: number;
    cover: Array<{ key: string; coverType: CoverType; assetId?: string; label: string; minSumCovered?: number; payer: string; state: CoverState; policyId: string | null; coveredUntil: string | null }>;
    blockers: { pool: string[]; disburse: string[] };
  } | null;
  commitments: Array<{ id: string; source: CapitalSource; partyName: string; amount: number | string; currency: string; status: 'PLEDGED' | 'EVIDENCE_SUBMITTED' | 'EVIDENCED' | 'DEPOSITED' | 'REJECTED'; evidenceFileName: string | null; evidenceSha256: string | null; evidencedAt: string | null; depositReference: string | null; depositedAt: string | null; reviewNote: string | null; history: Array<{ at: string; byName: string; role: string; action: string; note?: string }>; createdAt: string }>;
  policies: Array<{ id: string; coverType: CoverType; assetId: string | null; provider: string; policyNumber: string; sumCovered: number | string; contribution: number | string | null; currency: string; startDate: string; endDate: string; lossPayee: string; conventional: boolean; shariahApprovalNote: string | null; fileName: string; sha256: string; status: 'SUBMITTED' | 'VERIFIED' | 'REJECTED'; verifiedAt: string | null; reviewNote: string | null; createdAt: string }>;
  assets: Array<{ assetId: string; name: string; mine: boolean }>;
  access: { manage: boolean; reviewCapital: boolean; reviewTakaful: boolean; assetOwner: boolean };
}
export interface SafeguardQueue {
  capital: Array<{ id: string; projectId: string; partyName: string; amount: number | string; currency: string; status: string; updatedAt: string; project: { projectName: string } }>;
  policies: Array<{ id: string; projectId: string; coverType: CoverType; provider: string; policyNumber: string; sumCovered: number | string; currency: string; conventional: boolean; createdAt: string; project: { projectName: string } }>;
}
export type ProjectRoadmapAction = 'safeguards' | 'pdp-dossier' | 'milestones' | 'project-analyzer' | 'contract-advisor' | 'asset-partnerships' | 'submit' | 'contracts' | 'launch-pool';
/** One step from registration to completion, worked out by the server from the project's records. */
export interface ProjectRoadmapStep {
  key: string;
  phase: 'PREPARE' | 'REVIEW' | 'FUND';
  title: string;
  status: 'DONE' | 'TODO' | 'WAITING' | 'LOCKED' | 'OPTIONAL' | 'BLOCKED';
  detail: string;
  who: string;
  action?: ProjectRoadmapAction;
}

export interface BackendProjectMilestone {
  id: string;
  title: string;
  targetDate?: string | null;
  completionPct: number;
  disbursementAmount: number | string;
  status: string;
  shariahSignoff: boolean;
  auditorSignoff: boolean;
}

export interface BackendProjectLifecycle {
  project: BackendProject;
  milestones: BackendProjectMilestone[];
  events: { id: string; fromStatus?: string | null; toStatus: string; note?: string | null; actorId: string; createdAt: string }[];
}

export interface BackendDueDiligenceScan {
  id: string;
  projectId: string;
  confidenceScore: number;
  missingDocuments: { title: string; status: string }[];
  findings: { title: string; description: string; severity: 'LOW' | 'MEDIUM' | 'HIGH'; mitigation: string }[];
  createdAt: string;
}

export interface BackendCreditSummary {
  userId: string;
  availableBalance: number;
  usedCredits: number;
  remainingCredits: number;
  usedThisMonth: number;
  monthlyAllowance: number;
  additionalCredits: number;
  totalPoolCredits: number;
  resetDate: string;
  userTier: string;
  purchasedCredits?: number;
  bonusCredits?: number;
  /** Administrators and Shariah reviewers: AI is not charged for the active role. */
  creditExempt?: boolean;
}

export interface BackendCreditTransaction {
  id: string;
  userId?: string;
  type: string;
  operationKey?: string | null;
  targetEntity?: string | null;
  credits: number;
  balanceBefore: number;
  balanceAfter: number;
  amountMYR?: number | string | null;
  paymentMethod?: string | null;
  createdAt: string;
}

export type PoolReviewKind = 'RISK_CHECK' | 'DUE_DILIGENCE';
/** An investor's AI check of a pool: facts and checks from the platform's records, plus the AI's comment. */
export interface PoolReview {
  id: string;
  kind: PoolReviewKind;
  createdAt: string;
  facts: Record<string, unknown>;
  checks: Array<{ title: string; status: 'OK' | 'WATCH' | 'CONCERN'; detail: string }>;
  output?: { recommendation?: { summary?: string }; reasoningSummary?: { positiveFactors?: string[]; concerns?: string[] } } | null;
}

/** AI offer memo draft of a project (PDP Professional and Apex). */
export interface OfferMemo { id: string; createdAt: string; summary: string; missing: string[]; sections: Array<{ heading: string; body: string }> }

/** A project's raise for its sponsor (PDP Professional and Apex): amounts only, no investor names. */
export interface ProjectFundingAnalytics {
  projectId: string;
  currency: string | null;
  target: number;
  raised: number;
  raisedPct: number;
  pending: number;
  pendingOrders: number;
  investors: number;
  averageInvestment: number;
  largestInvestorPct: number;
  relatedPartyAmount: number;
  refunded: number;
  cancelled: number;
  bands: Array<{ label: string; investors: number; amount: number }>;
  daily: Array<{ date: string; amount: number; total: number }>;
}

export interface BackendMembershipStatus {
  userId: string;
  planId: string;
  planName: string;
  tier: string;
  billingInterval: 'monthly' | 'annual';
  status: string;
  /** FREE, ACTIVE, EXPIRING_SOON (within 7 days of the end) or GRACE (ended, still usable). */
  lifecycleStatus: 'FREE' | 'ACTIVE' | 'EXPIRING_SOON' | 'GRACE';
  currentPeriodStart: string;
  currentPeriodEnd: string;
  daysRemaining: number;
  graceEndsAt: string | null;
  graceDays: number;
  renewalMode: 'MANUAL' | 'NONE';
  autoRenew: boolean;
  paymentMethodSummary: string;
  aiCreditsRemaining: number;
  aiCreditsTotal: number;
  redeemableCredits: number;
  creditValueMYR: number;
  fpxFeeMYR: number;
  toyyibPayMinimumMYR: number;
  pendingMembershipPayments: number;
  /** MEMBER (investor plans) or PDP (sponsor plans). */
  audience?: 'MEMBER' | 'PDP';
  /** Sponsors only: what the PDP plan allows and how much the organisation has used. null limits are unlimited. */
  pdp?: { activeProjectLimit: number | null; activeProjects: number; freeFeasibilityReruns: number | null; includedPromotions: { count: number; periodDays: number; used: number; remaining: number } };
}

export interface BackendTransaction { id: string; type: string; description: string; status: string; amountMYR: number; amountUSD: number; credits: number; method: string; invoiceNumber?: string | null; createdAt: string; receiptAvailable: boolean; paymentId?: string; gatewayBillCode?: string | null; gatewayTransactionId?: string | null; failureReason?: string | null; fpxFeeMYR?: number; simulated?: boolean; }

export interface BackendDocumentAnalysis {
  id: string;
  documentName: string;
  parties: string[];
  importantDates: string[];
  extractedFigures: string[];
  keyTerms: string[];
  confidence: { level: 'LOW' | 'MEDIUM' | 'HIGH'; scorePercent: number; disclaimer: string };
  requiresHumanReview: boolean;
}

export interface CreateProjectInput {
  /** Ignored: the server gives the reference number. */
  projectCode?: string;
  projectName: string;
  description: string;
  organisationId: string;
  countryNodeId: string;
  sector: string;
  totalProjectCost: number;
  sponsorContribution: number;
  fundingRequired: number;
  proposedShariahContract: string;
  projectSponsorId: string;
  sponsorEntityType?: string;
  expectedYieldPct?: number;
  tenureMonths?: number;
  location?: string;
}

export interface BackendProjectDocument {
  id: string;
  projectId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  extractionStatus: 'EXTRACTED' | 'FAILED' | 'NOT_APPLICABLE';
  extractionError?: string | null;
  extractedText: string;
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
  /** Evidence slots this file fills; such a file is kept when Data Room duplicates are removed. */
  evidenceRequirements?: Array<{ evidenceType: string }>;
}

export interface BackendEvidenceRequirement {
  id: string;
  projectId: string;
  evidenceType: string;
  description: string;
  requiredFormat: string;
  priority: string;
  status: 'MISSING' | 'UPLOADED' | 'AI_PROCESSING' | 'AI_PRECHECKED' | 'VERIFIED' | 'REQUIRES_REVIEW';
  uploadedDocumentId?: string | null;
  verificationStatus: string;
  confidenceScore: number;
  verificationResult?: { analysisId?: string; extractedInformation?: Record<string, unknown>; validationResult?: string; missingFields?: string[]; integrityFlags?: DocumentIntegrityFlag[] } | null;
  uploadedDocument?: (Pick<BackendProjectDocument, 'id' | 'fileName' | 'mimeType' | 'extractionStatus' | 'createdAt'> & { sha256?: string | null; integrity?: { flags?: DocumentIntegrityFlag[] } | null }) | null;
}

export interface HashChainStatus { chain: string; valid: boolean; sealedCount: number; unsealedCount: number; headSequence: number; headHash: string; firstBreak: { sequence: number; recordId: string; reason: string } | null }
export interface HashChainReport { checkedAt: string; chains: HashChainStatus[] }

/** Advisory tamper signal on uploaded evidence (server/src/projects/document-integrity.ts). */
export interface DocumentIntegrityFlag { code: string; message: string }

export interface BackendProjectTeamMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: string;
  qualification: string;
  avatarUrl: string;
}

export interface ProjectTeamCandidate {
  id: string;
  name: string;
  email: string;
  roles: string[];
}

export type ProjectAnnouncementType = 'Quarterly Update' | 'Financial Statement' | 'Milestone Notice' | 'Dividends Announcement' | 'Compliance Notice';

export interface CreateProjectAnnouncementInput {
  title: string;
  body: string;
  announcementType: ProjectAnnouncementType;
}

export interface BackendProjectAnnouncement {
  id: string;
  title: string;
  body: string;
  date: string;
  author: string;
  type: ProjectAnnouncementType;
  readCount: number;
}

export interface BackendPromotionPackage {
  id: string;
  title: string;
  badgeType: 'Featured' | 'Sponsored' | 'Promoted';
  durationDays: number;
  priceMYR: number;
  creditsCost: number;
}

export interface BackendProjectPromotion {
  id: string;
  projectId: string;
  packageName: string;
  badgeType: 'Featured' | 'Sponsored' | 'Promoted';
  status: string;
  startDate: string;
  endDate: string | null;
  priceMYR: number | string;
  paymentMethod: string;
  paymentStatus: string;
  views: number;
  clicks: number;
  investorLeads: number;
  payment?: { id: string; amountMYR: number | string; method: string; status: string; providerRef?: string | null; createdAt: string; updatedAt: string } | null;
  /** Set when the promotion is paid in RM through ToyyibPay: where to send the payer. */
  paymentId?: string;
  paymentUrl?: string;
}

export interface CreateProjectPromotionInput {
  packageId: string;
  startDate: string;
  /** PLAN: a featured promotion included in the sponsor's PDP plan. */
  paymentMethod: 'RM' | 'CREDITS' | 'PLAN';
}

export interface BackendAccess {
  userId: string;
  role: string;
  assignedRoles: string[];
  countryNodeId: string;
  organisationId: string;
}

export type PdpKybDecision = 'APPROVED' | 'REJECTED' | 'REQUEST_INFO';

interface BackendPdpApplication {
  id: string;
  applicationNumber: string;
  userId: string;
  userEmail: string;
  countryCode: string;
  countryName: string;
  status: PDPApplication['status'];
  kybStatus: PDPApplication['kybStatus'];
  payload: Partial<PDPApplication>;
  createdAt: string;
  updatedAt: string;
  submittedAt?: string;
  reviewNote?: string | null;
  reviewedAt?: string;
  history?: PDPApplication['reviewHistory'];
}

function mapPdpApplication(application: BackendPdpApplication): PDPApplication {
  return {
    ...(application.payload as PDPApplication),
    id: application.id,
    applicationNumber: application.applicationNumber,
    userId: application.userId,
    userEmail: application.userEmail,
    countryCode: application.countryCode,
    countryName: application.countryName,
    status: application.status,
    kybStatus: application.kybStatus,
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
    submittedAt: application.submittedAt,
    reviewNote: application.reviewNote ?? undefined,
    reviewedAt: application.reviewedAt,
    reviewHistory: application.history ?? [],
  };
}

export type AgreementStatus = 'DRAFT' | 'LEGAL_REVIEW' | 'SHARIAH_REVIEW' | 'APPROVED' | 'CHANGES_REQUESTED' | 'EXECUTION';
export type AgreementAction = 'LEGAL_REVIEW' | 'SHARIAH_REVIEW' | 'APPROVED' | 'CHANGES_REQUESTED' | 'EXECUTION';
export interface AgreementAvailableAction { action: AgreementAction; label: string }
export type AgreementPartyAction = 'CONSENT' | 'UPLOAD_SIGNED';
/** A copy of an approved agreement signed on paper and uploaded; a Legal Officer accepts or rejects it. */
export interface AgreementSignedCopy { id: string; version: number; fileName: string; sha256: string; uploadedBy: string; uploadedByName: string; side: 'OWNER' | 'PDP' | 'TENANT' | null; uploadedAt: string; status: 'PENDING' | 'ACCEPTED' | 'REJECTED'; reviewedByName: string | null; reviewedAt: string | null; reviewNote: string | null }
export type OrganisationKybStatus = 'NOT_SUBMITTED' | 'SUBMITTED' | 'CHANGES_REQUESTED' | 'APPROVED' | 'REJECTED';
export type OrganisationKybDocumentType = 'SSM_PROFILE' | 'DIRECTORS' | 'SHAREHOLDERS' | 'BOARD_RESOLUTION' | 'OTHER';
/** An organisation's registration details and business verification (KYB). */
/** A project's quarterly performance report (server/src/performance-reports). */
export interface PerformanceReportInput {
  revenueActual: number; revenueProjected: number; costActual: number; costProjected: number;
  milestonesOnTimePct: number; budgetUsedPct: number; shariahIncidents: number;
  auditFindings?: string; commentary?: string;
  sectorKpis?: Array<{ name: string; unit: string; actual: number; target: number }>;
}
export interface PerformanceReport extends Required<PerformanceReportInput> {
  id: string; projectId: string; projectName?: string; year: number; quarter: number; currency: string;
  profitDistributed: number; status: 'DRAFT' | 'SUBMITTED' | 'RETURNED' | 'VERIFIED';
  submittedAt: string | null; verifiedAt: string | null; reviewNote: string | null;
  history: Array<{ at: string; byName: string; action: string; note?: string }>;
}

/** Admin Center governance records (server/src/governance). */
export interface RiskInput { countryNodeId?: string; title: string; category: string; likelihood: number; impact: number; ownerName: string; mitigation?: string; status?: string; reviewDue?: string }
export interface RiskItem extends Required<Omit<RiskInput, 'countryNodeId' | 'reviewDue'>> { id: string; countryNodeId: string; reviewDue: string | null; score: number; createdAt: string; updatedAt: string }
export interface IncidentRecord { id: string; countryNodeId: string; title: string; category: string; severity: string; description: string; occurredAt: string; status: string; resolution: string | null; resolvedAt: string | null; history: Array<{ at: string; byName: string; status: string; note: string }>; createdAt: string }
export interface FatwaInput { countryNodeId?: string; reference: string; title: string; issuedBy: string; issuedOn: string; topic: string; summary: string; sourceUrl?: string; status?: string }
export interface FatwaRecord extends Omit<FatwaInput, 'countryNodeId' | 'sourceUrl'> { id: string; countryNodeId: string | null; sourceUrl: string | null; status: string; createdAt: string }
export interface FeeSchedule {
  plans: Array<{ id: string; name: string; monthlyPriceMYR: number; annualPriceMYR: number; aiCreditsMonthly: number; userSeats: number }>;
  creditPackages: Array<{ id: string; credits: number; bonusCredits: number; priceMYR: number }>;
  aiOperations: Array<{ operationKey: string; operationName: string; creditsRequired: number }>;
  promotionPackages: Array<{ id: string; title: string; durationDays: number; priceMYR: number; creditsCost: number }>;
  paymentGatewayFeeMYR: number;
  creditValueMYR: number;
}
export interface CountryRules {
  countries: Array<{ code: string; name: string; currency: string; regulatoryProfile: string; status: string; minSponsorContributionPct: number; kycLimits: Array<{ level: string; limit: number | null }>; collectionBank: string | null }>;
  requiredKybDocuments: string[];
  limitsError: string | null;
}

export type OrganisationEntityType ='GLC' | 'COMPANY' | 'INSTITUTION' | 'INDIVIDUAL';
export interface OrganisationKyb {
  id: string;
  name: string;
  countryNodeId: string;
  registrationNumber: string | null;
  registeredAddress: string | null;
  entityType: OrganisationEntityType | null;
  groupName: string | null;
  kybStatus: OrganisationKybStatus;
  kybSubmittedAt: string | null;
  kybReviewedAt: string | null;
  kybNote: string | null;
  kybHistory: Array<{ at: string; byName: string; role: string; action: string; note?: string }>;
  kybDocuments: Array<{ id: string; documentType: OrganisationKybDocumentType; fileName: string; mimeType: string; fileSize: number; sha256: string; createdAt: string }>;
  missing: string[];
  canEdit: boolean;
}
/** The signed agreement's seal and time-stamp, checked by the server. */
export interface AgreementIntegrity { status: 'NOT_SEALED' | 'SEALED' | 'VERIFIED' | 'MISMATCH'; /** PAPER_SCAN: the accepted copy signed on paper; E_SIGNATURE: signed electronically before paper signing. */ source?: 'PAPER_SCAN' | 'E_SIGNATURE'; checkedAt?: string; sha256?: string; sealedAt?: string; signer?: string | null; certificateSha256?: string; timestamp?: { at: string | null; authority: string | null; serial: string | null } | null; note?: string | null }
/** One of the platform's checks on an agreement's text. */
export interface AgreementTextCheck { key: string; label: string; status: 'PASS' | 'WARN' | 'FAIL' | 'INFO'; detail: string }
export interface AgreementPartyRow { id?: string; role: 'OWNER' | 'PDP' | 'TENANT' | null; organisationId: string | null; displayName: string; consentedVersion: number | null; consentedAt?: string | null; signedAt: string | null; signatureName?: string | null; /** PAPER, or how it was signed electronically before paper signing. */ signatureMethod?: string | null }

export interface AgreementSummary {
  id: string;
  contractNumber: string;
  title: string | null;
  contractType: string;
  status: AgreementStatus;
  createdBy: string;
  organisationId: string;
  countryNodeId: string;
  createdAt: string;
  updatedAt: string;
  complianceStatus: string | null;
  availableActions: AgreementAvailableAction[];
  /** What the viewer's side can do: agree to the latest version, or upload the copy signed on paper. */
  partyActions?: Array<{ action: AgreementPartyAction; label: string }>;
  /** A signed copy waits for Legal's check; and whether the viewer is the Legal Officer who may check it. */
  signedCopyPending?: boolean;
  signedCopyToCheck?: boolean;
  /** Sides that have not uploaded their signed copy yet. */
  signedCopySidesToUpload?: string[];
  /** Why the parties cannot sign yet (the project awaits the Shariah board's approval). */
  signingBlocked?: string | null;
  engagementId?: string | null;
  latestVersion?: number;
  parties?: AgreementPartyRow[];
  /** What the agreement covers: the asset, and its project (partnership) or unit (lease). Null for other agreements. */
  subject?: { asset: string; context: string } | null;
}

export interface AgreementDetail extends Omit<AgreementSummary, 'complianceStatus'> {
  /** Everyone who has opened the agreement (counted at most once an hour per person), most recent first. */
  viewedBy?: Array<{ userId: string; name: string; role: string; lastViewedAt: string; times: number }>;
  /** Every copy signed on paper and uploaded, newest first. */
  signedCopies?: AgreementSignedCopy[];
  /** The viewer is a Legal Officer who may check the pending signed copies (once every side uploaded its copy). */
  canCheckSignedCopy?: boolean;
  /** Sides (OWNER, PDP, TENANT) that have not uploaded their signed copy yet; Legal checks once this is empty. */
  signedCopySidesToUpload?: string[];
  complianceReport: { status?: string; checks?: Array<{ key: string; label: string; pass: boolean; severity: string }> } | null;
  versions: Array<{ id: string; version: number; content: { sections?: Array<{ number: string; title: string; paragraphs: string[] }>; approvedClauseIds?: string[]; shariahRuleIds?: string[] } }>;
  events: Array<{ id: string; eventType: string; fromStatus: string | null; toStatus: string | null; actorId: string; createdAt: string; metadata: { note?: string | null; role?: string; byName?: string; version?: number; versionHash?: string | null; checks?: { fail: string[]; warn: string[] }; aiAssisted?: { runId: string }; override?: { grounds: string[]; reason: string } } | null }>;
}

export interface LeasableUnitInput {
  assetId: string;
  label: string;
  description?: string;
  floorArea?: number;
  floorAreaUnit?: 'SQFT' | 'SQM';
  monthlyRent: number;
  currency: string;
  depositMonths?: number;
  /** Electricity and water deposit, in months of rent. */
  utilityDepositMonths?: number;
  /** A fixed amount held while the tenant fits out the space. */
  renovationDeposit?: number;
  utilitiesPaidBy?: UtilitiesPaidBy;
  minTermMonths?: number;
  availableFrom?: string;
  permittedUse?: string;
}

/** TENANT_DIRECT: meters in the tenant's name. OWNER_RECHARGE: the owner pays and bills the tenant at cost. */
export type UtilitiesPaidBy = 'TENANT_DIRECT' | 'OWNER_RECHARGE';
export type DepositKind = 'SECURITY' | 'UTILITY' | 'RENOVATION';

export interface LeasableUnitView {
  id: string;
  assetId: string;
  label: string;
  description: string;
  floorArea: number | null;
  floorAreaUnit: 'SQFT' | 'SQM';
  monthlyRent: number;
  currency: string;
  depositMonths: number;
  utilityDepositMonths: number;
  renovationDeposit: number;
  utilitiesPaidBy: UtilitiesPaidBy;
  minTermMonths: number;
  availableFrom: string | null;
  permittedUse: string;
  status: 'LISTED' | 'WITHDRAWN';
  asset: { name: string; assetType: string; region: string; location?: string; details?: Record<string, unknown> };
  ownerOrganisationName: string;
}

/** A verified asset a unit can be added to, with the utility deposit its state starts from. */
export interface LeasableAsset { id: string; name: string; assetType: string; state: string | null; utilityDepositMonths: number }
/** The utility deposit a new unit starts with, by state; `defaultMonths` where no rule applies. */
export interface UtilityDepositRules { defaultMonths: number; rules: Array<{ state: string; months: number }> }
export type UtilityChargeKind = 'ELECTRICITY' | 'WATER' | 'SEWERAGE' | 'OTHER';
/** A month's bill the owner paid and recharges to the tenant at cost. */
export interface LeaseUtilityRow { id: string; period: string; kind: UtilityChargeKind; amount: number; currency: string; billReference: string; dueDate: string; status: 'DUE' | 'PAID' | 'OVERDUE'; paidAt: string | null; reference: string | null }
/** Deposits passed between a lease and its renewal; `leaseId` is the other lease. */
export interface LeaseDepositCarry { leaseId: string; at: string; amounts: Record<DepositKind, number> }

export interface MyLeasableUnit extends LeasableUnitView {
  /** The end of the approved lease that holds the unit today. */
  occupiedUntil: string | null;
  /** Requests waiting for the owner's answer. */
  requests: number;
}

export interface AvailableUnit extends LeasableUnitView {
  /** Periods other approved or accepted leases already hold. */
  taken: Array<{ startDate: string; endDate: string }>;
}

export type LeaseStatus = 'PROPOSED' | 'ACCEPTED' | 'APPROVED' | 'DECLINED' | 'WITHDRAWN' | 'REJECTED' | 'ENDED';

export interface LeaseRentRow {
  period: string;
  dueDate: string;
  amount: number;
  currency: string;
  /** RECORDED: received, waiting for Accounts to confirm it (two-person recording). */
  status: 'DUE' | 'RECORDED' | 'PAID' | 'OVERDUE';
  paidAt: string | null;
  reference: string | null;
  /** Owner only: who recorded it, and when Accounts confirmed it. */
  recordedBy?: string | null;
  confirmedAt?: string | null;
  /** This person may confirm or reject the recorded payment (the server checks the Accounts duty). */
  canConfirm?: boolean;
}

export type OrganisationDuty = 'ACCOUNTS' | 'SOA' | 'COLLECTION' | 'FIELD' | 'LEGAL';
export type CollectionStage = 'OPEN' | 'REMINDER_1' | 'REMINDER_2' | 'REMINDER_3' | 'LEGAL' | 'PAID' | 'CLOSED';

/** The owner's people and what each does for its leases. */
export interface LeasingTeam {
  canManage: boolean;
  members: Array<{ userId: string; name: string; email: string; role: string; duties: OrganisationDuty[] }>;
}

/** The days an owner allows at each collection step: before a case opens, for each reminder, and before Legal. */
export interface CollectionTimings { graceDays: number; reminder1Days: number; reminder2Days: number; reminder3Days: number; legalDays: number }
export interface CollectionTimingsView {
  canManage: boolean;
  timings: CollectionTimings;
  defaults: CollectionTimings;
  /** Whether the owner has set its own timings (otherwise the defaults apply). */
  custom: boolean;
  updatedAt: string | null;
  limits: { min: number; max: number };
}

/** A month's rent the tenant has not paid, chased by the owner's collection team. */
export interface CollectionCase {
  id: string; leaseId: string; /** RENT, or the recharged utility bill's kind. */ itemKind?: string; period: string; amount: number; currency: string; stage: CollectionStage;
  unit: string; asset: string; tenantName: string; dueDate: string | null;
  /** When the next step is due; late is true once that date has passed. */
  actionDueAt: string | null; late: boolean;
  nextStep: CollectionStage | null;
  assignedUserId: string | null; assignedName: string | null;
  letters: Array<{ number: 1 | 2 | 3; sentAt: string }>;
  history: Array<{ at: string; byName: string; action: string; stage: CollectionStage; note?: string }>;
  followUps: Array<{ at: string; byName: string; channel: string; note: string; promiseDate?: string }>;
  closedAt: string | null; closedReason: string | null;
  canRemind: boolean; canEscalate: boolean; canAssign: boolean; canFollowUp: boolean; canClose: boolean;
  /** The Asset Owner, Legal and the collection team can download the legal pack (zip). */
  canDownloadLegalPack?: boolean;
}

export interface AssetLeaseView {
  id: string;
  status: LeaseStatus;
  awaiting: 'OWNER' | 'TENANT' | 'REVIEW' | 'NONE';
  myParty: 'OWNER' | 'TENANT' | null;
  canRespond: boolean;
  canWithdraw: boolean;
  canReview: boolean;
  canRecordPayment: boolean;
  canEnd: boolean;
  /** The tenant may ask to renew: the lease is approved and running, and no renewal is under way. */
  canRenew?: boolean;
  /** The owner may offer to renew, under the same conditions. */
  canOfferRenewal?: boolean;
  /** The tenant answers a renewal the owner offered: accepting or countering needs its Shariah declaration. */
  needsShariahDeclaration?: boolean;
  /** The owner pays the bills under this lease and can recharge them. */
  canChargeUtilities?: boolean;
  utilities?: LeaseUtilityRow[];
  utilitiesUnpaid?: number;
  /** The lease this one renews. */
  renewsLeaseId?: string | null;
  /** The renewal of this lease, under way or approved. */
  renewal?: { id: string; status: LeaseStatus } | null;
  canRecordDeposit: boolean;
  canReturnDeposit: boolean;
  /**
   * The deposits: security, utility (electricity and water) and renovation. Received together, refunded one by one
   * with reasoned deductions; `refundable` lists what the owner can refund now.
   */
  deposit: {
    amount: number; utility: number; renovation: number; total: number; utilitiesPaidBy: UtilitiesPaidBy;
    receivedAt: string | null; reference: string | null; returnedAt: string | null;
    refunds: Array<{ kind: DepositKind; amount: number; reference: string; paidAt: string; deductions: Array<{ reason: string; amount: number }> }>;
    refundable: DepositKind[];
    refundDueBy: string | null;
    /** Brought over from the lease this one renews. */
    carriedIn?: LeaseDepositCarry | null;
    /** Passed on to the lease that renews this one: only the rest can be refunded here. */
    carriedOut?: LeaseDepositCarry | null;
    /** What the tenant still has to pay, less what came over. */
    toCollect?: number;
  };
  unit: { id: string; label: string; floorArea: number | null; floorAreaUnit: string; permittedUse: string; minTermMonths: number };
  asset: { id: string; name: string; assetType: string; region: string; location?: string };
  ownerOrganisationName: string;
  tenantOrganisationName: string | null;
  monthlyRent: number;
  depositAmount: number;
  utilityDepositAmount: number;
  renovationDepositAmount: number;
  utilitiesPaidBy: UtilitiesPaidBy;
  currency: string;
  startDate: string;
  endDate: string;
  termMonths: number;
  intendedUse: string;
  tenantActivity: string;
  shariahFlags?: string[];
  legalApprovedAt: string | null;
  shariahApprovedAt: string | null;
  endedAt: string | null;
  history: Array<{ at: string; byName: string; party: string; action: string; note?: string; statement?: string; terms?: { monthlyRent: number; depositAmount: number; startDate: string; endDate: string; termMonths: number } }>;
  payments: LeaseRentRow[];
  rent: { paid: number; recorded?: number; overdue: number; due: number };
  /** The owner may send the statement of account (SOA) now; the server checks the SOA duty. */
  canSendStatement?: boolean;
  /** The Ijarah agreement drafted for the lease, once the owner drafts it. */
  agreement: { id: string; contractNumber: string; status: AgreementStatus } | null;
  /** The other side's contact person, once the lease is approved: the tenant's for the owner, the owner's for the tenant. */
  counterparty: { name: string; email: string; phone: string | null } | null;
  createdAt: string;
  updatedAt: string;
}

export interface SettlementPool {
  poolId: string;
  poolName: string;
  projectId: string;
  projectName: string;
  organisationId: string;
  countryNodeId: string;
  currency: string;
  status: string;
  akad: string;
  investorProfitSharePct: number | null;
  capital: number;
  investors: number;
  /** Project income recorded into the trust account for the pool, profit paid out of it, and what is left. */
  incomeRecorded: number;
  profitPaidOut: number;
  available: number;
  lastPeriod: { periodName: string; kind: string; status: string } | null;
  /** Income recorded but not yet confirmed by a second Settlement Officer: not available to pay from. */
  incomePending?: number;
  incomePendingCount?: number;
}

/** Project income recorded for a pool with the bank's proof, waiting for or past a second officer's check. */
export interface PoolIncomeReceipt {
  id: string;
  poolId: string;
  poolName: string | null;
  currency: string;
  amount: number | string;
  reference: string;
  receivedAt: string;
  note: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  recordedBy: string;
  recordedByName: string | null;
  confirmedByName: string | null;
  confirmedAt: string | null;
  rejectedByName: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  canConfirm: boolean;
}

export type PayeeAccount = { id: string; provider: string; maskedReference: string | null } | null;
export type PayeeIssue = 'COOLING_OFF' | 'NOT_VERIFIED' | 'NO_ACCOUNT' | null;
/** Who a share is paid to: an investor, part of an investor's profit to a beneficiary they named, the PDP or an asset owner. */
export type RecipientType = 'INVESTOR' | 'BENEFICIARY' | 'PDP_COSTS' | 'PDP_PROFIT' | 'OWNER_RENT' | 'OWNER_PROFIT';

export interface DistributionPreview {
  pool: { poolId: string; poolName: string; projectId: string; organisationId: string; countryNodeId: string; currency: string; status: string };
  periodName: string;
  year?: number;
  quarter?: number;
  /** The project's verified quarterly report the figures come from, and this pool's share of it. */
  report?: { id: string; revenue: number; costs: number; verifiedAt: string | null; verifiedByName: string | null; poolSharePct: number } | null;
  grossRevenue: number;
  eligibleCosts: number;
  netResult: number;
  unrecoveredLossBefore: number;
  lossOffset: number;
  distributableNet: number;
  investorProfitSharePct: number;
  investorProfit: number;
  totalAmount: number;
  kind: 'PROFIT' | 'LOSS' | 'ABSORBED';
  investors: Array<{ userId: string; name: string; capital: number; sharePct: number; amount: number; keeps?: number; destination: PayeeAccount; issue: PayeeIssue; beneficiaries?: Array<{ beneficiaryId: string; name: string; sharePct: number; amount: number; destination: PayeeAccount; issue: PayeeIssue }> }>;
  funds: { incomeRecorded: number; profitPaidOut: number; available: number };
  /** The settlement split: the fee kept from the net profit, and what the PDP and asset owners are paid. */
  platformFeePct?: number;
  platformFee?: number;
  pdp?: { userId: string; name: string; costs: number; profit: number; destination: PayeeAccount; issue: PayeeIssue };
  owners?: Array<{ kind: 'RENT' | 'PROFIT'; engagementId: string; userId: string; name: string; sharePct: number | null; amount: number; destination: PayeeAccount; issue: PayeeIssue }>;
  /** Everything paid out of the period's income. */
  payoutTotal?: number;
  problems: string[];
  /** Investors without a usable account: their share is held and sent once their account is verified. */
  heldCount?: number;
  managerSharePct?: number;
  managerProfit?: number;
}

export interface SettlementPayout {
  id: string;
  status: 'QUEUED' | 'SUBMITTED' | 'SETTLED' | 'FAILED' | 'REVERSED';
  providerReference: string | null;
  failureReason: string | null;
  amount: number | string;
  /** False for the officer who marked it sent: another officer confirms the money arrived. */
  canSettle?: boolean;
  hasProof?: boolean;
  settlementNote?: string | null;
}

export interface SettlementDistribution {
  id: string;
  performanceReportId?: string | null;
  poolSharePct?: number | string | null;
  /** The manager's (mudarib's) share under the akad, kept by the PDP: recorded, not paid by the platform. */
  managerProfit?: number | string | null;
  investorProfitSharePct?: number | string | null;
  kind: 'PROFIT' | 'LOSS' | 'ABSORBED';
  projectId: string;
  poolId: string | null;
  poolName: string | null;
  organisationId: string;
  countryNodeId: string;
  status: string;
  periodName: string;
  currency: string;
  totalAmount: number | string;
  grossRevenue: number | string | null;
  eligibleCosts: number | string | null;
  netProfit: number | string | null;
  lossOffset: number | string | null;
  createdBy: string;
  createdByName: string | null;
  approvedByName: string | null;
  canApprove: boolean;
  createdAt: string;
  platformFeePct?: number | string | null;
  platformFee?: number | string | null;
  pdpCostRepayment?: number | string | null;
  ownerPayout?: number | string | null;
  pdpProfit?: number | string | null;
  allocations: Array<{ id: string; beneficiaryUserId: string; beneficiaryName: string | null; recipientType?: RecipientType; estateBeneficiaryName?: string | null; amount: number | string; status: string; destination: { provider: string; maskedReference: string; accountHolder: string | null } | null; payoutInstruction: SettlementPayout | null }>;
}

/** A project as an administrator manages it: archived or suspended, and what is at stake. */
export interface ManagedProject {
  projectId: string;
  projectCode: string;
  projectName: string;
  status: string;
  countryNodeId: string;
  createdAt: string;
  organisationName: string;
  archivedAt: string | null;
  archivedReason: string | null;
  suspendedAt: string | null;
  suspendedReason: string | null;
  pools: Array<{ poolId: string; poolName: string; status: string; currency: string }>;
  settled: Array<{ currency: string; amount: number }>;
  hasSettledMoney: boolean;
  pendingOrders: number;
}

/** A payout already sent to the bank, as the statement matching shows it. */
export interface StatementPayout { id: string; amount: number; currency: string; providerReference: string | null; periodName: string; beneficiaryName: string | null; submittedAt: string | null }
export interface StatementLineView { line: number; date: string; description: string; amount: number }
/** A bank statement paired with the payouts already sent: nothing is settled until the officer confirms. */
export interface BankStatementMatch {
  currency: string;
  lineCount: number;
  submittedCount: number;
  /** REFERENCE: the transfer reference is in the line and the amount agrees. AMOUNT: only the amount agrees (unique on both sides). */
  matches: Array<{ payoutId: string; line: StatementLineView; basis: 'REFERENCE' | 'AMOUNT'; payout: StatementPayout }>;
  mismatches: Array<{ payoutId: string; line: StatementLineView; expected: number; payout: StatementPayout }>;
  ambiguous: Array<{ amount: number; payoutIds: string[]; lines: number[]; payouts: StatementPayout[] }>;
  unmatchedLines: StatementLineView[];
  unmatchedPayouts: StatementPayout[];
}
