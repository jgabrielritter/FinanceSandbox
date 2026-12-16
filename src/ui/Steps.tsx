import { cn } from './cn';
import { Icon } from './Icon';

/** Ordered progress through a multi-step exercise. */
export function Steps({ steps, current, onSelect, maxReachable, label = 'Exercise steps' }: { steps: string[]; current: number; onSelect?: (index: number) => void; maxReachable: number; label?: string }) {
  return (
    <nav aria-label={label}>
      <p className="mb-1 text-sm text-ink sm:hidden" aria-hidden="true">Step {current + 1} of {steps.length}: <span className="font-semibold">{steps[current]}</span></p>
      <ol className="flex gap-1 pb-1">
        {steps.map((label, i) => {
          const state = i < current ? 'done' : i === current ? 'current' : 'todo';
          const reachable = i <= maxReachable;
          return (
            <li key={label} className="min-w-0 flex-1">
              <button
                type="button"
                disabled={!reachable || !onSelect}
                onClick={() => onSelect?.(i)}
                aria-current={state === 'current' ? 'step' : undefined}
                className={cn('flex min-h-6 w-full flex-col justify-center gap-1.5 rounded-[var(--radius-control)] px-1 py-1 text-left disabled:cursor-default', reachable && onSelect && 'hover:bg-sunken')}
              >
                <span className={cn('h-1 w-full rounded-full', state === 'todo' ? 'bg-rule' : 'bg-primary')} />
                <span className={cn('flex items-center gap-1 text-xs max-sm:sr-only', state === 'current' ? 'font-semibold text-ink' : 'text-muted')}>
                  {state === 'done' ? <Icon name="check" size={14} className="text-primary" /> : <span className="num">{i + 1}.</span>}
                  <span className="truncate">{label}</span>
                  <span className="sr-only">{state === 'done' ? '(completed)' : state === 'current' ? '(current step)' : ''}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
