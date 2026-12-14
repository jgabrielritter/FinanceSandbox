import { useId, useState, type ReactNode } from 'react';

/**
 * Every chart ships with a caption, a plain-language summary, a legend when
 * it has several series, a data-provenance note and a table view.
 */
export function ChartFrame({ title, summary, legend, note, table, children }: {
  title: string;
  summary: string;
  legend?: Array<{ label: string; color: string }>;
  note?: ReactNode;
  table: ReactNode;
  children: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  const id = useId();
  return (
    <figure className="flex flex-col gap-3" aria-labelledby={`${id}-cap`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <figcaption id={`${id}-cap`} className="text-sm font-medium text-ink">{title}</figcaption>
        <button type="button" className="text-sm font-medium text-primary hover:underline" aria-expanded={showTable} aria-controls={`${id}-table`} onClick={() => setShowTable((v) => !v)}>
          {showTable ? 'Show chart' : 'Show as table'}
        </button>
      </div>
      <p className="sr-only">{summary}</p>
      {legend && legend.length > 1 ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Legend">
          {legend.map((item) => (
            <li key={item.label} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[2px]" style={{ background: item.color }} aria-hidden="true" />
              {item.label}
            </li>
          ))}
        </ul>
      ) : null}
      <div hidden={showTable}>{children}</div>
      <div id={`${id}-table`} hidden={!showTable} className="overflow-x-auto">{table}</div>
      {note ? <p className="text-xs text-muted">{note}</p> : null}
    </figure>
  );
}

export function DataTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: Array<Array<ReactNode>> }) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="border-b border-rule text-left text-muted">
          {columns.map((c, i) => <th key={c} scope="col" className={`py-2 pr-3 font-medium ${i > 0 ? 'text-right' : ''}`}>{c}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r} className="border-b border-rule last:border-0">
            {row.map((cell, i) => i === 0
              ? <th key={i} scope="row" className="py-2 pr-3 text-left font-normal text-ink">{cell}</th>
              : <td key={i} className="num py-2 pr-3 text-right text-ink">{cell}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
