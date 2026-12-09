import { IsArray, IsIn, IsOptional, IsString } from 'class-validator';

/**
 * The review stages in order. The Investment Committee review is the last one: its decision approves or rejects the
 * project. (Until 2026-12-04 a separate FINAL_DECISION stage followed it; older approval records may still carry it.)
 */
export const FEASIBILITY_REVIEW_STAGES = ['DRAFT', 'FINANCE_REVIEW', 'RISK_REVIEW', 'COMPLIANCE_REVIEW', 'SHARIAH_REVIEW', 'INVESTMENT_COMMITTEE_REVIEW'] as const;
export type FeasibilityReviewStage = typeof FEASIBILITY_REVIEW_STAGES[number];
/** The stage whose decision approves, rejects or returns the project. */
export const DECIDING_REVIEW_STAGE: FeasibilityReviewStage = 'INVESTMENT_COMMITTEE_REVIEW';
/** The former last stage, kept only to read approvals recorded before it was removed. */
export const LEGACY_FINAL_STAGE = 'FINAL_DECISION';
/** Who decides each stage; the Country Admin stands in for a missing officer. */
export const FEASIBILITY_REVIEWER_ROLES: Record<FeasibilityReviewStage, readonly string[]> = {
  DRAFT: ['Project Sponsor', 'Project Manager', 'Country Admin', 'Organization Admin'],
  FINANCE_REVIEW: ['Finance Officer', 'Country Admin'],
  RISK_REVIEW: ['Risk Officer', 'Country Admin'],
  COMPLIANCE_REVIEW: ['Compliance Officer', 'Country Admin'],
  SHARIAH_REVIEW: ['Shariah Reviewer', 'Shariah Advisor', 'Country Admin'],
  INVESTMENT_COMMITTEE_REVIEW: ['Shariah Committee'],
};
/** Who may verify uploaded project evidence (Human Evidence Verification); never the sponsor's own organisation. */
export const EVIDENCE_VERIFIER_ROLES: readonly string[] = ['Finance Officer', 'Risk Officer', 'Compliance Officer', 'Shariah Advisor', 'Shariah Reviewer', 'Shariah Committee', 'Country Admin', 'Super Admin'];
/** Who is told that evidence waits for verification: the officers who usually check it, and the Country Admin. */
export const EVIDENCE_NOTIFY_ROLES: readonly string[] = ['Finance Officer', 'Risk Officer', 'Compliance Officer', 'Country Admin'];
/** The stage names as people read them in notifications. */
export const FEASIBILITY_STAGE_LABELS: Record<string, string> = {
  DRAFT: 'sponsor submission', FINANCE_REVIEW: 'finance review', RISK_REVIEW: 'risk review', COMPLIANCE_REVIEW: 'compliance review',
  SHARIAH_REVIEW: 'Shariah review', INVESTMENT_COMMITTEE_REVIEW: 'Investment Committee review',
};
export const FEASIBILITY_REVIEW_DECISIONS = ['ACCEPTED', 'ACCEPTED_WITH_CONDITIONS', 'REJECTED', 'REQUEST_CHANGES'] as const;
export type FeasibilityReviewDecision = typeof FEASIBILITY_REVIEW_DECISIONS[number];

export class FeasibilityReviewDto {
  @IsIn(FEASIBILITY_REVIEW_STAGES) reviewStage!: FeasibilityReviewStage;
  @IsIn(FEASIBILITY_REVIEW_DECISIONS) decision!: FeasibilityReviewDecision;
  @IsString() comment!: string;
  @IsOptional() @IsArray() @IsString({ each: true }) supportingEvidence?: string[];
}
