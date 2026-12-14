import type { AccountView } from '@/domain/identity/summary';
import { formatMoney } from '@/domain/core/money';
import { cn } from '../cn';
import { Icon } from '../Icon';
import { Money } from '../Money';
import { ChallengeTag } from '../Simulated';
import { accountIcon, accountKindLabel, accountTermsLabel } from './accountMeta';

/** Account summary row/card. Balances are passed in from ledger projections only. */
export function AccountCard({ view, selected, onSelect, compact }: { view: AccountView; selected?: boolean; onSelect?: () => void; compact?: boolean }) {
  const { account, balance } = view;
  const isDebt = account.class === 'liability';
  const pending = balance.available !== balance.posted && account.class === 'asset';
  const content = (
    <>
      <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-full', isDebt ? 'bg-warning-soft text-warning' : 'bg-primary-soft text-primary')}>
        <Icon name={accountIcon(account)} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col text-left">
        <span className={cn('font-medium text-ink', !compact && 'truncate')}>{account.name}</span>
        <span className={cn('text-xs text-muted', !compact && 'truncate')}>
          {accountKindLabel(account)}
          {account.mask ? ` ••${account.mask}` : ''}
          {accountTermsLabel(account) ? `, ${accountTermsLabel(account)}` : ''}
        </span>
        {account.scope === 'challenge' && !compact ? <ChallengeTag className="mt-1 self-start" /> : null}
      </span>
      <span className="flex flex-col items-end">
        <Money amount={view.totalValue} className="font-semibold text-ink" owed={isDebt} />
        <span className="text-xs text-muted">
          {isDebt ? 'owed' : pending ? `${formatMoney(balance.available)} available` : view.holdingsValue > 0 ? 'cash + holdings' : 'available'}
        </span>
      </span>
    </>
  );
  const classes = cn('flex w-full gap-3', compact ? 'items-start' : 'items-center', 'rounded-[var(--radius-control)] px-3 py-3 transition-colors duration-150', selected ? 'bg-primary-soft' : onSelect ? 'hover:bg-sunken' : '');
  return onSelect ? (
    <button type="button" className={classes} onClick={onSelect} aria-pressed={selected}>
      {content}
    </button>
  ) : (
    <div className={classes}>{content}</div>
  );
}
