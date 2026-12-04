import { ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { DECIDING_REVIEW_STAGE, LEGACY_FINAL_STAGE } from '../ai/project-feasibility.dto';

/**
 * Once a project has a final decision, anything that changes that decision (feasibility
 * re-runs, evidence changes, contract structuring) is locked. Changes go through a formal
 * reopen, which returns the project to DUE_DILIGENCE and pauses funding.
 */
export const LOCKED_PROJECT_STATUSES = ['APPROVED', 'FUNDING_OPEN', 'POOLING', 'FUNDED', 'EXECUTION', 'PROFIT_DISTRIBUTION', 'COMPLETED', 'REJECTED'];

/** Statuses in which an approved project can take funding requests and pools. */
export const FUNDABLE_PROJECT_STATUSES = ['APPROVED', 'FUNDING_OPEN', 'POOLING', 'FUNDED'];

/** A project can be reopened only before investor money is committed to it. */
export const REOPENABLE_PROJECT_STATUSES = ['APPROVED', 'FUNDING_OPEN', 'POOLING', 'REJECTED'];

export function isProjectLocked(status: string) {
  return LOCKED_PROJECT_STATUSES.includes(status);
}

export function assertProjectUnlocked(project: { status: string }, action: string) {
  if (isProjectLocked(project.status)) {
    throw new ConflictException(`${action} is locked because the project is ${project.status.replaceAll('_', ' ')}. A Country Admin must reopen the project first.`);
  }
}

/**
 * True when the latest feasibility revision carries an approved deciding decision: the Investment Committee
 * review, or for revisions decided before 2026-12-04 the former Final decision (which then decides, since the
 * committee's approval only sent the analysis on to it).
 */
export async function hasCurrentFinalApproval(prisma: PrismaService, project: { projectId: string; organisationId: string; countryNodeId: string }) {
  const currentRevision = await prisma.projectFeasibilityRevision.findFirst({ where: { projectId: project.projectId, organisationId: project.organisationId, countryNodeId: project.countryNodeId }, orderBy: { revisionNumber: 'desc' }, select: { id: true } });
  if (!currentRevision) return false;
  const decisions = await prisma.projectApproval.findMany({ where: { projectId: project.projectId, revisionId: currentRevision.id, stage: { in: [DECIDING_REVIEW_STAGE, LEGACY_FINAL_STAGE] }, status: { not: 'SUPERSEDED' } }, select: { stage: true, status: true } });
  const deciding = decisions.find((item) => item.stage === LEGACY_FINAL_STAGE) ?? decisions.find((item) => item.stage === DECIDING_REVIEW_STAGE);
  return deciding?.status === 'APPROVED';
}
