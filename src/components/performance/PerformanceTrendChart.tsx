import React, { useMemo, useState } from 'react';
import { PerformanceReport } from '../../services/apiClient';
import { formatProjectMoney } from '../sponsor/sponsorMoney';
import { useT } from '../../mobile/i18n';

/**
 * A project's net result (revenue less costs) per quarter, actual against projected, as paired bars on one
 * zero baseline (a loss goes below it). Colours are categorical slots 1 and 2 of the validated default palette
 * (passed the colour checks on the white card); identity is also in the legend and the tooltip, so it is
 * never colour alone. The quarter's full figures stay in the report tables under the chart.
 */
const ACTUAL = '#2a78d6';
const PROJECTED = '#eb6834';
const INK = '#334155';
const MUTED = '#64748b';
const GRID = '#e2e8f0';

const W = 640;
const H = 220;
const PAD = { top: 16, right: 12, bottom: 28, left: 64 };

/** "RM 15k", "RM 1.2m": short enough for an axis. */
function shortMoney(value: number, currency: string) {
  const symbol = currency === 'MYR' ? 'RM' : currency;
  const abs = Math.abs(value);
  const text = abs >= 1_000_000 ? `${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}m` : abs >= 1_000 ? `${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k` : `${Math.round(abs)}`;
  return `${value < 0 ? '−' : ''}${symbol} ${text}`;
}

/** A bar whose data end (away from zero) has 4px rounded corners and whose baseline end is square. */
function barPath(x: number, width: number, zeroY: number, valueY: number) {
  const height = Math.abs(zeroY - valueY);
  if (height < 0.5) return '';
  const r = Math.min(4, width / 2, height);
  if (valueY < zeroY) {
    return `M${x},${zeroY} V${valueY + r} Q${x},${valueY} ${x + r},${valueY} H${x + width - r} Q${x + width},${valueY} ${x + width},${valueY + r} V${zeroY} Z`;
  }
  return `M${x},${zeroY} V${valueY - r} Q${x},${valueY} ${x + r},${valueY} H${x + width - r} Q${x + width},${valueY} ${x + width},${valueY - r} V${zeroY} Z`;
}

/** Round step for gridlines: 1, 2 or 5 times a power of ten. */
function niceStep(range: number) {
  const raw = range / 4;
  const power = 10 ** Math.floor(Math.log10(raw || 1));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
}

export const PerformanceTrendChart: React.FC<{ reports: PerformanceReport[] }> = ({ reports }) => {
  const { t } = useT();
  const [hover, setHover] = useState<number | null>(null);
  const quarters = useMemo(() => [...reports]
    .sort((a, b) => a.year - b.year || a.quarter - b.quarter)
    .map((report) => ({ label: `Q${report.quarter} ${report.year}`, actual: report.revenueActual - report.costActual, projected: report.revenueProjected - report.costProjected })), [reports]);
  const currency = reports[0]?.currency ?? 'MYR';
  const values = quarters.flatMap((quarter) => [quarter.actual, quarter.projected]);
  const step = niceStep(Math.max(...values, 0) - Math.min(...values, 0));
  const top = Math.ceil(Math.max(...values, 0) / step) * step || step;
  const bottom = Math.floor(Math.min(...values, 0) / step) * step;
  const y = (value: number) => PAD.top + ((top - value) / (top - bottom)) * (H - PAD.top - PAD.bottom);
  const ticks: number[] = [];
  for (let value = bottom; value <= top + step / 2; value += step) ticks.push(value);
  const slot = (W - PAD.left - PAD.right) / quarters.length;
  const barWidth = Math.min(28, (slot * 0.6 - 2) / 2);
  const zeroY = y(0);
  const latest = quarters.length - 1;
  const shown = hover ?? null;

  return (
    <figure className="space-y-2">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-slate-700">{t('Net result by quarter (revenue less costs)')}</span>
        <span className="flex items-center gap-3 text-slate-600">
          <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: ACTUAL }} />{t('Actual')}</span>
          <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: PROJECTED }} />{t('Projected')}</span>
        </span>
      </figcaption>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={t('Net result by quarter, actual against projected: {map}', { map: quarters.map((quarter) => `${quarter.label} actual ${formatProjectMoney(quarter.actual, currency)}, projected ${formatProjectMoney(quarter.projected, currency)}`).join('; ') })} onMouseLeave={() => setHover(null)}>
          {ticks.map((value) => (
            <g key={value}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(value)} y2={y(value)} stroke={value === 0 ? MUTED : GRID} strokeWidth={value === 0 ? 1 : 0.75} />
              <text x={PAD.left - 8} y={y(value)} textAnchor="end" dominantBaseline="middle" fontSize={10} fill={MUTED}>{shortMoney(value, currency)}</text>
            </g>
          ))}
          {quarters.map((quarter, index) => {
            const centre = PAD.left + slot * index + slot / 2;
            const actualX = centre - barWidth - 1;
            const projectedX = centre + 1;
            return (
              <g key={quarter.label}>
                {shown === index && <rect x={PAD.left + slot * index + 2} y={PAD.top} width={slot - 4} height={H - PAD.top - PAD.bottom} fill="#f1f5f9" />}
                <path d={barPath(actualX, barWidth, zeroY, y(quarter.actual))} fill={ACTUAL} />
                <path d={barPath(projectedX, barWidth, zeroY, y(quarter.projected))} fill={PROJECTED} />
                <text x={centre} y={H - 10} textAnchor="middle" fontSize={10} fill={MUTED}>{t(quarter.label)}</text>
                {/* One direct label: the latest actual result. */}
                {index === latest && shown === null && <text x={actualX + barWidth / 2} y={quarter.actual >= 0 ? y(quarter.actual) - 5 : y(quarter.actual) + 12} textAnchor="middle" fontSize={10} fontWeight={700} fill={INK}>{shortMoney(quarter.actual, currency)}</text>}
                {/* The whole quarter is the hover target, wider than its bars. */}
                <rect x={PAD.left + slot * index} y={PAD.top} width={slot} height={H - PAD.top - PAD.bottom} fill="#ffffff" fillOpacity={0} onMouseEnter={() => setHover(index)} onFocus={() => setHover(index)} tabIndex={0} aria-label={`${quarter.label}: actual ${formatProjectMoney(quarter.actual, currency)}, projected ${formatProjectMoney(quarter.projected, currency)}`} />
              </g>
            );
          })}
        </svg>
        {shown !== null && quarters[shown] && (
          <div className="pointer-events-none absolute top-1 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-md text-slate-700 space-y-0.5" style={{ left: `${Math.min(70, Math.max(2, ((PAD.left + slot * shown + slot / 2) / W) * 100 - 12))}%` }}>
            <p className="font-black text-slate-900">{t(quarters[shown].label)}</p>
            <p className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: ACTUAL }} />{t('Actual')} <span className="font-mono ml-auto pl-3">{formatProjectMoney(quarters[shown].actual, currency)}</span></p>
            <p className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm" style={{ background: PROJECTED }} />{t('Projected')} <span className="font-mono ml-auto pl-3">{formatProjectMoney(quarters[shown].projected, currency)}</span></p>
          </div>
        )}
      </div>
    </figure>
  );
};
