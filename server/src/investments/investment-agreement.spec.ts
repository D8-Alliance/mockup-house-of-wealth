import { agreementStatus, buildInvestmentAgreement, investmentAgreementNumber, renderInvestmentAgreementPdf } from './investment-agreement';
import { agreementCheckBlocker } from './investment-agreements.service';
import { AuthenticatedUser } from '../auth/identity.service';

jest.mock('../prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../audit/audit.service', () => ({ AuditService: class {} }));

const input = {
  orderNumber: 'HOW-INV-1765400000000-ABC123',
  orderPlacedAt: new Date('2026-12-11T02:00:00Z'),
  amount: 25000,
  currency: 'MYR',
  investor: { name: 'Nurul Pelabur Ujian Dua', idDocumentType: 'NATIONAL_ID', idLast4: '6644', address: 'No 58, Jalan LEP 4/6, Seri Kembangan, Selangor' },
  manager: { name: 'FELCRA Berhad', registrationNumber: '199701012345', address: 'Wisma FELCRA, Kuala Lumpur' },
  pool: { name: 'Pool Kilang Baja Gambang 2027', minimumRaise: 1000000, closesAt: new Date('2027-03-31T00:00:00Z'), indicativeExpectedReturn: 8 },
  projectName: 'Kilang Baja Organik Gambang',
  countryName: 'Malaysia',
  akad: { type: 'MUSHARAKAH', version: 2, investorProfitSharePct: 60, termsText: 'AKAD TERMS: Pool (version 2)\n1. Parties.', termsHash: 'abc123' },
  trustAccount: { bankName: 'Bank Islam Malaysia Berhad', accountName: 'D-8 Wealth Pooling Trust Account (Malaysia)', accountNumber: '1401-2010-0456-78' },
};

function actor(role: AuthenticatedUser['role'], organisationId = 'ORG-PLATFORM', countryNodeId = 'MYS', userId = 'USR-LEGAL'): AuthenticatedUser {
  return { userId, idpSubjectId: userId, email: 'x@example.test', name: 'X', role, countryNodeId, organisationId, assignedRoles: [role] };
}

describe('investment agreement', () => {
  it('fills the agreement from the order, the pool, its akad terms and the investor', () => {
    const layout = buildInvestmentAgreement(input);
    const text = JSON.stringify(layout);
    expect(layout.contractNumber).toBe('IA-1765400000000-ABC123');
    expect(layout.front?.parties.map((party) => party.name)).toEqual(['Nurul Pelabur Ujian Dua', 'FELCRA Berhad']);
    expect(text).toContain('MYR 25,000.00');
    expect(text).toContain('60% to investors');
    expect(text).toContain('MYR 1,000,000.00');
    expect(text).toContain('1401-2010-0456-78');
    expect(text).toContain('ending 6644');
    expect(text).toContain('the laws of Malaysia');
    // The investor signs on paper; the manager accepted in advance through the akad terms.
    expect(layout.execution[0]).toMatchObject({ individual: true, defined: 'the Investor' });
    expect(layout.execution[0].signed).toBeUndefined();
    expect(layout.execution[1].signed).toContain('version 2');
  });

  it('renders a PDF', async () => {
    const pdf = await renderInvestmentAgreementPdf(buildInvestmentAgreement(input), input.orderNumber);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('names the agreement after its order', () => {
    expect(investmentAgreementNumber('HOW-INV-1-X')).toBe('IA-1-X');
  });

  it('says where the agreement stands', () => {
    expect(agreementStatus({ agreementRequired: false }, [])).toBe('NOT_REQUIRED');
    expect(agreementStatus({ agreementRequired: true }, [])).toBe('TO_UPLOAD');
    expect(agreementStatus({ agreementRequired: true }, [{ status: 'PENDING' }])).toBe('WITH_LEGAL');
    expect(agreementStatus({ agreementRequired: true }, [{ status: 'REJECTED' }])).toBe('REJECTED');
    expect(agreementStatus({ agreementRequired: true }, [{ status: 'ACCEPTED' }, { status: 'REJECTED' }])).toBe('ACCEPTED');
  });

  it('lets only a Legal Officer outside the pool organisation, of its country, check the signed copy', () => {
    const order = { investorUserId: 'USR-INV', organisationId: 'ORG-PDP', countryNodeId: 'MYS' };
    expect(agreementCheckBlocker(actor('Legal Officer'), order)).toBeNull();
    expect(agreementCheckBlocker(actor('Finance Officer'), order)).toContain('Only a Legal Officer');
    expect(agreementCheckBlocker(actor('Legal Officer', 'ORG-PDP'), order)).toContain('Your organisation runs this pool');
    expect(agreementCheckBlocker(actor('Legal Officer', 'ORG-PLATFORM', 'IDN'), order)).toContain('outside your country');
    expect(agreementCheckBlocker(actor('Legal Officer', 'ORG-PLATFORM', 'MYS', 'USR-INV'), order)).toContain('your own');
    expect(agreementCheckBlocker(actor('Super Admin'), order)).toBeNull();
  });
});
