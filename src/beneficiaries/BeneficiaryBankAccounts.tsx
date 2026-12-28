import React, { useCallback, useEffect, useState } from 'react';
import { Landmark, ShieldCheck, Trash2 } from 'lucide-react';
import { apiClient, apiErrorMessage, PayoutAccount } from '../services/apiClient';
import { AddPayoutAccountForm } from '../profile/FinancialPreferencesPanel';
import { useT } from '../mobile/i18n';

/**
 * The bank account a profit-share beneficiary is paid into. The investor adds it; a settlement officer checks it is
 * in the beneficiary's own name before any money goes to it. Without one, the beneficiary's part is held.
 */
export const BeneficiaryBankAccounts: React.FC<{ beneficiaryId: string; name: string }> = ({ beneficiaryId, name }) => {
  const { t } = useT();
  const [accounts, setAccounts] = useState<PayoutAccount[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    apiClient.getBeneficiaryPayoutAccounts(beneficiaryId).then(setAccounts).catch((cause) => setError(apiErrorMessage(cause, t('Bank accounts could not be loaded.'))));
  }, [beneficiaryId, t]);
  useEffect(load, [load]);

  return (
    <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-700/60 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-[11px] flex items-center gap-1 text-slate-600 dark:text-slate-400"><Landmark className="w-3.5 h-3.5 text-emerald-500" />{t('Bank account for the profit share')}</span>
        {!adding && <button type="button" onClick={() => setAdding(true)} className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer">{t('Add account')}</button>}
      </div>
      {error && <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">{error}</p>}
      {adding && (
        <div className="space-y-2">
          <p className="text-[11px] text-slate-500">{t('It must be in {name}\'s own name. A settlement officer checks it before their share is paid.', { name })}</p>
          <AddPayoutAccountForm
            onCancel={() => setAdding(false)}
            onAdd={async (input) => {
              setError('');
              try {
                await apiClient.addBeneficiaryPayoutAccount(beneficiaryId, input);
                setAdding(false);
                load();
              } catch (cause) { setError(apiErrorMessage(cause, t('Unable to add the bank account.'))); }
            }}
          />
        </div>
      )}
      {accounts === null ? <p className="text-[11px] text-slate-500">{t('Loading…')}</p>
        : accounts.length === 0 ? (!adding && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">{t('No bank account yet: their share of your profit is held until one is verified.')}</p>)
          : accounts.map((account) => (
            <div key={account.id} className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-900/50">
              <div className="min-w-0">
                <p className="font-bold truncate">{account.provider} <span className="font-mono">{account.maskedReference ?? ''}</span></p>
                <p className="text-[11px] text-slate-500 truncate">{account.accountHolder}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {account.status === 'VERIFIED'
                  ? <span className="flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400"><ShieldCheck className="w-3.5 h-3.5" />{t('Verified')}</span>
                  : <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">{t('Awaiting verification')}</span>}
                <button type="button" title={t('Remove account')} onClick={() => { if (confirm(t('Remove {account}?', { account: `${account.provider} ${account.maskedReference ?? ''}`.trim() }))) apiClient.removeBeneficiaryPayoutAccount(beneficiaryId, account.id).then(setAccounts).catch((cause) => setError(apiErrorMessage(cause, t('That did not go through.')))); }} className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            </div>
          ))}
    </div>
  );
};
