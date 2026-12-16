import { useState } from 'react';
import { CHART_CONTAINER_CLASS, useMeasuredWidth } from './useMeasuredWidth';
import { ChartFrame, DataTable } from './ChartFrame';

export interface BarSeries {
  id: string;
  label: string;
  color: string;
  values: number[];
}

/** Nice round axis maximum for a value. */
function niceMax(value: number): number {
  if (value <= 0) return 1;
  const exponent = 10 ** Math.floor(Math.log10(value));
  const fraction = value / exponent;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * exponent;
}

/** Bar with a 4px rounded data end and a square baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Grouped column chart (one y-axis, values >= 0). Hover or focus a group to
 * read exact values; the same numbers are available as a table.
 */
export function GroupedBarChart({ title, summary, categories, series, format, note }: {
  title: string;
  summary: string;
  categories: string[];
  series: BarSeries[];
  format: (value: number) => string;
  note?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const [containerRef, width] = useMeasuredWidth<HTMLDivElement>();
  const height = 220;
  const pad = { top: 12, right: 8, bottom: 28, left: 64 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const band = plotW / Math.max(1, categories.length);
  const barW = Math.min(28, (band * 0.6) / series.length);
  const gap = 2;
  const groupW = series.length * barW + (series.length - 1) * gap;
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;

  return (
    <ChartFrame
      title={title}
      summary={summary}
      legend={series.map((s) => ({ label: s.label, color: s.color }))}
      note={note}
      table={<DataTable caption={title} columns={['Month', ...series.map((s) => s.label)]} rows={categories.map((c, i) => [c, ...series.map((s) => format(s.values[i] ?? 0))])} />}
    >
      <div ref={containerRef} className={`relative ${CHART_CONTAINER_CLASS}`}>
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block" role="presentation">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="var(--rule)" strokeWidth={t === 0 ? 1.5 : 1} />
              <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--ink-muted)" className="num">{format(t)}</text>
            </g>
          ))}
          {categories.map((category, ci) => {
            const gx = pad.left + band * ci + (band - groupW) / 2;
            const label = `${category}: ${series.map((s) => `${s.label} ${format(s.values[ci] ?? 0)}`).join(', ')}`;
            return (
              <g
                key={category}
                tabIndex={0}
                role="img"
                aria-label={label}
                onMouseEnter={() => setActive(ci)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(ci)}
                onBlur={() => setActive(null)}
                className="outline-none"
              >
                <rect x={pad.left + band * ci} y={pad.top} width={band} height={plotH} fill={active === ci ? 'var(--surface-sunken)' : 'transparent'} />
                {series.map((s, si) => {
                  const v = s.values[ci] ?? 0;
                  const h = Math.max(0, pad.top + plotH - y(v));
                  return <path key={s.id} d={barPath(gx + si * (barW + gap), y(v), barW, h)} fill={s.color} />;
                })}
                <text x={pad.left + band * ci + band / 2} y={height - 8} textAnchor="middle" fontSize="12" fill="var(--ink-muted)">{category}</text>
                {active === ci ? <rect x={pad.left + band * ci + 1} y={pad.top + 1} width={band - 2} height={plotH - 2} fill="none" stroke="var(--focus)" strokeWidth={0} /> : null}
              </g>
            );
          })}
        </svg>
        {active !== null ? (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-40 rounded-[var(--radius-control)] border border-rule bg-raised px-3 py-2 text-xs shadow-[var(--shadow-raised)]"
            style={{ left: `${Math.min(70, ((pad.left + band * active + band) / width) * 100)}%` }}
          >
            <p className="mb-1 font-medium text-ink">{categories[active]}</p>
            {series.map((s) => (
              <p key={s.id} className="flex items-center justify-between gap-3 text-muted">
                <span className="flex items-center gap-1.5"><span className="size-2 rounded-[2px]" style={{ background: s.color }} />{s.label}</span>
                <span className="num text-ink">{format(s.values[active] ?? 0)}</span>
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </ChartFrame>
  );
}
