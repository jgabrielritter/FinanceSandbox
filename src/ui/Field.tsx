import { useId, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from './cn';
import { Icon } from './Icon';

const control =
  'w-full rounded-[var(--radius-control)] border bg-surface px-3 text-base text-ink placeholder:text-faint transition-colors duration-150 hover:border-primary focus-visible:border-primary focus-visible:outline-offset-0 disabled:bg-sunken';

interface FieldShellProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: (ids: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
  className?: string;
  optional?: boolean;
}

/** Visible label, optional hint and an error message wired up with aria-describedby. */
export function FieldShell({ label, hint, error, children, className, optional }: FieldShellProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
        {optional ? <span className="font-normal text-muted"> (optional)</span> : null}
      </label>
      {hint ? <p id={hintId} className="text-sm text-muted">{hint}</p> : null}
      {children({ id, describedBy, invalid: Boolean(error) })}
      {error ? (
        <p id={errorId} className="flex items-start gap-1.5 text-sm text-negative">
          <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

type TextFieldProps = { label: string; hint?: ReactNode; error?: string; optional?: boolean; className?: string; ref?: Ref<HTMLInputElement> } & Omit<InputHTMLAttributes<HTMLInputElement>, 'className'>;

export function TextField({ label, hint, error, optional, className, ...props }: TextFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error} optional={optional} className={className}>
      {({ id, describedBy, invalid }) => (
        <input id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} className={cn(control, 'min-h-11', invalid ? 'border-negative' : 'border-rule-strong')} {...props} />
      )}
    </FieldShell>
  );
}

/** Currency input: plain text with inputmode=decimal; parsing to cents happens in domain code. */
export function MoneyField({ label, hint, error, optional, className, ...props }: TextFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error} optional={optional} className={className}>
      {({ id, describedBy, invalid }) => (
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted" aria-hidden="true">$</span>
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            className={cn(control, 'num min-h-11 pl-7', invalid ? 'border-negative' : 'border-rule-strong')}
            {...props}
          />
        </div>
      )}
    </FieldShell>
  );
}

type SelectFieldProps = { label: string; hint?: ReactNode; error?: string; className?: string; children: ReactNode } & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'>;

export function SelectField({ label, hint, error, className, children, ...props }: SelectFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error} className={className}>
      {({ id, describedBy, invalid }) => (
        <select id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} className={cn(control, 'min-h-11 pr-8', invalid ? 'border-negative' : 'border-rule-strong')} {...props}>
          {children}
        </select>
      )}
    </FieldShell>
  );
}

type TextAreaFieldProps = { label: string; hint?: ReactNode; error?: string; className?: string } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className'>;

export function TextAreaField({ label, hint, error, className, ...props }: TextAreaFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error} className={className}>
      {({ id, describedBy, invalid }) => (
        <textarea id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} className={cn(control, 'min-h-28 py-2', invalid ? 'border-negative' : 'border-rule-strong')} {...props} />
      )}
    </FieldShell>
  );
}

/** A group of radio options rendered as selectable rows. */
export function RadioGroup<T extends string>({
  legend, name, value, options, onChange, hint, error, className,
}: {
  legend: string;
  name: string;
  value: T | undefined;
  options: Array<{ value: T; label: ReactNode; description?: ReactNode }>;
  onChange: (value: T) => void;
  hint?: ReactNode;
  error?: string;
  className?: string;
}) {
  const id = useId();
  return (
    <fieldset className={cn('flex flex-col gap-2', className)} aria-describedby={hint ? `${id}-hint` : undefined}>
      <legend className="mb-1 text-sm font-medium text-ink">{legend}</legend>
      {hint ? <p id={`${id}-hint`} className="text-sm text-muted">{hint}</p> : null}
      {options.map((option) => (
        <label
          key={option.value}
          className={cn(
            'flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border px-3 py-2.5 transition-colors duration-150 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus',
            value === option.value ? 'border-primary bg-primary-soft' : 'border-rule hover:border-rule-strong',
          )}
        >
          <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} className="mt-1 size-4 accent-[var(--primary)]" />
          <span className="flex flex-col">
            <span className="text-sm text-ink">{option.label}</span>
            {option.description ? <span className="text-sm text-muted">{option.description}</span> : null}
          </span>
        </label>
      ))}
      {error ? <p className="text-sm text-negative">{error}</p> : null}
    </fieldset>
  );
}
