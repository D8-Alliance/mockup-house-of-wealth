import { StatementsService } from './statements.service';
import { renderStatementCsv } from './statement-render';

describe('investor register export', () => {
  const user = (role: string, userId = 'SPONSOR') => ({ userId, role, organisationId: 'ORG-A', countryNodeId: 'CN-MYS', assignedRoles: [role] }) as never;
  const setup = (tier: string) => {
    const prisma = {
      project: { findUnique: jest.fn().mockResolvedValue({ projectId: 'P1', projectCode: 'PRJ-1', projectName: 'Solar', status: 'FUNDING_OPEN', projectSponsorId: 'SPONSOR', organisationId: 'ORG-A', countryNodeId: 'CN-MYS' }) },
      investmentContribution: { findMany: jest.fn().mockResolvedValue([
        { investorUserId: 'I1', poolId: 'POOL-1', amount: 1000, currency: 'MYR', createdAt: new Date('2025-01-10T00:00:00Z'), order: { relatedParty: false } },
        { investorUserId: 'I1', poolId: 'POOL-1', amount: 500, currency: 'MYR', createdAt: new Date('2026-06-10T00:00:00Z'), order: { relatedParty: false } },
        { investorUserId: 'I2', poolId: 'POOL-1', amount: 3500, currency: 'MYR', createdAt: new Date('2026-06-11T00:00:00Z'), order: { relatedParty: true } },
      ]) },
      wealthPool: { findMany: jest.fn().mockResolvedValue([{ poolId: 'POOL-1', poolName: 'Solar Pool A' }]) },
      user: { findMany: jest.fn().mockResolvedValue([{ id: 'I1', name: 'Aminah' }, { id: 'I2', name: 'Ravi' }]) },
    };
    const audit = { recordActor: jest.fn() };
    const membership = { planFor: jest.fn().mockResolvedValue({ tier }) };
    return { audit, service: new StatementsService(prisma as never, audit as never, {} as never, membership as never) };
  };

  it('is locked for a sponsor on PDP Standard', async () => {
    await expect(setup('FREE_PDP').service.investorRegister(user('Project Sponsor'), 'P1', {})).rejects.toThrow('part of PDP Professional Sponsor');
  });

  it('is refused to someone else\'s sponsor, even on a paid plan', async () => {
    await expect(setup('PRO_PDP').service.investorRegister(user('Project Sponsor', 'OTHER'), 'P1', {})).rejects.toThrow('Only the project\'s sponsor');
  });

  it('lists each investor\'s capital per pool, largest first, with names but no contact details', async () => {
    const { service, audit } = setup('ENTERPRISE_PDP');
    const register = await service.investorRegister(user('Project Sponsor'), 'P1', { from: '2026-01-01', to: '2026-12-31' });
    expect(register.summary).toEqual([['Investors', '2'], ['Capital held at period end', '5000.00'], ['Capital received in period', '4000.00']]);
    expect(register.sections[0].rows).toEqual([
      ['I2', 'Ravi', 'Solar Pool A', '3500.00', '70.00%', '3500.00', expect.any(String), 'Yes'],
      ['I1', 'Aminah', 'Solar Pool A', '1500.00', '30.00%', '500.00', expect.any(String), 'No'],
    ]);
    expect(renderStatementCsv(register)).not.toMatch(/@/);
    expect(audit.recordActor).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'statement.investor_register.generate' }));
  });

  it('is open to finance staff of the tenant', async () => {
    await expect(setup('FREE').service.investorRegister(user('Finance Officer', 'FIN'), 'P1', {})).resolves.toEqual(expect.objectContaining({ kind: 'INVESTOR_REGISTER' }));
  });
});
