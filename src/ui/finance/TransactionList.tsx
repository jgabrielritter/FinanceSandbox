import { formatDate } from '@/domain/core/dates';
import { accountChange, displayFlow } from '@/domain/identity/summary';
import type { LedgerState, LedgerTransaction } from '@/domain/ledger/types';
import { cn } from '../cn';
import { Icon, type IconName } from '../Icon';
import { Badge } from '../Layout';
import { Money } from '../Money';

const TYPE_LABELS: Record<LedgerTransaction['type'], string> = {
  opening_balance: 'Opening balance',
  deposit: 'Deposit',
  withdrawal: 'Withdrawal',
  transfer: 'Transfer',
  income: 'Income',
  expense: 'Purchase',
  bill_payment: 'Bill payment',
  credit_card_payment: 'Card payment',
  loan_payment: 'Loan payment',
  interest_earned: 'Interest earned',
  interest_charged: 'Interest charged',
  dividend: 'Dividend',
  fee: 'Fee',
  investment_buy: 'Buy',
  investment_sell: 'Sell',
  reversal: 'Reversal',
};

export function transactionTypeLabel(type: LedgerTransaction['type']): string {
  return TYPE_LABELS[type];
}

function iconFor(t: LedgerTransaction, direction: 'in' | 'out' | 'internal'): IconName {
  if (t.type === 'reversal') return 'undo';
  if (t.type === 'bill_payment') return 'receipt';
  if (direction === 'internal') return 'transfer';
  return direction === 'in' ? 'in' : 'out';
}

export function StatusBadge({ transaction }: { transaction: LedgerTransaction }) {
  if (transaction.status === 'pending') return <Badge tone="warning"><Icon name="clock" size={12} />Scheduled {formatDate(transaction.effectiveDate, 'short')}</Badge>;
  if (transaction.status === 'voided') return <Badge tone="neutral"><Icon name="close" size={12} />{transaction.voidedReason?.startsWith('Returned') ? 'Returned' : 'Cancelled'}</Badge>;
  return null;
}

/**
 * Transaction history table. With `accountId`, amounts show the change to that
 * account; otherwise they show the learner-level flow (in / out / internal).
 */
export function TransactionList({ ledger, transactions, accountId, onSelect, caption, highlightId }: {
  ledger: LedgerState;
  transactions: LedgerTransaction[];
  accountId?: string;
  onSelect?: (t: LedgerTransaction) => void;
  caption: string;
  highlightId?: string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-rule text-left text-xs text-muted">
            <th scope="col" className="py-2 pr-3 font-medium">Date</th>
            <th scope="col" className="py-2 pr-3 font-medium">Description</th>
            <th scope="col" className="hidden py-2 pr-3 font-medium sm:table-cell">Type</th>
            <th scope="col" className="py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((t) => {
            const flow = displayFlow(ledger, t);
            const amount = accountId ? accountChange(ledger, t, accountId) : flow.amount;
            const direction = accountId ? (amount > 0 ? 'in' : amount < 0 ? 'out' : 'internal') : flow.direction;
            const isDebtAccount = accountId ? ledger.accounts[accountId]?.class === 'liability' : false;
            return (
              <tr key={t.id} className={cn('border-b border-rule last:border-0', t.status !== 'posted' && 'text-muted', highlightId === t.id && 'animate-flash')}>
                <td className="num py-2.5 pr-3 align-top whitespace-nowrap text-muted">{formatDate(t.effectiveDate, 'short')}</td>
                <td className="py-2.5 pr-3 align-top">
                  {onSelect ? (
                    <button type="button" onClick={() => onSelect(t)} className="flex items-start gap-2 text-left hover:underline">
                      <Icon name={iconFor(t, direction)} size={16} className="mt-0.5 shrink-0 text-muted" />
                      <span className={cn('text-ink', t.status === 'voided' && 'line-through decoration-faint')}>{t.description}</span>
                    </button>
                  ) : (
                    <span className="flex items-start gap-2">
                      <Icon name={iconFor(t, direction)} size={16} className="mt-0.5 shrink-0 text-muted" />
                      <span className={cn('text-ink', t.status === 'voided' && 'line-through decoration-faint')}>{t.description}</span>
                    </span>
                  )}
                  <span className="mt-1 flex flex-wrap gap-1 pl-6"><StatusBadge transaction={t} /></span>
                </td>
                <td className="hidden py-2.5 pr-3 align-top text-muted sm:table-cell">{transactionTypeLabel(t.type)}</td>
                <td className="py-2.5 text-right align-top whitespace-nowrap">
                  {direction === 'internal' ? (
                    <span className="num text-ink"><Money amount={Math.abs(amount)} /><span className="sr-only"> moved between your accounts</span></span>
                  ) : isDebtAccount ? (
                    <span className="num text-ink">{amount > 0 ? '+' : '−'}<Money amount={Math.abs(amount)} /><span className="sr-only">{amount > 0 ? ' added to amount owed' : ' paid down'}</span></span>
                  ) : (
                    <Money amount={amount} signed />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
