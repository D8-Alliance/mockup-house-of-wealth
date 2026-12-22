import React, { useMemo, useState } from 'react';
import { BackendFundingRequest } from '../../services/apiClient';
import { ProjectMilestone } from './SponsorTypes';
import { formatProjectMoney } from './sponsorMoney';
import { useT } from '../../mobile/i18n';

/**
 * The project's tranches in date order, one bar each (height = the tranche's amount), coloured by where its money
 * stands: released, waiting (release asked or approved by Finance), or not asked yet. Released and waiting are
 * categorical slots 1 and 2 of the validated default palette (as in the investor charts); "not asked yet" is a
 * neutral grey, the money not yet in play. The legend, tooltip and the list under the chart name each state,
 * so it is never colour alone.
 */
const RELEASED = '#2a78d6';
const WAITING = '#eb6834';
const NOT_ASKED = '#94a3b8';
const INK = '#334155';
const MUTED = '#64748b';
const GRID = '#e2e8f0';

const W = 640;
const H = 200;
const PAD = { top: 18, right: 12, bottom: 28, left: 64 };

type TrancheState = 'released' | 'waiting' | 'not-asked';
const STATE: Record<TrancheState, { colour: string; label: string }> = {
  released: { colour: RELEASED, label: 'Released' },
  waiting: { colour: WAITING, label: 'Waiting for approval or release' },
  'not-asked': { colour: NOT_ASKED, label: 'Not asked yet' },
};

function shortMoney(value: number, currency: string) {
  const symbol = currency === 'MYR' ? 'RM' : currency;
  const text = value >= 1_000_000 ? `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}m` : value >= 1_000 ? `${(value / 1_000).toFixed(value >= 10_000 ? 0 : 1)}k` : `${Math.round(value)}`;
  return `${symbol} ${text}`;
}

function niceStep(max: number) {
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw || 1));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
}

function barPath(x: number, width: number, baseY: number, topY: number) {
  const height = baseY - topY;
  if (height < 0.5) return '';
  const r = Math.min(4, width / 2, height);
  return `M${x},${baseY} V${topY + r} Q${x},${topY} ${x + r},${topY} H${x + width - r} Q${x + width},${topY} ${x + width},${topY + r} V${baseY} Z`;
}

/** A tranche's state from its latest release request (requests come newest first). A rejected request leaves it not asked. */
export function trancheState(milestone: ProjectMilestone, requests: BackendFundingRequest[]): TrancheState {
  const latest = requests.find((request) => request.milestoneId === milestone.id);
  if (latest?.status === 'DISBURSED' || milestone.status === 'Released') return 'released';
  if (latest?.status === 'PENDING' || latest?.status === 'APPROVED') return 'waiting';
  return 'not-asked';
}

export const TrancheFundingChart: React.FC<{ milestones: ProjectMilestone[]; requests: BackendFundingRequest[]; currency: string }> = ({ milestones, requests, currency }) => {
  const { t } = useT();
  const [hover, setHover] = useState<number | null>(null);
  const tranches = useMemo(() => [...milestones]
    .sort((a, b) => (a.targetDate || '9999').localeCompare(b.targetDate || '9999'))
    .map((milestone, index) => ({ label: `T${index + 1}`, title: milestone.title, date: milestone.targetDate, amount: milestone.disbursementAmount, state: trancheState(milestone, requests) })), [milestones, requests]);
  const money = (value: number) => formatProjectMoney(value, currency);
  const totals = tranches.reduce((sum, tranche) => ({ ...sum, [tranche.state]: sum[tranche.state] + tranche.amount }), { released: 0, waiting: 0, 'not-asked': 0 } as Record<TrancheState, number>);

  const max = Math.max(...tranches.map((tranche) => tranche.amount), 0);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step || step;
  const y = (value: number) => PAD.top + ((top - value) / top) * (H - PAD.top - PAD.bottom);
  const ticks: number[] = [];
  for (let value = 0; value <= top + step / 2; value += step) ticks.push(value);
  const slot = (W - PAD.left - PAD.right) / Math.max(tranches.length, 1);
  const barWidth = Math.min(36, slot * 0.6);
  const baseY = y(0);
  const lastReleased = tranches.map((tranche) => tranche.state).lastIndexOf('released');

  return (
    <figure className="space-y-2">
      <figcaption className="space-y-1">
        <span className="font-bold text-slate-700">{t('Funding by tranche')}</span>
        <span className="flex flex-wrap items-center gap-3 text-slate-600">
          {(Object.keys(STATE) as TrancheState[]).map((state) => (
            <span key={state} className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: STATE[state].colour }} />{t(STATE[state].label)} <span className="font-bold text-slate-800">{money(totals[state])}</span></span>
          ))}
        </span>
      </figcaption>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${t('Funding by tranche')}: ${tranches.map((tranche) => `${tranche.label} ${tranche.title} ${money(tranche.amount)}, ${t(STATE[tranche.state].label)}`).join('; ')}`} onMouseLeave={() => setHover(null)}>
          {ticks.map((value) => (
            <g key={value}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(value)} y2={y(value)} stroke={value === 0 ? MUTED : GRID} strokeWidth={value === 0 ? 1 : 0.75} />
              <text x={PAD.left - 8} y={y(value)} textAnchor="end" dominantBaseline="middle" fontSize={10} fill={MUTED}>{shortMoney(value, currency)}</text>
            </g>
          ))}
          {tranches.map((tranche, index) => {
            const x = PAD.left + slot * index + (slot - barWidth) / 2;
            return (
              <g key={tranche.label}>
                {hover === index && <rect x={PAD.left + slot * index + 1} y={PAD.top} width={slot - 2} height={H - PAD.top - PAD.bottom} fill="#f1f5f9" />}
                <path d={barPath(x, barWidth, baseY, y(tranche.amount))} fill={STATE[tranche.state].colour} />
                <text x={x + barWidth / 2} y={H - 10} textAnchor="middle" fontSize={10} fill={MUTED}>{tranche.label}</text>
                {/* One direct label: the latest tranche released. */}
                {index === lastReleased && hover === null && <text x={x + barWidth / 2} y={y(tranche.amount) - 5} textAnchor="middle" fontSize={10} fontWeight={700} fill={INK}>{shortMoney(tranche.amount, currency)}</text>}
                <rect x={PAD.left + slot * index} y={PAD.top} width={slot} height={H - PAD.top - PAD.bottom} fill="#ffffff" fillOpacity={0} onMouseEnter={() => setHover(index)} onFocus={() => setHover(index)} tabIndex={0} aria-label={`${tranche.label} ${tranche.title}: ${money(tranche.amount)}, ${t(STATE[tranche.state].label)}`} />
              </g>
            );
          })}
        </svg>
        {hover !== null && tranches[hover] && (
          <div className="pointer-events-none absolute top-1 max-w-[60%] rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-md text-slate-700 space-y-0.5" style={{ left: `${Math.min(55, Math.max(2, ((PAD.left + slot * hover + slot / 2) / W) * 100 - 14))}%` }}>
            <p className="font-black text-slate-900">{tranches[hover].label}: {tranches[hover].title}</p>
            {tranches[hover].date && <p className="text-slate-500">{t('Target date')} {tranches[hover].date}</p>}
            <p className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: STATE[tranches[hover].state].colour }} />{t(STATE[tranches[hover].state].label)} <span className="font-mono ml-auto pl-3">{money(tranches[hover].amount)}</span></p>
          </div>
        )}
      </div>
    </figure>
  );
};
