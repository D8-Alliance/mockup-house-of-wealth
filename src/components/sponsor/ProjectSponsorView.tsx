import React, { useState, useEffect } from 'react';
import { SponsorProject, WorkflowStage, SponsorOrgType, ProjectMilestone } from './SponsorTypes';
import { SponsorKPICards } from './SponsorKPICards';
import { formatProjectMoney } from './sponsorMoney';
import { INITIAL_PDP_COUNTRY_CONFIGS } from '../../pdp/pdpCountryConfig';
import { ProjectRegistrationModal } from './ProjectRegistrationModal';
import { ProjectDetailView } from './ProjectDetailView';
import {
  Building2, Plus, Search, Filter, ArrowUpRight, ShieldCheck,
  DollarSign, Layers, PieChart, FileSpreadsheet, Users, Sparkles, Megaphone,
  CheckCircle2, AlertTriangle, FileText, CreditCard, ExternalLink, RefreshCw
} from 'lucide-react';
import { PDPSubscriptionCard } from '../revenue/PDPSubscriptionCard';
import { PromoteProjectModal } from '../revenue/PromoteProjectModal';
import { revenueService } from '../../revenue/revenueService';
import { SponsorMembershipCard, SponsorReportsTab } from './SponsorLiveSections';
  import { PDPSubscription, PDPPlan, HoWCreditBalance } from '../../revenue/revenueTypes';
import { PDPApplication } from '../../pdp/pdpTypes';
import { PDPRegistrationModal } from '../../pdp/components/PDPRegistrationModal';
import { PDPPoolCreationModal } from '../../pdp/components/PDPPoolCreationModal';
import { PDPApplicationDetailModal } from '../../pdp/components/PDPApplicationDetailModal';
import { apiClient, BackendPool } from '../../services/apiClient';
import { authService } from '../../auth/services/authService';
import { useRBAC } from '../../rbac/RBACContext';
import { takeProjectRegistrationRequest, takeSponsorProjectRequest } from './sponsorNavigation';
import { ProjectProgressVisual } from '../projects/ProjectProgressVisual';
import { SponsorActionList, SponsorWarnings } from './SponsorActionList';
import { SponsorCampaigns } from './SponsorCampaigns';
import { OrganisationKybPanel } from '../../organisations/OrganisationKybPanel';
import { openAiEngineSection, preferAiProject } from '../../ai/aiEngineNavigation';
import { useT } from '../../mobile/i18n';

const PROJECT_CATEGORIES: SponsorProject['category'][] = ['Green Energy & Solar', 'Agro-Industrial', 'SME Export', 'Commercial Real Estate', 'Social Waqf Housing'];

/** The portal's stage for each lifecycle status on the server. */
const STAGE_OF_STATUS: Record<string, WorkflowStage> = { DRAFT: 'Draft', DUE_DILIGENCE: 'Due Diligence', APPROVED: 'Approved', FUNDING_OPEN: 'Funding Open', POOLING: 'Pooling', FUNDED: 'Funded', EXECUTION: 'Execution', PROFIT_DISTRIBUTION: 'Profit Distribution', COMPLETED: 'Completed' };
const stageOf = (status: string): WorkflowStage => STAGE_OF_STATUS[status] ?? 'Draft';
/** Finished projects: shown under Past in My Projects. */
const PAST_STATUSES = ['COMPLETED', 'REJECTED'];
const isPast = (project: SponsorProject) => PAST_STATUSES.includes(project.serverStatus ?? '');
const stageLabel = (project: SponsorProject) => (project.serverStatus === 'REJECTED' ? 'Rejected' : project.workflowStage);

const mapProjectCategory = (sector: string, projectName: string): SponsorProject['category'] => {
  if (PROJECT_CATEGORIES.includes(sector as SponsorProject['category'])) return sector as SponsorProject['category'];
  return sector.toLowerCase().includes('housing') || projectName.toLowerCase().includes('waqf') ? 'Social Waqf Housing' : 'Green Energy & Solar';
};

const mapShariahContract = (contract: string): SponsorProject['shariahContract'] => {
  if (contract === 'Ijarah') return 'Ijarah (Lease)';
  if (contract === 'Mudarabah') return 'Mudarabah (Profit Share)';
  if (contract === 'Musharakah') return 'Musharakah (Partnership)';
  if (contract === 'Istisna') return 'Istisna (Manufacturing)';
  if (contract === 'Murabahah') return 'Murabahah (Cost-Plus)';
  if (contract === 'Wakalah') return 'Wakalah (Agency Investment)';
  return contract as SponsorProject['shariahContract'];
};

/** "8.5% p.a." from the stored percentage; the form keeps the label, the server keeps the number. */
const yieldLabel = (value: number | string | null | undefined) => (value === null || value === undefined || value === '' ? 'Pending assessment' : `${Number(value)}% p.a.`);

function projectTermsInput(project: SponsorProject) {
  const yieldPct = parseFloat(project.expectedYield);
  return { expectedYieldPct: Number.isFinite(yieldPct) ? yieldPct : undefined, tenureMonths: project.tenureMonths > 0 ? project.tenureMonths : undefined, location: project.location.trim() || undefined };
}

interface ProjectSponsorViewProps {
  /** Switches the app to another screen, e.g. the AI Wealth Engine or Asset Partnerships. */
  onNavigate?: (tab: 'ai-engine' | 'asset-partnerships' | 'contracts' | 'membership') => void;
}

export const ProjectSponsorView: React.FC<ProjectSponsorViewProps> = ({ onNavigate }) => {
  const { t } = useT();
  // The tenant the server resolved for this sign-in; a Keycloak token carries no organisation claim.
  const { tenantContext, authMode } = useRBAC();
  // The PDP plan card and the report and settings placeholders have no server records; the demo keeps them.
  const demo = authMode === 'DEMO';
  const [projects, setProjects] = useState<SponsorProject[]>([]);
  const [pools, setPools] = useState<BackendPool[]>([]);
  const [projectLoadError, setProjectLoadError] = useState('');
  const [selectedProject, setSelectedProject] = useState<SponsorProject | null>(null);
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(() => takeProjectRegistrationRequest());
  const [projectToPromote, setProjectToPromote] = useState<SponsorProject | null>(null);

  // PDP Modals State
  const [isPdpOnboardingModalOpen, setIsPdpOnboardingModalOpen] = useState(false);
  const [isPdpPoolModalOpen, setIsPdpPoolModalOpen] = useState(false);
  /** The project a roadmap's "Launch wealth pool" came from, chosen when the form opens. */
  const [poolProjectId, setPoolProjectId] = useState<string | undefined>(undefined);
  const [isPdpDetailModalOpen, setIsPdpDetailModalOpen] = useState(false);

  const sponsorOrgId = tenantContext.organisationId;
  const userId = tenantContext.userId;
  const [organisationName, setOrganisationName] = useState('');

  // The user's own PDP application from the server; none until they register as a PDP.
  const [pdpApp, setPdpApp] = useState<PDPApplication | undefined>(undefined);
  useEffect(() => {
    apiClient.getMyPdpApplications().then((applications) => setPdpApp(applications[0])).catch(() => setPdpApp(undefined));
    apiClient.getCurrentUser()
      .then((user) => setOrganisationName(user.assignedRoles.find((assignment) => assignment.organisationId === sponsorOrgId && assignment.organisationName)?.organisationName ?? ''))
      .catch(() => undefined);
  }, [sponsorOrgId]);

  const [pdpSub, setPdpSub] = useState<PDPSubscription>(revenueService.getPDPSubscription(sponsorOrgId));
  const [pdpPlans] = useState(revenueService.getPDPPlans());
  const [creditBalance, setCreditBalance] = useState<HoWCreditBalance>({ userId, totalCredits: 0, usedCredits: 0, availableCredits: 0, monthlyAllowance: 0, purchasedCredits: 0, resetDate: '' });

  useEffect(() => {
    const unsubRev = revenueService.subscribe(() => {
      setPdpSub(revenueService.getPDPSubscription(sponsorOrgId));
    });
    return () => {
      unsubRev();
    };
  }, [sponsorOrgId, userId]);

  const [activeTab, setActiveTab] = useState<'dashboard' | 'subscription' | 'my-projects' | 'campaigns' | 'pdp-dossier' | 'reports'>('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterPhase, setFilterPhase] = useState<'ACTIVE' | 'PAST' | 'ALL'>('ACTIVE');
  const [filterStage, setFilterStage] = useState('ALL');
  const [filterContract, setFilterContract] = useState('ALL');

  useEffect(() => {
    // Raised is the investor capital Finance has confirmed in the project's pools (the pool list carries it).
    void Promise.all([apiClient.getProjects(), apiClient.getPools().catch(() => [])])
      .then(([backendProjects, pools]) => {
        const raisedByProject = new Map<string, number>();
        for (const pool of pools) raisedByProject.set(pool.projectId, (raisedByProject.get(pool.projectId) ?? 0) + Number(pool.raisedAmount ?? 0));
        setProjectLoadError('');
        const projectsFromDatabase: SponsorProject[] = backendProjects.map((item) => ({
          id: item.projectId,
          code: item.projectCode,
          currency: item.countryNode?.currency || 'MYR',
          expectedYieldPct: item.expectedYieldPct === null || item.expectedYieldPct === undefined || item.expectedYieldPct === '' ? undefined : Number(item.expectedYieldPct),
          title: item.projectName,
          orgName: item.organisation?.name || item.organisationId,
          partnershipIds: item.assetEngagements?.map((engagement) => engagement.id) ?? [],
          orgType: item.sponsorEntityType || 'GLC / Sovereign-Backed Enterprise',
          category: mapProjectCategory(item.sector, item.projectName),
          shariahContract: mapShariahContract(item.proposedShariahContract),
          targetFunding: Number(item.fundingRequired),
          raisedFunding: raisedByProject.get(item.projectId) ?? 0,
          expectedYield: yieldLabel(item.expectedYieldPct),
          tenureMonths: item.tenureMonths ?? 0,
          location: item.location || item.countryNodeId,
          country: item.countryNodeId,
          workflowStage: stageOf(item.status),
          serverStatus: item.status,
          healthScore: 0,
           milestones: item.milestones?.map((milestone) => ({ id: milestone.id, title: milestone.title, targetDate: milestone.targetDate ? milestone.targetDate.slice(0, 10) : '', completionPct: milestone.completionPct, disbursementAmount: Number(milestone.disbursementAmount), status: milestone.status === 'RELEASED' ? 'Released' : milestone.status === 'COMPLETED' ? 'Completed' : milestone.status === 'IN_PROGRESS' ? 'In Progress' : milestone.status === 'PENDING_VERIFICATION' ? 'Pending Verification' : 'Upcoming', shariahSignoff: milestone.shariahSignoff, auditorSignoff: milestone.auditorSignoff })) ?? [],
          disbursements: [],
          documents: [],
          team: [],
          comms: [],
          description: item.description,
        }));
        setProjects(projectsFromDatabase);
        const ownIds = new Set(projectsFromDatabase.map((project) => project.id));
        setPools(pools.filter((pool) => ownIds.has(pool.projectId)));
        // Opened from the dashboard's next step: show that project's record straight away.
        const requested = takeSponsorProjectRequest();
        const match = requested ? projectsFromDatabase.find((item) => item.id === requested) : undefined;
        if (match) setSelectedProject(match);
      })
      .catch((error) => {
        setProjects([]);
        setProjectLoadError(error instanceof Error ? error.message : t('Unable to load projects from the backend.'));
      });
  }, []);

  const currentPDPPlan = pdpPlans.find(p => p.id === pdpSub.planId) || pdpPlans[1];

  const [editingProject, setEditingProject] = useState<SponsorProject | null>(null);
  const [statusError, setStatusError] = useState('');

  const replaceProject = (updated: SponsorProject) => {
    setProjects((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    setSelectedProject((current) => (current && current.id === updated.id ? updated : current));
  };

  /** Submits a draft for review, or takes it back to draft to correct it. */
  const handleChangeStatus = async (project: SponsorProject, status: 'DUE_DILIGENCE' | 'DRAFT') => {
    setStatusError('');
    try {
      const saved = await apiClient.updateProjectStatus(project.id, { status, note: status === 'DRAFT' ? 'Returned to draft by the sponsor to correct it.' : 'Submitted for review by the sponsor.' });
      replaceProject({ ...project, serverStatus: saved.status, workflowStage: stageOf(saved.status) });
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : t('The status was not changed.'));
    }
  };

  const handleCreateProject = async (newProj: SponsorProject, documents: { businessPlan?: File; financialProjection?: File }) => {
    if (editingProject) {
      const saved = await apiClient.updateProjectDetails(editingProject.id, { projectName: newProj.title, description: newProj.description, sector: newProj.category, sponsorEntityType: newProj.orgType, proposedShariahContract: newProj.shariahContract, totalProjectCost: newProj.targetFunding, fundingRequired: newProj.targetFunding, ...projectTermsInput(newProj) });
      replaceProject({ ...editingProject, title: saved.projectName, description: saved.description, orgType: saved.sponsorEntityType || newProj.orgType, category: newProj.category, shariahContract: newProj.shariahContract, targetFunding: Number(saved.fundingRequired), expectedYield: yieldLabel(saved.expectedYieldPct), tenureMonths: saved.tenureMonths ?? 0, location: saved.location || editingProject.location });
      setEditingProject(null);
      return;
    }
    const session = authService.getAuthState().session;
    if (!session) throw new Error(t('Your session has expired. Please sign in again.'));

    const backendProject = await apiClient.createProject({
      projectName: newProj.title,
      description: newProj.description,
      organisationId: tenantContext.organisationId,
      countryNodeId: tenantContext.countryNodeId,
      sector: newProj.category,
      totalProjectCost: newProj.targetFunding,
      sponsorContribution: 0,
      fundingRequired: newProj.targetFunding,
      proposedShariahContract: newProj.shariahContract,
      projectSponsorId: tenantContext.userId,
      sponsorEntityType: newProj.orgType,
      ...projectTermsInput(newProj),
    });
    void apiClient.getMembershipCreditSummary().then(summary => setCreditBalance({ userId: summary.userId, totalCredits: summary.totalPoolCredits, usedCredits: summary.usedCredits, availableCredits: summary.availableBalance, monthlyAllowance: summary.monthlyAllowance, purchasedCredits: summary.purchasedCredits ?? 0, resetDate: summary.resetDate })).catch(() => undefined);

    if (documents.businessPlan) await apiClient.uploadProjectDocument(backendProject.projectId, documents.businessPlan);
    if (documents.financialProjection) await apiClient.uploadProjectDocument(backendProject.projectId, documents.financialProjection);

    setProjects([{ ...newProj, id: backendProject.projectId, workflowStage: 'Draft', serverStatus: backendProject.status }, ...projects]);
  };


  const handleUpgradePDP = (plan: PDPPlan) => {
    revenueService.upgradePDPSubscription(sponsorOrgId, plan.id, 'Corporate FPX Bank Transfer');
  };

  const activeProjects = projects.filter(p => !isPast(p));
  const pastProjects = projects.filter(isPast);
  const phaseProjects = filterPhase === 'ACTIVE' ? activeProjects : filterPhase === 'PAST' ? pastProjects : projects;
  const stageOptions = [...new Set(phaseProjects.map(stageLabel))];
  const contractOptions = [...new Set(phaseProjects.map(p => p.shariahContract))];
  const needle = searchQuery.trim().toLowerCase();
  const filteredProjects = phaseProjects.filter(p => {
    const matchesSearch = !needle || [p.title, p.code ?? '', p.id, p.location].some(value => value.toLowerCase().includes(needle));
    return matchesSearch && (filterStage === 'ALL' || stageLabel(p) === filterStage) && (filterContract === 'ALL' || p.shariahContract === filterContract);
  });
  const filtersOn = Boolean(needle) || filterStage !== 'ALL' || filterContract !== 'ALL';
  const clearFilters = () => { setSearchQuery(''); setFilterStage('ALL'); setFilterContract('ALL'); };

  const projectCurrency = editingProject?.currency ?? INITIAL_PDP_COUNTRY_CONFIGS[tenantContext.countryNodeId.replace(/^CN-/, '')]?.primaryCurrency ?? 'MYR';
  if (selectedProject) {
    return (
      <>
        <ProjectDetailView
          project={selectedProject}
          onBack={() => setSelectedProject(null)}
          onEdit={() => { setEditingProject(selectedProject); setIsRegisterModalOpen(true); }}
          onChangeStatus={(status) => void handleChangeStatus(selectedProject, status)}
          statusError={statusError}
          onRoadmapAction={(action) => {
            if (action === 'pdp-dossier') { setSelectedProject(null); setActiveTab('pdp-dossier'); }
            else if (action === 'launch-pool') { setPoolProjectId(selectedProject.id); setSelectedProject(null); setIsPdpPoolModalOpen(true); }
            else if (action === 'project-analyzer' || action === 'contract-advisor') { preferAiProject(selectedProject.id); openAiEngineSection(action); onNavigate?.('ai-engine'); }
            else if (action === 'asset-partnerships' || action === 'contracts') onNavigate?.(action);
          }}
        />
        <ProjectRegistrationModal
          isOpen={isRegisterModalOpen}
          onClose={() => { setIsRegisterModalOpen(false); setEditingProject(null); }}
          onSubmitProject={handleCreateProject}
          defaultOrgName={organisationName}
          editing={editingProject}
          currency={projectCurrency}
        />
      </>
    );
  }

  // Approved by a KYB reviewer; ACTIVE is kept for applications from before the server review existed.
  const isPdpActive = pdpApp?.status === 'APPROVED' || pdpApp?.status === 'ACTIVE';

  return (
      <div className="space-y-6 animate-fadeIn">
      {projectLoadError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">{projectLoadError}</p>}
      {/* Banner / Header */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-linear-to-r from-slate-900 via-purple-950/40 to-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl text-white">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-500/20 text-purple-300 border border-purple-500/30">
               {t('Project Delivery Partner (PDP) Portal')}
            </span>
            <span className="text-xs text-slate-400">• {organisationName || sponsorOrgId} ({tenantContext.countryNodeId.replace(/^CN-/, '')})</span>
          </div>
          <h1 className="text-2xl font-black text-white tracking-tight">{t('D-8 Capital & Asset Originator Portal')}</h1>
          <p className="text-xs text-slate-300 mt-1 max-w-2xl">
            {t('Register as a verified PDP, submit projects, and raise funding through Shariah wealth pools across D-8 member nations.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            onClick={() => setIsRegisterModalOpen(true)}
            className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 font-black text-slate-950 text-xs rounded-xl shadow-md flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t('Register Project')}</span>
          </button>

          {(!pdpApp || pdpApp.userId === userId) && <button
            onClick={() => setIsPdpOnboardingModalOpen(true)}
            className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 font-bold text-slate-200 text-xs rounded-xl border border-slate-700 shadow-md flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-purple-400" />
            <span>{pdpApp ? t('Edit KYB Onboarding') : t('Register as PDP')}</span>
          </button>}

          <button
            onClick={() => setIsPdpPoolModalOpen(true)}
            disabled={!isPdpActive}
            className={`px-5 py-2.5 font-black text-xs rounded-xl shadow-lg flex items-center gap-2 transition-all shrink-0 cursor-pointer ${
              isPdpActive
                ? 'bg-linear-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white transform hover:scale-105'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed opacity-60'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>{t('Launch Wealth Pool')}</span>
          </button>
        </div>
      </div>

      {/* PDP Onboarding Status Banner */}
      {pdpApp && (
        <div className={`p-5 rounded-3xl border transition-all ${
          isPdpActive
            ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800/60'
            : 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800/60'
        }`}>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className={`p-3 rounded-2xl ${isPdpActive ? 'bg-emerald-600 text-white shadow-md' : 'bg-amber-600 text-white'}`}>
                {isPdpActive ? <CheckCircle2 className="w-6 h-6" /> : <AlertTriangle className="w-6 h-6" />}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-sm text-slate-900 dark:text-white">{pdpApp.organisationName}</span>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                    isPdpActive ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'
                  }`}>
                    PDP {t(pdpApp.status.replaceAll('_', ' ').toLowerCase())}
                  </span>
                  <span className="text-xs font-mono text-slate-500">{pdpApp.applicationNumber}</span>
                </div>
                {pdpApp.reviewNote && (pdpApp.status === 'ADDITIONAL_INFORMATION_REQUIRED' || pdpApp.status === 'REJECTED') && (
                  <p className="text-xs font-bold text-amber-800 dark:text-amber-300 mt-1">{pdpApp.status === 'REJECTED' ? t('Rejected') : t('The reviewer asks')}: {pdpApp.reviewNote}{pdpApp.status === 'ADDITIONAL_INFORMATION_REQUIRED' ? ` ${t('Use "Edit KYB Onboarding" to correct and submit again.')}` : ''}</p>
                )}
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {t('Node:')} <span className="font-bold">{pdpApp.countryName} ({pdpApp.countryCode})</span> {t('• Category:')} <span className="font-semibold">{pdpApp.businessCategory}</span> {t('• Settlement:')} <span className="font-mono font-bold text-purple-600">{pdpApp.bankInfo?.accountNumber} ({pdpApp.bankInfo?.bankName})</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setIsPdpDetailModalOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-purple-600" />
                <span>{t('View KYB Dossier')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <SponsorKPICards projects={projects} />

      {/* Primary Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-1 text-xs font-semibold overflow-x-auto scrollbar-thin">
        {[
          { id: 'dashboard', label: t('Sponsor Dashboard'), icon: <Building2 className="w-4 h-4" /> },
          { id: 'my-projects', label: `${t('My Projects')} (${projects.length})`, icon: <Layers className="w-4 h-4" /> },
          { id: 'pdp-dossier', label: t('PDP KYB Profile & UBOs'), icon: <ShieldCheck className="w-4 h-4" /> },
          { id: 'campaigns', label: t('Funding Campaigns'), icon: <DollarSign className="w-4 h-4" /> },
          { id: 'reports', label: demo ? t('Reports & Audit Trail') : t('Reports'), icon: <PieChart className="w-4 h-4" /> },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === tab.id
                ? 'bg-purple-600 text-white font-bold shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* PDP Subscription Status Card */}
      {!demo && activeTab === 'dashboard' && <SponsorMembershipCard onOpenMembership={onNavigate ? () => onNavigate('membership') : undefined} />}
      {demo && activeTab === 'dashboard' && (
        <PDPSubscriptionCard
          currentTierId={pdpSub.planId}
          activeProjectsCount={pdpSub.activeProjectsCount}
          onSelectPDPPlan={handleUpgradePDP}
        />
      )}

      {/* PDP Dossier Tab */}
      {activeTab === 'pdp-dossier' && pdpApp && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-6 text-xs">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{t('PDP Corporate Identity & Regulatory Verification')}</h3>
               <p className="text-slate-500">{t('Official accreditation on the D-8 Wealth Pooling decentralized ledger.')}</p>
            </div>
            <button
              onClick={() => setIsPdpOnboardingModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold flex items-center gap-1.5 cursor-pointer shadow-md"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t('Update Dossier')}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
              <span className="font-extrabold text-slate-800 dark:text-slate-200 block">{t('Entity Registration')}</span>
              <p className="font-bold text-sm text-slate-900 dark:text-white">{pdpApp.organisationName}</p>
              <p className="text-slate-500">{t('Reg:')} <span className="font-mono text-purple-600">{pdpApp.registrationNumber}</span></p>
              <p className="text-slate-500">{t('Tax ID:')} <span className="font-mono">{pdpApp.taxIdentificationNumber}</span></p>
              <p className="text-slate-500">{t('Address:')} {pdpApp.registeredAddress}</p>
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
              <span className="font-extrabold text-slate-800 dark:text-slate-200 block">{t('Authorised Representative')}</span>
              <p className="font-bold text-sm text-slate-900 dark:text-white">{pdpApp.representative?.fullName}</p>
              <p className="text-slate-500">{t('Position:')} <span className="font-bold">{pdpApp.representative?.position}</span></p>
              <p className="text-slate-500">{t('ID / Passport:')} <span className="font-mono">{pdpApp.representative?.idPassportNumber}</span></p>
              <p className="text-slate-500">{t('Email:')} {pdpApp.representative?.email}</p>
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
              <span className="font-extrabold text-slate-800 dark:text-slate-200 block">{t('Settlement Account')}</span>
              <p className="font-bold text-sm text-slate-900 dark:text-white">{pdpApp.bankInfo?.bankName}</p>
              <p className="text-slate-500">{t('Account:')} <span className="font-mono font-bold text-purple-600">{pdpApp.bankInfo?.accountNumber}</span></p>
              <p className="text-slate-500">{t('SWIFT / BIC:')} <span className="font-mono">{pdpApp.bankInfo?.swiftBicCode}</span></p>
              <p className="text-slate-500">{t('Currency:')} <span className="font-bold text-purple-600">{pdpApp.bankInfo?.currency}</span></p>
            </div>
          </div>
        </div>
      )}

      {/* Sponsor dashboard: what each live project needs from the sponsor */}
      {activeTab === 'dashboard' && (
        <>
          <SponsorActionList projects={activeProjects} onOpen={setSelectedProject} onShowAll={() => { setFilterPhase('ACTIVE'); setActiveTab('my-projects'); }} />
          <SponsorWarnings projects={activeProjects} pools={pools} />
        </>
      )}

      {/* My Projects: active or past, with filters and search */}
      {activeTab === 'my-projects' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs font-bold">
              {([['ACTIVE', `${t('Active')} (${activeProjects.length})`], ['PAST', `${t('Past')} (${pastProjects.length})`], ['ALL', `${t('All')} (${projects.length})`]] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => { setFilterPhase(id); setFilterStage('ALL'); setFilterContract('ALL'); }}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer ${filterPhase === id ? 'bg-white dark:bg-slate-900 text-purple-600 shadow-sm' : 'text-slate-500'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative flex-1 min-w-[12rem]">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('Search your projects by name, code or location')}
                className="w-full pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none"
              />
            </div>
            <Filter className="w-4 h-4 text-slate-400" />
            <select value={filterStage} onChange={(e) => setFilterStage(e.target.value)} aria-label={t('Stage')} className="px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white">
              <option value="ALL">{t('All stages')}</option>
              {stageOptions.map(stage => <option key={stage} value={stage}>{t(stage)}</option>)}
            </select>
            <select value={filterContract} onChange={(e) => setFilterContract(e.target.value)} aria-label={t('Shariah contract')} className="px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white">
              <option value="ALL">{t('All contracts')}</option>
              {contractOptions.map(contract => <option key={contract} value={contract}>{t(contract)}</option>)}
            </select>
            {filtersOn && <button type="button" onClick={clearFilters} className="text-xs font-bold text-purple-600 hover:underline cursor-pointer">{t('Clear')}</button>}
          </div>
          {filteredProjects.length === 0 && (
            <p className="text-xs text-slate-500">
              {filtersOn ? t('No project matches these filters.') : filterPhase === 'PAST' ? t('No past projects yet. Completed and rejected projects show here.') : t('No active projects. Register a project to start.')}
            </p>
          )}
        </div>
      )}

      {/* Content Area */}
      {activeTab === 'my-projects' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-6">
          {filteredProjects.map((p) => {
            const raisedPct = Math.min(100, Math.round((p.raisedFunding / p.targetFunding) * 100));

            return (
              <div
                key={p.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm hover:shadow-md transition-all space-y-4 relative group"
              >
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                        {p.orgType.split('/')[0]}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">{p.code ?? p.id}</span>
                    </div>
                    <h3 className="font-extrabold text-slate-900 dark:text-white text-sm line-clamp-1 group-hover:text-purple-600 transition-colors">
                      {p.title}
                    </h3>
                    <p className="text-[11px] text-slate-500">{p.orgName} • {p.location}</p>
                  </div>

                  <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap border ${p.serverStatus === 'REJECTED' ? 'bg-rose-500/10 text-rose-600 border-rose-500/30' : isPast(p) ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700' : 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'}`}>
                    {t(stageLabel(p))}
                  </span>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                  {p.description}
                </p>

                {/* Progress bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    <span>{t('Capital raised:')} {formatProjectMoney(p.raisedFunding, p.currency)}</span>
                    <span>{raisedPct}%</span>
                  </div>
                  <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                    <div className="bg-linear-to-r from-purple-600 to-emerald-500 h-full" style={{ width: `${raisedPct}%` }} />
                  </div>
                </div>

                <ProjectProgressVisual stage={p.workflowStage} compact />

                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div className="flex items-center gap-2 text-slate-500">
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">{t(p.shariahContract)}</span>
                    <span>• {t(p.expectedYield)}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setProjectToPromote(p)}
                      disabled={!['Approved', 'Funding Open', 'Pooling', 'Funded'].includes(p.workflowStage)}
                      className="px-2.5 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 font-bold rounded-xl flex items-center gap-1 transition-colors cursor-pointer text-[11px] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                      title={['Approved', 'Funding Open', 'Pooling', 'Funded'].includes(p.workflowStage) ? t('Promote or feature this campaign in the Global D-8 Marketplace') : t('Promotion unlocks after project approval')}
                    >
                      <Megaphone className="w-3.5 h-3.5" />
                      <span>{['Approved', 'Funding Open', 'Pooling', 'Funded'].includes(p.workflowStage) ? t('Promote') : t('Locked')}</span>
                    </button>

                    {p.serverStatus === 'DRAFT' && (
                      <button
                        onClick={() => { setEditingProject(p); setIsRegisterModalOpen(true); }}
                        className="px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 font-bold rounded-xl cursor-pointer text-[11px]"
                      >
                        {t('Edit')}
                      </button>
                    )}
                    <button
                      onClick={() => setSelectedProject(p)}
                      className="px-3 py-1.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold rounded-xl flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      Open Portal <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : activeTab === 'campaigns' ? (
        <SponsorCampaigns
          projects={projects}
          pools={pools}
          onOpenProject={setSelectedProject}
          onLaunchPool={(project) => { setPoolProjectId(project.id); setIsPdpPoolModalOpen(true); }}
        />
      ) : activeTab === 'reports' && !demo ? (
        <SponsorReportsTab projects={projects} />
      ) : activeTab === 'reports' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">{t('Project Sponsor Enterprise Financial & Audit Reports')}</h3>
            <span className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-xl text-xs font-semibold flex items-center gap-1">
              <FileSpreadsheet className="w-4 h-4" /> {t('Reports coming soon')}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700">
              <h4 className="font-bold text-slate-900 dark:text-white mb-1">{t('FELDA Bio-Refinery IRR & Cash Flow Model')}</h4>
              <p className="text-slate-500 mb-2">{t('Detailed 5-year projected yield calculations under SEDA Feed-in tariff rates.')}</p>
              <button type="button" disabled className="text-slate-400 dark:text-slate-500 font-bold cursor-not-allowed" title={t('Report generation is not available yet')}>
                {t('Download Report (PDF) - Coming soon')}
              </button>
            </div>
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700">
              <h4 className="font-bold text-slate-900 dark:text-white mb-1">{t('D-8 Shariah Compliance & Asset Audit Trail')}</h4>
              <p className="text-slate-500 mb-2">{t('Verified certificate from D-8 Shariah Advisory Council.')}</p>
              <button type="button" disabled className="text-slate-400 dark:text-slate-500 font-bold cursor-not-allowed" title={t('Certificate download is not available yet')}>
                {t('Download Certificate (PDF) - Coming soon')}
              </button>
            </div>
          </div>
        </div>
      ) : activeTab === 'pdp-dossier' ? (
        <div className="space-y-4">
          {!pdpApp && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm text-xs text-slate-500 space-y-2">
              <p className="font-semibold text-slate-800 dark:text-slate-200">{t('No PDP application for {org} yet', { org: organisationName || t('your organisation') })}</p>
              <p>{t('Register as a project delivery partner (PDP) to deliver projects and take part in asset partnerships. A KYB reviewer of your country checks the application.')}</p>
              <button type="button" onClick={() => setIsPdpOnboardingModalOpen(true)} className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold cursor-pointer">{t('Register as PDP')}</button>
            </div>
          )}
          <OrganisationKybPanel />
        </div>
      ) : null}

      {/* PDP Modals */}
      <PDPRegistrationModal
        isOpen={isPdpOnboardingModalOpen}
        onClose={() => setIsPdpOnboardingModalOpen(false)}
        initialData={pdpApp}
        onSubmitted={(app) => setPdpApp(app)}
      />

      <PDPPoolCreationModal
        isOpen={isPdpPoolModalOpen}
        onClose={() => { setIsPdpPoolModalOpen(false); setPoolProjectId(undefined); }}
        pdpApplication={pdpApp}
        projectId={poolProjectId}
      />

      <PDPApplicationDetailModal
        application={pdpApp || null}
        isOpen={isPdpDetailModalOpen}
        onClose={() => setIsPdpDetailModalOpen(false)}
      />

      {/* Project Registration Modal */}
      <ProjectRegistrationModal
        isOpen={isRegisterModalOpen}
        onClose={() => { setIsRegisterModalOpen(false); setEditingProject(null); }}
        onSubmitProject={handleCreateProject}
        defaultOrgName={organisationName}
        editing={editingProject}
        currency={projectCurrency}
      />

      {/* Promotion Package Modal */}
      {projectToPromote && (
        <PromoteProjectModal
          projectId={projectToPromote.id}
          projectTitle={projectToPromote.title}
          orgName={projectToPromote.orgName}
          availableCredits={creditBalance.availableCredits}
          onClose={() => setProjectToPromote(null)}
          onSuccess={() => setProjectToPromote(null)}
        />
      )}
    </div>
  );
};
