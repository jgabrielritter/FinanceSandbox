/**
 * Pure state transitions for the application. Each takes an AppState and
 * returns a new AppState (or an error). The SimulationApi wraps these with
 * persistence and change notification.
 */
import { addDays, compareDates, daysBetween, endOfMonth, isSimDate, monthKey, type SimDate } from '@/domain/core/dates';
import { daysInMonth } from '@/domain/core/dates';
import { simpleInterest, type Cents } from '@/domain/core/money';
import { fail, ok, type Result } from '@/domain/core/result';
import { classForKind } from '@/domain/ledger/accounts';
import { computeBalances, openAccount, rebuildProjection, reconcile, type PostingContext } from '@/domain/ledger/ledger';
import { processCommand, settleDuePending, type FinancialCommand } from '@/domain/ledger/processor';
import type { LedgerState, LedgerTransaction } from '@/domain/ledger/types';
import { planForMonth, setPlanLine, slugify, type BudgetCategory, type BudgetGroup } from '@/domain/budget/budget';
import { createProfileSeed, PROFILE_ACCOUNTS, SEED_VERSION } from '@/domain/scenarios/profileSeed';
import { emptyLearningState } from '@/domain/learning/progress';
import { estimateTakeHome } from '@/domain/paycheck/takeHome';
import { isFocusArea, type FocusArea } from '@/domain/learning/focus';
import { dueCardCharges } from '@/domain/credit/statements';
import { buildDraft, sameDraftContent, sanitizeDrafts, type DraftInput, type ExerciseDraft } from '@/domain/learning/drafts';
import { emptyInvestingState } from '@/domain/markets/orders';
import { payDistributions, processOpenOrders, type OrderEvent, type PayoutEvent } from './investing';
import { DEFAULT_SETTINGS, SCHEMA_VERSION, type AppState, type AuditEvent, type ExperienceLevel, type LearningMode } from './appState';

export function createInitialState(now: string): AppState {
  const seed = createProfileSeed(now);
  return {
    schemaVersion: SCHEMA_VERSION,
    seedVersion: SEED_VERSION,
    clock: { today: seed.today },
    ledger: seed.ledger,
    budget: seed.budget,
    goals: seed.goals,
    recurring: [
      {
        id: 'payroll',
        description: 'Payroll deposit',
        payer: 'Brightpath Analytics (fictional employer)',
        accountId: PROFILE_ACCOUNTS.checking,
        amount: estimateTakeHome(65_000_00).netPerPaycheck,
        anchorDate: '2026-11-14',
        everyDays: 14,
      },
    ],
    learning: emptyLearningState(),
    investing: emptyInvestingState(),
    profile: { displayName: 'Learner', experienceLevel: 'beginner', createdAt: now },
    settings: { ...DEFAULT_SETTINGS },
    audit: [{ id: 'audit-1', at: now, simDate: seed.today, type: 'profile.created', summary: 'Simulated financial profile created with fictional seed data' }],
  };
}

export function appendAudit(state: AppState, at: string, type: string, summary: string): AppState {
  const event: AuditEvent = { id: `audit-${state.audit.length + 1}`, at, simDate: state.clock.today, type, summary };
  return { ...state, audit: [...state.audit.slice(-499), event] };
}

export function postCommand(state: AppState, command: FinancialCommand, now: string): Result<{ state: AppState; transaction: LedgerTransaction; duplicate: boolean }> {
  const ctx: PostingContext = { recordedAt: now, today: state.clock.today };
  const result = processCommand(state.ledger, command, ctx);
  if (!result.ok) return result;
  return ok({ state: { ...state, ledger: result.value.ledger }, transaction: result.value.transaction, duplicate: result.value.duplicate });
}

export interface ClockAdvanceSummary {
  from: SimDate;
  to: SimDate;
  settled: LedgerTransaction[];
  returned: LedgerTransaction[];
  posted: LedgerTransaction[];
  /** Orders that filled, expired or were rejected on the way. */
  orders: OrderEvent[];
  /** Dividends and money market interest paid into brokerage cash. */
  payouts: PayoutEvent[];
}

/**
 * Moves the simulation clock forward one day at a time, posting due
 * scheduled payments, recurring income and month-end savings interest.
 * Each automatic posting has a deterministic idempotency key.
 */
export function advanceClock(state: AppState, target: SimDate, now: string): Result<{ state: AppState; summary: ClockAdvanceSummary }> {
  if (!isSimDate(target)) return fail('INVALID_DATE', 'Choose a valid date');
  const from = state.clock.today;
  const days = daysBetween(from, target);
  if (days <= 0) return fail('INVALID_DATE', 'The simulation can only move forward in time');
  if (days > 92) return fail('INVALID_DATE', 'Advance at most 92 days at a time');
  let ledger = state.ledger;
  let investing = state.investing;
  const summary: ClockAdvanceSummary = { from, to: target, settled: [], returned: [], posted: [], orders: [], payouts: [] };
  const post = (command: FinancialCommand, today: SimDate) => {
    const result = processCommand(ledger, command, { recordedAt: now, today });
    if (result.ok && !result.value.duplicate) {
      ledger = result.value.ledger;
      summary.posted.push(result.value.transaction);
    }
  };
  for (let i = 1; i <= days; i += 1) {
    const today = addDays(from, i);
    for (const rule of state.recurring) {
      const offset = daysBetween(rule.anchorDate, today);
      if (offset >= 0 && offset % rule.everyDays === 0) {
        post({ kind: 'income', accountId: rule.accountId, amount: rule.amount, payer: rule.payer, description: rule.description, date: today, idempotencyKey: `recurring:${rule.id}:${today}`, source: { context: 'system' } }, today);
      }
    }
    const settlement = settleDuePending(ledger, { recordedAt: now, today });
    ledger = settlement.ledger;
    summary.settled.push(...settlement.settled);
    summary.returned.push(...settlement.returned);
    // Card issuer charges: interest when a statement cycle closes, a late fee after a missed due date.
    const charges = postDueCardCharges(ledger, today, now);
    ledger = charges.ledger;
    summary.posted.push(...charges.posted);
    // Dividends go to shares held as the day starts, before any of the day's trades.
    const payouts = payDistributions(ledger, today, now);
    ledger = payouts.ledger;
    summary.payouts.push(...payouts.events);
    // Brokerage orders fill at the day's close, after the day's cash has arrived.
    const trading = processOpenOrders(ledger, investing, today, now);
    ledger = trading.ledger;
    investing = trading.investing;
    summary.orders.push(...trading.events);
    if (today === endOfMonth(monthKey(today))) {
      const balances = computeBalances(ledger);
      for (const account of Object.values(ledger.accounts)) {
        if (account.scope !== 'profile' || account.terms?.type !== 'deposit' || account.terms.apyBps <= 0) continue;
        const amount = simpleInterest(Math.max(0, balances[account.id]?.posted ?? 0), account.terms.apyBps, daysInMonth(monthKey(today)));
        if (amount > 0) {
          post({ kind: 'interest_earned', accountId: account.id, amount, description: `Monthly interest (${(account.terms.apyBps / 100).toFixed(2)}% APY, simplified)`, date: today, idempotencyKey: `interest:${account.id}:${monthKey(today)}`, source: { context: 'system' } }, today);
        }
      }
    }
  }
  let next: AppState = { ...state, ledger, investing, clock: { today: target } };
  const filled = summary.orders.filter((e) => e.order.status === 'filled').length;
  next = appendAudit(next, now, 'clock.advanced', `Simulation advanced from ${from} to ${target}: ${summary.posted.length} automatic postings, ${summary.settled.length} scheduled payments settled, ${summary.returned.length} returned${summary.orders.length ? `, ${filled} orders filled, ${summary.orders.length - filled} closed unfilled` : ''}${summary.payouts.length ? `, ${summary.payouts.length} dividend payments` : ''}`);
  return ok({ state: next, summary });
}

/**
 * Posts the issuer charges due on `today` for every open profile card (see
 * `dueCardCharges`). Used by the clock and by the v1→v2 migration so both post
 * exactly the same transactions. Duplicates and failures are skipped, as with
 * every automatic posting.
 */
export function postDueCardCharges(ledger: LedgerState, today: SimDate, now: string): { ledger: LedgerState; posted: LedgerTransaction[] } {
  let next = ledger;
  const posted: LedgerTransaction[] = [];
  for (const card of Object.values(ledger.accounts)) {
    if (card.scope !== 'profile' || card.kind !== 'credit_card') continue;
    for (const charge of dueCardCharges(next, card.id, today)) {
      const command: FinancialCommand = charge.kind === 'interest'
        ? { kind: 'interest_charged', accountId: card.id, amount: charge.amount, description: charge.description, date: charge.date, idempotencyKey: charge.idempotencyKey, source: { context: 'system' } }
        : { kind: 'fee', accountId: card.id, amount: charge.amount, reason: 'Late payment', description: charge.description, date: charge.date, idempotencyKey: charge.idempotencyKey, source: { context: 'system' } };
      const result = processCommand(next, command, { recordedAt: now, today });
      if (result.ok && !result.value.duplicate) {
        next = result.value.ledger;
        posted.push(result.value.transaction);
      }
    }
  }
  return { ledger: next, posted };
}

export function setBudgetLine(state: AppState, month: string, categoryId: string, amount: Cents, now: string): Result<AppState> {
  if (!Number.isSafeInteger(amount) || amount < 0) return fail('INVALID_AMOUNT', 'Planned amounts must be zero or more', 'amount');
  if (!state.budget.categories.some((c) => c.id === categoryId)) return fail('NOT_FOUND', 'Unknown budget category');
  const plan = setPlanLine(planForMonth(state.budget, month, now), categoryId, amount, now);
  return ok({ ...state, budget: { ...state.budget, plans: { ...state.budget.plans, [month]: plan } } });
}

export function setPlannedIncome(state: AppState, month: string, amount: Cents, now: string): Result<AppState> {
  if (!Number.isSafeInteger(amount) || amount < 0) return fail('INVALID_AMOUNT', 'Planned income must be zero or more', 'amount');
  const plan = { ...planForMonth(state.budget, month, now), plannedIncome: amount, updatedAt: now };
  return ok({ ...state, budget: { ...state.budget, plans: { ...state.budget.plans, [month]: plan } } });
}

/** Starts a month's plan by copying the most recent earlier plan (or an empty plan if none exists). */
export function startBudgetPlan(state: AppState, month: string, now: string): Result<AppState> {
  if (state.budget.plans[month]) return ok(state);
  return ok({ ...state, budget: { ...state.budget, plans: { ...state.budget.plans, [month]: planForMonth(state.budget, month, now) } } });
}

export interface OnboardingInput {
  displayName: string;
  experienceLevel: ExperienceLevel;
  focus: FocusArea;
  mode: LearningMode;
  emergencyFundTarget: Cents;
}

export const EMERGENCY_GOAL_ID = 'goal-emergency';
export const EMERGENCY_TARGET_MIN: Cents = 500_00;
export const EMERGENCY_TARGET_MAX: Cents = 100_000_00;

/** Applies first-run choices in one step: profile, learning mode and the emergency-fund goal. */
export function completeOnboarding(state: AppState, input: OnboardingInput, now: string): Result<AppState> {
  const name = input.displayName.trim() || state.profile.displayName;
  if (name.length > 40) return fail('VALIDATION', 'Keep your name to 40 characters or fewer', 'displayName');
  if (!['beginner', 'intermediate', 'advanced'].includes(input.experienceLevel)) return fail('VALIDATION', 'Choose an experience level', 'experienceLevel');
  if (!isFocusArea(input.focus)) return fail('VALIDATION', 'Choose what you want to focus on', 'focus');
  if (input.mode !== 'guided' && input.mode !== 'independent') return fail('VALIDATION', 'Choose how you want to learn', 'mode');
  if (!Number.isSafeInteger(input.emergencyFundTarget) || input.emergencyFundTarget < EMERGENCY_TARGET_MIN || input.emergencyFundTarget > EMERGENCY_TARGET_MAX) {
    return fail('INVALID_AMOUNT', 'Enter a target between $500 and $100,000', 'emergencyFundTarget');
  }
  const goals = state.goals.map((g) => (g.id === EMERGENCY_GOAL_ID ? { ...g, target: input.emergencyFundTarget } : g));
  const next: AppState = {
    ...state,
    goals,
    profile: { ...state.profile, displayName: name, experienceLevel: input.experienceLevel, focus: input.focus, onboarding: { status: 'completed', at: now } },
    settings: { ...state.settings, mode: input.mode },
  };
  return ok(appendAudit(next, now, 'onboarding.completed', `Setup completed: focus ${input.focus}, ${input.mode} mode, emergency-fund target ${input.emergencyFundTarget} cents`));
}

export function skipOnboarding(state: AppState, now: string): AppState {
  if (state.profile.onboarding) return state;
  return appendAudit({ ...state, profile: { ...state.profile, onboarding: { status: 'skipped', at: now } } }, now, 'onboarding.skipped', 'Setup skipped; defaults kept');
}

/** Creates a custom spending category, backed by its own ledger expense account. */
export function createBudgetCategory(state: AppState, input: { name: string; group: Extract<BudgetGroup, 'needs' | 'wants'> }): Result<{ state: AppState; category: BudgetCategory }> {
  const name = input.name.trim();
  if (name.length < 2) return fail('VALIDATION', 'Enter a category name of at least 2 characters', 'name');
  if (name.length > 40) return fail('VALIDATION', 'Keep category names under 40 characters', 'name');
  if (state.budget.categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) return fail('VALIDATION', 'A category with this name already exists', 'name');
  const slug = slugify(name) || 'category';
  let id = `custom-${slug}`;
  let suffix = 2;
  while (state.budget.categories.some((c) => c.id === id)) id = `custom-${slug}-${suffix++}`;
  const accountId = `cat:${id}`;
  const opened = openAccount(state.ledger, {
    id: accountId, name, class: classForKind('expense'), kind: 'expense', scope: 'system', status: 'open', currency: 'USD', openedOn: '2026-01-01', category: id,
  });
  if (!opened.ok) return opened;
  const category: BudgetCategory = { id, name, group: input.group, target: { type: 'spending', accountId }, builtIn: false };
  return ok({ state: { ...state, ledger: opened.value, budget: { ...state.budget, categories: [...state.budget.categories, category] } }, category });
}

/** Verifies the ledger on load; repairs only the derived projection, never history. */
export function verifyOnLoad(state: AppState): { state: AppState; repaired: boolean; ok: boolean } {
  const report = reconcile(state.ledger);
  if (report.ok) return { state, repaired: false, ok: true };
  const onlyProjection = report.issues.every((i) => i.kind === 'projection_mismatch');
  if (onlyProjection) return { state: { ...state, ledger: rebuildProjection(state.ledger) }, repaired: true, ok: true };
  return { state, repaired: false, ok: false };
}

export function isPersistedState(value: unknown): value is AppState {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<AppState>;
  return v.schemaVersion === SCHEMA_VERSION && !!v.ledger && !!v.clock && isSimDate(v.clock.today) && !!v.budget
    && !!v.learning && typeof v.learning.drafts === 'object' && v.learning.drafts !== null && !!v.settings && !!v.profile
    && !!v.investing && Array.isArray(v.investing.orders) && Array.isArray(v.investing.watchlist);
}

export function isFutureOrToday(date: SimDate, today: SimDate): boolean {
  return compareDates(date, today) >= 0;
}

// ----- Exercise drafts ----------------------------------------------------------

/** Stores the learner's unsubmitted work. Unchanged content is a no-op so autosave does not rewrite storage. */
export function saveExerciseDraft(state: AppState, exerciseId: string, input: DraftInput, now: string): Result<{ state: AppState; value: ExerciseDraft }> {
  const built = buildDraft(exerciseId, input, now);
  if (!built.ok) return built;
  const existing = state.learning.drafts[exerciseId];
  if (existing && sameDraftContent(existing, built.value)) return ok({ state, value: existing });
  const drafts = { ...state.learning.drafts, [exerciseId]: built.value };
  return ok({ state: { ...state, learning: { ...state.learning, drafts } }, value: built.value });
}

/** Removes a draft, e.g. when the learner starts over or submits. Returns the state unchanged if there is none. */
export function removeExerciseDraft(state: AppState, exerciseId: string): AppState {
  if (!state.learning.drafts[exerciseId]) return state;
  const { [exerciseId]: _removed, ...drafts } = state.learning.drafts;
  return { ...state, learning: { ...state.learning, drafts } };
}

/** Re-validates drafts in loaded data; drops (and audits) any that no longer apply. */
export function sanitizeLoadedDrafts(state: AppState, now: string): { state: AppState; changed: boolean } {
  const { drafts, dropped } = sanitizeDrafts(state.learning.drafts);
  if (!dropped.length) return { state, changed: false };
  const next = { ...state, learning: { ...state.learning, drafts } };
  return { state: appendAudit(next, now, 'exercise.draft-dropped', `Saved draft for ${dropped.join(', ')} no longer matched the exercise and was removed`), changed: true };
}
