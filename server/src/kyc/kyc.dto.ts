import { IsBoolean, IsDateString, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { KYC_DECISIONS, KYC_ID_DOCUMENT_TYPES, KYC_LEVELS, KYC_STATUSES, KycDecision, KycIdDocumentType, KycLevel, KycStatus } from './kyc-workflow';
import { ADDRESS_CHANGE_DECISIONS, ADDRESS_CHANGE_STATUSES, ADDRESS_MAX_LENGTH, ADDRESS_MIN_LENGTH, AddressChangeDecision, AddressChangeStatus } from './kyc-address-change';

// Draft saves are partial; completeness is checked on submit (kycSubmissionGaps).
export class SaveKycDraftDto {
  @IsOptional() @IsString() @MaxLength(200) fullName?: string;
  @IsOptional() @IsDateString() dateOfBirth?: string;
  @IsOptional() @IsString() @MaxLength(100) nationality?: string;
  @IsOptional() @IsIn(KYC_ID_DOCUMENT_TYPES) idDocumentType?: KycIdDocumentType;
  @IsOptional() @IsString() @MaxLength(50) idDocumentNumber?: string;
  @IsOptional() @IsDateString() idDocumentExpiry?: string;
  @IsOptional() @IsString() @MaxLength(500) residentialAddress?: string;
}

export class KycReviewDto {
  @IsIn(KYC_DECISIONS) decision!: KycDecision;

  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  comment!: string;

  // Required when approving; ignored otherwise.
  @ValidateIf((input: KycReviewDto) => input.decision === 'APPROVED')
  @IsIn(KYC_LEVELS)
  kycLevel?: KycLevel;

  // Approving while automated checks show warnings (ATTENTION/PENDING) needs this set to true.
  @IsOptional() @IsBoolean()
  acknowledgeWarnings?: boolean;

  // Approving despite a FAILED automated check needs a recorded justification.
  @IsOptional() @IsString() @MaxLength(1000)
  overrideReason?: string;
}

export class KycQueueQueryDto {
  @IsOptional() @IsIn(KYC_STATUSES.filter((status) => status !== 'DRAFT')) status?: Exclude<KycStatus, 'DRAFT'>;
}

/** Multipart field of an address change request; the proof of address is the "proof" file. */
export class RequestAddressChangeDto {
  @IsString() @MinLength(ADDRESS_MIN_LENGTH) @MaxLength(ADDRESS_MAX_LENGTH) newAddress!: string;
}

export class AddressChangeReviewDto {
  @IsIn(ADDRESS_CHANGE_DECISIONS) decision!: AddressChangeDecision;
  @IsString() @MinLength(5) @MaxLength(2000) comment!: string;
}

export class AddressChangeQueryDto {
  @IsOptional() @IsIn(ADDRESS_CHANGE_STATUSES) status?: AddressChangeStatus;
}
