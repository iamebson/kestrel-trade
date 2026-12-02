import { useState } from 'react';

interface EquityPoint {
  timestamp: number;
  equity: number;
  price: number;
}

interface EquityCurveChartProps {
  points: EquityPoint[];
  initialCapital: number;
}

export function EquityCurveChart({ points, initialCapital }: EquityCurveChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Run a backtest to view the historical equity curve.
      </div>
    );
  }

  const width = 880;
  const height = 230;
  const padLeft = 12;
  const padRight = 76;
  const padTop = 16;
  const padBottom = 26;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  let minEq = Math.min(initialCapital, ...points.map((p) => p.equity));
  let maxEq = Math.max(initialCapital, ...points.map((p) => p.equity));
  const span = Math.max(maxEq - minEq, initialCapital * 0.02);
  minEq -= span * 0.1;
  maxEq += span * 0.1;
  const totalRange = maxEq - minEq || 1;

  const xFor = (idx: number) => padLeft + (idx / Math.max(1, points.length - 1)) * chartW;
  const yFor = (val: number) => padTop + ((maxEq - val) / totalRange) * chartH;

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${xFor(idx).toFixed(1)} ${yFor(pt.equity).toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${xFor(points.length - 1).toFixed(1)} ${(padTop + chartH).toFixed(
    1
  )} L ${xFor(0).toFixed(1)} ${(padTop + chartH).toFixed(1)} Z`;

  const baselineY = yFor(initialCapital);
  const lastEquity = points[points.length - 1].equity;
  const isGain = lastEquity >= initialCapital;
  const strokeColor = isGain ? '#16A34A' : '#DC2626';
  const fillColor = isGain ? 'rgba(22, 163, 74, 0.08)' : 'rgba(220, 38, 38, 0.08)';

  const activeIdx = hoverIdx !== null && hoverIdx >= 0 && hoverIdx < points.length ? hoverIdx : points.length - 1;
  const activePt = points[activeIdx];
  const diffPct = ((activePt.equity - initialCapital) / initialCapital) * 100;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-3 font-mono tabular-nums">
          <span className="text-slate-900 dark:text-slate-100 font-semibold">
            {new Date(activePt.timestamp).toLocaleString('en-US', {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <span>Equity ${activePt.equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          <span className={diffPct >= 0 ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-red-700 dark:text-red-400 font-medium'}>
            ({diffPct >= 0 ? '+' : ''}{diffPct.toFixed(2)}%)
          </span>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          Baseline ${initialCapital.toLocaleString('en-US', { minimumFractionDigits: 2 })}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none touch-pan-y"
        onMouseLeave={() => setHoverIdx(null)}
        onTouchEnd={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const idx = Math.round(((relX - padLeft) / chartW) * (points.length - 1));
          if (idx >= 0 && idx < points.length) {
            setHoverIdx(idx);
          }
        }}
        onTouchMove={(e) => {
          const touch = e.touches[0];
          if (!touch) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((touch.clientX - rect.left) / rect.width) * width;
          const idx = Math.round(((relX - padLeft) / chartW) * (points.length - 1));
          if (idx >= 0 && idx < points.length) {
            setHoverIdx(idx);
          }
        }}
      >
        {[0, 0.5, 1].map((ratio, idx) => {
          const val = maxEq - ratio * totalRange;
          const y = padTop + ratio * chartH;
          return (
            <g key={idx}>
              <line x1={padLeft} y1={y} x2={width - padRight} y2={y} className="stroke-slate-200 dark:stroke-slate-800" strokeWidth="1" />
              <text
                x={width - padRight + 8}
                y={y + 4}
                className="fill-slate-500 dark:fill-slate-400"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                ${val.toFixed(0)}
              </text>
            </g>
          );
        })}

        <line
          x1={padLeft}
          y1={baselineY}
          x2={width - padRight}
          y2={baselineY}
          className="stroke-slate-400 dark:stroke-slate-600"
          strokeWidth="1"
          strokeDasharray="4 4"
        />

        <path d={areaPath} fill={fillColor} />
        <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2" />

        {hoverIdx !== null && (
          <g>
            <line
              x1={xFor(activeIdx)}
              y1={padTop}
              x2={xFor(activeIdx)}
              y2={height - padBottom}
              className="stroke-slate-900/25 dark:stroke-slate-200/35"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <circle cx={xFor(activeIdx)} cy={yFor(activePt.equity)} r="4" fill={strokeColor} className="stroke-white dark:stroke-slate-900" strokeWidth="1.5" />
          </g>
        )}
      </svg>
    </div>
  );
}
