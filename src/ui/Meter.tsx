import { cn } from './cn';

/**
 * Thin progress meter (8px, rounded) with a visible text value elsewhere;
 * state colours always come with a text label from the caller.
 */
export function Meter({ value, max, label, tone = 'primary', className, valueText }: {
  value: number;
  max: number;
  label: string;
  tone?: 'primary' | 'positive' | 'warning' | 'negative' | 'series-1';
  className?: string;
  valueText?: string;
}) {
  const pct = max <= 0 ? 0 : Math.max(0, Math.min(100, (value / max) * 100));
  const tones = { primary: 'bg-primary', positive: 'bg-positive', warning: 'bg-warning', negative: 'bg-negative', 'series-1': 'bg-series-1' };
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      aria-valuetext={valueText}
      className={cn('h-2 w-full overflow-hidden rounded-full bg-sunken', className)}
    >
      <div className={cn('h-full rounded-full transition-[width] duration-500 ease-out', tones[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
}
