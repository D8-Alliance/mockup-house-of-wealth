import { useCallback, useEffect, useState } from 'react';
import { apiClient, ProjectRoadmapAction } from '../../services/apiClient';
import { NavTab } from '../../types';
import { useRBAC } from '../../rbac/RBACContext';
import { canInvest, canSubmitProject } from '../../rbac/menuVisibility';
import { KYC_STATUS_LABELS } from '../../kyc/kycLabels';
import { openAgreementRecord, openAiEngineSection, preferAiProject, preferAiProjectSection } from '../../ai/aiEngineNavigation';
import { openPartnership } from '../../asset-partnerships/partnershipNavigation';
import { openAdminSection } from '../adminNavigation';
import { openSponsorProject, requestProjectRegistration } from '../sponsor/sponsorNavigation';
import { ACTION_LABELS } from '../sponsor/ProjectRoadmap';

/** One thing waiting for the signed-in user, with the button that takes them to where it is done. */
export interface DashboardTask {
  key: string;
  /** What kind of work it is, e.g. "Agreement" or "Tranche release". */
  kind: string;
  title: string;
  detail: string;
  /** The button text: what the user does, e.g. "Approve release". */
  action: string;
  /** When it started waiting; the list is oldest first. */
  at?: string;
  /** Blocks everything else for this user (identity or organisation checks), so it goes first. */
  first?: boolean;
  open: () => void;
}

/** What the next step card shows when nothing is waiting. */
export interface IdleStep { title: string; detail: string; action?: string; open?: () => void }

const has = (role: string, roles: string[]) => roles.includes(role);
const PARTNERSHIP_REVIEWERS = ['Super Admin', 'Country Admin', 'Legal Officer', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee'];
const AGREEMENT_REVIEWERS = ['Legal Officer', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee'];
const KYB_REVIEWERS = ['Super Admin', 'Country Admin', 'KYB Officer', 'Compliance Officer'];
const ASSET_VERIFIERS = ['Super Admin', 'Country Admin', 'Legal Officer'];
const KYC_REVIEWERS = ['Super Admin', 'Country Admin', 'KYC Officer', 'Compliance Officer'];
const SAFEGUARD_REVIEWERS = ['Super Admin', 'Country Admin', 'Finance Officer', 'Risk Officer', 'Compliance Officer'];
/** Auditors verify the quarterly performance reports; their queue is on their Documents tab. */
const REPORT_AUDITORS = ['Auditor'];
const SHARIAH_BOARD = ['Super Admin', 'Country Admin', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee'];
/** Feasibility review stages (Finance → Risk → Compliance → Shariah → Investment Committee) and Human Evidence Verification. */
export const FEASIBILITY_REVIEWERS = ['Country Admin', 'Finance Officer', 'Risk Officer', 'Compliance Officer', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee'];
/** Finance confirms investor payments and approves tranche releases; the Country Admin releases approved tranches. */
const CONFIRMS_PAYMENTS = ['Super Admin', 'Finance Officer'];
const APPROVES_TRANCHES = ['Super Admin', 'Finance Officer'];
const RELEASES_TRANCHES = ['Super Admin', 'Country Admin'];
const CHECKS_INVESTMENT_AGREEMENTS = ['Super Admin', 'Legal Officer'];
const VERIFIES_PAYOUT_ACCOUNTS = ['Super Admin', 'Settlement Officer'];
/** Roles whose organisation is checked (KYB) before it can deliver projects or offer assets. */
const KYB_SUBJECTS = ['Asset Owner', 'Asset Manager', 'Organization Admin'];

/** Opens AI Wealth Engine › Project Feasibility on this project, at the given tab. */
export function openProjectFeasibility(projectId: string, section: 'review' | 'evidence', setTab: (tab: NavTab) => void) {
  preferAiProject(projectId);
  preferAiProjectSection(section);
  openAiEngineSection('project-analyzer');
  setTab('ai-engine');
}

/** Scrolls to a work panel further down the dashboard. */
const scrollTo = (id: string) => () => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

const daysAgo = (iso?: string) => {
  if (!iso) return '';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`;
};
export const waitingSince = (iso?: string) => (iso ? `waiting since ${daysAgo(iso)}` : '');

/**
 * Everything waiting for the signed-in user, from every queue the role works in, as one list: identity and
 * organisation checks first, then oldest first. Each source loads on its own, so one failing does not hide the rest.
 */
export function useDashboardTasks(setTab: (tab: NavTab) => void) {
  const { currentRole: role, canAccessTab, tenantContext, isAuthenticated } = useRBAC();
  const [tasks, setTasks] = useState<DashboardTask[] | null>(null);
  const [idle, setIdle] = useState<IdleStep | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!isAuthenticated || role === 'Guest') { setTasks([]); setIdle(null); return; }
    setLoading(true);
    const sources: Array<Promise<DashboardTask[]>> = [];
    const add = (source: Promise<DashboardTask[]>) => sources.push(source.catch(() => []));
    // Set by the sources as they load (a sponsor with no projects, an investor with nothing waiting).
    const idleRef: { step: IdleStep | null } = { step: null };

    // ---- The user's own steps ----
    if (canInvest(role)) {
      add(apiClient.getMyKyc().then((kyc) => kyc?.status === 'APPROVED' ? [] : [{
        key: 'kyc', kind: 'Identity (KYC)', first: true, title: 'Verify your identity before investing',
        detail: kyc ? `Status: ${KYC_STATUS_LABELS[kyc.status]}` : 'Not started yet', action: kyc ? 'Open KYC' : 'Verify identity', open: () => setTab('profile'),
      }]));
      add(apiClient.getInvestmentOrders().then((orders) => orders
        .filter((order) => order.status === 'PENDING' && (order.agreementStatus === 'TO_UPLOAD' || order.agreementStatus === 'REJECTED'))
        .map((order) => ({
          key: `ord-${order.id}`, kind: 'Investment agreement', title: `${order.pool?.poolName ?? 'Investment'} · ${order.currency} ${Number(order.amount).toLocaleString()}`,
          detail: order.agreementStatus === 'REJECTED' ? `Legal did not accept the signed copy${order.agreementNote ? `: ${order.agreementNote}` : ''}. Upload it again.` : 'Print, sign and upload the investment agreement so Finance can confirm your payment.',
          action: 'Upload signed agreement', at: order.createdAt, open: () => setTab('investments'),
        }))));
      idleRef.step = { title: 'Find a pool to invest in', detail: 'Nothing is waiting for you. Open pools are listed in Investments.', action: 'Browse pools', open: () => setTab('investments') };
    }
    if (has(role, KYB_SUBJECTS)) {
      add(apiClient.getMyOrganisationKyb().then((kyb) => kyb.kybStatus === 'APPROVED' || kyb.kybStatus === 'SUBMITTED' ? [] : [{
        key: 'kyb', kind: 'Organisation (KYB)', first: true, title: 'Verify your organisation (KYB)',
        detail: kyb.kybStatus === 'NOT_SUBMITTED' ? 'Add the registration details and documents, then submit them for checking.' : 'The reviewer asked for changes. Correct the details and submit again.',
        action: 'Open KYB', open: scrollTo('organisation-kyb'),
      }]));
    }
    if (canAccessTab('asset-partnerships')) {
      add(apiClient.getAssetEngagements().then((list) => list.filter((item) => item.canRespond).map((item) => ({
        key: `eng-r-${item.id}`, kind: 'Asset partnership', title: `${item.asset.name} for ${item.project.projectName}`,
        detail: `${item.akad === 'IJARAH' ? 'Ijarah' : 'Musharakah'} offer waiting for your answer`, action: 'Respond to offer', at: item.updatedAt,
        open: () => { openPartnership(item.id); setTab('asset-partnerships'); },
      }))));
    }
    // Agreements: the user's side agrees or uploads its signed copy; reviewers decide or check signed copies.
    if (canAccessTab('contracts') || has(role, AGREEMENT_REVIEWERS)) {
      add(apiClient.listAgreements().then((list) => list.flatMap((item) => {
        const party = item.signingBlocked ? (item.partyActions ?? []).filter((a) => a.action !== 'UPLOAD_SIGNED') : (item.partyActions ?? []);
        const review = has(role, AGREEMENT_REVIEWERS) ? item.availableActions.map((a) => a.label).concat(item.signedCopyToCheck ? ['Check the signed copies'] : []) : [];
        const labels = [...party.map((a) => a.label), ...review];
        if (!labels.length) return [];
        return [{
          key: `agr-${item.id}`, kind: 'Agreement', title: `${item.title ?? item.contractType} ${item.contractNumber}`,
          detail: labels.join(' / '), action: party.length ? labels[0] : review.includes('Check the signed copies') ? 'Check signed copies' : 'Review', at: item.updatedAt,
          open: () => { openAgreementRecord(item.id); setTab('contracts'); },
        }];
      })));
    }
    // A delivery partner's projects: the first step on each project's roadmap that is theirs to do.
    if (canSubmitProject(role) && role !== 'Super Admin' && role !== 'Country Admin') {
      add(apiClient.getProjects().then(async (list) => {
        const own = list.filter((project) => project.organisationId === tenantContext.organisationId && project.status !== 'COMPLETED').slice(0, 6);
        if (!own.length) {
          idleRef.step = { title: 'Register your first project', detail: 'Start with the project details; the roadmap then shows each step to approval and funding.', action: 'Register project', open: () => { requestProjectRegistration(); setTab('sponsor-portal'); } };
          return [];
        }
        const roadmaps = await Promise.all(own.map((project) => apiClient.getProjectRoadmap(project.projectId).catch(() => [])));
        const waiting: string[] = [];
        const found = own.flatMap((project, index) => {
          const steps = roadmaps[index];
          const next = steps.find((step) => step.status === 'TODO');
          if (!next) {
            const wait = steps.find((step) => step.status === 'WAITING');
            if (wait) waiting.push(`${project.projectName}: ${wait.detail}`);
            return [];
          }
          return [{
            key: `prj-${project.projectId}`, kind: 'Project', title: `${project.projectName}: ${next.title}`, detail: next.detail,
            action: next.action ? ACTION_LABELS[next.action] : 'Open project', at: project.updatedAt,
            open: () => openRoadmapAction(project.projectId, next.action, setTab),
          }];
        });
        if (!found.length) idleRef.step = { title: 'Nothing for you to do now', detail: waiting[0] ? `Waiting: ${waiting[0]}` : 'Your projects are with the reviewers.', action: 'Open my projects', open: () => setTab('sponsor-portal') };
        return found;
      }));
    }

    // ---- Reviews and approvals ----
    if (has(role, PARTNERSHIP_REVIEWERS)) add(apiClient.getAssetEngagements().then((list) => list.filter((item) => item.canReview).map((item) => ({
      key: `eng-${item.id}`, kind: 'Asset partnership', title: `${item.asset.name} for ${item.project.projectName}`,
      detail: `${item.akad === 'IJARAH' ? 'Ijarah' : 'Musharakah'} · ${item.legalApprovedAt ? 'Legal approved, Shariah pending' : item.shariahApprovedAt ? 'Shariah approved, Legal pending' : 'Legal and Shariah pending'}`,
      action: 'Review', at: item.updatedAt, open: () => { openPartnership(item.id); setTab('asset-partnerships'); },
    }))));
    if (has(role, KYB_REVIEWERS)) {
      add(apiClient.getPdpReviewQueue('SUBMITTED').then((list) => list.map((item) => ({
        key: `pdp-${item.id}`, kind: 'PDP application (KYB)', title: item.organisationName, detail: `${item.applicationNumber} · ${item.pdpType}`,
        action: 'Review', at: item.submittedAt, open: () => { openAdminSection('pdp_applications'); setTab('admin-center'); },
      }))));
      add(apiClient.getOrganisationKybQueue('SUBMITTED').then((list) => list.map((item) => ({
        key: `org-${item.id}`, kind: 'Organisation (KYB)', title: item.name, detail: item.registrationNumber ?? '-',
        action: 'Review', at: item.kybSubmittedAt ?? undefined, open: () => { openAdminSection('compliance_kyb'); setTab('admin-center'); },
      }))));
    }
    if (has(role, SAFEGUARD_REVIEWERS)) add(apiClient.getSafeguardQueue().then((queue) => [
      ...queue.capital.map((item) => ({ key: `cap-${item.id}`, kind: 'Sponsor capital', title: item.project.projectName, detail: `${item.partyName}: ${item.status === 'EVIDENCE_SUBMITTED' ? 'evidence of funds to check' : 'deposit to record'}`, action: item.status === 'EVIDENCE_SUBMITTED' ? 'Check evidence' : 'Record deposit', at: item.updatedAt, open: scrollTo('safeguard-queue') })),
      ...queue.policies.map((item) => ({ key: `tkf-${item.id}`, kind: 'Takaful', title: item.project.projectName, detail: `${item.provider} ${item.policyNumber}: policy to verify`, action: 'Verify policy', at: item.createdAt, open: scrollTo('safeguard-queue') })),
    ]));
    if (has(role, ASSET_VERIFIERS)) add(apiClient.getAssets('SUBMITTED').then((list) => list.map((item) => ({
      key: `ast-${item.id}`, kind: 'Asset verification', title: item.name, detail: `${item.assetType.toLowerCase()} · ${item.id}`,
      action: 'Verify asset', at: item.submittedAt ?? undefined, open: () => setTab('assets'),
    }))));
    if (has(role, KYC_REVIEWERS)) add(apiClient.getKycQueue('SUBMITTED').then((list) => list.map((item) => ({
      key: `kyc-${item.id}`, kind: 'KYC', title: item.fullName || item.userEmail, detail: item.applicationNumber,
      action: 'Review', open: () => { openAdminSection('compliance_kyc'); setTab('admin-center'); },
    }))));
    if (has(role, SHARIAH_BOARD)) add(apiClient.getCentralMalaysiaShariahReviews().then((list) => list.filter((item) => item.status === 'PROPOSED' || item.status === 'UNDER_REVIEW').map((item) => ({
      key: `shr-${item.id}`, kind: 'Term sheet (Shariah board)', title: item.projectId, detail: `${item.proposedContract} · ${item.status.toLowerCase().replace('_', ' ')}`,
      action: 'Review', open: () => { openAiEngineSection('shariah-board'); setTab('ai-engine'); },
    }))));
    if (has(role, REPORT_AUDITORS)) add(apiClient.getPerformanceReportQueue().then((list) => list.map((item) => ({
      key: `rpt-${item.id}`, kind: 'Performance report', title: item.projectName ?? item.projectId, detail: `Q${item.quarter} ${item.year}: verify or return it to the sponsor`,
      action: 'Verify report', at: item.submittedAt ?? undefined, open: () => setTab('documents'),
    }))));
    if (has(role, FEASIBILITY_REVIEWERS)) add(apiClient.getFeasibilityReviewQueue().then((queue) => [
      ...queue.reviews.map((item) => ({
        key: `fea-${item.runId}`, kind: 'Project review', title: `${item.projectName} (${item.projectCode})`,
        detail: `Record the ${item.stageLabel} decision`, action: 'Record decision', at: item.since, open: () => openProjectFeasibility(item.projectId, 'review', setTab),
      })),
      ...queue.evidence.map((item) => ({
        key: `evd-${item.projectId}`, kind: 'Evidence to verify', title: `${item.projectName} (${item.projectCode})`,
        detail: `${item.items.length} file${item.items.length === 1 ? '' : 's'}: ${item.items.map((file) => file.fileName ?? file.evidenceType.replaceAll('_', ' ')).join(', ')}`,
        action: 'Verify evidence', open: () => openProjectFeasibility(item.projectId, 'evidence', setTab),
      })),
    ]));
    if (has(role, CONFIRMS_PAYMENTS)) add(apiClient.getSettlementQueue().then((orders) => orders
      // Finance confirms a payment only once Legal accepted the investor's signed agreement.
      .filter((order) => !order.agreementStatus || order.agreementStatus === 'ACCEPTED' || order.agreementStatus === 'COVERED' || order.agreementStatus === 'NOT_REQUIRED')
      .map((order) => ({
        key: `pay-${order.id}`, kind: 'Investor payment', title: `${order.pool.project.projectName} · ${order.investorName ?? 'Investor'}`,
        detail: `${order.currency} ${Number(order.amount).toLocaleString()}: match the transfer to the bank statement`, action: 'Confirm payment', at: order.createdAt, open: scrollTo('funding-queue'),
      }))));
    if (has(role, APPROVES_TRANCHES) || has(role, RELEASES_TRANCHES)) add(apiClient.getFundingQueue().then((list) => list
      .filter((item) => (item.status === 'PENDING' && has(role, APPROVES_TRANCHES)) || (item.status === 'APPROVED' && has(role, RELEASES_TRANCHES)))
      .map((item) => ({
        key: `trn-${item.fundingRequestId}`, kind: 'Tranche release', title: `${item.project?.projectName ?? item.projectId} · ${item.milestone?.title ?? item.purpose}`,
        detail: `${item.currency} ${Number(item.requestedAmount).toLocaleString()} · ${item.status === 'PENDING' ? 'asked by the sponsor' : 'approved by Finance'}`,
        action: item.status === 'PENDING' ? 'Approve release' : 'Release funds', at: item.requestedAt, open: scrollTo('funding-queue'),
      }))));
    if (has(role, CHECKS_INVESTMENT_AGREEMENTS)) add(apiClient.getInvestmentAgreementQueue().then((list) => list.map((item) => ({
      key: `iag-${item.id}`, kind: 'Investment agreement', title: `${item.order.pool.project.projectName} · ${item.investorName ?? 'Investor'}`,
      detail: `${item.agreementNumber}: signed copy to compare with the agreement`, action: 'Check signed copy', at: item.uploadedAt, open: scrollTo('investment-agreement-queue'),
    }))));
    if (has(role, VERIFIES_PAYOUT_ACCOUNTS)) add(apiClient.getPayoutAccountsForReview().then((list) => list.filter((item) => item.status === 'PENDING_VERIFICATION').map((item) => ({
      key: `pyo-${item.id}`, kind: 'Payout bank account', title: `${item.ownerName ?? 'Investor'} · ${item.provider}`,
      detail: `${item.maskedReference ?? ''} · check it belongs to the investor`, action: 'Verify account', at: item.createdAt, open: scrollTo('payout-verification'),
    }))));

    const results = await Promise.all(sources);
    // One task per key (a partnership can be both answered and reviewed by Super Admin), blockers first, then oldest first.
    const unique = [...new Map(results.flat().map((task) => [task.key, task])).values()];
    unique.sort((a, b) => Number(Boolean(b.first)) - Number(Boolean(a.first)) || (a.at ?? '9').localeCompare(b.at ?? '9'));
    setTasks(unique);
    setIdle(idleRef.step ?? (role === 'Asset Owner' || role === 'Asset Manager'
      ? { title: 'Offer an asset to a project', detail: 'Nothing is waiting for you. Projects that need land, buildings or machinery are listed in Asset Partnerships.', action: 'See project needs', open: () => setTab('asset-partnerships') }
      : { title: 'Nothing is waiting for you', detail: 'New items appear here as soon as they need you.' }));
    setLoading(false);
  }, [role, isAuthenticated, canAccessTab, tenantContext.organisationId, setTab]);

  useEffect(() => { void load(); }, [load]);
  return { tasks, idle, loading, reload: load };
}

/** Takes a project's roadmap step to the screen where it is done. */
function openRoadmapAction(projectId: string, action: ProjectRoadmapAction | undefined, setTab: (tab: NavTab) => void) {
  if (action === 'contracts') { setTab('contracts'); return; }
  if (action === 'asset-partnerships') { setTab('asset-partnerships'); return; }
  if (action === 'project-analyzer' || action === 'contract-advisor') { preferAiProject(projectId); openAiEngineSection(action); setTab('ai-engine'); return; }
  openSponsorProject(projectId);
  setTab('sponsor-portal');
}
