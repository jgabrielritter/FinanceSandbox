/**
 * Read-only projections of the simulated financial identity. Every figure is
 * derived from ledger entries (and synthetic price observations for holdings);
 * nothing here stores or invents a balance.
 */
import { addMonths, compareDates, isInMonth, monthKey, type MonthKey, type SimDate } from '../core/dates';
import type { Cents } from '../core/money';
import { computeBalances } from '../ledger/ledger';
import { isSpendingCategory } from '../ledger/systemAccounts';
import type { Account, AccountBalance, AccountId, LedgerState, LedgerTransaction } from '../ledger/types';
import { computePositions, extendedValue, type Position } from '../holdings/positions';
import { latestPrice, type PriceObservation } from '../scenarios/marketData';

export type ScopeFilter = { scope: 'profile' } | { scope: 'challenge'; challengeId: string };

export const PROFILE_SCOPE: ScopeFilter = { scope: 'profile' };

export function inScope(account: Account, filter: ScopeFilter): boolean {
  if (filter.scope === 'profile') return account.scope === 'profile';
  return account.scope === 'challenge' && account.challengeId === filter.challengeId;
}

/** The scope a transaction belongs to, derived from the non-system accounts it touches. */
export function transactionScope(ledger: LedgerState, transaction: LedgerTransaction): ScopeFilter | null {
  for (const entry of transaction.entries) {
    const account = ledger.accounts[entry.accountId];
    if (account?.scope === 'challenge' && account.challengeId) return { scope: 'challenge', challengeId: account.challengeId };
  }
  for (const entry of transaction.entries) {
    if (ledger.accounts[entry.accountId]?.scope === 'profile') return PROFILE_SCOPE;
  }
  return null;
}

export function transactionInScope(ledger: LedgerState, transaction: LedgerTransaction, filter: ScopeFilter): boolean {
  const scope = transactionScope(ledger, transaction);
  if (!scope) return false;
  if (scope.scope !== filter.scope) return false;
  return filter.scope === 'profile' || (scope.scope === 'challenge' && scope.challengeId === filter.challengeId);
}

export interface ValuedPosition extends Position {
  price?: PriceObservation;
  marketValue: Cents;
  unrealizedGain: Cents;
}

export interface AccountView {
  account: Account;
  balance: AccountBalance;
  /** Holdings for brokerage/retirement accounts, valued at the latest synthetic price. */
  holdings: ValuedPosition[];
  holdingsValue: Cents;
  /** What the account is worth to the learner: cash + holdings for investment accounts; amount owed for debts. */
  totalValue: Cents;
}

export interface FinancialSnapshot {
  asOf: SimDate;
  accounts: AccountView[];
  cash: Cents;
  checking: Cents;
  savings: Cents;
  investments: Cents;
  investmentCostBasis: Cents;
  unrealizedGain: Cents;
  totalAssets: Cents;
  liabilities: Cents;
  netWorth: Cents;
  pendingOutflows: Cents;
  /** Earliest price observation date used to value holdings (for staleness labels). */
  valuationAsOf?: SimDate;
}

const DISPLAY_ORDER: Account['kind'][] = ['checking', 'savings', 'cash', 'brokerage_cash', 'retirement_cash', 'credit_card', 'loan'];

export function valuePositions(ledger: LedgerState, asOf: SimDate): ValuedPosition[] {
  return computePositions(ledger).map((position) => {
    const price = latestPrice(position.instrumentId, asOf);
    // Without a price observation we fall back to cost basis and say so in the UI.
    const marketValue = price ? extendedValue(position.quantityUnits, price.priceCents) : position.costBasis;
    return { ...position, ...(price ? { price } : {}), marketValue, unrealizedGain: marketValue - position.costBasis };
  });
}

export function financialSnapshot(ledger: LedgerState, filter: ScopeFilter, asOf: SimDate): FinancialSnapshot {
  const balances = computeBalances(ledger);
  const positions = valuePositions(ledger, asOf);
  const accounts = Object.values(ledger.accounts).filter((a) => inScope(a, filter));
  const views: AccountView[] = [];
  let cash = 0;
  let checking = 0;
  let savings = 0;
  let investments = 0;
  let costBasis = 0;
  let liabilities = 0;
  let pendingOutflows = 0;
  let valuationAsOf: SimDate | undefined;

  for (const account of accounts) {
    if (account.kind === 'securities') continue;
    const balance = balances[account.id]!;
    const securityAccounts = accounts.filter((a) => a.kind === 'securities' && a.parentAccountId === account.id).map((a) => a.id);
    const holdings = positions.filter((p) => securityAccounts.includes(p.securitiesAccountId));
    const holdingsValue = holdings.reduce((t, h) => t + h.marketValue, 0);
    for (const h of holdings) {
      costBasis += h.costBasis;
      if (h.price && (!valuationAsOf || compareDates(h.price.asOf, valuationAsOf) < 0)) valuationAsOf = h.price.asOf;
    }
    if (account.class === 'asset') {
      if (balance.available < balance.posted) pendingOutflows += balance.posted - balance.available;
      if (account.kind === 'brokerage_cash' || account.kind === 'retirement_cash') {
        investments += holdingsValue + balance.posted;
      } else {
        cash += balance.posted;
        if (account.kind === 'checking') checking += balance.posted;
        if (account.kind === 'savings') savings += balance.posted;
      }
    } else if (account.class === 'liability') {
      liabilities += balance.posted;
    }
    views.push({ account, balance, holdings, holdingsValue, totalValue: account.class === 'asset' ? balance.posted + holdingsValue : balance.posted });
  }

  views.sort((a, b) => DISPLAY_ORDER.indexOf(a.account.kind) - DISPLAY_ORDER.indexOf(b.account.kind) || a.account.name.localeCompare(b.account.name));
  const totalAssets = cash + investments;
  const investedCash = views.filter((v) => v.account.kind === 'brokerage_cash' || v.account.kind === 'retirement_cash').reduce((t, v) => t + v.balance.posted, 0);
  return {
    asOf,
    accounts: views,
    cash,
    checking,
    savings,
    investments,
    investmentCostBasis: costBasis,
    unrealizedGain: investments - investedCash - costBasis,
    totalAssets,
    liabilities,
    netWorth: totalAssets - liabilities,
    pendingOutflows,
    ...(valuationAsOf ? { valuationAsOf } : {}),
  };
}

export interface CategoryAmount {
  accountId: AccountId;
  name: string;
  amount: Cents;
}

export interface MonthlyCashFlow {
  month: MonthKey;
  income: Cents;
  incomeBySource: CategoryAmount[];
  /** Everyday spending categories. */
  spending: Cents;
  /** Interest charges and fees. */
  financingCosts: Cents;
  expenses: Cents;
  expensesByCategory: CategoryAmount[];
  /** Net transfers into savings accounts. */
  savedToSavings: Cents;
  /** Principal repaid on loans and cards (reduces debt; not an expense). */
  debtPrincipalPaid: Cents;
  /** income - expenses. */
  net: Cents;
}

/** Income and expenses for a calendar month, from posted transactions in scope. */
export function monthlyCashFlow(ledger: LedgerState, filter: ScopeFilter, month: MonthKey): MonthlyCashFlow {
  const income = new Map<AccountId, number>();
  const expenses = new Map<AccountId, number>();
  let savedToSavings = 0;
  let debtPrincipalPaid = 0;
  for (const transaction of ledger.transactions) {
    if (transaction.status !== 'posted' || !isInMonth(transaction.effectiveDate, month)) continue;
    if (transaction.type === 'opening_balance') continue;
    if (!transactionInScope(ledger, transaction, filter)) continue;
    for (const entry of transaction.entries) {
      const account = ledger.accounts[entry.accountId];
      if (!account) continue;
      if (account.class === 'income') {
        income.set(account.id, (income.get(account.id) ?? 0) + (entry.direction === 'credit' ? entry.amount : -entry.amount));
      } else if (account.class === 'expense') {
        expenses.set(account.id, (expenses.get(account.id) ?? 0) + (entry.direction === 'debit' ? entry.amount : -entry.amount));
      } else if (account.kind === 'savings' && inScope(account, filter) && (transaction.type === 'transfer' || (transaction.type === 'reversal'))) {
        savedToSavings += entry.direction === 'debit' ? entry.amount : -entry.amount;
      } else if (account.class === 'liability' && inScope(account, filter) && (transaction.type === 'loan_payment' || transaction.type === 'credit_card_payment')) {
        debtPrincipalPaid += entry.direction === 'debit' ? entry.amount : -entry.amount;
      }
    }
  }
  const toList = (map: Map<AccountId, number>) =>
    [...map.entries()].filter(([, amount]) => amount !== 0).map(([accountId, amount]) => ({ accountId, name: ledger.accounts[accountId]?.name ?? accountId, amount })).sort((a, b) => b.amount - a.amount);
  const expensesByCategory = toList(expenses);
  const spending = expensesByCategory.filter((e) => isSpendingCategory(e.accountId)).reduce((t, e) => t + e.amount, 0);
  const totalExpenses = expensesByCategory.reduce((t, e) => t + e.amount, 0);
  const incomeBySource = toList(income);
  const totalIncome = incomeBySource.reduce((t, e) => t + e.amount, 0);
  return {
    month,
    income: totalIncome,
    incomeBySource,
    spending,
    financingCosts: totalExpenses - spending,
    expenses: totalExpenses,
    expensesByCategory,
    savedToSavings,
    debtPrincipalPaid,
    net: totalIncome - totalExpenses,
  };
}

/** Cash flow for the trailing N months ending with `asOf`'s month. */
export function cashFlowHistory(ledger: LedgerState, filter: ScopeFilter, asOf: SimDate, months: number): MonthlyCashFlow[] {
  const end = monthKey(asOf);
  return Array.from({ length: months }, (_, i) => monthlyCashFlow(ledger, filter, addMonths(end, i - months + 1)));
}

export interface SavingsGoal {
  id: string;
  name: string;
  accountId: AccountId;
  target: Cents;
  targetDate?: SimDate;
  createdOn: SimDate;
}

export interface SavingsGoalProgress {
  goal: SavingsGoal;
  saved: Cents;
  remaining: Cents;
  /** 0..10000 */
  progressBps: number;
}

export function savingsGoalProgress(ledger: LedgerState, goal: SavingsGoal): SavingsGoalProgress {
  const saved = Math.max(0, computeBalances(ledger)[goal.accountId]?.posted ?? 0);
  const progressBps = goal.target <= 0 ? 10_000 : Math.min(10_000, Math.floor((saved * 10_000) / goal.target));
  return { goal, saved, remaining: Math.max(0, goal.target - saved), progressBps };
}

/** Whole months needed to reach a target at a monthly contribution (null if contribution is zero). */
export function monthsToTarget(remaining: Cents, monthlyContribution: Cents): number | null {
  if (remaining <= 0) return 0;
  if (monthlyContribution <= 0) return null;
  return Math.ceil(remaining / monthlyContribution);
}

/** Recent posted and pending transactions in scope, newest first. */
export function recentTransactions(ledger: LedgerState, filter: ScopeFilter, limit = 8): LedgerTransaction[] {
  return ledger.transactions
    .filter((t) => t.type !== 'opening_balance' && transactionInScope(ledger, t, filter))
    .sort((a, b) => compareDates(b.effectiveDate, a.effectiveDate) || b.sequence - a.sequence)
    .slice(0, limit);
}

/** Change in one account's natural balance caused by a transaction (positive = balance went up). */
export function accountChange(ledger: LedgerState, transaction: LedgerTransaction, accountId: AccountId): Cents {
  const account = ledger.accounts[accountId];
  if (!account) return 0;
  let net = 0;
  for (const entry of transaction.entries) {
    if (entry.accountId !== accountId) continue;
    net += entry.direction === 'debit' ? entry.amount : -entry.amount;
  }
  return account.class === 'asset' || account.class === 'expense' ? net : -net;
}

export interface DisplayFlow {
  /** Signed amount from the learner's point of view (negative = money out). */
  amount: Cents;
  direction: 'in' | 'out' | 'internal';
}

/**
 * How a transaction reads in an overview list: money in, money out, or an
 * internal move between the learner's own accounts (shown at its gross amount).
 */
export function displayFlow(ledger: LedgerState, transaction: LedgerTransaction): DisplayFlow {
  let assetNet = 0;
  let liabilityNet = 0;
  let gross = 0;
  for (const entry of transaction.entries) {
    if (entry.direction === 'debit') gross += entry.amount;
    const account = ledger.accounts[entry.accountId];
    if (!account || account.scope === 'system') continue;
    const signed = entry.direction === 'debit' ? entry.amount : -entry.amount;
    if (account.class === 'asset') assetNet += signed;
    if (account.class === 'liability') liabilityNet += signed;
  }
  if (assetNet !== 0) return { amount: assetNet, direction: assetNet > 0 ? 'in' : 'out' };
  if (liabilityNet !== 0) return { amount: liabilityNet, direction: liabilityNet > 0 ? 'in' : 'out' };
  return { amount: gross, direction: 'internal' };
}
