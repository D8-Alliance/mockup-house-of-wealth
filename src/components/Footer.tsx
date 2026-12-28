import React, { useState } from 'react';
import { NavTab } from '../types';
import { useRBAC } from '../rbac/RBACContext';
import { WealthPoolingLogo } from './WealthPoolingLogo';
import { useT } from '../mobile/i18n';
import { TermsModal } from './TermsModal';

interface FooterProps {
  setTab: (tab: NavTab) => void;
}

export const Footer: React.FC<FooterProps> = ({ setTab }) => {
  const { canAccessTab } = useRBAC();
  const { t } = useT();
  const [termsOpen, setTermsOpen] = useState(false);
  return (
    <footer className="mt-auto border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-10 transition-colors">
      <div className="max-w-600 mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 flex flex-col md:flex-row justify-between items-center gap-6">
        <div className="flex flex-col items-center md:items-start gap-1">
          <WealthPoolingLogo compact />
          <span className="text-xs text-slate-500 dark:text-slate-400">Wealth Pooling © 2026</span>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('Part of the D-8 Masjid SuperApp Ecosystem. Shariah governance designed with reference to AAOIFI standards.')}
          </p>
        </div>

        <div className="flex flex-wrap justify-center gap-6 text-xs font-bold text-slate-600 dark:text-slate-400">
          {canAccessTab('pooling') && (
            <button 
              onClick={() => setTab('pooling')} 
              className="hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
            >
              {t('Shariah Governance')}
            </button>
          )}
          {canAccessTab('marketplace') && (
            <button 
              onClick={() => setTab('marketplace')} 
              className="hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
            >
              {t('Marketplace')}
            </button>
          )}
          <button 
            onClick={() => setTermsOpen(true)}
            className="hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
          >
            {t('Terms of Service')}
          </button>
        </div>
      </div>
      {termsOpen && <TermsModal onClose={() => setTermsOpen(false)} />}
    </footer>
  );
};
