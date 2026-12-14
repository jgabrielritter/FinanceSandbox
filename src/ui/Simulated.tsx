import { cn } from './cn';

/**
 * The "specimen" stamp: like the overprint on sample banknotes and cheques,
 * it marks every figure in Finance Sandbox as simulated.
 */
export function SpecimenStamp({ label = 'Simulated', className, animate }: { label?: string; className?: string; animate?: boolean }) {
  return (
    <span
      className={cn(
        'stamp-mark inline-flex -rotate-4 items-center rounded-[4px] border-2 border-stamp px-2 py-0.5 font-serif text-sm font-semibold tracking-wide text-stamp',
        animate && 'animate-stamp',
        className,
      )}
    >
      {label}
    </span>
  );
}

/** Small inline label for individual simulated values and sections. */
export function SimulatedTag({ children = 'Simulated', className }: { children?: React.ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-[var(--radius-chip)] bg-stamp-soft px-2 py-0.5 text-xs font-medium text-stamp', className)}>
      <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><circle cx="4" cy="4" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 1.2" /></svg>
      {children}
    </span>
  );
}

export function ChallengeTag({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-[var(--radius-chip)] border border-dashed border-stamp px-2 py-0.5 text-xs font-medium text-stamp', className)}>
      Challenge account · isolated
    </span>
  );
}
