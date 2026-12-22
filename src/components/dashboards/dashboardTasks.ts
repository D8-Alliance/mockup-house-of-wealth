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
import { useT } from '../../mobile/i18n';

type T = (text: string, vars?: Record<string, string | number>) => string;
const plain: T = (text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text);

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

/** "waiting since 3 days ago"; pass the screen's t() for Malay. */
export const waitingSince = (iso?: string, t: T = plain) => {
  if (!iso) return '';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? t('waiting since today') : days === 1 ? t('waiting since 1 day ago') : t('waiting since {days} days ago', { days });
};

/**
 * Everything waiting for the signed-in user, from every queue the role works in, as one list: identity and
 * organisation checks first, then oldest first. Each source loads on its own, so one failing does not hide the rest.
 */
export function useDashboardTasks(setTab: (tab: NavTab) => void) {
  const { currentRole: role, canAccessTab, tenantContext, isAuthenticated } = useRBAC();
  const { t, serverText } = useT();
  // The server's agreement buttons, e.g. "Agree to version 2".
  const actionLabel = (label: string) => { const version = /^Agree to version (\d+)$/.exec(label); return version ? t('Agree to version {version}', { version: version[1] }) : t(label); };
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
        key: 'kyc', kind: t('Identity (KYC)'), first: true, title: t('Verify your identity before investing'),
        detail: kyc ? t('Status: {status}', { status: t(KYC_STATUS_LABELS[kyc.status]) }) : t('Not started yet'), action: kyc ? t('Open KYC') : t('Verify identity'), open: () => setTab('profile'),
      }]));
      add(apiClient.getInvestmentOrders().then((orders) => orders
        .filter((order) => order.status === 'PENDING' && (order.agreementStatus === 'TO_UPLOAD' || order.agreementStatus === 'REJECTED'))
        .map((order) => ({
          key: `ord-${order.id}`, kind: t('Investment agreement'), title: `${order.pool?.poolName ?? t('Investment')} · ${order.currency} ${Number(order.amount).toLocaleString()}`,
          detail: order.agreementStatus === 'REJECTED' ? (order.agreementNote ? t('Legal did not accept the signed copy: {note}. Upload it again.', { note: order.agreementNote }) : t('Legal did not accept the signed copy. Upload it again.')) : t('Print, sign and upload the investment agreement so Finance can confirm your payment.'),
          action: t('Upload signed agreement'), at: order.createdAt, open: () => setTab('investments'),
        }))));
      idleRef.step = { title: t('Find a pool to invest in'), detail: t('Nothing is waiting for you. Open pools are listed in Investments.'), action: t('Browse pools'), open: () => setTab('investments') };
    }
    if (has(role, KYB_SUBJECTS)) {
      add(apiClient.getMyOrganisationKyb().then((kyb) => kyb.kybStatus === 'APPROVED' || kyb.kybStatus === 'SUBMITTED' ? [] : [{
        key: 'kyb', kind: t('Organisation (KYB)'), first: true, title: t('Verify your organisation (KYB)'),
        detail: kyb.kybStatus === 'NOT_SUBMITTED' ? t('Add the registration details and documents, then submit them for checking.') : t('The reviewer asked for changes. Correct the details and submit again.'),
        action: t('Open KYB'), open: scrollTo('organisation-kyb'),
      }]));
    }
    if (canAccessTab('asset-partnerships')) {
      add(apiClient.getAssetEngagements().then((list) => list.filter((item) => item.canRespond).map((item) => ({
        key: `eng-r-${item.id}`, kind: t('Asset partnership'), title: t('{asset} for {project}', { asset: item.asset.name, project: item.project.projectName }),
        detail: t('{akad} offer waiting for your answer', { akad: item.akad === 'IJARAH' ? 'Ijarah' : 'Musharakah' }), action: t('Respond to offer'), at: item.updatedAt,
        open: () => { openPartnership(item.id); setTab('asset-partnerships'); },
      }))));
    }
    // Agreements: the user's side agrees or uploads its signed copy; reviewers decide or check signed copies.
    if (canAccessTab('contracts') || has(role, AGREEMENT_REVIEWERS)) {
      add(apiClient.listAgreements().then((list) => list.flatMap((item) => {
        const party = item.signingBlocked ? (item.partyActions ?? []).filter((a) => a.action !== 'UPLOAD_SIGNED') : (item.partyActions ?? []);
        const review = has(role, AGREEMENT_REVIEWERS) ? item.availableActions.map((a) => actionLabel(a.label)).concat(item.signedCopyToCheck ? [t('Check the signed copies')] : []) : [];
        const labels = [...party.map((a) => actionLabel(a.label)), ...review];
        if (!labels.length) return [];
        return [{
          key: `agr-${item.id}`, kind: t('Agreement'), title: `${item.title ?? item.contractType} ${item.contractNumber}`,
          detail: labels.join(' / '), action: party.length ? labels[0] : review.includes(t('Check the signed copies')) ? t('Check signed copies') : t('Review'), at: item.updatedAt,
          open: () => { openAgreementRecord(item.id); setTab('contracts'); },
        }];
      })));
    }
    // A delivery partner's projects: the first step on each project's roadmap that is theirs to do.
    if (canSubmitProject(role) && role !== 'Super Admin' && role !== 'Country Admin') {
      add(apiClient.getProjects().then(async (list) => {
        const own = list.filter((project) => project.organisationId === tenantContext.organisationId && project.status !== 'COMPLETED').slice(0, 6);
        if (!own.length) {
          idleRef.step = { title: t('Register your first project'), detail: t('Start with the project details; the roadmap then shows each step to approval and funding.'), action: t('Register project'), open: () => { requestProjectRegistration(); setTab('sponsor-portal'); } };
          return [];
        }
        const roadmaps = await Promise.all(own.map((project) => apiClient.getProjectRoadmap(project.projectId).catch(() => [])));
        const waiting: string[] = [];
        const found = own.flatMap((project, index) => {
          const steps = roadmaps[index];
          const next = steps.find((step) => step.status === 'TODO');
          if (!next) {
            const wait = steps.find((step) => step.status === 'WAITING');
            if (wait) waiting.push(`${project.projectName}: ${serverText(wait.detail)}`);
            return [];
          }
          return [{
            key: `prj-${project.projectId}`, kind: t('Project'), title: `${project.projectName}: ${serverText(next.title)}`, detail: serverText(next.detail),
            action: t(next.action ? ACTION_LABELS[next.action] : 'Open project'), at: project.updatedAt,
            open: () => openRoadmapAction(project.projectId, next.action, setTab),
          }];
        });
        if (!found.length) idleRef.step = { title: t('Nothing for you to do now'), detail: waiting[0] ? t('Waiting: {what}', { what: waiting[0] }) : t('Your projects are with the reviewers.'), action: t('Open my projects'), open: () => setTab('sponsor-portal') };
        return found;
      }));
    }

    // ---- Reviews and approvals ----
    if (has(role, PARTNERSHIP_REVIEWERS)) add(apiClient.getAssetEngagements().then((list) => list.filter((item) => item.canReview).map((item) => ({
      key: `eng-${item.id}`, kind: t('Asset partnership'), title: t('{asset} for {project}', { asset: item.asset.name, project: item.project.projectName }),
      detail: `${item.akad === 'IJARAH' ? 'Ijarah' : 'Musharakah'} · ${item.legalApprovedAt ? t('Legal approved, Shariah pending') : item.shariahApprovedAt ? t('Shariah approved, Legal pending') : t('Legal and Shariah pending')}`,
      action: t('Review'), at: item.updatedAt, open: () => { openPartnership(item.id); setTab('asset-partnerships'); },
    }))));
    if (has(role, KYB_REVIEWERS)) {
      add(apiClient.getPdpReviewQueue('SUBMITTED').then((list) => list.map((item) => ({
        key: `pdp-${item.id}`, kind: t('PDP application (KYB)'), title: item.organisationName, detail: `${item.applicationNumber} · ${item.pdpType}`,
        action: t('Review'), at: item.submittedAt, open: () => { openAdminSection('pdp_applications'); setTab('admin-center'); },
      }))));
      add(apiClient.getOrganisationKybQueue('SUBMITTED').then((list) => list.map((item) => ({
        key: `org-${item.id}`, kind: t('Organisation (KYB)'), title: item.name, detail: item.registrationNumber ?? '-',
        action: t('Review'), at: item.kybSubmittedAt ?? undefined, open: () => { openAdminSection('compliance_kyb'); setTab('admin-center'); },
      }))));
    }
    if (has(role, SAFEGUARD_REVIEWERS)) add(apiClient.getSafeguardQueue().then((queue) => [
      ...queue.capital.map((item) => ({ key: `cap-${item.id}`, kind: t('Sponsor capital'), title: item.project.projectName, detail: `${item.partyName}: ${item.status === 'EVIDENCE_SUBMITTED' ? t('evidence of funds to check') : t('deposit to record')}`, action: item.status === 'EVIDENCE_SUBMITTED' ? t('Check evidence') : t('Record deposit'), at: item.updatedAt, open: scrollTo('safeguard-queue') })),
      ...queue.policies.map((item) => ({ key: `tkf-${item.id}`, kind: t('Takaful'), title: item.project.projectName, detail: t('{provider} {policy}: policy to verify', { provider: item.provider, policy: item.policyNumber }), action: t('Verify policy'), at: item.createdAt, open: scrollTo('safeguard-queue') })),
    ]));
    if (has(role, ASSET_VERIFIERS)) add(apiClient.getAssets('SUBMITTED').then((list) => list.map((item) => ({
      key: `ast-${item.id}`, kind: t('Asset verification'), title: item.name, detail: `${t(item.assetType.toLowerCase())} · ${item.id}`,
      action: t('Verify asset'), at: item.submittedAt ?? undefined, open: () => setTab('assets'),
    }))));
    if (has(role, KYC_REVIEWERS)) add(apiClient.getKycQueue('SUBMITTED').then((list) => list.map((item) => ({
      key: `kyc-${item.id}`, kind: 'KYC', title: item.fullName || item.userEmail, detail: item.applicationNumber,
      action: t('Review'), open: () => { openAdminSection('compliance_kyc'); setTab('admin-center'); },
    }))));
    if (has(role, SHARIAH_BOARD)) add(apiClient.getCentralMalaysiaShariahReviews().then((list) => list.filter((item) => item.status === 'PROPOSED' || item.status === 'UNDER_REVIEW').map((item) => ({
      key: `shr-${item.id}`, kind: t('Term sheet (Shariah board)'), title: item.projectId, detail: `${item.proposedContract} · ${t(item.status.toLowerCase().replace('_', ' '))}`,
      action: t('Review'), open: () => { openAiEngineSection('shariah-board'); setTab('ai-engine'); },
    }))));
    if (has(role, REPORT_AUDITORS)) add(apiClient.getPerformanceReportQueue().then((list) => list.map((item) => ({
      key: `rpt-${item.id}`, kind: t('Performance report'), title: item.projectName ?? item.projectId, detail: t('Q{quarter} {year}: verify or return it to the sponsor', { quarter: item.quarter, year: item.year }),
      action: t('Verify report'), at: item.submittedAt ?? undefined, open: () => setTab('documents'),
    }))));
    if (has(role, FEASIBILITY_REVIEWERS)) add(apiClient.getFeasibilityReviewQueue().then((queue) => [
      ...queue.reviews.map((item) => ({
        key: `fea-${item.runId}`, kind: t('Project review'), title: `${item.projectName} (${item.projectCode})`,
        detail: t('Record the {stage} decision', { stage: t(item.stageLabel) }), action: t('Record decision'), at: item.since, open: () => openProjectFeasibility(item.projectId, 'review', setTab),
      })),
      ...queue.evidence.map((item) => ({
        key: `evd-${item.projectId}`, kind: t('Evidence to verify'), title: `${item.projectName} (${item.projectCode})`,
        detail: `${item.items.length === 1 ? t('1 file') : t('{count} files', { count: item.items.length })}: ${item.items.map((file) => file.fileName ?? file.evidenceType.replaceAll('_', ' ')).join(', ')}`,
        action: t('Verify evidence'), open: () => openProjectFeasibility(item.projectId, 'evidence', setTab),
      })),
    ]));
    if (has(role, CONFIRMS_PAYMENTS)) add(apiClient.getSettlementQueue().then((orders) => orders
      // Finance confirms a payment only once Legal accepted the investor's signed agreement.
      .filter((order) => !order.agreementStatus || order.agreementStatus === 'ACCEPTED' || order.agreementStatus === 'COVERED' || order.agreementStatus === 'NOT_REQUIRED')
      .map((order) => ({
        key: `pay-${order.id}`, kind: t('Investor payment'), title: `${order.pool.project.projectName} · ${order.investorName ?? t('Investor')}`,
        detail: `${order.currency} ${Number(order.amount).toLocaleString()}: ${t('match the transfer to the bank statement')}`, action: t('Confirm payment'), at: order.createdAt, open: scrollTo('funding-queue'),
      }))));
    if (has(role, APPROVES_TRANCHES) || has(role, RELEASES_TRANCHES)) add(apiClient.getFundingQueue().then((list) => list
      .filter((item) => (item.status === 'PENDING' && has(role, APPROVES_TRANCHES)) || (item.status === 'APPROVED' && has(role, RELEASES_TRANCHES)))
      .map((item) => ({
        key: `trn-${item.fundingRequestId}`, kind: t('Tranche release'), title: `${item.project?.projectName ?? item.projectId} · ${item.milestone?.title ?? item.purpose}`,
        detail: `${item.currency} ${Number(item.requestedAmount).toLocaleString()} · ${item.status === 'PENDING' ? t('asked by the sponsor') : t('approved by Finance')}`,
        action: item.status === 'PENDING' ? t('Approve release') : t('Release funds'), at: item.requestedAt, open: scrollTo('funding-queue'),
      }))));
    if (has(role, CHECKS_INVESTMENT_AGREEMENTS)) add(apiClient.getInvestmentAgreementQueue().then((list) => list.map((item) => ({
      key: `iag-${item.id}`, kind: t('Investment agreement'), title: `${item.order.pool.project.projectName} · ${item.investorName ?? t('Investor')}`,
      detail: `${item.agreementNumber}: ${t('signed copy to compare with the agreement')}`, action: t('Check signed copy'), at: item.uploadedAt, open: scrollTo('investment-agreement-queue'),
    }))));
    if (has(role, VERIFIES_PAYOUT_ACCOUNTS)) add(apiClient.getPayoutAccountsForReview().then((list) => list.filter((item) => item.status === 'PENDING_VERIFICATION').map((item) => ({
      key: `pyo-${item.id}`, kind: t('Payout bank account'), title: `${item.ownerName ?? t('Investor')} · ${item.provider}`,
      detail: `${item.maskedReference ?? ''} · ${t('check it belongs to the investor')}`, action: t('Verify account'), at: item.createdAt, open: scrollTo('payout-verification'),
    }))));

    const results = await Promise.all(sources);
    // One task per key (a partnership can be both answered and reviewed by Super Admin), blockers first, then oldest first.
    const unique = [...new Map(results.flat().map((task) => [task.key, task])).values()];
    unique.sort((a, b) => Number(Boolean(b.first)) - Number(Boolean(a.first)) || (a.at ?? '9').localeCompare(b.at ?? '9'));
    setTasks(unique);
    setIdle(idleRef.step ?? (role === 'Asset Owner' || role === 'Asset Manager'
      ? { title: t('Offer an asset to a project'), detail: t('Nothing is waiting for you. Projects that need land, buildings or machinery are listed in Asset Partnerships.'), action: t('See project needs'), open: () => setTab('asset-partnerships') }
      : { title: t('Nothing is waiting for you'), detail: t('New items appear here as soon as they need you.') }));
    setLoading(false);
  }, [role, isAuthenticated, canAccessTab, tenantContext.organisationId, setTab, t, serverText]);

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
