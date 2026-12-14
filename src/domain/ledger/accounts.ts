import type { Account, AccountClass, AccountKind, EntryDirection } from './types';

export const NORMAL_DEBIT_CLASSES: ReadonlySet<AccountClass> = new Set(['asset', 'expense']);

export function normalSide(accountClass: AccountClass): EntryDirection {
  return NORMAL_DEBIT_CLASSES.has(accountClass) ? 'debit' : 'credit';
}

/** Converts a signed (debit - credit) net amount into the account's natural sign. */
export function toNaturalBalance(accountClass: AccountClass, debitMinusCredit: number): number {
  const natural = normalSide(accountClass) === 'debit' ? debitMinusCredit : -debitMinusCredit;
  return natural === 0 ? 0 : natural;
}

/** Kinds that hold spendable cash and cannot go below zero (no overdraft in this simulation). */
export const CASH_KINDS: ReadonlySet<AccountKind> = new Set(['checking', 'savings', 'cash', 'brokerage_cash', 'retirement_cash']);

/** Kinds the learner can move money between with a transfer. */
export const TRANSFERABLE_KINDS: ReadonlySet<AccountKind> = new Set(['checking', 'savings', 'cash', 'brokerage_cash']);

export const DEBT_KINDS: ReadonlySet<AccountKind> = new Set(['credit_card', 'loan']);

export function isCashAccount(account: Account): boolean {
  return CASH_KINDS.has(account.kind);
}

export function isDebtAccount(account: Account): boolean {
  return DEBT_KINDS.has(account.kind);
}

export function isLearnerFacing(account: Account): boolean {
  return account.scope !== 'system';
}

export const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash on hand',
  brokerage_cash: 'Brokerage cash',
  retirement_cash: 'Retirement cash',
  securities: 'Investments',
  credit_card: 'Credit card',
  loan: 'Loan',
  funding: 'Virtual funding',
  opening_equity: 'Opening balances',
  income: 'Income',
  expense: 'Expense',
};

export function classForKind(kind: AccountKind): AccountClass {
  switch (kind) {
    case 'checking':
    case 'savings':
    case 'cash':
    case 'brokerage_cash':
    case 'retirement_cash':
    case 'securities':
      return 'asset';
    case 'credit_card':
    case 'loan':
      return 'liability';
    case 'funding':
    case 'opening_equity':
      return 'equity';
    case 'income':
      return 'income';
    case 'expense':
      return 'expense';
  }
}
