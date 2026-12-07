import { IsBoolean, IsIn, IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { D8_JURISDICTIONS } from './jurisdiction-profiles';

export const AGREEMENT_TYPES = ['IJARAH', 'MUSHARAKAH', 'MUDARABAH', 'WAKALAH', 'SUKUK'] as const;
export type AgreementType = typeof AGREEMENT_TYPES[number];

export class AgreementWizardDto {
  @IsIn(AGREEMENT_TYPES) contractType!: AgreementType;
  @IsString() @MinLength(1) projectName!: string;
  @IsIn(D8_JURISDICTIONS) jurisdiction!: string;
  @IsObject() wizardData!: Record<string, unknown>;
  @IsOptional() @IsString() projectId?: string;
  @IsOptional() @IsString() templateId?: string;
  /** Drafting the agreement of an approved asset partnership: one agreement per partnership, revised in place. */
  @IsOptional() @IsString() engagementId?: string;
  /** Drafting the Ijarah agreement of an approved direct lease: one agreement per lease, revised in place. */
  @IsOptional() @IsString() leaseId?: string;
}

/** The owner drafts the Ijarah agreement of an approved lease; the text comes from the lease's approved terms. */
export class LeaseAgreementDto {
  @IsString() leaseId!: string;
}

export class AgreementPartyActionDto {
  /** Agreements are signed on paper: the signed copy is uploaded separately (POST .../signed-copies). */
  @IsIn(['CONSENT']) action!: 'CONSENT';
}

/** A Legal Officer's check of an uploaded paper-signed copy. */
export class SignedCopyDecisionDto {
  @IsIn(['ACCEPT', 'REJECT']) decision!: 'ACCEPT' | 'REJECT';
  /** Required when rejecting: what is wrong with the copy. */
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  /** Accepting: the officer confirms the copy is complete, matches the approved version and is signed by every side. */
  @IsOptional() @IsBoolean() confirmed?: boolean;
}

export class AgreementReviewDto {
  @IsIn(['LEGAL_REVIEW', 'SHARIAH_REVIEW', 'APPROVED', 'CHANGES_REQUESTED']) reviewStatus!: 'LEGAL_REVIEW' | 'SHARIAH_REVIEW' | 'APPROVED' | 'CHANGES_REQUESTED';
  @IsOptional() @IsString() note?: string;
  /** The AI gap scan whose draft note the reviewer used, so the record shows the note was AI-assisted. */
  @IsOptional() @IsString() @MaxLength(60) aiRunId?: string;
  /** Approving despite failed text checks, high gaps in the AI scan, or a note that reads as a refusal: why. */
  @IsOptional() @IsString() @MaxLength(1000) overrideReason?: string;
}
