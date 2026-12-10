import React, { useState } from 'react';
import { Download, Share, SquarePlus, X } from 'lucide-react';
import { useInstallOption } from './pwa';
import { useT } from './i18n';

const DISMISSED_KEY = 'how-pwa-install-dismissed';
const DISMISS_DAYS = 30;

function dismissedRecently(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISSED_KEY));
    return Number.isFinite(at) && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/** Offers to put the mini-app on the home screen; hidden when installed, in the native app, or closed in the last 30 days. */
export const InstallAppCard: React.FC = () => {
  const { t } = useT();
  const { option, install } = useInstallOption();
  const [hidden, setHidden] = useState(dismissedRecently);
  const [showSteps, setShowSteps] = useState(false);
  if (!option || hidden) return null;

  const dismiss = () => {
    try { localStorage.setItem(DISMISSED_KEY, String(Date.now())); } catch { /* storage unavailable: hide for this visit only */ }
    setHidden(true);
  };

  return (
    <section className="relative rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-4 pr-10">
      <button type="button" onClick={dismiss} aria-label={t('Close')} className="absolute right-2 top-2 rounded-full p-1.5 text-slate-500"><X className="w-4 h-4" /></button>
      <div className="flex items-start gap-3">
        <img src="/pwa/icon-192.png" alt="" className="w-11 h-11 rounded-xl border border-amber-200 bg-white shrink-0" />
        <div className="space-y-2">
          <p className="text-sm font-black">{t('Install House of Wealth on this phone')}</p>
          <p className="text-xs text-slate-600 dark:text-slate-300">{t('Opens from your home screen like an app, full screen, without the browser bar.')}</p>
          {option === 'prompt' && (
            <button type="button" onClick={() => void install()} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white"><Download className="w-4 h-4" />{t('Install')}</button>
          )}
          {option === 'ios' && !showSteps && (
            <button type="button" onClick={() => setShowSteps(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white"><Download className="w-4 h-4" />{t('How to install')}</button>
          )}
          {option === 'ios' && showSteps && (
            <ol className="space-y-1.5 text-xs">
              <li className="flex items-center gap-1.5"><span className="font-black">1.</span>{t('In Safari, tap Share')}<Share className="w-4 h-4 text-sky-600" /></li>
              <li className="flex items-center gap-1.5"><span className="font-black">2.</span>{t('Choose Add to Home Screen')}<SquarePlus className="w-4 h-4" /></li>
              <li className="flex items-center gap-1.5"><span className="font-black">3.</span>{t('Tap Add, then open House of Wealth from the home screen')}</li>
            </ol>
          )}
        </div>
      </div>
    </section>
  );
};
