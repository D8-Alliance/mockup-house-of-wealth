/**
 * Who may use the AI tabs that call a role-restricted endpoint. Mirrors the @Roles lists in
 * server/src/ai/ai.controller.ts; a tab is hidden from roles the server would refuse.
 */
const SHARIAH_ANALYSIS = ['Super Admin', 'AI Administrator', 'AI Model Reviewer', 'Shariah Advisor', 'Shariah Reviewer', 'Shariah Committee'];
const CONTRACT_ADVISOR = ['Super Admin', 'AI Administrator', 'Shariah Reviewer', 'Shariah Advisor', 'Legal Officer', 'Project Sponsor', 'Project Manager', 'Organization Admin'];
const DUE_DILIGENCE = ['Super Admin', 'AI Administrator', 'Compliance Officer', 'KYC Officer', 'KYB Officer', 'AML Officer', 'Risk Officer', 'Legal Officer', 'Project Sponsor', 'Project Manager', 'Organization Admin'];

/** POST ai/shariah/analyze, ai/contract-advisor/analyze and ai/due-diligence/analyze. */
export const AI_TAB_ROLES = {
  'shariah-assistant': SHARIAH_ANALYSIS,
  'contract-advisor': CONTRACT_ADVISOR,
  'due-diligence': DUE_DILIGENCE,
} as const;

/**
 * Reviewers (Legal, Shariah) decide on others' work; they do not draft agreements or term sheets,
 * and have no projects of their own to analyse. Their reviews are in My reviews and Shariah Board Reviews.
 */
export const REVIEWER_ONLY_ROLES = ['Legal Officer', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee', 'Finance Officer', 'Risk Officer', 'Compliance Officer'];
/** Drafting and analysis tools hidden from reviewers. */
export const DRAFTING_TABS = ['project-analyzer', 'contract-advisor', 'agreement-generation'];
/** Pool and portfolio analysis tools: sample data in the demo, the database outside it (LiveAnalysisTools). Hidden from reviewers. */
export const SAMPLE_TABS = ['investment-matcher', 'portfolio-analysis', 'risk-analyzer', 'scenarios', 'pool-optimizer'];

/** Finance, Risk, Compliance, Shariah and the committee decide stages of a project's feasibility review there; Legal has no stage. */
const FEASIBILITY_REVIEWERS = ['Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee', 'Finance Officer', 'Risk Officer', 'Compliance Officer'];

/** Investors have no project of their own: drafting, term sheets and project due diligence are for the project side. */
const INVESTOR_ROLES = ['Retail Investor', 'HNWI Investor', 'Institutional Investor', 'Corporate Investor', 'Family Office'];

export function hiddenAiTabs(role: string): string[] {
  if (INVESTOR_ROLES.includes(role)) return [...DRAFTING_TABS, 'due-diligence'];
  if (!REVIEWER_ONLY_ROLES.includes(role)) return [];
  // The Risk Officer keeps Risk & Early Warning.
  return [...DRAFTING_TABS.filter((tab) => !(tab === 'project-analyzer' && FEASIBILITY_REVIEWERS.includes(role))), ...SAMPLE_TABS.filter((tab) => !(tab === 'risk-analyzer' && role === 'Risk Officer'))];
}

export function canUseAiTab(tab: string, role: string): boolean {
  const allowed = (AI_TAB_ROLES as Record<string, readonly string[]>)[tab];
  return !allowed || allowed.includes(role);
}

/** Pool fill pace across all pools: for the people who run pools, not for one sponsor (they see it in Funding Campaigns). */
const POOL_SIZING_ROLES = ['Super Admin', 'Country Admin', 'AI Administrator', 'Pool Manager', 'Portfolio Manager'];
/** Warnings across projects and pools: staff who watch them. Sponsors see their own on the Sponsor Dashboard. */
const EARLY_WARNING_ROLES = ['Super Admin', 'Country Admin', 'AI Administrator', 'Pool Manager', 'Portfolio Manager', 'Risk Officer', ...INVESTOR_ROLES];
/** The project side prepares documents; scanning them for gaps and AML signs is the checkers' job. */
const PROJECT_SIDE = ['Project Sponsor', 'Project Manager', 'Organization Admin'];

/**
 * Tabs that do nothing useful for a role, on top of those it may not use: pool matching, portfolio and
 * stress tools are for investors; pool sizing and early warning for staff; due diligence for checkers;
 * credits only for users who are charged.
 */
export function unfitAiTabs(role: string, creditExempt: boolean): string[] {
  const investor = INVESTOR_ROLES.includes(role);
  return [
    ...(investor ? [] : ['investment-matcher', 'portfolio-analysis', 'scenarios']),
    ...(POOL_SIZING_ROLES.includes(role) ? [] : ['pool-optimizer']),
    ...(EARLY_WARNING_ROLES.includes(role) ? [] : ['risk-analyzer']),
    ...(PROJECT_SIDE.includes(role) ? ['due-diligence'] : []),
    ...(creditExempt ? ['ai-credits'] : []),
  ];
}
