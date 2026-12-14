import type { Account } from '@/domain/ledger/types';
import type { IconName } from '../Icon';
import { ACCOUNT_KIND_LABELS } from '@/domain/ledger/accounts';
import { formatRate } from '@/domain/core/money';

export function accountIcon(account: Account): IconName {
  switch (account.kind) {
    case 'checking': return 'bank';
    case 'savings': return 'savings';
    case 'cash': return 'wallet';
    case 'credit_card': return 'card';
    case 'loan': return 'loan';
    default: return 'chart';
  }
}

export function accountKindLabel(account: Account): string {
  return ACCOUNT_KIND_LABELS[account.kind];
}

export function accountTermsLabel(account: Account): string | undefined {
  const terms = account.terms;
  if (!terms) return undefined;
  if (terms.type === 'deposit') return `${formatRate(terms.apyBps)} APY`;
  return `${formatRate(terms.aprBps)} APR`;
}
