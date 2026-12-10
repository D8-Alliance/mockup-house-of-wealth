import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, FileText, MapPin, RefreshCw } from 'lucide-react';
import { apiClient, apiErrorMessage, KycAddressChange, KycAddressChangeStatus } from '../services/apiClient';
import { formatDateTime } from '../utils/platformTime';

const FILTERS: Array<{ value: KycAddressChangeStatus; label: string }> = [
  { value: 'PENDING', label: 'Waiting' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

/**
 * KYC officers: address changes requested by verified users. Approving puts the new address on the user's
 * approved KYC application; the old address stays on the request. Check that the proof is recent and in the
 * applicant's name before approving.
 */
export const AddressChangeQueue: React.FC = () => {
  const [filter, setFilter] = useState<KycAddressChangeStatus>('PENDING');
  const [items, setItems] = useState<KycAddressChange[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [comments, setComments] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setItems(await apiClient.getAddressChangeQueue(filter));
    } catch (cause) {
      setError(apiErrorMessage(cause, 'Unable to load address changes.'));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  const decide = async (item: KycAddressChange, decision: 'APPROVED' | 'REJECTED') => {
    setSaving(item.id);
    setError('');
    try {
      await apiClient.reviewAddressChange(item.id, { decision, comment: comments[item.id] ?? '' });
      await load();
    } catch (cause) {
      setError(apiErrorMessage(cause, 'The decision could not be saved.'));
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-700">
        <div>
          <h3 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2"><MapPin className="w-5 h-5 text-emerald-500" />Address Changes</h3>
          <p className="text-xs text-slate-500">Verified users who moved. Approve only when the proof is under 3 months old, in the user's name and shows the new address.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map(({ value, label }) => (
            <button key={value} type="button" onClick={() => setFilter(value)} className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${filter === value ? 'bg-purple-600 text-white border-purple-600' : 'border-slate-200 dark:border-slate-700 text-slate-500'}`}>{label}</button>
          ))}
          <button type="button" onClick={() => void load()} className="p-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer" title="Refresh">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs font-semibold">{error}</div>}
      {!loading && items.length === 0 && <p className="text-xs text-slate-500">No address changes here.</p>}

      <div className="space-y-3">
        {items.map((item) => {
          const comment = comments[item.id] ?? '';
          return (
            <div key={item.id} className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-900 dark:text-white">{item.application?.fullName || item.userEmail}</div>
                  <div className="text-slate-500">{item.userEmail} · {item.application?.applicationNumber} · <span className="font-mono">{item.requestNumber}</span></div>
                </div>
                <div className="text-slate-500">Requested {formatDateTime(item.createdAt)}</div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-2 items-center">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 whitespace-pre-line"><div className="text-[10px] font-bold uppercase text-slate-400 mb-1">Current</div>{item.previousAddress || '-'}</div>
                <ArrowRight className="w-4 h-4 text-slate-400 hidden md:block" />
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 whitespace-pre-line"><div className="text-[10px] font-bold uppercase text-emerald-600 mb-1">New</div>{item.newAddress}</div>
              </div>
              <button type="button" className="inline-flex items-center gap-1.5 text-emerald-600 font-bold hover:underline cursor-pointer" onClick={() => void apiClient.downloadAddressProofForReview(item.id).catch((cause) => setError(apiErrorMessage(cause, 'File is unavailable.')))}>
                <FileText className="w-3.5 h-3.5" />Proof of address: {item.proofFileName}
              </button>
              {item.status === 'PENDING' ? (
                <div className="space-y-2">
                  <textarea rows={2} value={comment} placeholder="Comment (required, at least 5 characters), e.g. TNB bill dated 2 Dec matches the new address." onChange={(event) => setComments({ ...comments, [item.id]: event.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
                  <div className="flex justify-end gap-2">
                    <button type="button" disabled={saving !== null || comment.trim().length < 5} onClick={() => void decide(item, 'REJECTED')} className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50">Reject</button>
                    <button type="button" disabled={saving !== null || comment.trim().length < 5} onClick={() => void decide(item, 'APPROVED')} className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50">{saving === item.id ? 'Saving...' : 'Approve new address'}</button>
                  </div>
                </div>
              ) : item.reviewComment && (
                <div className="text-slate-500">Decided {formatDateTime(item.reviewedAt)}: {item.reviewComment}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
