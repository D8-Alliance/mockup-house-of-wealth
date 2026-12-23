import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { NotificationService } from '../notifications/notification.service';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/identity.service';
import { INVESTOR_ROLES } from '../pools/pool-access';
import { PrismaService } from '../prisma.service';
import { assertSettlementScope, settlementScopeFilter } from './distribution.service';
import { CreatePayoutDestinationDto } from './payout-destination.dto';

/** Roles that receive money: investors (profit), PDPs (funding) and asset owners (lease or sale proceeds). */
export const PAYOUT_ACCOUNT_ROLES: ReadonlySet<string> = new Set([...INVESTOR_ROLES, 'Project Sponsor', 'Project Manager', 'Asset Owner', 'Asset Manager']);

/** A newly verified account receives no payout for 48 hours, so its owner has time to report an account they did not add. */
export const PAYOUT_COOLING_OFF_MS = 48 * 60 * 60 * 1000;

const PUBLIC_FIELDS = { id: true, ownerUserId: true, provider: true, destinationType: true, destinationHash: true, maskedReference: true, accountHolder: true, currency: true, isDefault: true, status: true, verifiedBy: true, verifiedAt: true, cooldownUntil: true, createdAt: true } as const;

/** Only the last four characters are ever shown again; the full reference stays encrypted. */
export function maskReference(reference: string): string {
  const compact = reference.replace(/[\s-]/g, '');
  return `•••• ${compact.slice(-4)}`;
}

@Injectable()
export class PayoutDestinationService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, @Optional() private readonly notifications?: NotificationService) {}

  async create(actor: AuthenticatedUser, input: CreatePayoutDestinationDto) {
    return this.createFor(actor, { userId: actor.userId, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId }, input);
  }

  /**
   * Adds a payout account for `owner`: normally the actor, or a deceased member's estate account added by the
   * estate officer. It always starts unverified, so a settlement operator checks it like any other account.
   */
  async createFor(actor: AuthenticatedUser, owner: { userId: string; organisationId: string; countryNodeId: string }, input: CreatePayoutDestinationDto) {
    const reference = input.reference.trim();
    if (reference.replace(/[\s-]/g, '').length < 6) throw new BadRequestException('Enter the full account number (at least 6 digits).');
    const key = process.env.PAYOUT_DESTINATION_ENCRYPTION_KEY;
    if (!key) throw new ServiceUnavailableException('Payout destination encryption is not configured.');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', createHash('sha256').update(key).digest(), iv);
    const encrypted = Buffer.concat([cipher.update(reference, 'utf8'), cipher.final()]);
    const encryptedReference = `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
    const destinationHash = createHash('sha256').update(reference).digest('hex');
    const destination = await this.prisma.$transaction(async (tx) => {
      const active = await tx.payoutDestination.count({ where: { ownerUserId: owner.userId, status: { not: 'REMOVED' } } });
      // The first account is the default; a later one becomes it only when asked.
      const isDefault = active === 0 || input.isDefault === true;
      if (isDefault) await tx.payoutDestination.updateMany({ where: { ownerUserId: owner.userId, isDefault: true }, data: { isDefault: false } });
      return tx.payoutDestination.create({ data: { ownerUserId: owner.userId, organisationId: owner.organisationId, countryNodeId: owner.countryNodeId, provider: input.provider.trim(), destinationType: input.destinationType, encryptedReference, destinationHash, maskedReference: maskReference(reference), accountHolder: input.accountHolder?.trim() || null, currency: input.currency ?? null, isDefault, status: 'PENDING_VERIFICATION', cooldownUntil: new Date(Date.now() + 24 * 60 * 60 * 1000) } });
    });
    await this.audit.recordActor(actor, { action: 'payout.destination.create', resourceType: 'PayoutDestination', resourceId: destination.id, organisationId: destination.organisationId, countryNodeId: destination.countryNodeId, metadata: { provider: destination.provider, destinationType: destination.destinationType, destinationHash: destination.destinationHash } });
    // Told at once, not only when verified, so an account added by someone else is noticed before any money goes to it.
    await this.notifications?.notifyUsers([owner.userId], {
      type: 'PAYOUT_ACCOUNT', title: 'New bank account added',
      message: `A ${destination.provider} account ${destination.maskedReference ?? ''} was added to receive your payouts. If you did not add it, contact support now.`,
      resourceType: 'PayoutDestination', resourceId: destination.id, dedupeKey: `payout-account-added:${destination.id}`,
    });
    return this.publicDestination(destination);
  }

  /** Settlement operators see every account in scope, with the owner's and verifier's names for their review screen. */
  async list(actor: AuthenticatedUser) {
    const rows = await this.prisma.payoutDestination.findMany({ where: { ...settlementScopeFilter(actor), ...(actor.role === 'Super Admin' || actor.role === 'Settlement Officer' ? {} : { ownerUserId: actor.userId }) }, orderBy: { createdAt: 'desc' }, select: PUBLIC_FIELDS });
    const userIds = [...new Set(rows.flatMap((row) => (row.verifiedBy ? [row.ownerUserId, row.verifiedBy] : [row.ownerUserId])))];
    const users = userIds.length ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
    const names = new Map(users.map((user) => [user.id, user.name]));
    return rows.map((row) => ({ ...row, ownerName: names.get(row.ownerUserId) ?? null, verifiedByName: row.verifiedBy ? names.get(row.verifiedBy) ?? null : null }));
  }

  /** The signed-in user's own accounts, default first. Removed ones are kept for past payouts but not shown. */
  listMine(actor: AuthenticatedUser) {
    this.assertMayHoldAccounts(actor);
    return this.prisma.payoutDestination.findMany({ where: { ownerUserId: actor.userId, status: { not: 'REMOVED' } }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }], select: PUBLIC_FIELDS });
  }

  async createMine(actor: AuthenticatedUser, input: CreatePayoutDestinationDto) {
    this.assertMayHoldAccounts(actor);
    return this.create(actor, input);
  }

  async setDefault(actor: AuthenticatedUser, id: string) {
    this.assertMayHoldAccounts(actor);
    await this.findOwn(actor, id);
    await this.prisma.$transaction([
      this.prisma.payoutDestination.updateMany({ where: { ownerUserId: actor.userId, isDefault: true }, data: { isDefault: false } }),
      this.prisma.payoutDestination.update({ where: { id }, data: { isDefault: true } }),
    ]);
    await this.audit.recordActor(actor, { action: 'payout.destination.default', resourceType: 'PayoutDestination', resourceId: id, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId });
    return this.listMine(actor);
  }

  /** Marks the account removed rather than deleting it, so payouts already made to it keep their record. */
  async remove(actor: AuthenticatedUser, id: string) {
    this.assertMayHoldAccounts(actor);
    const destination = await this.findOwn(actor, id);
    await this.prisma.payoutDestination.update({ where: { id }, data: { status: 'REMOVED', isDefault: false } });
    if (destination.isDefault) {
      const next = await this.prisma.payoutDestination.findFirst({ where: { ownerUserId: actor.userId, status: { not: 'REMOVED' } }, orderBy: { createdAt: 'desc' } });
      if (next) await this.prisma.payoutDestination.update({ where: { id: next.id }, data: { isDefault: true } });
    }
    await this.audit.recordActor(actor, { action: 'payout.destination.remove', resourceType: 'PayoutDestination', resourceId: id, organisationId: destination.organisationId, countryNodeId: destination.countryNodeId, metadata: { destinationHash: destination.destinationHash } });
    return this.listMine(actor);
  }

  async verify(actor: AuthenticatedUser, id: string) {
    if (!['Super Admin', 'Settlement Officer'].includes(actor.role)) throw new ForbiddenException('Only settlement operators can verify payout destinations.');
    const destination = await this.prisma.payoutDestination.findUnique({ where: { id } });
    if (!destination) throw new NotFoundException('Payout destination not found.');
    assertSettlementScope(actor, destination, 'Payout destination');
    if (destination.status === 'REMOVED') throw new BadRequestException('The owner removed this payout account.');
    // Segregation of duties: an operator must not verify the bank account they will be paid into.
    if (destination.ownerUserId === actor.userId) throw new ForbiddenException('This is your own payout account, so another settlement operator must verify it.');
    const updated = await this.prisma.payoutDestination.update({ where: { id }, data: { status: 'VERIFIED', verifiedBy: actor.userId, verifiedAt: new Date(), cooldownUntil: new Date(Date.now() + PAYOUT_COOLING_OFF_MS) } });
    await this.audit.recordActor(actor, { action: 'payout.destination.verify', resourceType: 'PayoutDestination', resourceId: id, organisationId: destination.organisationId, countryNodeId: destination.countryNodeId, metadata: { ownerUserId: destination.ownerUserId, destinationHash: destination.destinationHash } });
    await this.notifications?.notifyUsers([destination.ownerUserId], {
      type: 'PAYOUT_ACCOUNT', title: 'Bank account verified',
      message: `Your ${destination.provider} account ${destination.maskedReference ?? ''} is verified. Payouts can be paid into it after a 48-hour safety wait. If you did not add this account, contact support now.`,
      resourceType: 'PayoutDestination', resourceId: id, dedupeKey: `payout-account-verified:${id}`,
    });
    return this.publicDestination(updated);
  }

  private assertMayHoldAccounts(actor: AuthenticatedUser) {
    if (!PAYOUT_ACCOUNT_ROLES.has(actor.role)) throw new ForbiddenException('Payout accounts are for investors, PDPs and asset owners.');
  }

  private async findOwn(actor: AuthenticatedUser, id: string) {
    const destination = await this.prisma.payoutDestination.findUnique({ where: { id } });
    if (!destination || destination.ownerUserId !== actor.userId || destination.status === 'REMOVED') throw new NotFoundException('Payout account not found.');
    return destination;
  }

  private publicDestination(destination: { id: string; ownerUserId: string; provider: string; destinationType: string; destinationHash: string; maskedReference: string | null; accountHolder: string | null; currency: string | null; isDefault: boolean; status: string; verifiedBy: string | null; verifiedAt: Date | null; cooldownUntil: Date | null; createdAt: Date }) {
    const { id, ownerUserId, provider, destinationType, destinationHash, maskedReference, accountHolder, currency, isDefault, status, verifiedBy, verifiedAt, cooldownUntil, createdAt } = destination;
    return { id, ownerUserId, provider, destinationType, destinationHash, maskedReference, accountHolder, currency, isDefault, status, verifiedBy, verifiedAt, cooldownUntil, createdAt };
  }
}
