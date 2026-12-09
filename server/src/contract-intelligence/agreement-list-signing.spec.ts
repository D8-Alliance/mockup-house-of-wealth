import { AuthenticatedUser } from '../auth/identity.service';
import { AgreementGenerationService } from './agreement-generation.service';

jest.mock('../prisma.service', () => ({ PrismaService: class {} }));

// SIT: both sides had uploaded, yet the list still asked the owner to upload and kept it from Legal's "Needs my action".
const base: AuthenticatedUser = { userId: 'USR-LEGAL', idpSubjectId: 'USR-LEGAL', email: 'legal@example.test', name: 'Anuar Legal', role: 'Legal Officer', countryNodeId: 'CN-MYS', organisationId: 'ORG-ADMIN', assignedRoles: ['Legal Officer'] };
const owner: AuthenticatedUser = { ...base, userId: 'USR-AO', name: 'Amran', role: 'Asset Owner', organisationId: 'ORG-AO', assignedRoles: ['Asset Owner'] };

function serviceWith(signedCopies: Array<{ uploadedBy: string; side: string }>) {
  const contract = {
    id: 'AGR-1', contractNumber: 'HOF-1', title: 'Ijarah Agreement', contractType: 'IJARAH', status: 'APPROVED', createdBy: 'USR-AO', organisationId: 'ORG-AO', countryNodeId: 'CN-MYS',
    createdAt: new Date(), updatedAt: new Date(), complianceReport: null, engagementId: null, leaseId: null,
    approvals: [], versions: [{ version: 1, createdAt: new Date() }], signedCopies,
    parties: [{ role: 'OWNER', organisationId: 'ORG-AO', consentedVersion: 1, signedAt: null }, { role: 'PDP', organisationId: 'ORG-PDP', consentedVersion: 1, signedAt: null }],
  };
  const prisma = { contract: { findMany: jest.fn().mockResolvedValue([contract]) } };
  return { prisma, service: new AgreementGenerationService(prisma as never, { recordActor: jest.fn() } as never, {} as never, {} as never) };
}

describe('agreement list while signing on paper', () => {
  it('reads every pending copy, not just one', async () => {
    const { prisma, service } = serviceWith([]);
    await service.list(base);
    const select = prisma.contract.findMany.mock.calls[0][0].select.signedCopies;
    expect(select.take).toBeUndefined();
    expect(select.select).toEqual({ uploadedBy: true, side: true });
  });

  it('once both sides uploaded: nothing left for the owner, and Legal has the copies to check', async () => {
    const copies = [{ uploadedBy: 'USR-AO', side: 'OWNER' }, { uploadedBy: 'USR-SP', side: 'PDP' }];
    const [forOwner] = await serviceWith(copies).service.list(owner);
    expect(forOwner.partyActions).toEqual([]);
    expect(forOwner.signedCopySidesToUpload).toEqual([]);
    const [forLegal] = await serviceWith(copies).service.list(base);
    expect(forLegal.signedCopyToCheck).toBe(true);
  });

  it('with one side uploaded: the other side still uploads, Legal waits', async () => {
    const copies = [{ uploadedBy: 'USR-SP', side: 'PDP' }];
    const [forOwner] = await serviceWith(copies).service.list(owner);
    expect(forOwner.partyActions).toEqual([{ action: 'UPLOAD_SIGNED', label: 'Sign on paper and upload the signed copy' }]);
    expect(forOwner.signedCopySidesToUpload).toEqual(['OWNER']);
    const [forLegal] = await serviceWith(copies).service.list(base);
    expect(forLegal.signedCopyToCheck).toBe(false);
  });
});
