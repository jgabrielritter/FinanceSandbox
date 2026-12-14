import type { ReactNode } from 'react';
import { cn } from './cn';

export function PageHeader({ title, description, actions, meta }: { title: string; description?: ReactNode; actions?: ReactNode; meta?: ReactNode }) {
  return (
    <header className="flex flex-col gap-4 border-b border-rule pb-6 md:flex-row md:items-end md:justify-between">
      <div className="max-w-2xl">
        {meta ? <div className="mb-2 flex flex-wrap items-center gap-2">{meta}</div> : null}
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-ink md:text-4xl">{title}</h1>
        {description ? <p className="mt-2 text-base text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

/** A titled region of a page. Panels are bordered containers; plain sections are just spacing + heading. */
export function Section({ title, description, actions, children, className, variant = 'panel', headingLevel = 2, id }: {
  title?: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  variant?: 'panel' | 'plain' | 'sunken';
  headingLevel?: 2 | 3;
  id?: string;
}) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const headingId = id ? `${id}-heading` : undefined;
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        variant === 'panel' && 'rounded-[var(--radius-panel)] border border-rule bg-surface p-5 md:p-6',
        variant === 'sunken' && 'rounded-[var(--radius-panel)] bg-sunken p-5 md:p-6',
        className,
      )}
    >
      {title || actions ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title ? <Heading id={headingId} className="text-lg font-semibold text-ink">{title}</Heading> : null}
            {description ? <p className="mt-0.5 text-sm text-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function EmptyState({ title, body, action, icon }: { title: string; body: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-[var(--radius-panel)] border border-dashed border-rule-strong p-6">
      {icon}
      <div>
        <p className="font-medium text-ink">{title}</p>
        <p className="mt-1 max-w-prose text-sm text-muted">{body}</p>
      </div>
      {action}
    </div>
  );
}

export function Callout({ tone = 'info', title, children }: { tone?: 'info' | 'caution' | 'success' | 'danger'; title?: string; children: ReactNode }) {
  const tones = {
    info: 'border-primary bg-primary-soft',
    caution: 'border-warning bg-warning-soft',
    success: 'border-positive bg-positive-soft',
    danger: 'border-negative bg-negative-soft',
  };
  return (
    <div className={cn('rounded-[var(--radius-control)] border-l-4 px-4 py-3', tones[tone])}>
      {title ? <p className="font-semibold text-ink">{title}</p> : null}
      <div className="text-sm text-ink">{children}</div>
    </div>
  );
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'positive' | 'negative' | 'warning' | 'primary'; className?: string }) {
  const tones = {
    neutral: 'bg-sunken text-muted',
    positive: 'bg-positive-soft text-positive',
    negative: 'bg-negative-soft text-negative',
    warning: 'bg-warning-soft text-warning',
    primary: 'bg-primary-soft text-primary',
  };
  return <span className={cn('inline-flex items-center gap-1 rounded-[var(--radius-chip)] px-2 py-0.5 text-xs font-medium', tones[tone], className)}>{children}</span>;
}

/** Description list row used for account and transaction details. */
export function DetailList({ items }: { items: Array<[ReactNode, ReactNode]> }) {
  return (
    <dl className="divide-y divide-rule">
      {items.map(([term, value], i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 py-2 text-sm">
          <dt className="text-muted">{term}</dt>
          <dd className="text-right text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
