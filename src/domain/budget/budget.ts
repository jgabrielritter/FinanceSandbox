/**
 * Monthly budgeting. A plan is the learner's intention; actuals always come
 * from the ledger. Each budget category points at the ledger account whose
 * activity measures it, so planned-vs-actual can never drift from balances.
 */
import { compareDates, isInMonth, type MonthKey } from '../core/dates';
import { ratioBps, type BasisPoints, type Cents } from '../core/money';
import { SPENDING_CATEGORIES } from '../ledger/systemAccounts';
import type { AccountId, LedgerState } from '../ledger/types';
import { monthlyCashFlow, transactionInScope, type ScopeFilter } from '../identity/summary';

export type BudgetGroup = 'needs' | 'wants' | 'savings' | 'debt';

export type BudgetTarget =
  | { type: 'spending'; accountId: AccountId }
  | { type: 'savings'; accountId: AccountId }
  | { type: 'debt'; accountId: AccountId };

export interface BudgetCategory {
  id: string;
  name: string;
  group: BudgetGroup;
  target: BudgetTarget;
  builtIn: boolean;
}

export interface BudgetLine {
  categoryId: string;
  planned: Cents;
}

export interface BudgetPlan {
  month: MonthKey;
  plannedIncome: Cents;
  lines: BudgetLine[];
  updatedAt: string;
}

export interface BudgetState {
  categories: BudgetCategory[];
  plans: Record<MonthKey, BudgetPlan>;
}

export const GROUP_LABELS: Record<BudgetGroup, string> = {
  needs: 'Needs',
  wants: 'Wants',
  savings: 'Savings',
  debt: 'Debt payments',
};

export const GROUP_ORDER: BudgetGroup[] = ['needs', 'debt', 'savings', 'wants'];

export function defaultSpendingCategories(): BudgetCategory[] {
  const spend = (id: string, name: string, group: BudgetGroup, accountId: AccountId): BudgetCategory => ({ id, name, group, target: { type: 'spending', accountId }, builtIn: true });
  return [
    spend('housing', 'Housing', 'needs', SPENDING_CATEGORIES.housing),
    spend('utilities', 'Utilities', 'needs', SPENDING_CATEGORIES.utilities),
    spend('groceries', 'Groceries', 'needs', SPENDING_CATEGORIES.groceries),
    spend('transportation', 'Transportation', 'needs', SPENDING_CATEGORIES.transportation),
    spend('insurance', 'Insurance', 'needs', SPENDING_CATEGORIES.insurance),
    spend('health', 'Health', 'needs', SPENDING_CATEGORIES.health),
    spend('dining', 'Dining out', 'wants', SPENDING_CATEGORIES.dining),
    spend('entertainment', 'Entertainment', 'wants', SPENDING_CATEGORIES.entertainment),
    spend('subscriptions', 'Subscriptions', 'wants', SPENDING_CATEGORIES.subscriptions),
    spend('personal', 'Personal & shopping', 'wants', SPENDING_CATEGORIES.personal),
    spend('other', 'Other spending', 'wants', SPENDING_CATEGORIES.other),
  ];
}

export type LineStatus = 'on_track' | 'near_limit' | 'over' | 'unplanned' | 'not_started';

export interface BudgetLineView {
  category: BudgetCategory;
  planned: Cents;
  actual: Cents;
  remaining: Cents;
  utilizationBps: BasisPoints;
  status: LineStatus;
}

export interface BudgetGroupView {
  group: BudgetGroup;
  planned: Cents;
  actual: Cents;
  lines: BudgetLineView[];
}

export interface BudgetView {
  month: MonthKey;
  plannedIncome: Cents;
  actualIncome: Cents;
  totalPlanned: Cents;
  totalActual: Cents;
  /** plannedIncome - totalPlanned: positive = money not yet given a job; negative = over-allocated. */
  unallocated: Cents;
  plannedSavingsRateBps: BasisPoints;
  /** Actual income minus actual outflows (spending, savings transfers and debt payments). */
  actualCashFlow: Cents;
  groups: BudgetGroupView[];
  /** Spending in categories with no plan line this month. */
  unplannedSpending: Array<{ accountId: AccountId; name: string; amount: Cents }>;
}

/** Ledger-measured activity for one category in a month. */
export function categoryActual(ledger: LedgerState, filter: ScopeFilter, month: MonthKey, target: BudgetTarget): Cents {
  let total = 0;
  for (const transaction of ledger.transactions) {
    if (transaction.status !== 'posted' || !isInMonth(transaction.effectiveDate, month)) continue;
    if (!transactionInScope(ledger, transaction, filter)) continue;
    if (target.type === 'debt') {
      // Count the full payment (principal + interest) that left cash for this debt.
      if ((transaction.type === 'loan_payment' || transaction.type === 'credit_card_payment') && transaction.details?.debtAccountId === target.accountId) {
        total += transaction.entries.filter((e) => e.direction === 'credit').reduce((t, e) => t + e.amount, 0);
      }
      continue;
    }
    for (const entry of transaction.entries) {
      if (entry.accountId !== target.accountId) continue;
      const signed = entry.direction === 'debit' ? entry.amount : -entry.amount;
      if (target.type === 'spending') total += signed;
      else if (transaction.type === 'transfer' || transaction.type === 'reversal') total += signed;
    }
  }
  return total;
}

function statusFor(planned: Cents, actual: Cents): LineStatus {
  if (planned === 0) return actual > 0 ? 'unplanned' : 'not_started';
  if (actual > planned) return 'over';
  if (actual === 0) return 'not_started';
  return ratioBps(actual, planned) >= 9000 ? 'near_limit' : 'on_track';
}

export function computeBudgetView(ledger: LedgerState, filter: ScopeFilter, state: BudgetState, month: MonthKey): BudgetView {
  const plan = state.plans[month];
  const plannedByCategory = new Map(plan?.lines.map((l) => [l.categoryId, l.planned]) ?? []);
  const lines: BudgetLineView[] = state.categories.map((category) => {
    const planned = plannedByCategory.get(category.id) ?? 0;
    const actual = categoryActual(ledger, filter, month, category.target);
    return { category, planned, actual, remaining: planned - actual, utilizationBps: planned === 0 ? 0 : ratioBps(actual, planned), status: statusFor(planned, actual) };
  });
  const groups = GROUP_ORDER.map((group) => {
    const groupLines = lines.filter((l) => l.category.group === group);
    return {
      group,
      lines: groupLines,
      planned: groupLines.reduce((t, l) => t + l.planned, 0),
      actual: groupLines.reduce((t, l) => t + l.actual, 0),
    };
  });
  const cashFlow = monthlyCashFlow(ledger, filter, month);
  const trackedSpendingAccounts = new Set(state.categories.filter((c) => c.target.type === 'spending').map((c) => c.target.accountId));
  const unplannedSpending = cashFlow.expensesByCategory.filter((e) => !trackedSpendingAccounts.has(e.accountId));
  const plannedIncome = plan?.plannedIncome ?? 0;
  const totalPlanned = lines.reduce((t, l) => t + l.planned, 0);
  const totalActual = lines.reduce((t, l) => t + l.actual, 0) + unplannedSpending.reduce((t, e) => t + e.amount, 0);
  const plannedSavings = groups.find((g) => g.group === 'savings')?.planned ?? 0;
  return {
    month,
    plannedIncome,
    actualIncome: cashFlow.income,
    totalPlanned,
    totalActual,
    unallocated: plannedIncome - totalPlanned,
    plannedSavingsRateBps: ratioBps(plannedSavings, plannedIncome),
    actualCashFlow: cashFlow.income - totalActual,
    groups,
    unplannedSpending,
  };
}

/** Returns a new plan with one line set; zero removes the line. */
export function setPlanLine(plan: BudgetPlan, categoryId: string, planned: Cents, updatedAt: string): BudgetPlan {
  if (!Number.isSafeInteger(planned) || planned < 0) throw new Error('Planned amount must be non-negative cents');
  const lines = plan.lines.filter((l) => l.categoryId !== categoryId);
  if (planned > 0) lines.push({ categoryId, planned });
  return { ...plan, lines, updatedAt };
}

/** Copies the most recent earlier plan (if any) into a new month. */
export function planForMonth(state: BudgetState, month: MonthKey, updatedAt: string): BudgetPlan {
  const existing = state.plans[month];
  if (existing) return existing;
  const previous = Object.values(state.plans)
    .filter((p) => compareDates(`${p.month}-01`, `${month}-01`) < 0)
    .sort((a, b) => compareDates(`${b.month}-01`, `${a.month}-01`))[0];
  return { month, plannedIncome: previous?.plannedIncome ?? 0, lines: previous ? previous.lines.map((l) => ({ ...l })) : [], updatedAt };
}

export function slugify(name: string): string {
  return name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}
