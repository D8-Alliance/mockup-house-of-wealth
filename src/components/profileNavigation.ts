/**
 * Lets another screen (the AI chat's "buka kyc") open Profile on one of its sections. The section is read
 * when Profile opens; when Profile is already open, the event switches it there and then.
 */
export type ProfileSection = 'kyc';

export const PROFILE_SECTION_EVENT = 'how:profile-section';
let requested: ProfileSection | null = null;

export function requestProfileSection(section: ProfileSection): void {
  requested = section;
  window.dispatchEvent(new CustomEvent<{ section: ProfileSection }>(PROFILE_SECTION_EVENT, { detail: { section } }));
}

/** Reads the request without clearing it: a render React may throw away and repeat must still see it. */
export function peekProfileSectionRequest(): ProfileSection | null {
  return requested;
}

export function takeProfileSectionRequest(): ProfileSection | null {
  const section = requested;
  requested = null;
  return section;
}
