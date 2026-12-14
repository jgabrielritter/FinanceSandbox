import type { ReactNode } from 'react';
import { cn } from '../cn';

/** A labelled figure. Kept flat (no card chrome) so metric rows read as one statement. */
export function Metric({ label, value, detail, className, emphasis }: { label: string; value: ReactNode; detail?: ReactNode; className?: string; emphasis?: boolean }) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={cn('num font-semibold tracking-tight text-ink', emphasis ? 'text-2xl md:text-3xl' : 'text-xl')}>{value}</dd>
      {detail ? <dd className="text-xs text-muted">{detail}</dd> : null}
    </div>
  );
}

export function MetricRow({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn('grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4', className)}>{children}</dl>;
}
