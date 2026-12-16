import { useId, useState } from 'react';
import { formatMoney, parseMoney, toDecimalString, type Cents } from '@/domain/core/money';
import type { AllocationCategory } from '@/domain/learning/exercises/firstPaycheck';
import { MAX_PLAN_LINE } from '@/domain/learning/exercises/validateSubmission';
import { cn } from '@/ui/cn';

/** Money input bound to a cents value; invalid text is reported, never coerced silently. */
export function CentsInput({ label, value, onChange, hint, className }: { label: string; value: Cents; onChange: (v: Cents) => void; hint?: string; className?: string }) {
  const [text, setText] = useState(value ? toDecimalString(value) : '');
  const [error, setError] = useState<string>();
  const id = useId();
  // Sync when the value changes from outside (e.g. "Revise this plan"), keeping what the learner typed otherwise.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    if (parseMoney(text || '0') !== value) setText(value ? toDecimalString(value) : '');
  }
  const handle = (next: string) => {
    setText(next);
    const parsed = parseMoney(next === '' ? '0' : next);
    if (parsed === null || parsed < 0) return setError('Enter an amount of $0.00 or more');
    if (parsed > MAX_PLAN_LINE) return setError(`Enter an amount up to ${formatMoney(MAX_PLAN_LINE)}`);
    setError(undefined);
    onChange(parsed);
  };
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink">{label}</label>
      {hint ? <p id={`${id}-hint`} className="text-sm text-muted">{hint}</p> : null}
      <div className="relative max-w-40">
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted" aria-hidden="true">$</span>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          placeholder="0.00"
          onChange={(e) => handle(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn('num min-h-11 w-full rounded-[var(--radius-control)] border bg-surface py-2 pr-3 pl-7 text-right text-ink hover:border-primary', error ? 'border-negative' : 'border-rule-strong')}
        />
      </div>
      {error ? <p id={`${id}-err`} className="text-sm text-negative">{error}</p> : null}
    </div>
  );
}

/** A category with fixed quotes (housing, transport) offers them as choices plus a custom amount. */
export function OptionPicker({ category, value, onChange }: { category: AllocationCategory; value: Cents; onChange: (v: Cents) => void }) {
  const options = category.options ?? [];
  const matched = options.find((o) => o.amount === value);
  const [custom, setCustom] = useState(value > 0 && !matched);
  const name = useId();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-ink">{category.label}</legend>
      <p className="text-sm text-muted">{category.description}</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {options.map((o) => {
          const checked = !custom && value === o.amount;
          return (
            <label key={o.label} className={cn('flex cursor-pointer flex-col gap-0.5 rounded-[var(--radius-control)] border p-3 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus', checked ? 'border-primary bg-primary-soft' : 'border-rule hover:border-rule-strong')}>
              <span className="flex items-center gap-2">
                <input type="radio" name={name} checked={checked} onChange={() => { setCustom(false); onChange(o.amount); }} className="size-4 accent-[var(--primary)]" />
                <span className="text-sm font-medium text-ink">{o.label}</span>
              </span>
              <span className="num pl-6 text-ink">{formatMoney(o.amount)}/mo</span>
              <span className="pl-6 text-xs text-muted">{o.note}</span>
            </label>
          );
        })}
      </div>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="radio" name={name} checked={custom} onChange={() => setCustom(true)} className="size-4 accent-[var(--primary)]" />
        Enter a different amount
      </label>
      {custom ? <CentsInput label={`Custom monthly amount for ${category.label.toLowerCase()}`} value={value} onChange={onChange} /> : null}
    </fieldset>
  );
}
