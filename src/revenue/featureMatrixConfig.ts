import { FeatureMatrixItem } from './revenueTypes';

/** What each plan really gets. Plans differ in AI credits and in the investor's own AI checks of a pool (risk check from Plus, due diligence report from Professional). */
export const COMPREHENSIVE_FEATURE_MATRIX: FeatureMatrixItem[] = [
  { id: 'feat_pools', category: 'Core Access', name: 'Wealth pools and investing', description: 'Browse approved Shariah wealth pools and invest after KYC.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'feat_portfolio', category: 'Core Access', name: 'Portfolio and profit tracking', description: 'Your investments, wallet, profit paid and ledger in one place.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'feat_statements', category: 'Core Access', name: 'Statements and tax summary', description: 'Download investor statements and a yearly tax summary as PDF.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'feat_zakat', category: 'Core Access', name: 'Zakat calculator and payment', description: 'Work out zakat by the rules of your zakat authority and pay it online.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'feat_estate', category: 'Core Access', name: 'Beneficiaries, hibah and estate', description: 'Name beneficiaries and executors, record hibah and plan your estate.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'feat_credits', category: 'AI Intelligence', name: 'Monthly AI credits', description: 'Credits given each period. Unused allowance ends with the period; bought credits do not expire.', free: '20 / mo', plus: '100 / mo', professional: '400 / mo', enterprise: '2,500 / mo' },
  { id: 'feat_ai_assistant', category: 'AI Intelligence', name: 'AI assistant', description: 'Ask about Shariah standards and your own account, in English or Malay. Uses credits.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'feat_ai_project', category: 'AI Intelligence', name: 'AI project and feasibility analysis', description: 'For sponsors, on their own projects. The first feasibility analysis of each project is free; later runs use credits.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'feat_pool_risk', category: 'Risk & Due Diligence', name: 'AI pool risk check', description: 'Before you invest: committee approval, sponsor capital, takaful cover, project risk and related-party money, with an AI comment. Uses credits.', free: false, plus: true, professional: true, enterprise: true },
  { id: 'feat_pool_dd', category: 'Risk & Due Diligence', name: 'AI pool due diligence report', description: 'The risk check plus the financial model, evidence gaps, Shariah structure, tranches and verified results so far. Uses credits.', free: false, plus: false, professional: true, enterprise: true },
  { id: 'feat_ai_contract', category: 'Risk & Due Diligence', name: 'AI contract analysis', description: 'For sponsors and asset owners: contract advice and agreement checks for Shariah issues such as riba and gharar. Uses credits.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'feat_ai_dd', category: 'Risk & Due Diligence', name: 'AI due diligence and risk analysis', description: 'For sponsors and reviewers: due diligence and risk review of a project. Uses credits.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'feat_topup', category: 'Ecosystem & Governance', name: 'Buy extra AI credits', description: 'Top up at any time. Bought credits do not expire.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'feat_seats', category: 'Ecosystem & Governance', name: 'Team seats', description: 'Shared access for a family or team.', free: 'Coming soon', plus: 'Coming soon', professional: 'Coming soon', enterprise: 'Coming soon' },
  { id: 'feat_api', category: 'Ecosystem & Governance', name: 'API access', description: 'Connect your own systems to your portfolio data.', free: 'Coming soon', plus: 'Coming soon', professional: 'Coming soon', enterprise: 'Coming soon' }
];

export const PDP_MATRIX_CATEGORIES = ['Included for every sponsor', 'Projects', 'AI', 'Reach and reports'];

/**
 * The PDP plans (Standard, Professional, Apex): PDP Standard reads the "free" column, Professional the
 * "professional" column and Apex the "enterprise" column. Investor safeguards are never tied to a plan.
 */
export const PDP_FEATURE_MATRIX: FeatureMatrixItem[] = [
  { id: 'pdp_kyb', category: 'Included for every sponsor', name: 'Registration, company checks and projects', description: 'Register as a delivery partner, pass the company checks (KYB) and create projects.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'pdp_feasibility', category: 'Included for every sponsor', name: 'AI feasibility analysis', description: 'Required before a project is submitted. The first run of each project version is free.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'pdp_shariah', category: 'Included for every sponsor', name: 'Shariah review', description: 'Every project is reviewed by the Shariah committee in the same queue, whatever the plan.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'pdp_tranches', category: 'Included for every sponsor', name: 'Funding tranches, milestones and escrow', description: 'Investor money is released in tranches against milestones from the collection account.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'pdp_distribution', category: 'Included for every sponsor', name: 'Profit distribution and investor reports', description: 'Report income with proof, distribute profit and send quarterly performance reports.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'pdp_qa', category: 'Included for every sponsor', name: 'Investor Q&A on the project page', description: 'Answer investors\' questions where every investor can read them.', free: 'Coming soon', plus: 'Coming soon', professional: 'Coming soon', enterprise: 'Coming soon' },
  { id: 'pdp_active', category: 'Projects', name: 'Active projects at a time', description: 'Projects being prepared, reviewed or raising funds. Funded and finished projects do not count.', free: '1', plus: '1', professional: '5', enterprise: 'Unlimited' },
  { id: 'pdp_team', category: 'Projects', name: 'Team members who manage projects', description: 'Colleagues who can work on your organisation\'s projects.', free: 'Coming soon', plus: 'Coming soon', professional: 'Coming soon', enterprise: 'Coming soon' },
  { id: 'pdp_group', category: 'Projects', name: 'Group dashboard', description: 'All projects of the companies in your corporate group in one view.', free: false, plus: false, professional: false, enterprise: 'Coming soon' },
  { id: 'pdp_credits', category: 'AI', name: 'Monthly AI credits', description: 'Credits given each period. Unused allowance ends with the period; bought credits do not expire.', free: '50 / mo', plus: '50 / mo', professional: '300 / mo', enterprise: '1,500 / mo' },
  { id: 'pdp_reruns', category: 'AI', name: 'Feasibility re-runs', description: 'More runs of the analysis on the same project version, after the free first run.', free: 'Paid with credits', plus: 'Paid with credits', professional: '3 free per version', enterprise: 'Unlimited free' },
  { id: 'pdp_memo', category: 'AI', name: 'AI offer memo draft', description: 'A first draft of the project\'s offer memo from the platform\'s records, on the project page. Uses AI credits.', free: false, plus: false, professional: true, enterprise: true },
  { id: 'pdp_promo_included', category: 'Reach and reports', name: 'Included featured promotion (30 days)', description: 'Feature an approved project at no charge. Counted for your organisation.', free: false, plus: false, professional: '1 every 3 months', enterprise: '2 a month' },
  { id: 'pdp_promo_paid', category: 'Reach and reports', name: 'Paid promotions', description: 'Feature or spotlight an approved project, paid by FPX or AI credits.', free: true, plus: true, professional: true, enterprise: true },
  { id: 'pdp_analytics', category: 'Reach and reports', name: 'Funding analytics', description: 'Investors, amounts and daily progress of each raise, on the project page. Investor names are not shown.', free: 'Funding total', plus: 'Funding total', professional: true, enterprise: true },
  { id: 'pdp_export', category: 'Reach and reports', name: 'Investor register export', description: 'Download each investor\'s name and capital per pool as CSV or PDF. Project statements and performance reports can be downloaded on every plan.', free: false, plus: false, professional: true, enterprise: true }
];
