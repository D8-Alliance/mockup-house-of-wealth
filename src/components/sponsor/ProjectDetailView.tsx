import React, { useEffect, useState } from 'react';
import { SponsorProject, WorkflowStage, ProjectMilestone, TeamMember } from './SponsorTypes';
import { SponsorWorkflowBar } from './SponsorWorkflowBar';
import { ProjectMilestoneList, releaseState } from './ProjectMilestoneList';
import { TrancheFundingChart } from './TrancheFundingChart';
import { formatProjectMoney } from './sponsorMoney';
import { ProjectRoadmap } from './ProjectRoadmap';
import { ProjectSafeguardsPanel } from './ProjectSafeguardsPanel';
import { ProjectDueDiligencePanel } from './ProjectDueDiligencePanel';
import { AIProjectAnalyzer } from '../../ai/features/project/AIProjectAnalyzer';
import { useRBAC } from '../../rbac/RBACContext';
import type { ProjectRoadmapAction } from '../../services/apiClient';
import { PDPPromotionCard } from '../revenue/PDPPromotionCard';
import {
  Building2, CheckCircle2, Clock, AlertTriangle, ShieldCheck,
  FileText, Users, MessageSquare, Download, ArrowLeft, Plus, DollarSign, Calendar, Trash2
} from 'lucide-react';
import { isProjectLocked } from '../../services/projectLock';
import { apiClient, BackendFundingRequest, BackendProjectAnnouncement, BackendProjectDocument, CreateProjectAnnouncementInput, ProjectTeamCandidate } from '../../services/apiClient';
import { authService } from '../../auth/services/authService';
import { FundingAnalyticsPanel } from './FundingAnalyticsPanel';
import { OfferMemoPanel } from './OfferMemoPanel';
import { useT } from '../../mobile/i18n';

interface ProjectDetailViewProps {
  project: SponsorProject;
  onBack: () => void;
  /** Opens the edit form; only for a draft. */
  onEdit: () => void;
  /** Submits the draft for review, or takes it back to draft. */
  onChangeStatus: (status: 'DUE_DILIGENCE' | 'DRAFT') => void;
  statusError?: string;
  /** Opens another screen for a roadmap step (PDP & KYB, the AI tools, partnerships, agreements, pools). */
  onRoadmapAction?: (action: ProjectRoadmapAction) => void;
}

export const ProjectDetailView: React.FC<ProjectDetailViewProps> = ({ project, onBack, onEdit, onChangeStatus, statusError, onRoadmapAction }) => {
  const { t } = useT();
  const [activeTab, setActiveTab] = useState<'overview' | 'feasibility' | 'milestones' | 'safeguards' | 'disbursements' | 'dataroom' | 'team' | 'investor-comms' | 'due-diligence' | 'funding-analytics' | 'offer-memo'>('overview');
  const { activeUser, currentRole } = useRBAC();
  // Bumped when capital or cover changes, so the roadmap reloads.
  const [safeguardVersion, setSafeguardVersion] = useState(0);

  const [milestones, setMilestones] = useState<ProjectMilestone[]>(project.milestones);
  // The project's tranche release requests (newest first), for the Disbursements tab; null until loaded.
  const [releaseRequests, setReleaseRequests] = useState<BackendFundingRequest[] | null>(null);
  const [releaseRequestsError, setReleaseRequestsError] = useState('');
  useEffect(() => {
    if (activeTab !== 'disbursements' || releaseRequests) return;
    apiClient.getFundingRequests(project.id)
      .then(setReleaseRequests)
      .catch((cause) => { setReleaseRequests([]); setReleaseRequestsError(cause instanceof Error ? cause.message : t('Release requests could not be loaded.')); });
  }, [activeTab, project.id, releaseRequests]);
  const [projectDocuments, setProjectDocuments] = useState<BackendProjectDocument[]>([]);
  const [documentsLoaded, setDocumentsLoaded] = useState(false);
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [documentBusy, setDocumentBusy] = useState(false);
  const [documentError, setDocumentError] = useState('');
  const [team, setTeam] = useState<TeamMember[]>(project.team);
  const [teamMemberIds, setTeamMemberIds] = useState<Record<string, string>>({});
  const [teamCandidates, setTeamCandidates] = useState<ProjectTeamCandidate[]>([]);
  const [teamFormOpen, setTeamFormOpen] = useState(false);
  const [selectedTeamUser, setSelectedTeamUser] = useState('');
  const [newTeamRole, setNewTeamRole] = useState('');
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamError, setTeamError] = useState('');
  const [announcements, setAnnouncements] = useState<BackendProjectAnnouncement[]>([]);
  const [announcementFormOpen, setAnnouncementFormOpen] = useState(false);
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [announcementType, setAnnouncementType] = useState<CreateProjectAnnouncementInput['announcementType']>('Quarterly Update');
  const [announcementBusy, setAnnouncementBusy] = useState(false);
  const [announcementError, setAnnouncementError] = useState('');

  const raisedPct = Math.min(100, Math.round((project.raisedFunding / project.targetFunding) * 100));
  const activeRole = authService.getAuthState().session?.user.activeRole;
  const announcementTypes: CreateProjectAnnouncementInput['announcementType'][] = activeRole === 'Project Manager'
    ? ['Milestone Notice']
    : activeRole === 'Finance Officer'
      ? ['Financial Statement', 'Dividends Announcement']
      : ['Compliance Officer', 'Shariah Advisor', 'Shariah Reviewer', 'Shariah Committee'].includes(activeRole || '')
        ? ['Compliance Notice']
      : activeRole === 'Project Sponsor'
        ? ['Quarterly Update', 'Milestone Notice', 'Dividends Announcement']
        : [];
  const canPublishAnnouncement = ['Project Sponsor', 'Project Manager', 'Finance Officer', 'Compliance Officer', 'Shariah Advisor', 'Shariah Reviewer', 'Shariah Committee'].includes(activeRole || '');

  useEffect(() => {
    let cancelled = false;
    setDocumentsLoaded(false);
    setDocumentError('');
    void apiClient.getProjectDocuments(project.id)
      .then((documents) => {
        if (!cancelled) {
          setProjectDocuments(documents);
          setDocumentsLoaded(true);
        }
      })
      .catch((error) => {
        if (!cancelled) setDocumentError(error instanceof Error ? error.message : t('Unable to load project documents.'));
      });
    void apiClient.getProjectTeam(project.id)
      .then((members) => {
        if (!cancelled) {
          setTeam(members.map((member) => ({ id: member.id, name: member.name, role: member.role, qualification: member.qualification, avatarUrl: member.avatarUrl })));
          setTeamMemberIds(Object.fromEntries(members.map((member) => [member.userId, member.id])));
        }
      })
      .catch((error) => { if (!cancelled) setTeamError(error instanceof Error ? error.message : t('Unable to load project team.')); });
    void apiClient.getProjectAnnouncements(project.id)
      .then((items) => { if (!cancelled) setAnnouncements(items); })
      .catch((error) => { if (!cancelled) setAnnouncementError(error instanceof Error ? error.message : t('Unable to load investor announcements.')); });
    return () => { cancelled = true; };
  }, [project.id]);

  const openTeamForm = () => {
    setTeamError('');
    setTeamFormOpen(true);
    void apiClient.getProjectTeamCandidates(project.id)
      .then((candidates) => setTeamCandidates(candidates.filter((candidate) => !teamMemberIds[candidate.id])))
      .catch((error) => setTeamError(error instanceof Error ? error.message : t('Unable to load available users.')));
  };

  const handleAddTeamMember = async () => {
    if (!selectedTeamUser || !newTeamRole.trim()) {
      setTeamError(t('Choose a user and enter a project role.'));
      return;
    }
    setTeamBusy(true);
    setTeamError('');
    try {
      const member = await apiClient.addProjectTeamMember(project.id, { userId: selectedTeamUser, projectRole: newTeamRole.trim() });
      setTeam((current) => [...current, { id: member.id, name: member.name, role: member.role, qualification: member.qualification, avatarUrl: member.avatarUrl }]);
      setTeamMemberIds((current) => ({ ...current, [member.userId]: member.id }));
      setTeamCandidates((current) => current.filter((candidate) => candidate.id !== member.userId));
      setSelectedTeamUser('');
      setNewTeamRole('');
      setTeamFormOpen(false);
    } catch (error) {
      setTeamError(error instanceof Error ? error.message : t('Unable to add team member.'));
    } finally {
      setTeamBusy(false);
    }
  };

  const handleRemoveTeamMember = async (memberId: string) => {
    setTeamBusy(true);
    setTeamError('');
    try {
      await apiClient.removeProjectTeamMember(project.id, memberId);
      setTeam((current) => current.filter((member) => member.id !== memberId));
      setTeamMemberIds((current) => Object.fromEntries(Object.entries(current).filter(([, value]) => value !== memberId)));
    } catch (error) {
      setTeamError(error instanceof Error ? error.message : t('Unable to remove team member.'));
    } finally {
      setTeamBusy(false);
    }
  };

  const handlePublishAnnouncement = async () => {
    if (!announcementTitle.trim() || !announcementBody.trim()) {
      setAnnouncementError(t('Enter an announcement title and message before publishing.'));
      return;
    }
    setAnnouncementBusy(true);
    setAnnouncementError('');
    try {
      const selectedType = announcementTypes.includes(announcementType) ? announcementType : announcementTypes[0];
      if (!selectedType) {
        setAnnouncementError(t('Your role has no permitted announcement types.'));
        return;
      }
      const announcement = await apiClient.createProjectAnnouncement(project.id, {
        title: announcementTitle.trim(),
        body: announcementBody.trim(),
        announcementType: selectedType,
      });
      setAnnouncements((current) => [announcement, ...current]);
      setAnnouncementTitle('');
      setAnnouncementBody('');
      setAnnouncementFormOpen(false);
    } catch (error) {
      setAnnouncementError(error instanceof Error ? error.message : t('Unable to publish announcement.'));
    } finally {
      setAnnouncementBusy(false);
    }
  };

  // Mirrors DELETE /projects/:id/documents/:documentId: the uploading roles, while the project is not locked.
  const canRemoveDocuments = ['Super Admin', 'Country Admin', 'Organization Admin', 'Project Sponsor', 'Project Manager'].includes(currentRole) && !isProjectLocked(project.serverStatus);
  const [removingDocument, setRemovingDocument] = useState('');
  const handleProjectDocumentDelete = async (documentId: string, fileName: string) => {
    if (!window.confirm(t('Remove {file} from the Data Room? The removal is recorded in the audit trail.', { file: fileName }))) return;
    setRemovingDocument(documentId);
    setDocumentError('');
    try {
      await apiClient.deleteProjectDocument(project.id, documentId);
      setProjectDocuments((current) => current.filter((item) => item.id !== documentId));
    } catch (error) {
      setDocumentError(error instanceof Error ? error.message : t('Unable to remove the document.'));
    } finally {
      setRemovingDocument('');
    }
  };

  const handleProjectDocumentUpload = async () => {
    if (!documentFile) {
      setDocumentError(t('Choose a PDF file before clicking Upload.'));
      return;
    }
    setDocumentBusy(true);
    setDocumentError('');
    try {
      const document = await apiClient.uploadProjectDocument(project.id, documentFile);
      setProjectDocuments((current) => [document, ...current]);
      setDocumentsLoaded(true);
      setDocumentFile(null);
    } catch (error) {
      setDocumentError(error instanceof Error ? error.message : t('Unable to upload project document.'));
    } finally {
      setDocumentBusy(false);
    }
  };

  const currency = project.currency ?? 'MYR';
  const allocated = milestones.reduce((sum, m) => sum + m.disbursementAmount, 0);
  const SHARIAH_STATUS: Record<string, string> = { DRAFT: t('Not submitted yet'), DUE_DILIGENCE: t('With the Shariah board') };

  return (
    <div className="space-y-6">
      {/* Top Navigation / Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-slate-600 dark:text-slate-300 transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                {project.orgType}
              </span>
              <span className="text-xs text-slate-400 font-mono">{project.code ?? project.id}</span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">{project.title}</h2>
            <p className="text-xs text-slate-500">{project.orgName} • {project.location}, {project.country}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="text-right hidden sm:block">
            <div className="text-xs text-slate-500">{t('Current Stage')}</div>
            <div className="font-bold text-amber-600 dark:text-amber-400 text-sm">{t(project.workflowStage)}</div>
          </div>
        </div>
      </div>

      {/* 12-Stage Workflow Progress Bar */}
      <div>
        <div className="flex justify-between items-center mb-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">{t('Project Governance & Approval Lifecycle')}</h3>
          <div className="flex flex-wrap items-center gap-2">
            {project.serverStatus === 'DRAFT' && (
              <>
                <button type="button" onClick={onEdit} className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">{t('Edit project')}</button>
                <button type="button" onClick={() => { if (window.confirm(t('Submit this project for review? It can no longer be edited unless you return it to draft.'))) onChangeStatus('DUE_DILIGENCE'); }} className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-xs font-black text-slate-950 cursor-pointer">{t('Submit for review')}</button>
              </>
            )}
            {project.serverStatus === 'DUE_DILIGENCE' && (
              <button type="button" onClick={() => { if (window.confirm(t('Return this project to draft to correct it? Reviewers see it again only when you resubmit.'))) onChangeStatus('DRAFT'); }} className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">{t('Return to draft')}</button>
            )}
          </div>
        </div>
        {statusError && <p className="mb-2 text-xs font-bold text-rose-600">{statusError}</p>}
        {/* The stage follows the server; reviewers move the project beyond due diligence. */}
        <SponsorWorkflowBar currentStage={project.workflowStage} />
      </div>

      <ProjectRoadmap
        projectId={project.id}
        version={`${project.serverStatus}|${project.title}|${milestones.length}|${safeguardVersion}`}
        onAction={(action) => {
          if (action === 'milestones') setActiveTab('milestones');
          else if (action === 'safeguards') setActiveTab('safeguards');
          else if (action === 'project-analyzer') setActiveTab('feasibility');
          else if (action === 'submit') { if (window.confirm(t('Submit this project for review? It can no longer be edited unless you return it to draft.'))) onChangeStatus('DUE_DILIGENCE'); }
          else onRoadmapAction?.(action);
        }}
      />

      {/* Detail View Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 overflow-x-auto pb-1 text-xs font-semibold">
        {[
          { id: 'overview', label: t('Overview & Analytics'), icon: <Building2 className="w-4 h-4" /> },
          { id: 'feasibility', label: 'Feasibility', icon: <FileText className="w-4 h-4" /> },
          { id: 'milestones', label: `${t('Milestones')} (${milestones.length})`, icon: <Clock className="w-4 h-4" /> },
          { id: 'safeguards', label: t('Capital & takaful'), icon: <ShieldCheck className="w-4 h-4" /> },
          { id: 'funding-analytics', label: t('Funding analytics'), icon: <DollarSign className="w-4 h-4" /> },
          { id: 'offer-memo', label: t('Offer memo'), icon: <FileText className="w-4 h-4" /> },
          { id: 'disbursements', label: project.disbursements.length ? `${t('Disbursements')} (${project.disbursements.length})` : t('Disbursements'), icon: <DollarSign className="w-4 h-4" /> },
           { id: 'dataroom', label: `${t('Data Room')} (${documentsLoaded ? projectDocuments.length : project.documents.length})`, icon: <FileText className="w-4 h-4" /> },
          { id: 'team', label: `${t('Project Team')} (${project.team.length})`, icon: <Users className="w-4 h-4" /> },
          { id: 'investor-comms', label: `${t('Investor Comms')} (${project.comms.length})`, icon: <MessageSquare className="w-4 h-4" /> },
          { id: 'due-diligence', label: t('Shariah Due Diligence'), icon: <ShieldCheck className="w-4 h-4" /> }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Overview & Analytics */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <PDPPromotionCard
            projectId={project.id}
            projectCode={project.code}
            projectTitle={project.title}
            currentStatus={project.workflowStage}
            orgName={project.orgName}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t('Project Description & Scope')}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{project.description}</p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold">{t('Category')}</span>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">{t(project.category)}</div>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold">{t('Shariah Structure')}</span>
                  <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{project.shariahContract}</div>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold">{t('Target Yield')}</span>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">{project.expectedYield}</div>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold">{t('Tenure')}</span>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">{t('{count} months', { count: project.tenureMonths })}</div>
                </div>
              </div>
            </div>

            {/* Funding Progress Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
              <div className="flex justify-between items-center">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t('Capital Pooling Progress')}</h3>
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{t('{pct}% funded', { pct: raisedPct })}</span>
              </div>
              <div className="w-full bg-slate-100 dark:bg-slate-800 h-3 rounded-full overflow-hidden">
                <div className="bg-linear-to-r from-amber-500 to-emerald-500 h-full transition-all duration-500" style={{ width: `${raisedPct}%` }} />
              </div>
              <div className="flex justify-between text-xs font-semibold text-slate-600 dark:text-slate-400">
                <span>{t('Raised:')} {formatProjectMoney(project.raisedFunding, currency)}</span>
                <span>{t('Target:')} {formatProjectMoney(project.targetFunding, currency)}</span>
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className="bg-slate-900 text-white rounded-2xl p-5 shadow-md border border-slate-800 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <h3 className="text-sm font-bold">{t('Governance status')}</h3>
              </div>
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between gap-3"><dt className="text-slate-400">{t('Shariah review')}</dt><dd className="font-bold text-right">{SHARIAH_STATUS[project.serverStatus ?? ''] ?? (project.serverStatus === 'REJECTED' ? t('Rejected') : t('Approved'))}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">{t('Documents in the data room')}</dt><dd className="font-bold">{documentsLoaded ? projectDocuments.length : project.documents.length}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">{t('Funding allocated to tranches')}</dt><dd className="font-bold">{t('{done} of {all}', { done: formatProjectMoney(allocated, currency), all: formatProjectMoney(project.targetFunding, currency) })}</dd></div>
              </dl>
              <p className="text-[11px] text-slate-400">{t("Figures from the platform's records; the Shariah board's decision appears here once made.")}</p>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Tab 2: Milestones */}
      {activeTab === 'feasibility' && <AIProjectAnalyzer user={activeUser} projectId={project.id} />}

      {activeTab === 'safeguards' && <ProjectSafeguardsPanel projectId={project.id} onChanged={() => setSafeguardVersion((value) => value + 1)} />}

      {activeTab === 'milestones' && (
        <ProjectMilestoneList projectId={project.id} initialMilestones={milestones} currency={currency} fundingRequired={project.targetFunding} editable={project.serverStatus === 'DRAFT' || project.serverStatus === 'DUE_DILIGENCE'} onChange={setMilestones} projectStatus={project.serverStatus} canRequestRelease={['Project Sponsor', 'Project Manager'].includes(currentRole)} />
      )}

      {/* Tab 3: Disbursements */}
      {activeTab === 'disbursements' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t('Escrow Disbursement History & Tranche Tracking')}</h3>
          {releaseRequestsError && <p role="alert" className="text-xs font-bold text-rose-600">{releaseRequestsError}</p>}
          {releaseRequests === null && <p className="text-xs text-slate-500">{t('Loading…')}</p>}
          {/* The chart compares tranches, so it needs two or more. */}
          {releaseRequests && !releaseRequestsError && milestones.length >= 2 && (
            <div className="w-full lg:w-1/2 rounded-2xl border border-slate-200 p-3 text-xs">
              <TrancheFundingChart milestones={milestones} requests={releaseRequests} currency={currency} />
            </div>
          )}
          {releaseRequests && releaseRequests.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-black text-slate-700 dark:text-slate-200">{t('Release requests')}</h4>
              {releaseRequests.map((request) => {
                const state = releaseState(request, t);
                return (
                  <div key={request.fundingRequestId} className="flex items-center justify-between gap-3 p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">{request.milestone?.title ?? request.purpose}</span>
                      <p className="text-[11px] text-slate-500">{t('Asked on {date}', { date: request.requestedAt.slice(0, 10) })}</p>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-slate-900 dark:text-white">{formatProjectMoney(Number(request.requestedAmount), request.currency || currency)}</div>
                      {state && <span className={`text-[11px] font-semibold ${state.className}`}>{state.text}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div className="space-y-2">
            {project.disbursements.length === 0 ? (releaseRequests && releaseRequests.length > 0 ? null : (
              <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 p-8 text-center dark:border-slate-700 dark:bg-slate-800/40">
                <DollarSign className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">{t('No disbursements yet')}</p>
                <p className="mt-1 text-xs text-slate-500">{t('Released escrow claims will appear here after a milestone is approved.')}</p>
              </div>
            )) : (
              project.disbursements.map((d) => (
                <div key={d.trancheId} className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white">{d.trancheId} ({d.milestoneId})</span>
                    <p className="text-[11px] text-slate-500">{t('Escrow Ref:')} {d.escrowRef} • {t('Requested:')} {d.requestedDate}</p>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-slate-900 dark:text-white">{formatProjectMoney(d.amount, currency)}</div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-600">{t(d.status)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Data Room */}
      {activeTab === 'dataroom' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t('Enterprise Data Room & Compliance Documents')}</h3>
              <p className="text-[11px] text-slate-500">{t('Documents uploaded here are stored against this project and extracted for future AI/RAG analysis.')}</p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <label htmlFor={`project-pdf-${project.id}`} className="flex cursor-pointer items-center gap-2 rounded-xl border-2 border-dashed border-amber-400 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100">
                <FileText className="h-4 w-4" />
                <span>{documentFile ? t('Change PDF') : t('Choose PDF')}</span>
              </label>
              <input id={`project-pdf-${project.id}`} type="file" accept="application/pdf,.pdf" onChange={(event) => { setDocumentFile(event.target.files?.[0] || null); setDocumentError(''); }} className="sr-only" />
              <button type="button" onClick={() => void handleProjectDocumentUpload()} disabled={documentBusy || !documentFile} className="flex items-center gap-1 rounded-xl bg-amber-500 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-amber-600 disabled:cursor-not-allowed disabled:bg-slate-300"><Plus className="h-3.5 w-3.5" /> {documentBusy ? t('Uploading...') : t('Upload PDF')}</button>
            </div>
          </div>
          <div className={`rounded-xl border p-3 text-xs ${documentFile ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-50 text-slate-500'}`}>
            {documentFile ? <><strong>{t('Ready to upload:')}</strong> {documentFile.name} <span className="ml-2">({(documentFile.size / 1024 / 1024).toFixed(2)} MB)</span></> : <span>{t('Choose a PDF file above. Maximum file size: 10 MB.')}</span>}
          </div>
          {documentError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">{documentError}</p>}
          <div className="space-y-2">
            {documentsLoaded && projectDocuments.length === 0 && <p className="text-xs text-slate-500 italic py-4">{t('No documents uploaded for this project.')}</p>}
            {documentsLoaded && projectDocuments.map((doc) => (
              <div key={doc.id} className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                <div className="flex items-center gap-3">
                  <FileText className="w-5 h-5 text-amber-500" />
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white">{doc.fileName}</span>
                    <p className="text-[11px] text-slate-500">{(doc.fileSize / 1024 / 1024).toFixed(2)} MB • {doc.extractionStatus} • Uploaded {new Date(doc.createdAt).toLocaleDateString()}</p>
                    {doc.extractionError && <p className="text-[11px] text-rose-600">{doc.extractionError}</p>}
                    {!!doc.evidenceRequirements?.length && <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">{t('Evidence:')} {doc.evidenceRequirements.map((item) => t(item.evidenceType.toLowerCase().replace(/_/g, ' '))).join(', ')}</p>}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                {canRemoveDocuments && !doc.evidenceRequirements?.length && (
                  <button
                    type="button"
                    disabled={removingDocument === doc.id}
                    onClick={() => void handleProjectDocumentDelete(doc.id, doc.fileName)}
                    title={t('Remove {file}', { file: doc.fileName })}
                    aria-label={t('Remove {file}', { file: doc.fileName })}
                    className="p-2 text-rose-600 hover:bg-rose-500/10 rounded-lg disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void apiClient.downloadProjectDocument(project.id, doc.id).catch((error) => setDocumentError(error instanceof Error ? error.message : t('Unable to download document.')))}
                  title={t('Download {file}', { file: doc.fileName })}
                  className="p-2 text-amber-600 hover:bg-amber-500/10 rounded-lg flex items-center gap-1 font-semibold"
                >
                  <Download className="w-4 h-4" /> {t('Download')}
                </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 5: Team */}
      {activeTab === 'team' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t('Key Executive & Engineering Team')}</h3>
              <p className="text-[11px] text-slate-500">{t('Assign active users from this organisation to the project.')}</p>
            </div>
            <button type="button" onClick={() => teamFormOpen ? setTeamFormOpen(false) : openTeamForm()} className="flex items-center justify-center gap-1 rounded-xl bg-amber-500 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-amber-600">
              <Plus className="h-4 w-4" /> {teamFormOpen ? t('Cancel') : t('Add Team Member')}
            </button>
          </div>
          {teamFormOpen && <div className="rounded-2xl border-2 border-dashed border-amber-200 bg-amber-50/60 p-4 dark:border-amber-500/30 dark:bg-amber-500/5">
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{t('Organisation user')}
                <select value={selectedTeamUser} onChange={(event) => setSelectedTeamUser(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                  <option value="">{t('Choose a user')}</option>
                  {teamCandidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name} ({candidate.email})</option>)}
                </select>
              </label>
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{t('Project role')}
                <input value={newTeamRole} onChange={(event) => setNewTeamRole(event.target.value)} placeholder={t('e.g. Engineering Lead')} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
              </label>
              <button type="button" disabled={teamBusy || !selectedTeamUser || !newTeamRole.trim()} onClick={() => void handleAddTeamMember()} className="rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-black text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-300 dark:bg-white dark:text-slate-900 dark:disabled:bg-slate-700">{teamBusy ? t('Saving...') : t('Assign Member')}</button>
            </div>
            {teamCandidates.length === 0 && <p className="mt-3 text-xs font-semibold text-slate-500">{t('No other active users are available in this project tenant.')}</p>}
          </div>}
          {teamError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">{teamError}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {team.map((m) => (
              <div key={m.id} className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700">
                {m.avatarUrl ? <img src={m.avatarUrl} alt={m.name} className="w-10 h-10 rounded-full object-cover" /> : <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 text-sm font-black text-amber-700">{m.name.slice(0, 1).toUpperCase()}</div>}
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">{m.name}</h4>
                  <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">{m.role}</p>
                  <p className="text-[10px] text-slate-500">{m.qualification}</p>
                </div>
                <button type="button" disabled={teamBusy} onClick={() => void handleRemoveTeamMember(m.id)} className="ml-auto rounded-lg px-2 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50">{t('Remove')}</button>
              </div>
            ))}
            {team.length === 0 && <div className="col-span-full rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 p-8 text-center dark:border-slate-700 dark:bg-slate-800/40"><Users className="mx-auto mb-2 h-8 w-8 text-slate-300" /><p className="text-sm font-bold text-slate-700 dark:text-slate-200">{t('No team members assigned')}</p><p className="mt-1 text-xs text-slate-500">{t('Click “Add Team Member” to assign an active organisation user.')}</p></div>}
          </div>
        </div>
      )}

      {/* Tab 6: Investor Comms */}
      {activeTab === 'investor-comms' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t('Investor Communications & Announcements')}</h3>
              <p className="text-[11px] text-slate-500">{t('Published project updates will be shown here for investors and stakeholders.')}</p>
            </div>
            {canPublishAnnouncement && <button type="button" onClick={() => { setAnnouncementError(''); setAnnouncementFormOpen((open) => !open); }} className="flex items-center justify-center gap-1 rounded-xl bg-purple-600 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-purple-700">
              <Plus className="h-4 w-4" /> {announcementFormOpen ? t('Cancel') : t('Create Announcement')}
            </button>}
          </div>
          {announcementFormOpen && <div className="rounded-2xl border-2 border-dashed border-purple-200 bg-purple-50/60 p-4 dark:border-purple-500/30 dark:bg-purple-500/5">
            <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{t('Announcement title')}
                <input value={announcementTitle} onChange={(event) => setAnnouncementTitle(event.target.value)} placeholder={t('e.g. Q4 project progress update')} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
              </label>
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{t('Announcement type')}
                <select value={announcementTypes.includes(announcementType) ? announcementType : announcementTypes[0]} onChange={(event) => setAnnouncementType(event.target.value as CreateProjectAnnouncementInput['announcementType'])} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                  {announcementTypes.map((type) => <option key={type} value={type}>{t(type)}</option>)}
                </select>
              </label>
            </div>
            <label className="mt-3 block text-[11px] font-bold text-slate-600 dark:text-slate-300">{t('Message')}
              <textarea value={announcementBody} onChange={(event) => setAnnouncementBody(event.target.value)} placeholder={t('Write the update for investors...')} rows={4} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
            </label>
            <div className="mt-3 flex justify-end">
              <button type="button" disabled={announcementBusy} onClick={() => void handlePublishAnnouncement()} className="rounded-xl bg-purple-600 px-4 py-2.5 text-xs font-black text-white hover:bg-purple-700 disabled:cursor-not-allowed disabled:bg-slate-300">{announcementBusy ? t('Publishing...') : t('Publish Announcement')}</button>
            </div>
          </div>}
          {announcementError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">{announcementError}</p>}
          <div className="space-y-2">
            {announcements.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 p-8 text-center dark:border-slate-700 dark:bg-slate-800/40">
                <MessageSquare className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">{t('No investor announcements')}</p>
                <p className="mt-1 text-xs text-slate-500">{t('Project Sponsor, Project Manager, Finance, and Compliance teams can publish updates here.')}</p>
              </div>
            ) : (
              announcements.map((c) => (
                <div key={c.id} className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                  <div className="flex justify-between font-bold text-slate-900 dark:text-white">
                    <span>{c.title}</span>
                    <span className="text-slate-400 font-normal">{new Date(c.date).toLocaleDateString()}</span>
                  </div>
                  <p className="text-[11px] text-slate-500">{t(c.type)} • {t('Published by {name}', { name: c.author })} • {t('{count} investor reads', { count: c.readCount })}</p>
                  <p className="pt-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300">{c.body}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab 7: Due Diligence */}
      {activeTab === 'due-diligence' && <ProjectDueDiligencePanel projectId={project.id} />}
      {activeTab === 'funding-analytics' && <FundingAnalyticsPanel projectId={project.id} currency={project.currency} />}
      {activeTab === 'offer-memo' && <OfferMemoPanel projectId={project.id} />}
    </div>
  );
};
