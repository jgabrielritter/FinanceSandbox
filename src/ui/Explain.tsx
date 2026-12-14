import { useId, useState } from 'react';
import { Link } from 'react-router';
import { getExplanation } from '@/domain/learning/explanations';
import { cn } from './cn';
import { Icon } from './Icon';

/**
 * Contextual explanation that opens inline without losing the learner's place.
 * Follows the What / Why / How / What can go wrong / Try it pattern.
 */
export function Explain({ conceptId, defaultOpen = false, className, compact }: { conceptId: string; defaultOpen?: boolean; className?: string; compact?: boolean }) {
  const explanation = getExplanation(conceptId);
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  if (!explanation) return null;
  return (
    <div className={cn('text-sm', className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className={cn('inline-flex items-center gap-1.5 rounded-[var(--radius-control)] font-medium text-primary hover:underline', compact ? 'text-sm' : 'min-h-9')}
      >
        <Icon name="lightbulb" size={18} />
        {open ? 'Hide explanation' : `Explain: ${explanation.term}`}
      </button>
      <div id={id} hidden={!open} className="mt-2 animate-enter rounded-[var(--radius-control)] border border-rule bg-sunken p-4">
        <p className="font-serif text-base font-semibold text-ink">{explanation.term}</p>
        <dl className="mt-2 grid gap-2">
          {([
            ['What is it?', explanation.what],
            ['Why it matters', explanation.why],
            ['How it works', explanation.how],
            ['What can go wrong', explanation.risks],
          ] as const).map(([term, body]) => (
            <div key={term}>
              <dt className="font-medium text-ink">{term}</dt>
              <dd className="text-muted">{body}</dd>
            </div>
          ))}
        </dl>
        {explanation.tryIt ? (
          <Link to={explanation.tryIt.to} className="mt-3 inline-flex items-center gap-1 font-medium text-primary hover:underline">
            Try it: {explanation.tryIt.label}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
