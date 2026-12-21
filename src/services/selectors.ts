/**
 * Memoised read-only projections of AppState for the UI. Components call
 * these instead of computing anything financial themselves.
 */
import { endOfMonth, monthKey, type MonthKey } from '@/domain/core/dates';
import type { Cents } from '@/domain/core/money';
import { computeBudgetView, type BudgetView } from '@/domain/budget/budget';
import {
  cashFlowHistory,
  financialSnapshot,
  monthlyCashFlow,
  PROFILE_SCOPE,
  recentTransactions,
  savingsGoalProgress,
  type FinancialSnapshot,
  type MonthlyCashFlow,
  type SavingsGoalProgress,
  type ScopeFilter,
} from '@/domain/identity/summary';
import { computeAchievements, computeRecommendations, computeSkillMastery, divisionProgress, type Achievement, type DivisionProgress, type Recommendation, type SkillMastery } from '@/domain/learning/progress';
import { canReverse, computeBalances, reconcile, reversalFor, runningBalances, type ReconciliationReport } from '@/domain/ledger/ledger';
import { accruedLoanInterest } from '@/domain/ledger/processor';
import { cardPaymentsBetween, cardPolicy, cardStatements, projectPayoff, utilization, type CardPolicy, type CardStatement, type PayoffProjection, type Utilization } from '@/domain/credit/statements';
import type { Account, LedgerTransaction } from '@/domain/ledger/types';
import type { AppState } from './appState';

const caches = new WeakMap<AppState, Map<string, unknown>>();

function memo<T>(state: AppState, key: string, compute: () => T): T {
  let cache = caches.get(state);
  if (!cache) {
    cache = new Map();
    caches.set(state, cache);
  }
  if (!cache.has(key)) cache.set(key, compute());
  return cache.get(key) as T;
}

export const selectSnapshot = (state: AppState, filter: ScopeFilter = PROFILE_SCOPE): FinancialSnapshot =>
  memo(state, `snapshot:${JSON.stringify(filter)}`, () => financialSnapshot(state.ledger, filter, state.clock.today));

export const selectCurrentMonth = (state: AppState): MonthKey => monthKey(state.clock.today);

export const selectCashFlow = (state: AppState, month: MonthKey): MonthlyCashFlow =>
  memo(state, `cashflow:${month}`, () => monthlyCashFlow(state.ledger, PROFILE_SCOPE, month));

export const selectCashFlowHistory = (state: AppState, months = 3): MonthlyCashFlow[] =>
  memo(state, `cashflow-history:${months}`, () => cashFlowHistory(state.ledger, PROFILE_SCOPE, state.clock.today, months));

export const selectRecentTransactions = (state: AppState, limit = 8, filter: ScopeFilter = PROFILE_SCOPE): LedgerTransaction[] =>
  memo(state, `recent:${limit}:${JSON.stringify(filter)}`, () => recentTransactions(state.ledger, filter, limit));

export const selectBudgetView = (state: AppState, month: MonthKey): BudgetView =>
  memo(state, `budget:${month}`, () => computeBudgetView(state.ledger, PROFILE_SCOPE, state.budget, month));

export const selectGoals = (state: AppState): SavingsGoalProgress[] =>
  memo(state, 'goals', () => state.goals.map((g) => savingsGoalProgress(state.ledger, g)));

export const selectSkills = (state: AppState): SkillMastery[] => memo(state, 'skills', () => computeSkillMastery(state.learning, state.ledger));

export const selectAchievements = (state: AppState): Achievement[] => memo(state, 'achievements', () => computeAchievements(state.learning));

export const selectRecommendations = (state: AppState): Recommendation[] =>
  memo(state, 'recommendations', () => computeRecommendations(state.learning, { hasBudgetThisMonth: Boolean(state.budget.plans[monthKey(state.clock.today)]?.lines.length), focus: state.profile.focus }));

export const selectDivisionProgress = (state: AppState): DivisionProgress[] => memo(state, 'division-progress', () => divisionProgress(state.learning));

export const selectReconciliation = (state: AppState): ReconciliationReport => memo(state, 'reconcile', () => reconcile(state.ledger));

export const selectProfileAccounts = (state: AppState): Account[] =>
  memo(state, 'profile-accounts', () => selectSnapshot(state).accounts.map((v) => v.account));

/** Accounts a learner can move money with in the banking simulator. */
export const selectBankingAccounts = (state: AppState): Account[] =>
  memo(state, 'banking-accounts', () => selectProfileAccounts(state).filter((a) => ['checking', 'savings', 'cash', 'credit_card', 'loan'].includes(a.kind)));

export const selectSpendingCategories = (state: AppState): Account[] =>
  memo(state, 'spending-categories', () => state.budget.categories.filter((c) => c.target.type === 'spending').map((c) => state.ledger.accounts[c.target.accountId]).filter((a): a is Account => Boolean(a)));

export const selectChallengeIds = (state: AppState): string[] =>
  memo(state, 'challenge-ids', () => [...new Set(Object.values(state.ledger.accounts).filter((a) => a.scope === 'challenge').map((a) => a.challengeId!))]);

/** Whether a transaction can be reversed, and why not, for the transaction detail view. */
export const selectReversibility = (state: AppState, transactionId: string): { allowed: boolean; reason?: string; reversedBy?: string } =>
  memo(state, `reversible:${transactionId}`, () => {
    const transaction = state.ledger.transactions.find((t) => t.id === transactionId);
    if (!transaction) return { allowed: false, reason: 'Transaction not found' };
    const reversedBy = reversalFor(state.ledger, transactionId)?.id;
    const check = canReverse(state.ledger, transaction);
    return check.ok ? { allowed: true } : { allowed: false, reason: check.error.message, ...(reversedBy ? { reversedBy } : {}) };
  });

/** Interest accrued on a loan as of the simulation date (for payoff and payment previews). */
export const selectAccruedInterest = (state: AppState, loanAccountId: string): number =>
  memo(state, `accrued:${loanAccountId}`, () => accruedLoanInterest(state.ledger, loanAccountId, state.clock.today));

/** Account views for challenge (isolated) accounts, grouped by challenge. */
export const selectChallengeAccountViews = (state: AppState) =>
  memo(state, 'challenge-views', () =>
    selectChallengeIds(state).map((challengeId) => ({ challengeId, snapshot: financialSnapshot(state.ledger, { scope: 'challenge', challengeId }, state.clock.today) })));

/** Posted running balance points for an account (oldest first). */
export const selectRunningBalance = (state: AppState, accountId: string) =>
  memo(state, `running:${accountId}`, () => runningBalances(state.ledger, accountId));

/** All transactions touching an account, newest first. */
export const selectAccountTransactions = (state: AppState, accountId: string): LedgerTransaction[] =>
  memo(state, `account-txns:${accountId}`, () =>
    state.ledger.transactions.filter((t) => t.entries.some((e) => e.accountId === accountId)).sort((a, b) => (a.effectiveDate < b.effectiveDate ? 1 : a.effectiveDate > b.effectiveDate ? -1 : b.sequence - a.sequence)));

/**
 * Planned monthly essentials (needs + debt payments) from the most recent
 * budget plan up to the current month; null if nothing has been planned.
 */
export const selectPlannedEssentials = (state: AppState): { month: MonthKey; amount: Cents } | null =>
  memo(state, 'planned-essentials', () => {
    const current = monthKey(state.clock.today);
    const month = Object.keys(state.budget.plans).filter((m) => m <= current).sort().at(-1);
    if (!month) return null;
    const view = selectBudgetView(state, month);
    const amount = view.groups.filter((g) => g.group === 'needs' || g.group === 'debt').reduce((t, g) => t + g.planned, 0);
    return amount > 0 ? { month, amount } : null;
  });

// ----- Credit cards ---------------------------------------------------------------

export interface CardSummary {
  policy: CardPolicy;
  balance: Cents;
  availableCredit: Cents;
  utilization: Utilization;
  /** Most recent closed statement (the carried-in balance if no cycle has closed yet). */
  latest: CardStatement;
  /** Closed statements, newest first. */
  history: CardStatement[];
  paidSinceStatement: Cents;
  /** What is still needed to meet the latest statement's minimum, or 0. */
  minimumRemaining: Cents;
  /** What is still needed to pay the latest statement in full, or 0. */
  statementRemaining: Cents;
  /** Charges (purchases, interest, fees) since the latest statement closed. */
  newCharges: Cents;
  currentCycle: { start: string; close: string };
  /** Payoff of the latest statement balance with no new purchases, for comparison. */
  payoff: { minimumOnly: PayoffProjection; inFull: Cents } | null;
}

/** Everything the card screen shows, derived from the ledger and the card's terms. */
export function selectCardSummary(state: AppState, cardId: string): CardSummary | null {
  const account = state.ledger.accounts[cardId];
  const policy = cardPolicy(account);
  if (!policy) return null;
  const today = state.clock.today;
  const statements = cardStatements(state.ledger, cardId, today);
  const latest = statements.at(-1)!;
  const balance = computeBalances(state.ledger)[cardId]?.posted ?? 0;
  const paidSince = cardPaymentsBetween(state.ledger, cardId, latest.close, today);
  const month = monthKey(today);
  return {
    policy,
    balance,
    availableCredit: Math.max(0, policy.creditLimit - balance),
    utilization: utilization(balance, policy.creditLimit),
    latest,
    // A card that opened with nothing owed has no opening statement worth listing.
    history: statements.filter((st) => !(st.carriedIn && st.closingBalance <= 0)).reverse(),
    paidSinceStatement: paidSince,
    minimumRemaining: Math.max(0, latest.minimumDue - latest.paidByDue),
    statementRemaining: Math.max(0, latest.closingBalance - latest.paidByDue),
    newCharges: balance - latest.closingBalance + paidSince,
    currentCycle: { start: `${month}-01`, close: endOfMonth(month) },
    payoff: latest.closingBalance > 0
      ? { minimumOnly: projectPayoff(latest.closingBalance, policy.aprBps, { type: 'minimum', policy }), inFull: latest.closingBalance }
      : null,
  };
}

