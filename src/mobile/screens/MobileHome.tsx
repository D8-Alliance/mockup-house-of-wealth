import React, { useEffect, useState } from 'react';
import { ChevronRight, ShieldCheck, ShieldAlert, Monitor } from 'lucide-react';
import { AiMark } from '../../ai/components/AiMark';
import { assistantQuestions, useAssistantAvailable } from '../../ai/assistantLauncher';
import { factListStarter } from '../../ai/components/FactListCards';
import { useRBAC } from '../../rbac/RBACContext';
import { canInvest } from '../../rbac/menuVisibility';
import { apiClient, KycApplication } from '../../services/apiClient';
import { KYC_STATUS_LABELS } from '../../kyc/kycLabels';
import type { MobileTab } from '../MobileShell';
import { MobileInvestorDashboard } from './MobileInvestorDashboard';
import { MobileAssetOwnerDashboard } from './MobileAssetOwnerDashboard';
import { MobileSponsorDashboard } from './MobileSponsorDashboard';
import { AGREEMENT_REVIEW_ROLES, ASSET_OWNER_ROLES, KYC_REVIEW_ROLES, LEASING_ROLES, POOL_VIEW_ROLES, SETTLEMENT_ROLES, SPONSOR_ROLES, USER_ADMIN_ROLES } from '../mobileRoles';
import { useT } from '../i18n';
import { InstallAppCard } from '../InstallAppCard';

/** Home: who is signed in, whether they may invest yet (KYC), and the way to the pools. */
export const MobileHome: React.FC<{ onOpen: (tab: MobileTab) => void; onOpenKyc: () => void; onOpenProjects: () => void; onOpenKycReviews: () => void; onOpenNotifications: () => void; onAsk: (question?: string) => void }> = ({ onOpen, onOpenKyc, onOpenProjects, onOpenKycReviews, onOpenNotifications, onAsk }) => {
  const { t } = useT();
  const { activeUser, currentRole } = useRBAC();
  const askAvailable = useAssistantAvailable();
  const ownQuestion = factListStarter(currentRole);
  const investor = canInvest(currentRole);
  const userAdmin = USER_ADMIN_ROLES.includes(currentRole);
  const assetOwner = ASSET_OWNER_ROLES.includes(currentRole);
  const sponsor = SPONSOR_ROLES.includes(currentRole);
  // Roles with nothing of their own in the mini-app yet are pointed to the website.
  const webOnly = !investor && ![...USER_ADMIN_ROLES, ...ASSET_OWNER_ROLES, ...SPONSOR_ROLES, ...LEASING_ROLES, ...SETTLEMENT_ROLES, ...KYC_REVIEW_ROLES, ...AGREEMENT_REVIEW_ROLES].includes(currentRole);
  const reviewer = [...KYC_REVIEW_ROLES, ...AGREEMENT_REVIEW_ROLES].includes(currentRole);
  const [kyc, setKyc] = useState<KycApplication | null | undefined>(undefined);
  const [kycError, setKycError] = useState('');

  useEffect(() => {
    if (!investor) return;
    apiClient.getMyKyc().then(setKyc).catch((cause) => { setKyc(null); setKycError(cause instanceof Error ? cause.message : t('KYC status could not be loaded.')); });
  }, [investor]); // eslint-disable-line react-hooks/exhaustive-deps

  const verified = kyc?.status === 'APPROVED';

  return (
    <div className="space-y-4">
      <section className="rounded-3xl bg-linear-to-br from-emerald-800 to-emerald-950 text-white p-5 shadow">
        <p className="text-xs text-emerald-100/80">Assalamualaikum,</p>
        <h1 className="text-xl font-black">{activeUser.name}</h1>
        <p className="text-xs text-amber-200 font-semibold mt-1">{t(currentRole)}</p>
      </section>

      <InstallAppCard />

      {askAvailable && (
        <section className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 p-4 space-y-2.5">
          <button type="button" onClick={() => onAsk()} className="w-full flex items-center justify-between text-left">
            <span>
              <span className="flex items-center gap-1.5 text-sm font-black"><AiMark size={26} />{t('Ask AI')}</span>
              <span className="block text-xs text-slate-500">{ownQuestion ? t('Your own records straight from the system (free), or Islamic finance from approved references.') : t('Islamic finance, answered from approved references with their sources.')}</span>
            </span>
            <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
          </button>
          <div className="flex flex-wrap gap-2">
            {assistantQuestions(currentRole).map(question => (
              <button key={question} type="button" onClick={() => onAsk(t(question))} className="rounded-full border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold">{t(question)}</button>
            ))}
          </div>
        </section>
      )}

      {userAdmin && (
        <button type="button" onClick={() => onOpen('users')} className="w-full flex items-center justify-between rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 text-left">
          <span>
            <span className="block text-sm font-black">{t('Users')}</span>
            <span className="block text-xs text-slate-500">{currentRole === 'Super Admin' ? t('Everyone on the platform: roles, sign-in and account status') : t('The people of your country: roles, sign-in and account status')}</span>
          </span>
          <ChevronRight className="w-5 h-5 text-slate-400" />
        </button>
      )}
      {userAdmin && (
        <button type="button" onClick={onOpenProjects} className="w-full flex items-center justify-between rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 text-left">
          <span>
            <span className="block text-sm font-black">{t('Manage projects')}</span>
            <span className="block text-xs text-slate-500">{t('Archive or suspend a problem project, with a reason')}</span>
          </span>
          <ChevronRight className="w-5 h-5 text-slate-400" />
        </button>
      )}

      {reviewer && (
        <button type="button" onClick={() => (userAdmin ? onOpenKycReviews() : onOpen('reviews'))} className="w-full flex items-center justify-between rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 text-left">
          <span>
            <span className="block text-sm font-black">{t('Reviews')}</span>
            <span className="block text-xs text-slate-500">{AGREEMENT_REVIEW_ROLES.includes(currentRole) ? t('Agreements waiting for your Legal or Shariah decision') : t('Identity applications (KYC) waiting for a decision')}</span>
          </span>
          <ChevronRight className="w-5 h-5 text-slate-400" />
        </button>
      )}

      {assetOwner && <MobileAssetOwnerDashboard onOpen={onOpen} />}

      {sponsor && <MobileSponsorDashboard onOpen={onOpen} onOpenNotifications={onOpenNotifications} />}

      {webOnly && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-500/10 p-4 text-sm space-y-2">
          <p className="font-bold flex items-center gap-2"><Monitor className="w-4 h-4" />{t('Your work is on the website')}</p>
          <p className="text-xs text-slate-600 dark:text-slate-300">{t('Your role, {role}, works on the Wealth Pooling website for now.', { role: t(currentRole) })}</p>
          <a href="/" className="inline-block text-xs font-bold text-emerald-700 dark:text-emerald-400 underline">{t('Open the website')}</a>
        </section>
      )}

      {investor && !verified && (
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">{t('Identity verification (KYC)')}</p>
          {kyc === undefined && <p className="text-sm text-slate-500">{t('Checking...')}</p>}
          {kycError && <p role="alert" className="text-xs text-rose-600">{kycError}</p>}
          {kyc !== undefined && !kycError && (
            <div className="flex items-start gap-3">
              {verified ? <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0" /> : <ShieldAlert className="w-6 h-6 text-amber-600 shrink-0" />}
              <div>
                <p className="text-sm font-black">{kyc ? t(KYC_STATUS_LABELS[kyc.status]) : t('Not started')}</p>
                <p className="text-xs text-slate-500">
                  {verified ? t('You can invest in open pools.') : kyc?.status === 'SUBMITTED' ? t('A KYC officer is reviewing your application.') : t('Investing needs verified identity. It takes a few minutes with your phone camera.')}
                </p>
              </div>
            </div>
          )}
          {kyc !== undefined && !verified && kyc?.status !== 'SUBMITTED' && (
            <button type="button" onClick={onOpenKyc} className="w-full py-3 rounded-2xl bg-emerald-600 text-white text-sm font-black">{kyc?.status === 'RESUBMISSION_REQUIRED' ? t('Make the corrections') : kyc ? t('Continue verification') : t('Verify my identity')}</button>
          )}
        </section>
      )}

      {investor && <MobileInvestorDashboard onOpen={onOpen} />}

      {POOL_VIEW_ROLES.includes(currentRole) && !sponsor && (
        <button type="button" onClick={() => onOpen('pools')} className="w-full flex items-center justify-between rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 text-left">
          <span>
            <span className="block text-sm font-black">{t('Wealth pools')}</span>
            <span className="block text-xs text-slate-500">{t('Pools open for investment, and how much each has raised')}</span>
          </span>
          <ChevronRight className="w-5 h-5 text-slate-400" />
        </button>
      )}

    </div>
  );
};
