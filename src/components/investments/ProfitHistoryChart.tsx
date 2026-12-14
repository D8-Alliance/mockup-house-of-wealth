import React, { useMemo, useState } from 'react';
import { InvestorDistribution } from '../../services/apiClient';
import { formatProjectMoney } from '../sponsor/sponsorMoney';

/**
 * The investor's profit by the month it was earned, one stacked bar per month: paid to the bank at the base,
 * still waiting for payout on top. Months with no profit stay on the axis so the time gaps are honest.
 * Colours are categorical slots 1 and 2 of the validated default palette (same as the performance chart);
 * the legend and tooltip name each part, so it is never colour alone. The table under it has every row.
 */
const PAID = '#2a78d6';
const WAITING = '#eb6834';
const INK = '#334155';
const MUTED = '#64748b';
const GRID = '#e2e8f0';

const W = 640;
const H = 200;
const PAD = { top: 18, right: 12, bottom: 28, left: 64 };
const MAX_MONTHS = 24;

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

/** A segment from `bottomY` up to `topY`; only the top segment of a bar gets the 4px rounded end. */
function segmentPath(x: number, width: number, bottomY: number, topY: number, rounded: boolean) {
  const height = bottomY - topY;
  if (height < 0.5) return '';
  const r = rounded ? Math.min(4, width / 2, height) : 0;
  return `M${x},${bottomY} V${topY + r} Q${x},${topY} ${x + r},${topY} H${x + width - r} Q${x + width},${topY} ${x + width},${topY + r} V${bottomY} Z`;
}

const monthKey = (value: string) => { const d = new Date(value); return d.getFullYear() * 12 + d.getMonth(); };
const monthLabel = (key: number, withYear: boolean) => new Date(Math.floor(key / 12), key % 12, 1).toLocaleDateString(undefined, withYear ? { month: 'short', year: 'numeric' } : { month: 'short' });

export const ProfitHistoryChart: React.FC<{ rows: InvestorDistribution[]; currency: string }> = ({ rows, currency }) => {
  const [hover, setHover] = useState<number | null>(null);
  const months = useMemo(() => {
    const keys = rows.map((row) => monthKey(row.earnedAt));
    const last = Math.max(...keys);
    const first = Math.max(Math.min(...keys), last - MAX_MONTHS + 1);
    const list = Array.from({ length: last - first + 1 }, (_, index) => ({ key: first + index, paid: 0, waiting: 0 }));
    for (const row of rows) {
      const month = list[monthKey(row.earnedAt) - first];
      if (!month) continue;
      if (row.paid) month.paid += row.amount; else month.waiting += row.amount;
    }
    return list;
  }, [rows]);

  const max = Math.max(...months.map((month) => month.paid + month.waiting), 0);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step || step;
  const y = (value: number) => PAD.top + ((top - value) / top) * (H - PAD.top - PAD.bottom);
  const ticks: number[] = [];
  for (let value = 0; value <= top + step / 2; value += step) ticks.push(value);
  const slot = (W - PAD.left - PAD.right) / months.length;
  const barWidth = Math.min(36, slot * 0.6);
  const baseY = y(0);
  // Name the months that have profit (at most about 8, so the labels never collide).
  const withProfit = months.map((month, index) => (month.paid + month.waiting > 0 ? index : -1)).filter((index) => index >= 0);
  const labelEvery = Math.ceil(withProfit.length / 8);
  const labelledList = withProfit.filter((_, position) => (withProfit.length - 1 - position) % labelEvery === 0);
  const labelled = new Set(labelledList);
  // A label shows its year when it is the first label or the year has changed since the previous label.
  const showsYear = new Set(labelledList.filter((index, position) => position === 0 || Math.floor(months[index].key / 12) !== Math.floor(months[labelledList[position - 1]].key / 12)));
  const latest = months.map((month) => month.paid + month.waiting > 0).lastIndexOf(true);
  const money = (value: number) => formatProjectMoney(value, currency);

  return (
    <figure className="space-y-2">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-slate-700">Profit earned by month ({currency})</span>
        <span className="flex items-center gap-3 text-slate-600">
          <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: PAID }} />Paid to your bank</span>
          <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: WAITING }} />Waiting for payout</span>
        </span>
      </figcaption>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`Profit earned by month: ${months.filter((month) => month.paid + month.waiting > 0).map((month) => `${monthLabel(month.key, true)} ${money(month.paid + month.waiting)}`).join('; ')}`} onMouseLeave={() => setHover(null)}>
          {ticks.map((value) => (
            <g key={value}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(value)} y2={y(value)} stroke={value === 0 ? MUTED : GRID} strokeWidth={value === 0 ? 1 : 0.75} />
              <text x={PAD.left - 8} y={y(value)} textAnchor="end" dominantBaseline="middle" fontSize={10} fill={MUTED}>{shortMoney(value, currency)}</text>
            </g>
          ))}
          {months.map((month, index) => {
            const x = PAD.left + slot * index + (slot - barWidth) / 2;
            const paidTop = y(month.paid);
            // 2px surface gap between the paid and waiting parts.
            const waitingBottom = month.paid > 0 ? paidTop - 2 : baseY;
            const waitingTop = Math.min(y(month.paid + month.waiting), waitingBottom);
            const total = month.paid + month.waiting;
            return (
              <g key={month.key}>
                {hover === index && <rect x={PAD.left + slot * index + 1} y={PAD.top} width={slot - 2} height={H - PAD.top - PAD.bottom} fill="#f1f5f9" />}
                <path d={segmentPath(x, barWidth, baseY, paidTop, month.waiting === 0)} fill={PAID} />
                {month.waiting > 0 && <path d={segmentPath(x, barWidth, waitingBottom, waitingTop, true)} fill={WAITING} />}
                {labelled.has(index) && <text x={x + barWidth / 2} y={H - 10} textAnchor="middle" fontSize={10} fill={MUTED}>{monthLabel(month.key, showsYear.has(index))}</text>}
                {/* One direct label: the latest month's total. */}
                {index === latest && hover === null && <text x={x + barWidth / 2} y={y(total) - 5} textAnchor="middle" fontSize={10} fontWeight={700} fill={INK}>{shortMoney(total, currency)}</text>}
                <rect x={PAD.left + slot * index} y={PAD.top} width={slot} height={H - PAD.top - PAD.bottom} fill="#ffffff" fillOpacity={0} onMouseEnter={() => setHover(index)} onFocus={() => setHover(index)} tabIndex={0} aria-label={`${monthLabel(month.key, true)}: paid ${money(month.paid)}, waiting ${money(month.waiting)}`} />
              </g>
            );
          })}
        </svg>
        {hover !== null && months[hover] && (
          <div className="pointer-events-none absolute top-1 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-md text-slate-700 space-y-0.5" style={{ left: `${Math.min(68, Math.max(2, ((PAD.left + slot * hover + slot / 2) / W) * 100 - 14))}%` }}>
            <p className="font-black text-slate-900">{monthLabel(months[hover].key, true)}</p>
            <p className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: PAID }} />Paid <span className="font-mono ml-auto pl-3">{money(months[hover].paid)}</span></p>
            <p className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: WAITING }} />Waiting <span className="font-mono ml-auto pl-3">{money(months[hover].waiting)}</span></p>
            <p className="flex items-center gap-1 border-t border-slate-100 pt-0.5 font-bold">Total <span className="font-mono ml-auto pl-3">{money(months[hover].paid + months[hover].waiting)}</span></p>
          </div>
        )}
      </div>
    </figure>
  );
};
