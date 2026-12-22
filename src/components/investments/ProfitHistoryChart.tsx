import React, { useMemo, useState } from 'react';
import { InvestorDistribution } from '../../services/apiClient';
import { formatProjectMoney } from '../sponsor/sponsorMoney';
import { useT } from '../../mobile/i18n';

/**
 * The investor's profit per distribution period, one stacked bar per period: paid to the bank at the base,
 * still waiting for payout on top.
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
const MAX_PERIODS = 12;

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

/** A period name's place in time, in months ("Q4 2026", "2026 Q4", "H1 2027", "Nov 2026", "2026"), or null if unreadable. */
export function periodMonth(name: string): number | null {
  const quarter = name.match(/\bQ([1-4])\s*[-/ ]?\s*(\d{4})\b/i);
  if (quarter) return Number(quarter[2]) * 12 + (Number(quarter[1]) - 1) * 3;
  const yearQuarter = name.match(/\b(\d{4})\s*[-/ ]?\s*Q([1-4])\b/i);
  if (yearQuarter) return Number(yearQuarter[1]) * 12 + (Number(yearQuarter[2]) - 1) * 3;
  const half = name.match(/\bH([12])\s*[-/ ]?\s*(\d{4})\b/i);
  if (half) return Number(half[2]) * 12 + (Number(half[1]) - 1) * 6;
  const month = name.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{4})\b/i);
  if (month) return Number(month[2]) * 12 + ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(month[1].toLowerCase());
  const year = name.match(/^\s*(\d{4})\s*$/);
  return year ? Number(year[1]) * 12 : null;
}

const earnedMonth = (value: string) => { const d = new Date(value); return d.getFullYear() * 12 + d.getMonth(); };
/** Axis labels stay short; the tooltip has the full name. */
const shortLabel = (name: string) => (name.length > 12 ? `${name.slice(0, 11)}…` : name);

export const ProfitHistoryChart: React.FC<{ rows: InvestorDistribution[]; currency: string }> = ({ rows, currency }) => {
  const { t } = useT();
  const [hover, setHover] = useState<number | null>(null);
  // One bar per period name (the same period across pools is added up), in time order: the period the name
  // reads as, or the month it was first earned when the name has no date in it. The latest MAX_PERIODS are shown.
  const periods = useMemo(() => {
    const byName = new Map<string, { name: string; order: number; paid: number; waiting: number }>();
    for (const row of rows) {
      const name = row.periodName.trim() || t('Unnamed period');
      const period = byName.get(name) ?? { name, order: Infinity, paid: 0, waiting: 0 };
      period.order = Math.min(period.order, periodMonth(name) ?? earnedMonth(row.earnedAt));
      if (row.paid) period.paid += row.amount; else period.waiting += row.amount;
      byName.set(name, period);
    }
    return [...byName.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)).slice(-MAX_PERIODS);
  }, [rows]);

  const max = Math.max(...periods.map((period) => period.paid + period.waiting), 0);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step || step;
  const y = (value: number) => PAD.top + ((top - value) / top) * (H - PAD.top - PAD.bottom);
  const ticks: number[] = [];
  for (let value = 0; value <= top + step / 2; value += step) ticks.push(value);
  const slot = (W - PAD.left - PAD.right) / Math.max(periods.length, 1);
  const barWidth = Math.min(36, slot * 0.6);
  const baseY = y(0);
  // Name at most about 8 periods on the axis (counted back from the latest), so the labels never collide.
  const labelEvery = Math.ceil(periods.length / 8);
  const labelled = (index: number) => (periods.length - 1 - index) % labelEvery === 0;
  const latest = periods.length - 1;
  const money = (value: number) => formatProjectMoney(value, currency);

  return (
    <figure className="space-y-2">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-slate-700">{t('Profit by period ({currency})', { currency })}</span>
        <span className="flex items-center gap-3 text-slate-600">
          <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: PAID }} />{t('Paid to your bank')}</span>
          <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: WAITING }} />{t('Waiting for payout')}</span>
        </span>
      </figcaption>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${t('Profit by period:')} ${periods.map((period) => `${period.name} ${money(period.paid + period.waiting)}`).join('; ')}`} onMouseLeave={() => setHover(null)}>
          {ticks.map((value) => (
            <g key={value}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(value)} y2={y(value)} stroke={value === 0 ? MUTED : GRID} strokeWidth={value === 0 ? 1 : 0.75} />
              <text x={PAD.left - 8} y={y(value)} textAnchor="end" dominantBaseline="middle" fontSize={10} fill={MUTED}>{shortMoney(value, currency)}</text>
            </g>
          ))}
          {periods.map((period, index) => {
            const x = PAD.left + slot * index + (slot - barWidth) / 2;
            const paidTop = y(period.paid);
            // 2px surface gap between the paid and waiting parts.
            const waitingBottom = period.paid > 0 ? paidTop - 2 : baseY;
            const waitingTop = Math.min(y(period.paid + period.waiting), waitingBottom);
            const total = period.paid + period.waiting;
            return (
              <g key={period.name}>
                {hover === index && <rect x={PAD.left + slot * index + 1} y={PAD.top} width={slot - 2} height={H - PAD.top - PAD.bottom} fill="#f1f5f9" />}
                <path d={segmentPath(x, barWidth, baseY, paidTop, period.waiting === 0)} fill={PAID} />
                {period.waiting > 0 && <path d={segmentPath(x, barWidth, waitingBottom, waitingTop, true)} fill={WAITING} />}
                {labelled(index) && <text x={x + barWidth / 2} y={H - 10} textAnchor="middle" fontSize={10} fill={MUTED}>{shortLabel(period.name)}</text>}
                {/* One direct label: the latest period's total. */}
                {index === latest && hover === null && <text x={x + barWidth / 2} y={y(total) - 5} textAnchor="middle" fontSize={10} fontWeight={700} fill={INK}>{shortMoney(total, currency)}</text>}
                <rect x={PAD.left + slot * index} y={PAD.top} width={slot} height={H - PAD.top - PAD.bottom} fill="#ffffff" fillOpacity={0} onMouseEnter={() => setHover(index)} onFocus={() => setHover(index)} tabIndex={0} aria-label={`${period.name}: paid ${money(period.paid)}, waiting ${money(period.waiting)}`} />
              </g>
            );
          })}
        </svg>
        {hover !== null && periods[hover] && (
          <div className="pointer-events-none absolute top-1 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-md text-slate-700 space-y-0.5" style={{ left: `${Math.min(68, Math.max(2, ((PAD.left + slot * hover + slot / 2) / W) * 100 - 14))}%` }}>
            <p className="font-black text-slate-900">{periods[hover].name}</p>
            <p className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: PAID }} />{t('Paid')} <span className="font-mono ml-auto pl-3">{money(periods[hover].paid)}</span></p>
            <p className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: WAITING }} />{t('Waiting')} <span className="font-mono ml-auto pl-3">{money(periods[hover].waiting)}</span></p>
            <p className="flex items-center gap-1 border-t border-slate-100 pt-0.5 font-bold">{t('Total')} <span className="font-mono ml-auto pl-3">{money(periods[hover].paid + periods[hover].waiting)}</span></p>
          </div>
        )}
      </div>
    </figure>
  );
};
