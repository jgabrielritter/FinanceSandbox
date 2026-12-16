import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router';
import { cn } from './cn';
import { Icon, type IconName } from './Icon';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

const base =
  'inline-flex items-center justify-center gap-2 rounded-[var(--radius-control)] font-medium select-none transition-[background-color,border-color,color] duration-150 disabled:opacity-55 disabled:cursor-not-allowed whitespace-nowrap';
// Pressed buttons change colour only (the `active:` classes; touch screens have no hover). A pressed effect that
// puts the button on its own compositing layer, such as shrinking it or a filter, made WebKit (the app's web
// view on Apple platforms and Linux) lose clicks: the release landed on the page behind the button.
const variants: Record<Variant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover active:bg-primary-hover',
  secondary: 'border border-rule-strong bg-surface text-ink hover:border-primary hover:text-primary active:bg-primary-soft',
  ghost: 'text-primary hover:bg-primary-soft active:bg-primary-soft',
  danger: 'border border-negative text-negative bg-surface hover:bg-negative-soft active:bg-negative-soft',
};
const sizes: Record<Size, string> = {
  sm: 'min-h-9 px-3 text-sm',
  md: 'min-h-11 px-4 text-sm',
};

export function buttonClass(variant: Variant = 'primary', size: Size = 'md', className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', icon, loading, className, children, disabled, type = 'button', ...props },
  ref,
) {
  return (
    <button ref={ref} type={type} className={buttonClass(variant, size, className)} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {loading ? <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" /> : icon ? <Icon name={icon} size={18} /> : null}
      {children}
    </button>
  );
});

export function ButtonLink({ variant = 'primary', size = 'md', icon, className, children, ...props }: LinkProps & { variant?: Variant; size?: Size; icon?: IconName }) {
  return (
    <Link className={buttonClass(variant, size, className)} {...props}>
      {icon ? <Icon name={icon} size={18} /> : null}
      {children}
    </Link>
  );
}
