import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { CHART_CONTAINER_CLASS, useMeasuredWidth } from './useMeasuredWidth';
import { ChartFrame, DataTable } from './ChartFrame';

export interface LinePoint {
  label: string;
  value: number;
}

/**
 * Single-series line: a step line from zero for running balances, or (with
 * `shape="line"`) a straight-segment line scaled to its own range, for prices.
 * Pointer or arrow keys move a crosshair; the full series is available as a
 * table.
 */
export function BalanceLineChart({ title, summary, points, format, color = 'var(--series-1)', note, shape = 'step', columns = ['Transaction', 'Balance after'], reference }: {
  title: string;
  summary: string;
  points: LinePoint[];
  format: (v: number) => string;
  color?: string;
  note?: string;
  shape?: 'step' | 'line';
  columns?: [string, string];
  /** A second, dashed series on the same scale (for example, money added), one value per point. */
  reference?: { name: string; values: number[]; color?: string };
}) {
  const [active, setActive] = useState<number | null>(null);
  const [containerRef, width] = useMeasuredWidth<HTMLDivElement>();
  const height = 180;
  const pad = { top: 12, right: 12, bottom: 24, left: 64 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const values = [...points.map((p) => p.value), ...(reference?.values ?? [])];
  const refColor = reference?.color ?? 'var(--ink-muted)';
  const low = Math.min(...values);
  const high = Math.max(...values);
  const margin = Math.max(1, Math.round((high - low) * 0.08));
  const min = shape === 'line' ? Math.max(0, low - margin) : Math.min(0, low);
  const max = shape === 'line' ? high + margin : Math.max(1, high);
  const x = (i: number) => pad.left + (points.length <= 1 ? plotW : (i / (points.length - 1)) * plotW);
  const y = (v: number) => pad.top + plotH - ((v - min) / (max - min)) * plotH;
  const path = shape === 'line'
    ? points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('')
    : points.map((p, i) => `${i === 0 ? 'M' : 'H'}${x(i).toFixed(1)}${i === 0 ? `,${y(p.value).toFixed(1)}` : `V${y(p.value).toFixed(1)}`}`).join('');
  const refPath = reference ? reference.values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('') : '';
  const tableColumns = reference ? [...columns, reference.name] : columns;
  const tableRows = points.map((p, i) => (reference ? [p.label, format(p.value), format(reference.values[i] ?? 0)] : [p.label, format(p.value)]));

  const onPointer = (event: PointerEvent<SVGRectElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    setActive(Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1)))));
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowRight') setActive((a) => Math.min(points.length - 1, (a ?? -1) + 1));
    if (event.key === 'ArrowLeft') setActive((a) => Math.max(0, (a ?? points.length) - 1));
  };
  const current = active !== null ? points[active] : undefined;

  return (
    <ChartFrame title={title} summary={summary} note={note} table={<DataTable caption={title} columns={tableColumns} rows={tableRows} />}>
      {points.length < 2 ? (
        <p className="text-sm text-muted">Not enough activity to chart yet.</p>
      ) : (
        <div ref={containerRef} className={`relative ${CHART_CONTAINER_CLASS}`}>
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block touch-none" tabIndex={0} role="img" aria-label={`${title}. Use left and right arrow keys to read values.`} onKeyDown={onKey} onBlur={() => setActive(null)}>
            {[min, (min + max) / 2, max].map((t) => (
              <g key={t}>
                <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--rule)" />
                <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--ink-muted)">{format(t)}</text>
              </g>
            ))}
            {reference ? <path d={refPath} fill="none" stroke={refColor} strokeWidth={1.5} strokeDasharray="5 4" strokeLinejoin="round" /> : null}
            <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {current && active !== null ? (
              <g>
                <line x1={x(active)} x2={x(active)} y1={pad.top} y2={pad.top + plotH} stroke="var(--rule-strong)" strokeDasharray="3 3" />
                <circle cx={x(active)} cy={y(current.value)} r={4.5} fill={color} stroke="var(--surface)" strokeWidth={2} />
              </g>
            ) : null}
            <rect x={pad.left} y={pad.top} width={plotW} height={plotH} fill="transparent" onPointerMove={onPointer} onPointerLeave={() => setActive(null)} />
          </svg>
          {current && active !== null ? (
            <div aria-live="polite" className="pointer-events-none absolute top-0 rounded-[var(--radius-control)] border border-rule bg-raised px-3 py-2 text-xs shadow-[var(--shadow-raised)]" style={{ left: `${Math.min(65, (x(active) / width) * 100)}%` }}>
              <p className="max-w-48 truncate text-muted">{current.label}</p>
              <p className="num font-medium text-ink">{format(current.value)}</p>
              {reference ? <p className="num text-muted">{reference.name}: {format(reference.values[active] ?? 0)}</p> : null}
            </div>
          ) : null}
        </div>
      )}
      {reference && points.length >= 2 ? (
        <p className="mt-2 flex flex-wrap gap-4 text-xs text-muted">
          <span className="flex items-center gap-1.5"><svg width="18" height="6" aria-hidden="true"><line x1="0" x2="18" y1="3" y2="3" stroke={color} strokeWidth="2" /></svg>{columns[1]}</span>
          <span className="flex items-center gap-1.5"><svg width="18" height="6" aria-hidden="true"><line x1="0" x2="18" y1="3" y2="3" stroke={refColor} strokeWidth="1.5" strokeDasharray="5 4" /></svg>{reference.name}</span>
        </p>
      ) : null}
    </ChartFrame>
  );
}
