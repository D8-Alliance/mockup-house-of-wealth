/**
 * Lets another screen open the Sponsor Portal with the Register Project form already open,
 * e.g. the dashboard's "Submit New Project" button. The portal reads it once when it opens.
 */
let registrationRequested = false;

export function requestProjectRegistration(): void {
  registrationRequested = true;
}

export function takeProjectRegistrationRequest(): boolean {
  const requested = registrationRequested;
  registrationRequested = false;
  return requested;
}

/** Lets another screen (the dashboard's next step) open the Sponsor Portal on one project's record. */
let requestedProjectId: string | null = null;

export function openSponsorProject(projectId: string): void {
  requestedProjectId = projectId;
}

export function takeSponsorProjectRequest(): string | null {
  const id = requestedProjectId;
  requestedProjectId = null;
  return id;
}
