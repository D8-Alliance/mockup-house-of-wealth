import React, { useEffect, useState } from 'react';
import { pickAiProject } from '../../aiEngineNavigation';
import { ProjectPartnershipsNote } from './ProjectPartnershipsNote';
import { AIService, loadContractAdviceHistory } from '../../services/AIService';
import { ContractAdvisorProject } from '../../types/aiCoreTypes';
import { apiClient } from '../../../services/apiClient';
import { isProjectLocked } from '../../../services/projectLock';
import { AIRecommendationCard } from '../../components/AIRecommendationCard';
import { AIReviewPanel } from '../../components/AIReviewPanel';
import { AISourcePanel } from '../../components/AISourcePanel';
import { AIApprovalPanel } from '../../components/AIApprovalPanel';
import { Scale, Sparkles, FileText, CheckCircle2 } from 'lucide-react';
import { useT } from '../../../mobile/i18n';

interface AIContractAdvisorProps {
  user: { id: string; role: string; organization?: string; countryCode?: string };
  project?: ContractAdvisorProject;
}

export const AIContractAdvisor: React.FC<AIContractAdvisorProps> = ({ user, project: projectOverride }) => {
  const { t } = useT();
  const [loading, setLoading] = useState(false);
  const [projects, setProjects] = useState<ContractAdvisorProject[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState(projectOverride?.projectId || '');
  const [analysis, setAnalysis] = useState<Awaited<ReturnType<typeof AIService.analyzeContract>> | null>(null);
  const [error, setError] = useState('');
  const canReview = ['Super Admin', 'AI Administrator', 'AI Model Reviewer', 'Shariah Reviewer', 'Shariah Committee', 'Compliance Officer', 'Risk Officer'].includes(user.role);

  useEffect(() => {
    if (projectOverride) {
      setProjects([projectOverride]);
      setSelectedProjectId(projectOverride.projectId);
      return;
    }

    let cancelled = false;
    apiClient.getProjects()
      .then((backendProjects) => {
        if (cancelled) return;
        const mappedProjects = backendProjects.map((item) => ({
          projectId: item.projectId,
          title: item.projectName,
          proposedShariahContract: item.proposedShariahContract,
          fundingTarget: Number(item.fundingRequired),
          sector: item.sector,
          status: item.status,
          organisationId: item.organisationId,
          countryNodeId: item.countryNodeId,
          currency: item.countryNode?.currency || 'MYR',
        }));
        setProjects(mappedProjects);
        setProjectsLoaded(true);
        setSelectedProjectId(pickAiProject(mappedProjects));
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : t('Unable to load projects.'));
      });

    return () => { cancelled = true; };
  }, [projectOverride]);

  const project = projects.find((item) => item.projectId === selectedProjectId);

  // Every analysis is saved with the project: show the latest on opening, and earlier ones on request.
  const [history, setHistory] = useState<Awaited<ReturnType<typeof loadContractAdviceHistory>>>([]);
  const [shownVersion, setShownVersion] = useState<number | null>(null);
  const loadHistory = async (projectId: string) => {
    const saved = await loadContractAdviceHistory(projectId).catch(() => []);
    setHistory(saved);
    setShownVersion(saved[0]?.version ?? null);
    setAnalysis(saved[0]?.response ?? null);
  };
  useEffect(() => {
    setHistory([]);
    setShownVersion(null);
    setAnalysis(null);
    if (selectedProjectId) void loadHistory(selectedProjectId);
  }, [selectedProjectId]);
  const showVersion = (version: number) => {
    const entry = history.find((item) => item.version === version);
    if (!entry) return;
    setShownVersion(version);
    setAnalysis(entry.response);
  };

  const handleAnalyze = async () => {
    if (!project) return;
    setLoading(true);
    setError('');
    try {
      setAnalysis(await AIService.analyzeContract(project, user));
      await loadHistory(project.projectId);
    } catch (analysisError) {
      setError(analysisError instanceof Error ? analysisError.message : t('Unable to analyze the contract.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 text-xs animate-fadeIn">
      <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="px-2.5 py-1 rounded-full bg-purple-500/10 text-purple-600 dark:text-purple-400 font-extrabold text-[10px] uppercase tracking-wider flex items-center gap-1.5 w-fit">
              <Scale className="w-3.5 h-3.5" />
              {t('AI Contract Advisor • Shariah Structuring')}
            </span>
            <h2 className="text-base font-black text-slate-900 dark:text-white mt-1">
              {t('Islamic Contract Structure Advisory & Analysis')}
            </h2>
            <p className="text-slate-500 text-[11px] mt-0.5">
              {t('Evaluates cashflow profiles and asset backings to suggest optimal Shariah contracts (Mudarabah, Musharakah, Wakalah, Ijarah, Murabaha).')}
            </p>
          </div>

          <button
            onClick={handleAnalyze}
            disabled={loading || !project || isProjectLocked(project.status)}
            title={project && isProjectLocked(project.status) ? t('Contract structure is locked once the project is approved. A Country Admin can reopen it before funds are committed.') : undefined}
            className="px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-lg shadow-emerald-600/20 flex items-center gap-2 cursor-pointer shrink-0 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4 text-emerald-200" />
            {project && isProjectLocked(project.status) ? t('Locked after approval') : loading ? t('Evaluating Structure...') : history.length ? t('Analyze again (version {value})', { value: history[0].version + 1 }) : t('Analyze Contract Structure')}
          </button>
        </div>

        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
           <label className="flex items-center gap-2">
             <span>{t('Project:')}</span>
             <select
               value={selectedProjectId}
               onChange={(event) => setSelectedProjectId(event.target.value)}
               disabled={loading || projects.length === 0}
               className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold text-slate-900"
             >
               {projects.length === 0 && <option value="">{projectsLoaded ? t('No projects you can access') : t('Loading projects...')}</option>}
               {projects.map((item) => <option key={item.projectId} value={item.projectId}>{t(item.title)}</option>)}
             </select>
           </label>
           {project ? <>
              <span>{t('Funding Required:')} <strong className="text-slate-900 dark:text-white">{new Intl.NumberFormat(undefined, { style: 'currency', currency: project.currency || 'MYR', maximumFractionDigits: 0 }).format(project.fundingTarget)}</strong></span>
              <span>{t('Project financing structure:')} <strong className="text-emerald-600 font-bold">{project.proposedShariahContract}</strong></span>
           </> : <span>{t('No projects available for the current tenant.')}</span>}
         </div>
         {project && <ProjectPartnershipsNote projectId={project.projectId} financingStructure={project.proposedShariahContract} />}
         {history.length > 0 && (
           <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
             <span>{t('Saved advice for this project:')}</span>
             <select value={shownVersion ?? ''} onChange={(event) => showVersion(Number(event.target.value))} className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold text-slate-900">
               {history.map((item) => <option key={item.version} value={item.version}>{t('Version {version}', { version: item.version })} · {new Date(item.createdAt).toLocaleString()}{item.version === history[0].version ? ` ${t('(latest)')}` : ''}</option>)}
             </select>
             <span>Each analysis is kept; analysing again adds a new version.</span>
           </div>
         )}
      </div>

      {error && <p role="alert" className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs font-semibold">{error}</p>}

      {analysis && project && (
        <div className="space-y-6">
           <AIRecommendationCard
             title={t('Recommended Structure: {value} vs {proposedShariahContract}', { value: analysis.recommendation.primaryStructure || 'Review Required', proposedShariahContract: project.proposedShariahContract })}
             subtitle={t('AI advisory output requiring authorised human review')}
              recommendationText={t('{value} is being considered against {proposedShariahContract}. {value2}', { value: analysis.recommendation.primaryStructure || 'Review Required', proposedShariahContract: project.proposedShariahContract, value2: analysis.recommendation.rationale || t('No structured rationale was returned.') })}
            confidence={analysis.confidence}
            positiveFactors={analysis.reasoningSummary.positiveFactors}
            concerns={analysis.reasoningSummary.concerns}
            disclaimer={analysis.recommendation.disclaimer}
          />

           {canReview && <>
             <AIApprovalPanel roleName={user.role} />
             <AIReviewPanel
               aiRequestId={analysis.requestId}
               userId={user.id}
               roleName={user.role}
               onDecisionSubmitted={async (decision, note) => {
                 if (!analysis.runId) throw new Error('AI run identifier is missing.');
                 await apiClient.reviewAiDecision(analysis.runId, {
                   decision,
                   justification: note || 'Human review decision recorded.',
                 });
               }}
             />
           </>}

          <AISourcePanel sources={analysis.dataSources} />
        </div>
      )}
    </div>
  );
};
