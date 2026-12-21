import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from './cn';

/**
 * A horizontally scrolling container for wide tables. While its content
 * overflows (on narrow screens) it becomes a labelled, focusable region so
 * keyboard users can scroll it; otherwise it adds no extra tab stop.
 */
export function ScrollRegion({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOverflows(el.scrollWidth > el.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={cn('relative overflow-x-auto rounded-[var(--radius-control)] focus-visible:outline-3 focus-visible:outline-focus', className)}
      {...(overflows ? { tabIndex: 0, role: 'region', 'aria-label': `${label} (scrolls sideways)` } : {})}
    >
      {children}
    </div>
  );
}
