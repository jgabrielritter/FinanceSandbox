import { ChartFrame, DataTable } from './ChartFrame';

export interface Segment {
  label: string;
  value: number;
  color: string;
}

/**
 * Two horizontal segmented bars on one shared scale: what you own vs what you
 * owe. Segments are separated by a 2px surface gap and labelled directly.
 */
export function BalanceSheetBar({ assets, liabilities, format, note }: { assets: Segment[]; liabilities: Segment[]; format: (v: number) => string; note?: string }) {
  const totalAssets = assets.reduce((t, s) => t + Math.max(0, s.value), 0);
  const totalLiabilities = liabilities.reduce((t, s) => t + Math.max(0, s.value), 0);
  const max = Math.max(totalAssets, totalLiabilities, 1);
  const rows: Array<{ label: string; total: number; segments: Segment[] }> = [
    { label: 'Assets (what you own)', total: totalAssets, segments: assets },
    { label: 'Liabilities (what you owe)', total: totalLiabilities, segments: liabilities },
  ];
  const legend = [...assets, ...liabilities].map((s) => ({ label: s.label, color: s.color }));
  return (
    <ChartFrame
      title="Assets and liabilities"
      summary={`Assets ${format(totalAssets)}; liabilities ${format(totalLiabilities)}. ${[...assets, ...liabilities].map((s) => `${s.label} ${format(s.value)}`).join(', ')}.`}
      legend={legend}
      note={note}
      table={<DataTable caption="Assets and liabilities" columns={['Item', 'Amount']} rows={[...assets.map((s) => [s.label, format(s.value)]), ['Total assets', format(totalAssets)], ...liabilities.map((s) => [s.label, format(s.value)]), ['Total liabilities', format(totalLiabilities)]]} />}
    >
      <div className="flex flex-col gap-4">
        {rows.map((row) => (
          <div key={row.label}>
            <div className="mb-1.5 flex justify-between text-sm">
              <span className="text-muted">{row.label}</span>
              <span className="num font-medium text-ink">{format(row.total)}</span>
            </div>
            <div className="flex h-7 gap-[2px]" style={{ width: `${Math.max(2, (row.total / max) * 100)}%` }}>
              {row.segments.filter((s) => s.value > 0).map((s) => (
                <div
                  key={s.label}
                  title={`${s.label}: ${format(s.value)}`}
                  className="h-full rounded-[4px] first:rounded-l-[4px]"
                  style={{ flexGrow: s.value, flexBasis: 0, background: s.color, minWidth: 4 }}
                />
              ))}
            </div>
            <ul className="mt-1.5 flex flex-wrap gap-x-4 text-xs text-muted">
              {row.segments.map((s) => (
                <li key={s.label}><span className="text-ink">{s.label}</span> <span className="num">{format(s.value)}</span></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </ChartFrame>
  );
}
