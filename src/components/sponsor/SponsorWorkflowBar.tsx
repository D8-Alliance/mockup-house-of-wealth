import React from 'react';
import { WorkflowStage } from './SponsorTypes';
import { WORKFLOW_STAGES_LIST } from './SponsorData';
import { CheckCircle2, Clock, CircleAlert } from 'lucide-react';
import { useT } from '../../mobile/i18n';

interface SponsorWorkflowBarProps {
  currentStage: WorkflowStage;
  onSelectStage?: (stage: WorkflowStage) => void;
}

export const SponsorWorkflowBar: React.FC<SponsorWorkflowBarProps> = ({ currentStage, onSelectStage }) => {
  const { t } = useT();
  const currentIndex = WORKFLOW_STAGES_LIST.indexOf(currentStage);

  return (
    <div className="w-full bg-slate-900/90 dark:bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-lg overflow-x-auto">
      <div className="flex items-center justify-between gap-2 min-w-190">
        {WORKFLOW_STAGES_LIST.map((stage, idx) => {
          const isPassed = idx < currentIndex;
          const isCurrent = idx === currentIndex;
          
          let stateStyle = 'bg-slate-800 text-slate-500 border-slate-700';
          if (isPassed) {
            stateStyle = 'bg-emerald-500/10 text-emerald-400 border-emerald-500/40';
          } else if (isCurrent) {
            stateStyle = 'bg-amber-500/20 text-amber-300 border-amber-500/80 ring-2 ring-amber-500/30';
          }

          return (
            <React.Fragment key={stage}>
              <div
                title={stage === 'Due Diligence' ? t('Due diligence: Finance, Risk, Compliance, Shariah and Investment committee review') : t(stage)}
                className={`flex-1 flex flex-col items-center p-2 rounded-lg border text-xs ${stateStyle}`}
              >
                <div className="flex items-center gap-1 font-semibold mb-1">
                  {isPassed && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                  {isCurrent && <Clock className="w-3.5 h-3.5 text-amber-400" />}
                  {!isPassed && !isCurrent && <CircleAlert className="w-3.5 h-3.5 text-slate-500" />}
                  <span className="text-[10px] opacity-75">#{idx + 1}</span>
                </div>
                <span className="text-[11px] font-medium text-center line-clamp-2 leading-tight">
                  {t(stage)}
                </span>
              </div>
              {idx < WORKFLOW_STAGES_LIST.length - 1 && (
                <div className={`h-0.5 w-3 rounded ${idx < currentIndex ? 'bg-emerald-500' : 'bg-slate-800'}`} />
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
