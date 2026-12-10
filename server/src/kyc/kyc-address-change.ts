/**
 * Address change after verification: a user whose identity is verified (KYC APPROVED) asks for a new residential
 * address with a recent proof of address. The verification stays valid while the request waits; the address on the
 * application changes only when a KYC officer approves it, and the old address is kept on the request.
 */
export const ADDRESS_CHANGE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type AddressChangeStatus = (typeof ADDRESS_CHANGE_STATUSES)[number];
export const ADDRESS_CHANGE_DECISIONS = ['APPROVED', 'REJECTED'] as const;
export type AddressChangeDecision = (typeof ADDRESS_CHANGE_DECISIONS)[number];

export const ADDRESS_MIN_LENGTH = 10;
export const ADDRESS_MAX_LENGTH = 500;

/** Trimmed, with runs of spaces collapsed; line breaks kept (an address is often written on several lines). */
export function normaliseAddress(address: string): string {
  return address.split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

const comparable = (address: string) => normaliseAddress(address).replace(/[\s,.]+/g, ' ').trim().toLowerCase();

/** Why this new address cannot be requested, or null when it can. */
export function addressChangeProblem(currentAddress: string, newAddress: string): string | null {
  const next = normaliseAddress(newAddress);
  if (next.length < ADDRESS_MIN_LENGTH) return `Enter the full new address (at least ${ADDRESS_MIN_LENGTH} characters).`;
  if (next.length > ADDRESS_MAX_LENGTH) return `The address is too long (at most ${ADDRESS_MAX_LENGTH} characters).`;
  if (comparable(next) === comparable(currentAddress)) return 'The new address is the same as your current address.';
  return null;
}
