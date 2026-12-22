import type { AssetTypeCode } from '../../services/apiClient';
import React, { useState } from 'react';
import { useRBAC } from '../../rbac/RBACContext';
import { canInvest, canSeePdpOnboarding, canSubmitProject } from '../../rbac/menuVisibility';
import { requestProjectRegistration } from '../sponsor/sponsorNavigation';
import { DashboardActivityPanel } from './DashboardActivityPanel';
import { DashboardOpenNeedsPanel } from './DashboardOpenNeedsPanel';
import { AskAiCard } from './AskAiCard';
import { useDashboardTasks } from './dashboardTasks';
import { NextStepCard, TodoList } from './DashboardTodo';
import { PersonalNumbers, personalKind } from './PersonalNumbers';
import { OrganisationKybPanel } from '../../organisations/OrganisationKybPanel';
import { SafeguardReviewQueue } from '../sponsor/SafeguardReviewQueue';
import { FundingReviewQueue } from '../sponsor/FundingReviewQueue';
import { InvestmentAgreementQueue } from '../investments/InvestmentAgreementQueue';
import { PayoutVerificationPanel } from '../admin/PayoutVerificationPanel';
import { canDraftAgreement, openAiEngineSection } from '../../ai/aiEngineNavigation';
import { UserProfile, AssetItem, ContractItem, LanguageCode, NavTab } from '../../types';
import { 
  Building2, 
  Coins, 
  Plus, 
  FileCheck, 
  ChevronRight, 
  Globe2, 
  Award, 
  Clock,
  HandCoins,
  Handshake,
  FolderKanban,
  TrendingUp
} from 'lucide-react';
import { MetricCard } from './MetricCard';
import { ExecutiveDashboardWidgets } from './ExecutiveDashboardWidgets';
import { apiClient, DashboardSummary } from '../../services/apiClient';
import { useT } from '../../mobile/i18n';

interface RoleDashboardViewProps {
  user: UserProfile;
  assets: AssetItem[];
  contracts: ContractItem[];
  lang: LanguageCode;
  setTab: (tab: NavTab) => void;
  onOpenAssetRegister: (type?: AssetTypeCode) => void;
  onOpenContractWizard: () => void;
  onOpenPdpRegister?: () => void;
}

export const RoleDashboardView: React.FC<RoleDashboardViewProps> = ({
  user,
  assets,
  contracts,
  setTab,
  onOpenAssetRegister,
  onOpenContractWizard,
  onOpenPdpRegister
}) => {
  const { currentRole, roleDef, checkPermission, canAccessTab, tenantContext, isAuthenticated } = useRBAC();
  const { t } = useT();
  // The organisation the user acts for, e.g. "FELCRA", shown under their name.
  const [organisationName, setOrganisationName] = useState('');
  React.useEffect(() => {
    if (!isAuthenticated) { setOrganisationName(''); return; }
    void apiClient.getCurrentUser()
      .then((me) => setOrganisationName(me.assignedRoles.find((role) => role.organisationId === tenantContext.organisationId && role.organisationName)?.organisationName ?? ''))
      .catch(() => setOrganisationName(''));
  }, [isAuthenticated, tenantContext.organisationId]);
  // A delivery partner's own projects, for the projects card.
  const [projectSummary, setProjectSummary] = useState<string | null>(null);
  React.useEffect(() => {
    if (!canSubmitProject(currentRole) || currentRole === 'Super Admin' || currentRole === 'Country Admin') { setProjectSummary(null); return; }
    void apiClient.getProjects()
      .then((list) => {
        const own = list.filter((project) => project.organisationId === tenantContext.organisationId);
        const drafts = own.filter((project) => project.status === 'DRAFT').length;
        setProjectSummary(own.length ? t('{count} projects: {drafts} draft, {later} submitted or further', { count: own.length, drafts, later: own.length - drafts }) : t('No projects yet. Register your first one.'));
      })
      .catch(() => setProjectSummary(null));
  }, [currentRole, tenantContext.organisationId, t]);
  // Real counts for the asset card, for the roles that register or verify assets.
  const [assetSummary, setAssetSummary] = useState<string | null>(null);
  React.useEffect(() => {
    if (!['Asset Owner', 'Asset Manager', 'Country Admin', 'Legal Officer', 'Super Admin'].includes(currentRole)) { setAssetSummary(null); return; }
    void apiClient.getAssets()
      .then((list) => {
        const active = list.filter((asset) => asset.status !== 'WITHDRAWN');
        const verified = active.filter((asset) => asset.status === 'VERIFIED').length;
        const waiting = active.filter((asset) => asset.status === 'SUBMITTED').length;
        setAssetSummary(t('{count} assets registered: {verified} verified, {waiting} awaiting verification.', { count: active.length, verified, waiting }));
      })
      .catch(() => setAssetSummary(null));
  }, [currentRole, t]);
  const quickLinks = ([
    { tab: 'sponsor-portal', title: t('My Projects'), text: projectSummary ?? t('Register projects, upload evidence and follow their review.'), action: t('Open Sponsor Portal'), icon: <FolderKanban className="w-5 h-5 text-amber-500" />, linkClass: 'text-amber-600 dark:text-amber-400' },
    { tab: 'assets', title: t('Asset Holdings'), text: assetSummary ?? t('Land, buildings and machinery registered for Shariah-compliant use.'), action: t('View Assets'), icon: <Building2 className="w-5 h-5 text-emerald-500" />, linkClass: 'text-emerald-600 dark:text-emerald-400' },
    { tab: 'asset-partnerships', title: t('Asset Partnerships'), text: t('Assets offered to projects, project asset needs, and offers waiting for a response.'), action: t('Open Asset Partnerships'), icon: <Handshake className="w-5 h-5 text-emerald-500" />, linkClass: 'text-emerald-600 dark:text-emerald-400' },
    { tab: 'contracts', title: t('Islamic Contracts'), text: t('Your Islamic agreements and where each one is in Legal and Shariah review.'), action: t('View Contracts'), icon: <Coins className="w-5 h-5 text-blue-500" />, linkClass: 'text-blue-600 dark:text-blue-400' },
    { tab: 'pooling', title: t('Wealth Pools'), text: t('Browse open Mudarabah and Waqf pools and their funding progress.'), action: t('Explore Pools'), icon: <HandCoins className="w-5 h-5 text-emerald-500" />, linkClass: 'text-emerald-600 dark:text-emerald-400' },
    { tab: 'investments', title: t('Pools and My Investments'), text: t('Open pools to invest in, your orders, and whether Finance has confirmed your payment.'), action: t('Open Investments'), icon: <TrendingUp className="w-5 h-5 text-blue-500" />, linkClass: 'text-blue-600 dark:text-blue-400' },
    { tab: 'marketplace', title: t('Marketplace & Liquidity'), text: t('Discover Sukuk offerings and Waqf pool allocations across D-8 nations.'), action: t('Explore Opportunities'), icon: <Globe2 className="w-5 h-5 text-purple-500" />, linkClass: 'text-purple-600 dark:text-purple-400' },
  ] satisfies { tab: NavTab; title: string; text: string; action: string; icon: React.ReactNode; linkClass: string }[])
    // Only investors invest; a delivery partner or asset owner has no investments to track.
    .filter(link => canAccessTab(link.tab) && (link.tab !== 'investments' || canInvest(currentRole)))
    .filter(link => link.tab !== 'sponsor-portal' || projectSummary !== null)
    .slice(0, 3);
  // PDP onboarding is offered only to visitors and the roles that deliver projects, pools or assets.
  const showPdpOnboarding = !!onOpenPdpRegister && canSeePdpOnboarding(currentRole);
  const todo = useDashboardTasks(setTab);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryFailed, setSummaryFailed] = useState(false);
  const pending = summaryFailed ? '—' : t('Loading...');
  const summaryMoney = (value: number) => `${summary?.currency === 'MYR' ? 'RM' : summary?.currency ?? ''} ${value.toLocaleString()}`;

  React.useEffect(() => {
    void apiClient.getDashboardSummary().then(setSummary).catch(() => setSummaryFailed(true));
  }, []);

  return (
    <div className="space-y-6 animate-fadeIn">
      
      {/* Header: who is signed in, for which organisation and role, and the role's main buttons. */}
      <div className="bg-linear-to-r from-slate-900 via-slate-800 to-slate-900 rounded-3xl px-5 py-4 sm:px-6 text-white border border-slate-700/60 shadow-lg">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="min-w-0 space-y-1">
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">{t('Welcome back, {name}', { name: user.name })}</h1>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`px-2.5 py-0.5 rounded-full font-black uppercase tracking-wider border ${roleDef.badgeColor}`}>{t(currentRole)}</span>
              {isAuthenticated && currentRole !== 'Guest' && (
                <span className="flex items-center gap-1.5 font-bold text-amber-300"><Building2 className="w-4 h-4" />{organisationName || tenantContext.organisationId}</span>
              )}
            </div>
          </div>

          {/* Role Quick Actions */}
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {showPdpOnboarding && (
              <button
                type="button"
                onClick={onOpenPdpRegister}
                className="px-4 py-2.5 bg-purple-600 hover:bg-purple-500 text-white font-black text-xs rounded-xl shadow-lg flex items-center gap-2 cursor-pointer transition-all"
              >
                <Building2 className="w-4 h-4" />
                <span>{t('PDP Onboarding')}</span>
              </button>
            )}

            {(currentRole === 'Asset Owner' || currentRole === 'Asset Manager') && (
              <button
                type="button"
                onClick={() => onOpenAssetRegister()}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-lg flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t('Register Asset')}</span>
              </button>
            )}

            {canSubmitProject(currentRole) && canAccessTab('sponsor-portal') && (
              <button
                type="button"
                onClick={() => { requestProjectRegistration(); setTab('sponsor-portal'); }}
                className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl shadow-lg flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t('Submit New Project')}</span>
              </button>
            )}

            {/* Agreements go through the real chain (draft, Legal review, Shariah review) in Agreement Generation. */}
            {canDraftAgreement(currentRole) && canAccessTab('ai-engine') && (
              <button
                type="button"
                onClick={() => { openAiEngineSection('agreement-generation'); setTab('ai-engine'); }}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs rounded-xl border border-slate-600 flex items-center gap-2 cursor-pointer"
              >
                <Coins className="w-4 h-4 text-emerald-400" />
                <span>{t('Draft Agreement')}</span>
              </button>
            )}

            {currentRole === 'Guest' && (
              <button
                type="button"
                onClick={() => setTab('marketplace')}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-lg flex items-center gap-2 cursor-pointer"
              >
                <span>{t('Explore Marketplace')}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* What to do now, then everything else waiting, so each role sees its work first. */}
      {isAuthenticated && currentRole !== 'Guest' && (
        <>
          <NextStepCard task={todo.tasks?.[0]} idle={todo.idle} loading={todo.loading || todo.tasks === null} />
          <TodoList tasks={todo.tasks} loading={todo.loading} onRefresh={() => void todo.reload()} />
          <PersonalNumbers tasks={todo.tasks} />
        </>
      )}

      {/* The panels where the work in the list is done. */}
      {isAuthenticated && ['Asset Owner', 'Asset Manager', 'Organization Admin', 'Project Sponsor', 'Project Manager'].includes(currentRole) && <OrganisationKybPanel />}
      {isAuthenticated && ['Super Admin', 'Country Admin', 'Finance Officer', 'Risk Officer', 'Compliance Officer'].includes(currentRole) && <SafeguardReviewQueue />}
      {isAuthenticated && ['Super Admin', 'Country Admin', 'Finance Officer'].includes(currentRole) && <FundingReviewQueue role={currentRole} />}
      {/* Investors' signed investment agreements: Legal checks them before Finance confirms the payment. */}
      {isAuthenticated && ['Super Admin', 'Legal Officer'].includes(currentRole) && <InvestmentAgreementQueue />}
      {/* Payout bank accounts waiting for a settlement operator (POST /distributions/payout-destinations/:id/verify). */}
      {isAuthenticated && ['Super Admin', 'Settlement Officer'].includes(currentRole) && <PayoutVerificationPanel />}
      {isAuthenticated && (currentRole === 'Asset Owner' || currentRole === 'Asset Manager') && <DashboardOpenNeedsPanel setTab={setTab} onOpenAssetRegister={onOpenAssetRegister} />}

      {/* PDP Onboarding Opportunity Banner */}
      {showPdpOnboarding && (
        <div className="p-6 rounded-3xl bg-linear-to-r from-purple-900/40 via-purple-950/20 to-slate-900/60 border border-purple-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-purple-500/20 text-purple-300 border border-purple-500/30">
                {t('Delivery Partner Architecture')}
              </span>
              <span className="text-xs text-slate-400 font-mono">D-8 Wealth Pooling</span>
            </div>
            <h3 className="text-lg font-black text-slate-900 dark:text-white">
              {t('Are you a Pool, Product, or Project Delivery Partner (PDP)?')}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 max-w-2xl">
              {t('Complete the 10-step institutional onboarding to register your organisation, certify Shariah governance, submit bank settlement coordinates, and originate D-8 wealth pools.')}
            </p>
          </div>
          <button
            onClick={onOpenPdpRegister}
            className="px-5 py-2.5 rounded-2xl bg-purple-600 hover:bg-purple-500 text-white font-extrabold text-xs shadow-md shadow-purple-600/30 shrink-0 cursor-pointer flex items-center gap-2"
          >
            <Building2 className="w-4 h-4" />
            <span>{t('Start PDP Registration')}</span>
          </button>
        </div>
      )}

      {/* Executive Dashboards */}
      <ExecutiveDashboardWidgets
        currentRole={currentRole}
        assets={assets}
        contracts={contracts}
        setTab={setTab}
      />

      {/* Platform totals, only for roles without figures of their own (shown above as "Your numbers"). */}
      {(!isAuthenticated || personalKind(currentRole) === 'NONE') && ['Investor', 'Asset Owner', 'Organization Admin', 'Pool Manager', 'Customer Support', 'Guest', 'Shariah Advisor', 'Compliance Officer', 'Risk Officer', 'Finance Officer', 'Auditor'].includes(currentRole) && !['Super Admin', 'Country Admin'].includes(currentRole) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard label={t('Project Value')} value={summary ? summaryMoney(summary.totalProjectValue) : pending} sub={t('All projects you can see')} icon={<Coins className="w-5 h-5 text-emerald-500" />} />
          <MetricCard label={t('Funding Required')} value={summary ? summaryMoney(summary.fundingRequired) : pending} sub={t('{count} projects in scope', { count: summary?.projectCount ?? 0 })} icon={<FileCheck className="w-5 h-5 text-blue-500" />} />
          <MetricCard label={t('Active Pools')} value={summary ? summary.activePoolCount.toString() : pending} sub={t('Across the platform')} icon={<Award className="w-5 h-5 text-teal-500" />} />
          <MetricCard label={t('Active Contracts')} value={summary ? summary.contractCount.toString() : pending} sub={t('Across the platform')} icon={<Clock className="w-5 h-5 text-amber-500" />} />
        </div>
      )}

      {isAuthenticated && currentRole !== 'Guest' && <DashboardActivityPanel setTab={setTab} />}

      <AskAiCard />

      {/* Shortcuts, last: only modules this role can open, so no link leads to Access Denied */}
      {quickLinks.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {quickLinks.map(link => (
            <button
              key={link.tab}
              type="button"
              onClick={() => setTab(link.tab)}
              title={link.text}
              className="p-4 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm hover:border-slate-300 dark:hover:border-slate-600 flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                {link.icon}
                <span className="min-w-0">
                  <span className="block font-black text-slate-900 dark:text-white text-xs">{link.title}</span>
                  <span className={`block text-[11px] font-bold ${link.linkClass}`}>{link.action}</span>
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          ))}
        </div>
      )}

    </div>
  );
};
