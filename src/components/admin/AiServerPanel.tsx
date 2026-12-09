import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, RefreshCw, XCircle } from 'lucide-react';
import { AiServerList, AiServerStatus, apiClient } from '../../services/apiClient';

/**
 * Chooses the AI server the platform uses, from the servers listed in the backend's AI_SERVERS.
 * Addresses and keys stay in the server's .env; this panel only picks one of them.
 */
export const AiServerPanel: React.FC = () => {
  const [list, setList] = useState<AiServerList | null>(null);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setList(await apiClient.getAiServers());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load AI servers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const choose = async (server: AiServerStatus) => {
    if (server.active) return;
    if (!server.reachable && !window.confirm(`${server.label} is not answering right now. Switch to it anyway? AI requests will fail until it answers.`)) return;
    setSwitching(server.key);
    setError('');
    try {
      setList(await apiClient.setActiveAiServer(server.key));
    } catch (switchError) {
      setError(switchError instanceof Error ? switchError.message : 'Unable to switch the AI server.');
    } finally {
      setSwitching('');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <span className="text-[10px] font-black uppercase tracking-wider text-purple-600 dark:text-purple-400">Server-authoritative controls</span>
          <h2 className="text-xl font-black text-slate-900 dark:text-white mt-1">AI Server</h2>
          <p className="text-xs text-slate-500 mt-1">
            Choose which server answers AI chat, analysis and document search. The switch applies to every user at once and is recorded in the audit log.
            Servers are listed in AI_SERVERS in the backend .env.
          </p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50" title="Check servers again">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && <p role="alert" className="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold">{error}</p>}
      {loading && !list && <p className="text-xs text-slate-500">Checking AI servers...</p>}
      {list && !list.configured && (
        <p className="p-3 rounded-xl bg-amber-50 text-amber-700 text-xs font-semibold">No AI model is configured, so the AI answers in sandbox mode with example answers. Add AI_SERVERS or OPENAI_API_KEY to the backend .env.</p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {list?.configured && list.servers.map(server => (
          <div
            key={server.key}
            className={`p-4 rounded-2xl border bg-white dark:bg-slate-800 flex flex-col gap-3 ${server.active ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-slate-200 dark:border-slate-700'}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-purple-500 shrink-0" />
                  <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">{server.label}</h3>
                  {server.active && <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/10 text-emerald-600">In use</span>}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                  Model <span className="font-mono">{server.model}</span>
                  {server.reasoningEffort && <> · thinking <span className="font-mono">{server.reasoningEffort}</span></>}
                </p>
                <span className="text-[10px] font-mono text-slate-400">{server.key} · {server.host}</span>
              </div>
              <div className="shrink-0 text-right">
                {server.reachable && server.modelAvailable ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600"><CheckCircle2 className="w-3.5 h-3.5" /> Ready</span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600"><XCircle className="w-3.5 h-3.5" /> {server.reachable ? 'Model missing' : 'Not answering'}</span>
                )}
                {server.responseMs !== null && <p className="text-[10px] text-slate-400 mt-0.5">{server.responseMs} ms</p>}
              </div>
            </div>
            {server.error && <p className="text-[11px] text-rose-600">{server.error}</p>}
            <button
              type="button"
              onClick={() => void choose(server)}
              disabled={server.active || switching !== ''}
              className={`px-3 py-2 rounded-xl text-xs font-bold ${server.active ? 'bg-emerald-500/10 text-emerald-600 cursor-default' : 'bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-50'}`}
            >
              {server.active ? 'In use' : switching === server.key ? 'Switching...' : 'Use this server'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
