import { formatMoney, type Cents } from '@/domain/core/money';
import { cn } from './cn';

interface MoneyProps {
  amount: Cents;
  /** Show +/− and colour for inflow/outflow (sign is always visible, so colour is never the only cue). */
  signed?: boolean;
  /** Treat the amount as money owed (renders as a liability). */
  owed?: boolean;
  compact?: boolean;
  className?: string;
}

export function Money({ amount, signed, owed, compact, className }: MoneyProps) {
  const text = formatMoney(amount, { signDisplay: signed ? 'exceptZero' : 'auto', compact });
  const tone = signed ? (amount > 0 ? 'text-positive' : amount < 0 ? 'text-negative' : '') : '';
  const display = signed ? text.replace('-', '−') : text.replace('-', '−');
  return (
    <span className={cn('num', tone, className)}>
      {display}
      {owed ? <span className="sr-only"> owed</span> : null}
    </span>
  );
}
