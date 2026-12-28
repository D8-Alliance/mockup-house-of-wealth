import React, { useEffect, useState } from 'react';
import { 
  HeartHandshake, 
  Plus, 
  Star, 
  Trash2, 
  Edit3, 
  Mail, 
  Phone, 
  Wallet, 
  ShieldCheck, 
  Scale, 
  Building, 
  Users, 
  CheckCircle2, 
  AlertCircle,
  Percent,
  Sparkles,
  Search,
  BookOpen
} from 'lucide-react';
import { BeneficiaryItem, LanguageCode } from '../types';
import { BeneficiaryModal } from './BeneficiaryModal';
import { useRBAC } from '../rbac/RBACContext';
import { apiClient } from '../services/apiClient';
import { fromServer, toServer } from '../beneficiaries/beneficiaryApi';
import { TRANSLATIONS } from '../data/translations';
import { hasOwnerSetShare, useEstateFramework, wasiyyahTotal, willTotal, WASIYYAH_LIMIT_PCT } from '../beneficiaries/estateRules';
import { EstateExecutorsPanel } from '../beneficiaries/EstateExecutorsPanel';
import { BeneficiaryBankAccounts } from '../beneficiaries/BeneficiaryBankAccounts';
import { useT } from '../mobile/i18n';

interface BeneficiariesViewProps {
  beneficiaries: BeneficiaryItem[];
  setBeneficiaries: React.Dispatch<React.SetStateAction<BeneficiaryItem[]>>;
  lang: LanguageCode;
}

export const BeneficiariesView: React.FC<BeneficiariesViewProps> = ({
  beneficiaries,
  setBeneficiaries,
  lang
}) => {
  const { t } = useT();
  const { authMode } = useRBAC();
  // Signed-in users keep their beneficiaries on the server; the demo keeps its sample people in the browser.
  const saved = authMode !== 'DEMO';
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    if (!saved) return;
    apiClient.getBeneficiaries().then((rows) => { setBeneficiaries(rows.map(fromServer)); setLoadError(''); }).catch((cause) => setLoadError(cause instanceof Error ? cause.message : t('Your beneficiaries could not be loaded.')));
  }, [saved, setBeneficiaries]);
  const tr = TRANSLATIONS[lang] || TRANSLATIONS.en;
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBeneficiary, setEditingBeneficiary] = useState<BeneficiaryItem | null>(null);
  const [filterRelation, setFilterRelation] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [framework, setFramework] = useEstateFramework();

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Hibah acceptance (qabul): a one-time link for the recipient, shown once so the donor can share it.
  const [qabulLinks, setQabulLinks] = useState<Record<string, { url: string; expiresAt: string; emailed: boolean }>>({});
  const sendQabulLink = async (ben: BeneficiaryItem) => {
    try {
      const link = await apiClient.requestHibahQabul(ben.id);
      setQabulLinks((current) => ({ ...current, [ben.id]: { url: `${window.location.origin}/m/hibah/${link.token}`, expiresAt: link.expiresAt, emailed: link.emailed } }));
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : t('The link could not be created.'));
    }
  };

  const failed = (cause: unknown) => showToast(cause instanceof Error ? cause.message : t('That was not saved.'));

  const handleSave = async (item: BeneficiaryItem) => {
    if (saved) {
      // Errors go back to the form, which stays open with what was typed.
      const row = editingBeneficiary ? await apiClient.updateBeneficiary(item.id, toServer(item)) : await apiClient.createBeneficiary(toServer(item));
      // Reload: saving one as primary clears the others on the server.
      setBeneficiaries((await apiClient.getBeneficiaries()).map(fromServer));
      showToast(editingBeneficiary ? t('Updated beneficiary: {name}', { name: row.name }) : t('Added new beneficiary: {name}', { name: row.name }));
      setModalOpen(false);
      setEditingBeneficiary(null);
      return;
    }
    if (editingBeneficiary) {
      setBeneficiaries(prev => prev.map(b => b.id === item.id ? item : b));
      showToast(t('Updated beneficiary: {name}', { name: item.name }));
    } else {
      setBeneficiaries(prev => [...prev, item]);
      showToast(t('Added new beneficiary: {name}', { name: item.name }));
    }
    setModalOpen(false);
    setEditingBeneficiary(null);
  };

  const handleDelete = async (id: string) => {
    const target = beneficiaries.find(b => b.id === id);
    if (target && window.confirm(t('Are you sure you want to remove {name} from your beneficiaries?', { name: target.name }))) {
      if (saved) {
        try {
          await apiClient.deleteBeneficiary(id);
        } catch (cause) {
          failed(cause);
          return;
        }
      }
      setBeneficiaries(prev => prev.filter(b => b.id !== id));
      showToast(t('Removed beneficiary: {name}', { name: target.name }));
    }
  };

  const handleSetPrimary = async (id: string) => {
    if (saved) {
      try {
        setBeneficiaries((await apiClient.setPrimaryBeneficiary(id)).map(fromServer));
      } catch (cause) {
        failed(cause);
        return;
      }
    } else setBeneficiaries(prev => prev.map(b => ({
      ...b,
      isPrimary: b.id === id
    })));
    const target = beneficiaries.find(b => b.id === id);
    if (target) {
      showToast(t('Designated {name} as Primary Beneficiary', { name: target.name }));
    }
  };

  const isIslamic = framework === 'Islamic';
  const usedPct = isIslamic ? wasiyyahTotal(beneficiaries) : willTotal(beneficiaries);
  const limitPct = isIslamic ? WASIYYAH_LIMIT_PCT : 100;
  const shareLabel = (b: BeneficiaryItem) => (hasOwnerSetShare(b.distributionType) ? `${b.allocationPercent}%` : t('By faraid'));
  const primaryBeneficiary = beneficiaries.find(b => b.isPrimary);
  const waqfTotal = beneficiaries
    .filter(b => b.relation === 'Waqf Foundation' || b.distributionType === 'Zakat & Sadaqah')
    .reduce((acc, b) => acc + (b.allocationPercent || 0), 0);

  const filteredBeneficiaries = beneficiaries.filter(b => {
    const matchesSearch = b.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (b.email && b.email.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (b.identityNumber && b.identityNumber.toLowerCase().includes(searchQuery.toLowerCase()));
    
    if (!matchesSearch) return false;

    if (filterRelation === 'all') return true;
    if (filterRelation === 'heirs') return ['Spouse', 'Child', 'Parent', 'Sibling'].includes(b.relation);
    if (filterRelation === 'waqf') return b.relation === 'Waqf Foundation' || b.distributionType === 'Zakat & Sadaqah';
    if (filterRelation === 'profit') return b.distributionType === 'Profit Share';
    return true;
  });

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 p-4 bg-slate-900 text-white rounded-2xl shadow-2xl border border-emerald-500/40 flex items-center gap-3 text-xs font-bold animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-3 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              {t('Shariah Estate & Wealth Preservation')}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1 flex items-center gap-2.5">
            <HeartHandshake className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
            <span>{t('Beneficiaries & Estate Instructions')}</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
            Tell the platform how your investments and assets pass on if you die, and who receives profit payouts while you live. Final distribution follows the Syariah court&rsquo;s faraid certificate, or the grant of probate or letters of administration.
          </p>
          {saved && (
            <p className="mt-2 max-w-2xl text-[11px] text-slate-500 dark:text-slate-400">
              Saved to your account and seen only by you; identity numbers are stored encrypted and shown masked.
            </p>
          )}
          {loadError && <p className="mt-2 max-w-2xl text-xs font-bold text-rose-600">{loadError}</p>}
          <div className="mt-3 inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-1 bg-white dark:bg-slate-800 text-xs font-bold" role="group" aria-label={t('Estate framework')}>
            {(['Islamic', 'Civil'] as const).map(option => (
              <button key={option} type="button" onClick={() => setFramework(option)} aria-pressed={framework === option} className={`px-3 py-1.5 rounded-lg ${framework === option ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'}`}>
                {option === 'Islamic' ? t('Islamic: faraid, hibah, wasiyyah') : t('Civil: will (non-Muslim)')}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setEditingBeneficiary(null);
              setModalOpen(true);
            }}
            className="px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-lg shadow-emerald-600/25 transition-all flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t('Add Beneficiary')}</span>
          </button>
        </div>
      </div>

      {/* Overview Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/60 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-400 text-xs font-extrabold uppercase">
            <span>{t('Total Beneficiaries')}</span>
            <Users className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-white">
            {beneficiaries.length} Registered
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {beneficiaries.filter(b => b.relation !== 'Waqf Foundation').length} Heirs • {beneficiaries.filter(b => b.relation === 'Waqf Foundation').length} Waqf/Charity
          </p>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/60 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-400 text-xs font-extrabold uppercase">
            <span>{isIslamic ? t('Wasiyyah used') : t('Will allocation')}</span>
            <Percent className="w-4 h-4 text-blue-500" />
          </div>
          <div className="flex items-baseline justify-between">
            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
              {Number(usedPct.toFixed(2))}%
            </p>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
              usedPct <= limitPct + 0.001
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
            }`}>
              {isIslamic ? 'of 33.33% limit' : 'of 100%'}
            </span>
          </div>
          <div className="w-full bg-slate-100 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
            <div 
              className={`h-full rounded-full transition-all duration-500 ${
                usedPct > limitPct + 0.001 ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.min((usedPct / limitPct) * 100, 100)}%` }}
            />
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/60 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-400 text-xs font-extrabold uppercase">
            <span>{t('Primary Recipient')}</span>
            <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
          </div>
          <p className="text-base font-black text-slate-900 dark:text-white truncate">
            {primaryBeneficiary?.name || t('None Designated')}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {primaryBeneficiary ? `${primaryBeneficiary.relation} • ${shareLabel(primaryBeneficiary)}` : t('Select a primary recipient')}
          </p>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/60 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-400 text-xs font-extrabold uppercase">
            <span>{t('Waqf & Sadaqah Pool')}</span>
            <Building className="w-4 h-4 text-purple-500" />
          </div>
          <p className="text-2xl font-black text-purple-600 dark:text-purple-400">
            {waqfTotal}%
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {t('Perpetual charitable endowments')}
          </p>
        </div>
      </div>

      {/* Shariah Guidance Box */}
      <div className="p-5 rounded-3xl bg-linear-to-r from-emerald-950 via-slate-900 to-slate-900 border border-emerald-500/30 text-white shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shrink-0">
            <Scale className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-emerald-500/20 text-emerald-300">
                {isIslamic ? t('Faraid & Wasiyyah') : t('Will')}
              </span>
              <span className="text-xs text-slate-300 font-mono">{isIslamic ? t('Wasiyyah: 1/3 maximum, not to heirs') : t('Wills Act 1959')}</span>
            </div>
            <h4 className="text-sm font-black text-white">
              {isIslamic ? t('How a Muslim estate passes on') : t('How a non-Muslim estate passes on')}
            </h4>
            <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
              {isIslamic
                ? <>The estate is divided among the heirs by <strong>{t('faraid')}</strong>. A bequest (<strong>{t('wasiyyah')}</strong>{t(') is limited to')} <strong>{t('one-third')}</strong> {t('and cannot go to a faraid heir unless the other heirs agree. To give an heir more, use')} <strong>{t('Hibah Amanah')}</strong> {t('during your lifetime.')}</>
                : <>Your will names who receives your estate and in what shares. Without a valid will, the estate passes under the Distribution Act 1958.</>}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700 text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>{t('Guidance only: confirm with a Shariah adviser or lawyer')}</span>
          </span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-slate-800 p-3 rounded-2xl border border-slate-200/80 dark:border-slate-700/60 shadow-sm">
        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setFilterRelation('all')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all cursor-pointer ${
              filterRelation === 'all'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            All ({beneficiaries.length})
          </button>
          <button
            onClick={() => setFilterRelation('heirs')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all cursor-pointer ${
              filterRelation === 'heirs'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {t('Family / Heirs')}
          </button>
          <button
            onClick={() => setFilterRelation('waqf')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all cursor-pointer ${
              filterRelation === 'waqf'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {t('Waqf & Sadaqah')}
          </button>
          <button
            onClick={() => setFilterRelation('profit')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all cursor-pointer ${
              filterRelation === 'profit'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {t('Profit Share Only')}
          </button>
        </div>

        {/* Search */}
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('Search by name, ID, or email...')}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>
      </div>

      {/* Beneficiaries List / Grid */}
      {filteredBeneficiaries.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-slate-800 rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 space-y-3">
          <HeartHandshake className="w-12 h-12 text-slate-400 mx-auto" />
          <h3 className="text-base font-bold text-slate-700 dark:text-slate-300">
            {t('No Beneficiaries Found')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {searchQuery 
              ? t('No registered beneficiaries matched your search query.') 
              : t('Add your first beneficiary to set up automated Shariah profit distribution and estate Wasiyyah.')}
          </p>
          <button
            type="button"
            onClick={() => {
              setEditingBeneficiary(null);
              setModalOpen(true);
            }}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow cursor-pointer transition-all inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>{t('Add Beneficiary')}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredBeneficiaries.map(ben => (
            <div 
              key={ben.id}
              className={`p-6 rounded-3xl border transition-all flex flex-col justify-between space-y-5 ${
                ben.isPrimary 
                  ? 'bg-linear-to-b from-emerald-500/5 to-white dark:to-slate-800 border-emerald-500/40 dark:border-emerald-500/30 shadow-md ring-1 ring-emerald-500/20' 
                  : 'bg-white dark:bg-slate-800 border-slate-200/80 dark:border-slate-700/60 shadow-sm hover:border-slate-300 dark:hover:border-slate-600'
              }`}
            >
              {/* Header Info */}
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-black text-slate-900 dark:text-white">
                        {ben.name}
                      </h3>
                      {ben.isPrimary && (
                        <span className="bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] font-black px-2 py-0.5 rounded-full flex items-center gap-1 border border-amber-500/30">
                          <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                          {t('Primary Beneficiary')}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold px-2.5 py-0.5 rounded-lg">
                        {ben.relation}
                      </span>
                      <span className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[11px] font-bold px-2.5 py-0.5 rounded-lg border border-emerald-500/20">
                        {ben.distributionType}
                      </span>
                      {ben.hibahAkad && (
                        <span
                          title={t('A hibah takes effect only after the recipient accepts it (qabul).')}
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg border ${ben.hibahAkad.qabulStatus === 'Accepted' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20' : 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30'}`}
                        >
                          Qabul: {ben.hibahAkad.qabulStatus}
                        </span>
                      )}
                      {saved && ben.hibahAkad?.qabulStatus === 'Awaiting acceptance' && (
                        <button type="button" onClick={() => void sendQabulLink(ben)} className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 cursor-pointer">
                          {qabulLinks[ben.id] ? t('New acceptance link') : t('Send acceptance link')}
                        </button>
                      )}
                      {ben.heirConsentRequired && (
                        <span title={t('This wasiyyah holds only if the other heirs agree after your death.')} className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg border bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30">
                          Needs heirs&rsquo; consent
                        </span>
                      )}
                    </div>
                    {qabulLinks[ben.id] && (
                      <div className="mt-2 p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-500/20 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                        <p>{qabulLinks[ben.id].emailed ? t('Emailed to {email}. ', { email: ben.email }) : ''}Share this link with {ben.name} (for example by WhatsApp); it works until {qabulLinks[ben.id].expiresAt.slice(0, 10)}:</p>
                        <p className="font-mono break-all select-all">{qabulLinks[ben.id].url}</p>
                      </div>
                    )}
                  </div>

                  {/* Allocation Badge */}
                  <div className="text-right shrink-0 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 rounded-2xl border border-slate-100 dark:border-slate-700/60">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">{t('Share')}</span>
                    <span className="text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono">
                      {shareLabel(ben)}
                    </span>
                  </div>
                </div>

                {/* Progress Bar (none for a faraid heir, whose share is fixed by law) */}
                {hasOwnerSetShare(ben.distributionType) && <div className="space-y-1">
                  <div className="w-full bg-slate-100 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                    <div 
                      className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                      style={{ width: `${Math.min(ben.allocationPercent, 100)}%` }}
                    />
                  </div>
                </div>}

                {/* Identity & Coordinates */}
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-700/60 text-xs">
                  {ben.identityNumber && (
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                      <span className="font-semibold text-[11px]">{t('National / Entity ID:')}</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{ben.identityNumber}</span>
                    </div>
                  )}

                  {ben.email && (
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                      <span className="font-semibold text-[11px] flex items-center gap-1">
                        <Mail className="w-3.5 h-3.5 text-slate-400" />
                        <span>{t('Email:')}</span>
                      </span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">{ben.email}</span>
                    </div>
                  )}

                  {ben.phone && (
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                      <span className="font-semibold text-[11px] flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        <span>{t('Phone:')}</span>
                      </span>
                      <span className="font-mono text-slate-800 dark:text-slate-200">{ben.phone}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 pt-1">
                    <span className="font-semibold text-[11px] flex items-center gap-1">
                      <Wallet className="w-3.5 h-3.5 text-emerald-500" />
                      <span>{t('Settlement:')}</span>
                    </span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 text-right truncate max-w-50">
                      {ben.payoutMethod}
                    </span>
                  </div>
                </div>

                {/* A profit-share beneficiary is paid part of the investor's profit each period, into their own account. */}
                {saved && ben.distributionType === 'Profit Share' && <BeneficiaryBankAccounts beneficiaryId={ben.id} name={ben.name} />}
              </div>

              {/* Action Buttons */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-700/60 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingBeneficiary(ben);
                      setModalOpen(true);
                    }}
                    className="px-3 py-1.5 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{t('Edit Details')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(ben.id)}
                    className="px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('Delete')}</span>
                  </button>
                </div>

                {!ben.isPrimary && (
                  <button
                    type="button"
                    onClick={() => handleSetPrimary(ben.id)}
                    className="px-3 py-1.5 text-xs font-extrabold text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 border border-amber-500/30 rounded-xl transition-all cursor-pointer flex items-center gap-1"
                  >
                    <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                    <span>{t('Set Primary')}</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {saved && <EstateExecutorsPanel />}

      {/* Modal */}
      {modalOpen && (
        <BeneficiaryModal
          beneficiary={editingBeneficiary}
          onClose={() => {
            setModalOpen(false);
            setEditingBeneficiary(null);
          }}
          onSave={handleSave}
          framework={framework}
          others={beneficiaries.filter(b => b.id !== editingBeneficiary?.id)}
        />
      )}
    </div>
  );
};
