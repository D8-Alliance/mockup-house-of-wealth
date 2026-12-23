import { DistributionService } from './distribution.service';
import { AuthenticatedUser } from '../auth/identity.service';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../audit/audit.service';
import { FinancialLedgerService } from '../financial/financial-ledger.service';

jest.mock('../prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../audit/audit.service', () => ({ AuditService: class {} }));
jest.mock('../financial/financial-ledger.service', () => ({ FinancialLedgerService: class {} }));

const officer: AuthenticatedUser = { userId: 'USR-OPS', idpSubjectId: 'USR-OPS', email: 'ops@example.test', name: 'Ops', role: 'Settlement Officer', countryNodeId: 'CN-MYS', organisationId: 'ORG-A', assignedRoles: ['Settlement Officer'] };
const distribution = { id: 'DIST-1', organisationId: 'ORG-A', countryNodeId: 'CN-MYS' };
const payout = (status: string, ledgerTransactionId = 'LTX-1', destinationId: string | null = null, submittedBy: string | null = null) => ({ id: 'PAY-OUT-1', status, submittedBy, amount: 100, providerReference: 'BANK-REF-1', allocationId: 'ALLOC-1', beneficiaryUserId: 'USR-INV', destinationId, allocation: { distributionId: 'DIST-1', beneficiaryUserId: 'USR-INV', amount: 100, currency: 'MYR', ledgerTransactionId, distribution: { ...distribution, periodName: 'Q1 2027' } } });

/** In-memory payout status so the conditional claims behave like the database. */
function setup(initialStatus: string, options: { destinationId?: string; accounts?: Array<{ id: string; status: string; destinationHash: string; cooldownUntil: Date | null }>; pending?: number; submittedBy?: string } = {}) {
  const state = { status: initialStatus, ledgerTransactionId: 'LTX-1' as string | null };
  const accounts = options.accounts ?? [];
  const tx = {
    payoutInstruction: {
      count: jest.fn(async () => options.pending ?? 0),
      updateMany: jest.fn(async ({ where, data }: { where: { status: string | { in: string[] } }; data: { status: string } }) => {
        const allowed = typeof where.status === 'string' ? [where.status] : where.status.in;
        if (!allowed.includes(state.status)) return { count: 0 };
        state.status = data.status;
        return { count: 1 };
      }),
      findUniqueOrThrow: jest.fn(async () => ({ id: 'PAY-OUT-1', status: state.status })),
    },
    distributionAllocation: {
      findUniqueOrThrow: jest.fn(async () => ({ id: 'ALLOC-1', ledgerTransactionId: state.ledgerTransactionId })),
      count: jest.fn(async () => 0),
      update: jest.fn(async ({ data }: { data: { ledgerTransactionId?: string } }) => { if (data.ledgerTransactionId) state.ledgerTransactionId = data.ledgerTransactionId; return {}; }),
    },
    distribution: { update: jest.fn(async () => distribution), findUniqueOrThrow: jest.fn(async () => distribution) },
    payoutDestination: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => accounts.find((account) => account.id === where.id) ?? null),
      findMany: jest.fn(async () => accounts.filter((account) => account.status === 'VERIFIED')),
    },
    payoutProviderEvent: { findUnique: jest.fn(async () => null), create: jest.fn(), update: jest.fn() },
  };
  const prisma = {
    payoutInstruction: { findUnique: jest.fn(async () => payout(state.status, state.ledgerTransactionId ?? 'LTX-1', options.destinationId ?? null, options.submittedBy ?? null)) },
    payoutSettlementProof: { findFirst: jest.fn(async () => null), create: jest.fn(async () => ({ id: 'PROOF-1' })) },
    payoutDestination: { findUnique: jest.fn(async ({ where }: { where: { id: string } }) => accounts.find((account) => account.id === where.id) ?? null) },
    ledgerTransaction: { findUnique: jest.fn(async () => ({ id: 'LTX-1', currency: 'MYR', entries: [{ accountId: 'USER-ACC', direction: 'DEBIT', amount: 100, description: 'Beneficiary distribution' }, { accountId: 'POOL-ACC', direction: 'CREDIT', amount: 100, description: 'Pool distribution' }] })) },
    $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
  };
  const ledger = {
    reverseInTransaction: jest.fn(async () => ({ id: 'LTX-REV' })),
    postInTransaction: jest.fn(async () => ({ id: 'LTX-2' })),
    getBalance: jest.fn(async () => ({ balance: 1000 })),
  };
  const notifications = { notifyUsers: jest.fn() };
  const service = new DistributionService(prisma as unknown as PrismaService, ledger as unknown as FinancialLedgerService, { recordActor: jest.fn() } as unknown as AuditService, notifications as never);
  return { service, state, ledger, tx, notifications };
}

describe('DistributionService payouts', () => {
  it('reverses a failed payout only once, even when the provider later reports FAILED too', async () => {
    const { service, state, ledger } = setup('SUBMITTED');
    await service.failPayout(officer, 'PAY-OUT-1', 'Bank rejected the account');
    const webhook = await service.handleProviderWebhook('bank', 'EVT-1', 'PAY-OUT-1', 'payout.failed', 'FAILED', 'BANK-REF-1', { reason: 'rejected' });
    expect(ledger.reverseInTransaction).toHaveBeenCalledTimes(1);
    expect(webhook).toMatchObject({ applied: false, status: 'FAILED' });
    expect(state.status).toBe('FAILED');
  });

  it('never reverses a settled payout from a FAILED webhook; it is left for an operator', async () => {
    const { service, state, ledger } = setup('SETTLED');
    const webhook = await service.handleProviderWebhook('bank', 'EVT-2', 'PAY-OUT-1', 'payout.failed', 'FAILED', 'BANK-REF-1', { reason: 'returned' });
    expect(ledger.reverseInTransaction).not.toHaveBeenCalled();
    expect(webhook).toMatchObject({ applied: false, status: 'SETTLED' });
    expect(state.status).toBe('SETTLED');
  });

  it('posts the distribution again when a failed payout is retried', async () => {
    const { service, state, ledger } = setup('FAILED');
    await service.retryPayout(officer, 'PAY-OUT-1');
    expect(ledger.postInTransaction).toHaveBeenCalledWith(expect.anything(), officer, expect.objectContaining({
      idempotencyKey: 'payout-retry:PAY-OUT-1:LTX-1',
      entries: [expect.objectContaining({ accountId: 'USER-ACC', direction: 'DEBIT', amount: 100 }), expect.objectContaining({ accountId: 'POOL-ACC', direction: 'CREDIT', amount: 100 })],
    }));
    expect(state).toEqual({ status: 'QUEUED', ledgerTransactionId: 'LTX-2' });
  });

  it('reverses the re-posted entry, not the old one, when a retried payout fails again', async () => {
    const { service, ledger } = setup('FAILED');
    await service.retryPayout(officer, 'PAY-OUT-1');
    await service.failPayout(officer, 'PAY-OUT-1', 'Rejected again');
    expect(ledger.reverseInTransaction).toHaveBeenCalledWith(expect.anything(), officer, 'LTX-2', 'payout-failure:PAY-OUT-1:LTX-2', expect.any(String));
  });

  it('refuses to retry when the pool no longer has the money', async () => {
    const { service, ledger } = setup('FAILED');
    ledger.getBalance.mockResolvedValueOnce({ balance: 40 });
    await expect(service.retryPayout(officer, 'PAY-OUT-1')).rejects.toThrow(/enough balance/);
    expect(ledger.postInTransaction).not.toHaveBeenCalled();
  });

  it('sends a reversed payout again, posting it to the ledger again', async () => {
    const { service, state, ledger } = setup('REVERSED');
    await service.retryPayout(officer, 'PAY-OUT-1');
    expect(ledger.postInTransaction).toHaveBeenCalledTimes(1);
    expect(state.status).toBe('QUEUED');
  });

  it('will not send a queued payout to an account suspended for an estate case', async () => {
    const { service, state } = setup('QUEUED', { destinationId: 'DEST-OLD', accounts: [{ id: 'DEST-OLD', status: 'SUSPENDED', destinationHash: 'h1', cooldownUntil: null }] });
    await expect(service.submitPayout(officer, 'PAY-OUT-1', 'BANK-REF-9')).rejects.toThrow(/no longer verified/);
    expect(state.status).toBe('QUEUED');
  });

  it('retries to the estate account when the old account was suspended', async () => {
    const { service, tx } = setup('FAILED', { destinationId: 'DEST-OLD', accounts: [{ id: 'DEST-OLD', status: 'SUSPENDED', destinationHash: 'h1', cooldownUntil: null }, { id: 'DEST-ESTATE', status: 'VERIFIED', destinationHash: 'h2', cooldownUntil: null }] });
    await service.retryPayout(officer, 'PAY-OUT-1');
    expect(tx.payoutInstruction.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ destinationId: 'DEST-ESTATE' }) }));
    expect(tx.distributionAllocation.update).toHaveBeenCalledWith(expect.objectContaining({ data: { destinationId: 'DEST-ESTATE' } }));
  });

  it('refuses the retry while the only new account is still in its cooling-off', async () => {
    const { service } = setup('FAILED', { destinationId: 'DEST-OLD', accounts: [{ id: 'DEST-OLD', status: 'SUSPENDED', destinationHash: 'h1', cooldownUntil: null }, { id: 'DEST-NEW', status: 'VERIFIED', destinationHash: 'h2', cooldownUntil: new Date(Date.now() + 3600_000) }] });
    await expect(service.retryPayout(officer, 'PAY-OUT-1')).rejects.toThrow(/cooling-off/);
  });

  it('will not mark a payout paid without the bank\'s proof', async () => {
    const { service, state } = setup('SUBMITTED', { submittedBy: 'USR-SENDER' });
    await expect(service.settlePayout(officer, 'PAY-OUT-1')).rejects.toThrow(/proof/);
    expect(state.status).toBe('SUBMITTED');
  });

  it('will not let the officer who marked it sent also confirm it was paid', async () => {
    const { service, state } = setup('SUBMITTED', { submittedBy: 'USR-OPS' });
    await expect(service.settlePayout(officer, 'PAY-OUT-1', { proof: { originalname: 'transfer.pdf', size: 900, buffer: Buffer.from('%PDF-1.4 transfer') } as Express.Multer.File })).rejects.toThrow(/another settlement officer/);
    expect(state.status).toBe('SUBMITTED');
  });

  it('marks it paid with the proof, by a different officer, and records both', async () => {
    const { service, tx, state } = setup('SUBMITTED', { submittedBy: 'USR-SENDER' });
    await service.settlePayout(officer, 'PAY-OUT-1', { proof: { originalname: 'transfer.pdf', size: 900, buffer: Buffer.from('%PDF-1.4 transfer') } as Express.Multer.File });
    expect(state.status).toBe('SETTLED');
    expect(tx.payoutInstruction.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ settledBy: 'USR-OPS', settlementProofId: 'PROOF-1' }) }));
  });

  it('a SETTLED webhook settles the distribution when it was the last payout, and tells the investor', async () => {
    const { service, tx, notifications } = setup('SUBMITTED', { pending: 0 });
    const result = await service.handleProviderWebhook('bank', 'EVT-9', 'PAY-OUT-1', 'payout.settled', 'SETTLED', 'BANK-REF-1', {});
    expect(result).toMatchObject({ applied: true, status: 'SETTLED' });
    expect(tx.distribution.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'SETTLED' }) }));
    expect(notifications.notifyUsers).toHaveBeenCalledWith(['USR-INV'], expect.objectContaining({ title: 'Profit paid to your bank account' }));
  });
});
