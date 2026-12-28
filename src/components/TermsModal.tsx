import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiClient } from '../services/apiClient';
import { useT } from '../mobile/i18n';

/** The fee when the server cannot be reached; the admin can change it, so the server's figure is shown when there is one. */
const FALLBACK_FEE = 1.5;

/**
 * Terms & Conditions: how project income is paid out and the platform fee on its profit. The fee is read from the server,
 * so the page always shows the figure the admin set.
 */
export const TermsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useT();
  const [fee, setFee] = useState<number | null>(null);
  useEffect(() => { apiClient.getPlatformFee().then(({ platformFeePct }) => setFee(platformFeePct)).catch(() => setFee(FALLBACK_FEE)); }, []);
  const pct = fee === null ? '…' : `${fee}%`;
  const steps = [
    t('The asset owner and the PDP make a smart contract for the asset: Ijarah (rent) or Musharakah (a share of the profit).'),
    t('Investors invest in the PDP\'s project through the Settlement Officer, who holds the money in the trust account.'),
    t('Each period the PDP sends all of the project\'s income to the Settlement Officer, with the bank\'s proof, and an auditor verifies the period\'s report.'),
    t('The Settlement Officer pays the costs back, takes the platform fee from the net profit, then pays the investors, the beneficiaries investors named, the asset owner and the PDP.'),
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" role="dialog" aria-modal="true" aria-labelledby="terms-title" onClick={onClose}>
      <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-800 p-6 shadow-2xl space-y-5 text-sm text-slate-700 dark:text-slate-300" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <h2 id="terms-title" className="text-xl font-black text-slate-900 dark:text-white">{t('Terms & Conditions')}</h2>
          <button type="button" onClick={onClose} aria-label={t('Close')} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-5 h-5" /></button>
        </div>

        <section className="space-y-2">
          <h3 className="font-black text-slate-900 dark:text-white">{t('1. How project income is paid')}</h3>
          <ol className="list-decimal pl-5 space-y-1">{steps.map((step) => <li key={step}>{step}</li>)}</ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-black text-slate-900 dark:text-white">{t('2. Platform fee')}</h3>
          <p>{t('The platform charges {pct} of the net profit to share for a period: the income less the verified costs, after earlier losses are recovered. With no profit there is no fee.', { pct })}</p>
          <p>{t('The income is paid in this order: Ijarah rent to the asset owner and the period\'s verified costs back to the PDP; then the platform fee; then the rest of the profit is shared under the pool\'s akad. The investors\' share is split by capital, and the manager\'s share between the asset owner (their Musharakah share) and the PDP.')}</p>
          <p>{t('Earlier losses are recovered from profit before any profit is shared. In a period with a loss there is no fee and no profit; the income goes towards the PDP\'s costs.')}</p>
          <p>{t('The platform may change the fee. A change applies to periods worked out after it, never to ones already worked out.')}</p>
        </section>

        <section className="space-y-2">
          <h3 className="font-black text-slate-900 dark:text-white">{t('3. Beneficiaries')}</h3>
          <p>{t('An investor can name beneficiaries to receive a share of their profit. Each beneficiary is paid into their own bank account, which a Settlement Officer verifies first. Until then their share is held.')}</p>
        </section>

        <section className="space-y-2">
          <h3 className="font-black text-slate-900 dark:text-white">{t('4. Payments')}</h3>
          <p>{t('Every payment needs the bank\'s proof and a second Settlement Officer\'s check. Money is paid only into verified bank accounts, after a 48-hour safety wait for a newly verified account.')}</p>
        </section>

        <p className="text-[11px] text-slate-500 border-t border-slate-100 dark:border-slate-700 pt-3">{t('These terms cover fees and payments. The full terms of use are being prepared.')}</p>
      </div>
    </div>
  );
};
