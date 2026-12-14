import type { SimDate } from '../core/dates';
import type { Account, AccountKind } from './types';
import { classForKind } from './accounts';

/**
 * Shared bookkeeping accounts. They give every posting a balancing side:
 * money entering from outside the simulation (virtual funding, salary),
 * money leaving (spending categories, interest, fees) and opening equity.
 */
export const SYS = {
  funding: 'sys:funding',
  opening: 'sys:opening',
  salary: 'sys:income:salary',
  interestIncome: 'sys:income:interest',
  dividends: 'sys:income:dividends',
  realizedGains: 'sys:income:gains',
  otherIncome: 'sys:income:other',
  interestExpense: 'sys:expense:interest',
  fees: 'sys:expense:fees',
  realizedLosses: 'sys:expense:losses',
} as const;

/** Built-in spending categories (expense accounts) used by banking and budgeting. */
export const SPENDING_CATEGORIES = {
  housing: 'sys:expense:housing',
  utilities: 'sys:expense:utilities',
  groceries: 'sys:expense:groceries',
  transportation: 'sys:expense:transportation',
  dining: 'sys:expense:dining',
  entertainment: 'sys:expense:entertainment',
  subscriptions: 'sys:expense:subscriptions',
  health: 'sys:expense:health',
  personal: 'sys:expense:personal',
  insurance: 'sys:expense:insurance',
  other: 'sys:expense:other',
} as const;

type SystemDefinition = { id: string; name: string; kind: AccountKind; category?: string };

const DEFINITIONS: SystemDefinition[] = [
  { id: SYS.funding, name: 'Virtual funds issued', kind: 'funding' },
  { id: SYS.opening, name: 'Opening balances', kind: 'opening_equity' },
  { id: SYS.salary, name: 'Salary & wages', kind: 'income', category: 'salary' },
  { id: SYS.interestIncome, name: 'Interest earned', kind: 'income', category: 'interest' },
  { id: SYS.dividends, name: 'Dividends', kind: 'income', category: 'dividends' },
  { id: SYS.realizedGains, name: 'Realized investment gains', kind: 'income', category: 'gains' },
  { id: SYS.otherIncome, name: 'Other income', kind: 'income', category: 'other' },
  { id: SYS.interestExpense, name: 'Interest charges', kind: 'expense', category: 'interest' },
  { id: SYS.fees, name: 'Fees', kind: 'expense', category: 'fees' },
  { id: SYS.realizedLosses, name: 'Realized investment losses', kind: 'expense', category: 'losses' },
  { id: SPENDING_CATEGORIES.housing, name: 'Housing', kind: 'expense', category: 'housing' },
  { id: SPENDING_CATEGORIES.utilities, name: 'Utilities', kind: 'expense', category: 'utilities' },
  { id: SPENDING_CATEGORIES.groceries, name: 'Groceries', kind: 'expense', category: 'groceries' },
  { id: SPENDING_CATEGORIES.transportation, name: 'Transportation', kind: 'expense', category: 'transportation' },
  { id: SPENDING_CATEGORIES.dining, name: 'Dining out', kind: 'expense', category: 'dining' },
  { id: SPENDING_CATEGORIES.entertainment, name: 'Entertainment', kind: 'expense', category: 'entertainment' },
  { id: SPENDING_CATEGORIES.subscriptions, name: 'Subscriptions', kind: 'expense', category: 'subscriptions' },
  { id: SPENDING_CATEGORIES.health, name: 'Health', kind: 'expense', category: 'health' },
  { id: SPENDING_CATEGORIES.personal, name: 'Personal & shopping', kind: 'expense', category: 'personal' },
  { id: SPENDING_CATEGORIES.insurance, name: 'Insurance', kind: 'expense', category: 'insurance' },
  { id: SPENDING_CATEGORIES.other, name: 'Other spending', kind: 'expense', category: 'other' },
];

export function systemAccounts(openedOn: SimDate): Account[] {
  return DEFINITIONS.map((d) => ({
    id: d.id,
    name: d.name,
    class: classForKind(d.kind),
    kind: d.kind,
    scope: 'system' as const,
    status: 'open' as const,
    currency: 'USD' as const,
    openedOn,
    ...(d.category ? { category: d.category } : {}),
  }));
}

const NON_SPENDING_EXPENSES: ReadonlySet<string> = new Set([SYS.interestExpense, SYS.fees, SYS.realizedLosses]);

/** Expense accounts that represent everyday spending (excludes interest, fees, investment losses). */
export function isSpendingCategory(accountId: string): boolean {
  if (accountId.startsWith('cat:')) return true;
  return accountId.startsWith('sys:expense:') && !NON_SPENDING_EXPENSES.has(accountId);
}
