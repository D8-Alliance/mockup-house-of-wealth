import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/identity.service';
import { PrismaService } from '../prisma.service';
import { KycChecksService } from './checks/kyc-checks.service';
import { addressChangeProblem, normaliseAddress } from './kyc-address-change';
import { KycService } from './kyc.service';

jest.mock('../prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../audit/audit.service', () => ({ AuditService: class {} }));

function actor(role: AuthenticatedUser['role'], userId: string, countryNodeId = 'CN-MYS'): AuthenticatedUser {
  return { userId, idpSubjectId: userId, email: `${userId}@example.test`, name: userId, role, countryNodeId, organisationId: 'ORG-A', assignedRoles: [role] };
}

const PDF = { originalname: 'bil-tnb.pdf', mimetype: 'application/pdf', size: 20, buffer: Buffer.from('%PDF-1.7 bill content') } as Express.Multer.File;
const CURRENT = '1 Jalan Contoh,\nKuala Lumpur';
const NEW = '22 Jalan Baru, Shah Alam, Selangor';

describe('address change rules', () => {
  it('keeps lines but collapses spaces', () => {
    expect(normaliseAddress('  22  Jalan Baru, \r\n\n  Shah Alam  ')).toBe('22 Jalan Baru,\nShah Alam');
  });

  it('asks for a full address that differs from the current one', () => {
    expect(addressChangeProblem(CURRENT, 'Jalan 1')).toMatch(/full new address/);
    expect(addressChangeProblem(CURRENT, '1 jalan contoh kuala lumpur.')).toMatch(/same as your current/);
    expect(addressChangeProblem(CURRENT, 'x'.repeat(501))).toMatch(/too long/);
    expect(addressChangeProblem(CURRENT, NEW)).toBeNull();
  });
});

describe('KycService address change', () => {
  const owner = actor('Retail Investor', 'USR-OWNER');
  const officer = actor('KYC Officer', 'USR-OFFICER');
  const pending = { id: 'ADC-1', requestNumber: 'ADDR-2026-ABC', applicationId: 'KYC-1', userId: 'USR-OWNER', organisationId: 'ORG-A', countryNodeId: 'CN-MYS', status: 'PENDING', newAddress: NEW, previousAddress: CURRENT };
  const tx = { kycAddressChange: { updateMany: jest.fn() }, kycApplication: { updateMany: jest.fn() } };
  const prisma = {
    kycApplication: { findFirst: jest.fn() },
    kycAddressChange: { create: jest.fn(), findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn(), findUniqueOrThrow: jest.fn().mockResolvedValue(pending) },
    $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  const audit = { recordActor: jest.fn().mockResolvedValue(undefined) };
  const notifications = { notifyUsers: jest.fn().mockResolvedValue(undefined) };
  const service = new KycService(prisma as unknown as PrismaService, audit as unknown as AuditService, {} as KycChecksService, notifications as never);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.kycApplication.findFirst.mockResolvedValue({ id: 'KYC-1', status: 'APPROVED', residentialAddress: CURRENT, organisationId: 'ORG-A', countryNodeId: 'CN-MYS' });
    prisma.kycAddressChange.create.mockImplementation(({ data }) => Promise.resolve({ id: 'ADC-1', ...data }));
    tx.kycAddressChange.updateMany.mockResolvedValue({ count: 1 });
    tx.kycApplication.updateMany.mockResolvedValue({ count: 1 });
  });

  it('only lets a verified user request a change', async () => {
    prisma.kycApplication.findFirst.mockResolvedValue({ id: 'KYC-1', status: 'SUBMITTED', residentialAddress: CURRENT });
    await expect(service.requestAddressChange(owner, NEW, PDF)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.kycAddressChange.create).not.toHaveBeenCalled();
  });

  it('needs a real proof of address file', async () => {
    await expect(service.requestAddressChange(owner, NEW, undefined)).rejects.toThrow(/proof of address/);
    await expect(service.requestAddressChange(owner, NEW, { ...PDF, buffer: Buffer.from('<html>') } as Express.Multer.File)).rejects.toThrow(/not a valid/);
  });

  it('stores the old and new address with a hash of the proof, without touching the verified address', async () => {
    await service.requestAddressChange(owner, `  ${NEW}  `, PDF);
    const { data } = prisma.kycAddressChange.create.mock.calls[0][0];
    expect(data).toMatchObject({ applicationId: 'KYC-1', userId: 'USR-OWNER', previousAddress: CURRENT, newAddress: NEW, proofMimeType: 'application/pdf' });
    expect(data.proofSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(tx.kycApplication.updateMany).not.toHaveBeenCalled();
    expect(audit.recordActor).toHaveBeenCalledWith(owner, expect.objectContaining({ action: 'kyc.address_change.request' }));
  });

  it('allows one request waiting for review at a time', async () => {
    prisma.kycAddressChange.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test' }));
    await expect(service.requestAddressChange(owner, NEW, PDF)).rejects.toBeInstanceOf(ConflictException);
  });

  it('lets the owner cancel only their own pending request', async () => {
    prisma.kycAddressChange.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.cancelAddressChange(owner, 'ADC-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.kycAddressChange.updateMany).toHaveBeenCalledWith({ where: { id: 'ADC-1', userId: 'USR-OWNER', status: 'PENDING' }, data: { status: 'CANCELLED' } });
  });

  it('scopes the review list to the officer\'s country', async () => {
    await service.listAddressChanges(officer);
    expect(prisma.kycAddressChange.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: 'PENDING', countryNodeId: 'CN-MYS' } }));
  });

  it('applies the new address to the approved application only on approval', async () => {
    prisma.kycAddressChange.findFirst.mockResolvedValue(pending);
    await service.reviewAddressChange(officer, 'ADC-1', { decision: 'APPROVED', comment: 'Bil TNB sepadan dengan alamat baharu.' });
    expect(tx.kycAddressChange.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'ADC-1', status: 'PENDING' } }));
    expect(tx.kycApplication.updateMany).toHaveBeenCalledWith({ where: { id: 'KYC-1', status: 'APPROVED' }, data: { residentialAddress: NEW } });
    expect(notifications.notifyUsers).toHaveBeenCalledWith(['USR-OWNER'], expect.objectContaining({ title: 'Address updated' }));
  });

  it('leaves the address as it was when the change is rejected', async () => {
    prisma.kycAddressChange.findFirst.mockResolvedValue(pending);
    await service.reviewAddressChange(officer, 'ADC-1', { decision: 'REJECTED', comment: 'Bil sudah lebih tiga bulan.' });
    expect(tx.kycApplication.updateMany).not.toHaveBeenCalled();
    expect(notifications.notifyUsers).toHaveBeenCalledWith(['USR-OWNER'], expect.objectContaining({ message: expect.stringContaining('lebih tiga bulan') }));
  });

  it('forbids reviewing your own change and deciding twice', async () => {
    prisma.kycAddressChange.findFirst.mockResolvedValue({ ...pending, userId: 'USR-OFFICER' });
    await expect(service.reviewAddressChange(officer, 'ADC-1', { decision: 'APPROVED', comment: 'Looks fine.' })).rejects.toBeInstanceOf(ForbiddenException);
    prisma.kycAddressChange.findFirst.mockResolvedValue(pending);
    tx.kycAddressChange.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.reviewAddressChange(officer, 'ADC-1', { decision: 'APPROVED', comment: 'Looks fine.' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('does not apply an address to a verification that is no longer approved', async () => {
    prisma.kycAddressChange.findFirst.mockResolvedValue(pending);
    tx.kycApplication.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.reviewAddressChange(officer, 'ADC-1', { decision: 'APPROVED', comment: 'Looks fine.' })).rejects.toThrow(/no longer approved/);
  });
});
