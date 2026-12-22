/**
 * SimulationApi — the only way the UI changes simulated state.
 *
 * Methods are async and return ApiResult so the in-browser implementation can
 * later be swapped for an HTTP client against a real backend. Validation,
 * balance calculation and posting all happen behind this boundary; the UI
 * only reads projections of the returned state.
 */
import type { SimDate } from '@/domain/core/dates';
import { monthKey } from '@/domain/core/dates';
import type { Cents } from '@/domain/core/money';
import { fail, ok, type DomainError, type Result } from '@/domain/core/result';
import { reconcile, type ReconciliationReport } from '@/domain/ledger/ledger';
import { cancelPending, reverse, type CommandInput, type FinancialCommand } from '@/domain/ledger/processor';
import type { LedgerTransaction, SourceContext } from '@/domain/ledger/types';
import type { BudgetCategory, BudgetGroup } from '@/domain/budget/budget';
import { CARD_PAYDOWN_EXERCISE_ID, FIRST_PAYCHECK_EXERCISE_ID, PORTFOLIO_EXERCISE_ID, getLesson } from '@/domain/learning/curriculum';
import { loadLessonContent } from '@/domain/learning/lessonContent';
import type { FirstPaycheckSubmission } from '@/domain/learning/exercises/firstPaycheck';
import { FIRST_PAYCHECK_TITLE, FIRST_PAYCHECK_VERSION } from '@/domain/learning/exercises/firstPaycheckRules';
import { validateFirstPaycheckSubmission } from '@/domain/learning/exercises/validateSubmission';
import type { DraftInput, ExerciseDraft } from '@/domain/learning/drafts';
import { CARD_PAYDOWN_TITLE, CARD_PAYDOWN_VERSION, validateCardPaydownSubmission, type CardPaydownSubmission } from '@/domain/learning/exercises/cardPaydownRules';
import { PORTFOLIO_TITLE, PORTFOLIO_VERSION, validatePortfolioSubmission, type PortfolioSubmission } from '@/domain/learning/exercises/portfolioRules';
import type { CardPaydownAttempt, FirstPaycheckAttempt, PortfolioAttempt } from '@/domain/learning/progress';
import type { BackupReason, StateRepository, StoredBackup } from '@/data/repository';
import { migrate, MIGRATIONS, type MigrationStep } from './migrations';
import { LOCAL_SYNC_STATE, type SyncState } from './sync/syncState';
import { SCHEMA_VERSION, type AppState, type Profile, type Settings } from './appState';
import {
  advanceClock,
  appendAudit,
  createBudgetCategory,
  createInitialState,
  isPersistedState,
  postCommand,
  setBudgetLine,
  setPlannedIncome,
  startBudgetPlan,
  completeOnboarding,
  skipOnboarding,
  EMERGENCY_GOAL_ID,
  type OnboardingInput,
  verifyOnLoad,
  saveExerciseDraft,
  removeExerciseDraft,
  sanitizeLoadedDrafts,
  type ClockAdvanceSummary,
} from './operations';
import { cancelOrder, openBrokerage, placeOrder, rebalance, setTargets, setWatching, summarizeOrder } from './investing';
import type { InvestAccount, Order, OrderRequest, TargetLine } from '@/domain/markets/orders';

export type ApiResult<T> = Result<T>;

export type LoadErrorReason =
  /** The saved ledger failed its integrity checks. */
  | 'integrity'
  /** The saved data comes from a newer release of the app; it is left untouched. */
  | 'newer-version'
  /** Upgrading the saved data failed; it is left untouched. */
  | 'upgrade-failed'
  /** Storage could not be read at all. */
  | 'storage'
  /** Signed in on a device with no copy yet, and the server could not be reached. */
  | 'offline';

export type LoadStatus =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      restored: boolean;
      repaired: boolean;
      /** Saved data could not be read; a fresh simulation started and the old data was kept as a backup. */
      discardedUnreadable?: boolean;
      /** Saved data was upgraded from an earlier schema version on this load. */
      upgraded?: { from: number; to: number; notes: string[] };
    }
  | {
      kind: 'error';
      reason: LoadErrorReason;
      message: string;
      /** True when nothing can be shown until the learner chooses what to do (the saved data was not loaded). */
      blocking: boolean;
    };

/** What the backup slot holds, without its content. */
export interface BackupInfo {
  savedAt: string;
  reason: BackupReason;
  fromVersion: number | null;
  /** Size of the backed-up text in characters. */
  size: number;
}

export interface TransactionResult {
  transaction: LedgerTransaction;
  duplicate: boolean;
}

type Listener = () => void;

export interface SimulationApiOptions {
  repository: StateRepository;
  /** Injectable clock for deterministic tests. */
  now?: () => string;
  /** Upgrade steps for saved data; tests inject failing steps. Defaults to the app's migrations. */
  migrations?: readonly MigrationStep[];
}

export class SimulationApi {
  private state: AppState;
  private listeners = new Set<Listener>();
  private readonly repository: StateRepository;
  private readonly now: () => string;
  private readonly migrations: readonly MigrationStep[];
  private status: LoadStatus = { kind: 'loading' };
  private persistError: string | null = null;
  private backup: BackupInfo | null = null;
  readonly ready: Promise<void>;

  constructor(options: SimulationApiOptions) {
    this.repository = options.repository;
    this.now = options.now ?? (() => new Date().toISOString());
    this.migrations = options.migrations ?? MIGRATIONS;
    this.state = createInitialState(this.now());
    this.ready = this.load();
  }

  // ----- Reading ----------------------------------------------------------

  getState = (): AppState => this.state;
  getStatus = (): LoadStatus => this.status;
  getPersistError = (): string | null => this.persistError;
  /** The kept copy of earlier saved data, if any (see `exportBackup`). */
  getBackupInfo = (): BackupInfo | null => this.backup;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  reconcile(): ReconciliationReport {
    return reconcile(this.state.ledger);
  }

  // ----- Sync (none: this engine saves on the device only) ----------------

  getSyncState = (): SyncState => LOCAL_SYNC_STATE;

  /** Nothing to send: there is no server. */
  async syncNow(): Promise<void> {}

  /** There are no refused changes to dismiss. */
  dismissRejected(_id?: string): void {}

  // ----- Lifecycle --------------------------------------------------------

  private async load(): Promise<void> {
    try {
      this.backup = toBackupInfo(await this.repository.loadBackup());
      const text = await this.repository.load();
      if (text === null) {
        this.status = { kind: 'ready', restored: false, repaired: false };
        await this.persist();
      } else {
        await this.restore(text);
      }
    } catch (error) {
      this.status = { kind: 'error', reason: 'storage', blocking: false, message: error instanceof Error ? error.message : 'Could not load saved data' };
    }
    this.emit();
  }

  /**
   * Reads saved data, upgrading it if it was saved by an earlier version.
   * Saved data is only ever overwritten once a copy is in the backup slot,
   * and never when it comes from a newer release or an upgrade failed.
   */
  private async restore(text: string): Promise<void> {
    const now = this.now();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = undefined;
    }
    const outcome = migrate(parsed, { now }, this.migrations);
    const fromVersion = outcome.kind === 'migrated' ? outcome.from : outcome.kind === 'failed' ? outcome.from : outcome.kind === 'newer' ? outcome.version : null;

    if (outcome.kind === 'newer') {
      await this.keepBackup(text, 'newer-version', fromVersion, now);
      this.status = {
        kind: 'error', reason: 'newer-version', blocking: true,
        message: `Your saved simulation was created by a newer version of Finance Sandbox (data version ${outcome.version}; this version reads up to ${SCHEMA_VERSION}). It has not been changed. Reload to pick up the newer version, or download a copy before starting over.`,
      };
      return;
    }
    if (outcome.kind === 'failed') {
      await this.keepBackup(text, 'upgrade-failed', fromVersion, now);
      this.status = {
        kind: 'error', reason: 'upgrade-failed', blocking: true,
        message: `Your saved simulation (data version ${outcome.from}) could not be upgraded: ${outcome.message}. It has not been changed. Download a copy to keep it, or start a fresh simulation.`,
      };
      return;
    }
    const doc = outcome.kind === 'current' || outcome.kind === 'migrated' ? outcome.doc : null;
    if (!doc || !isPersistedState(doc)) {
      const kept = await this.keepBackup(text, 'unreadable', isPersistedDocumentVersion(parsed), now);
      this.status = { kind: 'ready', restored: false, repaired: false, discardedUnreadable: true };
      this.state = appendAudit(this.state, now, 'storage.unreadable', kept
        ? 'Saved data could not be read; a copy was kept as a backup and a fresh simulation started'
        : 'Saved data could not be read and no backup could be saved; a fresh simulation started');
      await this.persist();
      return;
    }

    let state: AppState = doc;
    let upgraded: { from: number; to: number; notes: string[] } | undefined;
    if (outcome.kind === 'migrated') {
      const kept = await this.keepBackup(text, 'upgraded', outcome.from, now);
      const notes = outcome.steps.flatMap((step) => step.notes);
      upgraded = { from: outcome.from, to: SCHEMA_VERSION, notes };
      state = appendAudit(state, now, 'storage.upgraded', [
        `Saved data upgraded from version ${outcome.from} to ${SCHEMA_VERSION}${kept ? ' (the earlier data was kept as a backup)' : ' (no backup could be saved)'}`,
        ...notes,
      ].join('. '));
    }

    const verified = verifyOnLoad(state);
    if (!verified.ok) {
      // Nothing is saved, so the data in storage stays exactly as it was.
      this.status = { kind: 'error', reason: 'integrity', blocking: false, message: 'Saved simulation data failed integrity checks. You can export it for inspection or reset the simulation.' };
      this.state = state;
      return;
    }
    const sanitized = sanitizeLoadedDrafts(verified.state, now);
    this.state = sanitized.state;
    this.status = upgraded
      ? { kind: 'ready', restored: true, repaired: verified.repaired, upgraded }
      : { kind: 'ready', restored: true, repaired: verified.repaired };
    if (upgraded || sanitized.changed) await this.persist();
  }

  /** Copies saved text into the backup slot. Returns false (and keeps going) if storage refuses it. */
  private async keepBackup(content: string, reason: BackupReason, fromVersion: number | null, now: string): Promise<boolean> {
    const backup: StoredBackup = { savedAt: now, reason, fromVersion, content };
    try {
      await this.repository.saveBackup(backup);
      this.backup = toBackupInfo(backup);
      return true;
    } catch {
      return false;
    }
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private async persist(): Promise<void> {
    try {
      await this.repository.save(this.state);
      this.persistError = null;
    } catch (error) {
      this.persistError = error instanceof Error ? error.message : 'Could not save progress';
    }
  }

  private async commit(next: AppState): Promise<void> {
    this.state = next;
    this.emit();
    await this.persist();
    if (this.persistError) this.emit();
  }

  private async run<T>(fn: (state: AppState, now: string) => Result<{ state: AppState; value: T }>): Promise<ApiResult<T>> {
    await this.ready;
    if (this.status.kind === 'error') return fail('INVALID_STATE', 'The simulation is unavailable until saved data is reset');
    const result = fn(this.state, this.now());
    if (!result.ok) return result;
    if (result.value.state !== this.state) await this.commit(result.value.state);
    return ok(result.value.value);
  }

  // ----- Financial actions -------------------------------------------------

  private async financial(command: CommandInput, idempotencyKey: string, context: SourceContext = 'banking'): Promise<ApiResult<TransactionResult>> {
    return this.run<TransactionResult>((state, now) => {
      const full = { ...command, idempotencyKey, source: { context } } as FinancialCommand;
      const posted = postCommand(state, full, now);
      if (!posted.ok) return posted;
      // A retry with the same key returns the original transaction and leaves the state as it was.
      if (posted.value.duplicate) return ok({ state, value: { transaction: posted.value.transaction, duplicate: true } });
      const t = posted.value.transaction;
      let next = appendAudit(posted.value.state, now, `transaction.${t.status}`, `${t.id} ${t.type}: ${t.description}`);
      if (context === 'banking' && !next.learning.milestones['first-banking-transaction']) {
        next = { ...next, learning: { ...next.learning, milestones: { ...next.learning.milestones, 'first-banking-transaction': now } } };
      }
      return ok({ state: next, value: { transaction: t, duplicate: false } });
    });
  }

  deposit(input: { accountId: string; amount: Cents; description?: string }, key: string) {
    return this.financial({ kind: 'deposit', ...input }, key);
  }

  withdraw(input: { accountId: string; toAccountId: string; amount: Cents; description?: string }, key: string) {
    return this.financial({ kind: 'withdrawal', ...input }, key);
  }

  transfer(input: { fromAccountId: string; toAccountId: string; amount: Cents; description?: string }, key: string) {
    return this.financial({ kind: 'transfer', ...input }, key);
  }

  recordIncome(input: { accountId: string; amount: Cents; payer?: string; description?: string }, key: string) {
    return this.financial({ kind: 'income', ...input }, key);
  }

  recordExpense(input: { fromAccountId: string; amount: Cents; categoryAccountId: string; payee: string; description?: string }, key: string) {
    return this.financial({ kind: 'expense', ...input }, key);
  }

  payBill(input: { fromAccountId: string; amount: Cents; categoryAccountId: string; payee: string; scheduledDate?: SimDate }, key: string) {
    return this.financial({ kind: 'bill_payment', ...input }, key);
  }

  payCreditCard(input: { fromAccountId: string; cardAccountId: string; amount: Cents }, key: string) {
    return this.financial({ kind: 'credit_card_payment', ...input }, key);
  }

  payLoan(input: { fromAccountId: string; loanAccountId: string; amount: Cents }, key: string) {
    return this.financial({ kind: 'loan_payment', ...input }, key);
  }

  reverseTransaction(input: { transactionId: string; reason: string }, key: string): Promise<ApiResult<TransactionResult>> {
    return this.run((state, now) => {
      if (input.reason.trim().length < 3) return fail('VALIDATION', 'Enter a short reason for the reversal', 'reason');
      const result = reverse(state.ledger, input.transactionId, { idempotencyKey: key, reason: input.reason.trim() }, { recordedAt: now, today: state.clock.today });
      if (!result.ok) return result;
      const next = result.value.duplicate ? state : appendAudit({ ...state, ledger: result.value.ledger }, now, 'transaction.reversed', `${input.transactionId} reversed by ${result.value.transaction.id}: ${input.reason.trim()}`);
      return ok({ state: next, value: { transaction: result.value.transaction, duplicate: result.value.duplicate } });
    });
  }

  cancelScheduled(transactionId: string): Promise<ApiResult<TransactionResult>> {
    return this.run((state, now) => {
      const result = cancelPending(state.ledger, transactionId);
      if (!result.ok) return result;
      const next = appendAudit({ ...state, ledger: result.value.ledger }, now, 'transaction.cancelled', `${transactionId} cancelled before posting`);
      return ok({ state: next, value: { transaction: result.value.transaction, duplicate: false } });
    });
  }

  advanceClock(target: SimDate): Promise<ApiResult<ClockAdvanceSummary>> {
    return this.run((state, now) => {
      const result = advanceClock(state, target, now);
      if (!result.ok) return result;
      return ok({ state: result.value.state, value: result.value.summary });
    });
  }

  // ----- Investing --------------------------------------------------------------

  /** Opens the learner's simulated brokerage account (no money moves). Opening again changes nothing. */
  openBrokerageAccount(): Promise<ApiResult<void>> {
    return this.run((state, now) => {
      const result = openBrokerage(state);
      if (!result.ok) return result;
      if (!result.value.opened) return ok({ state, value: undefined });
      return ok({ state: appendAudit(result.value.state, now, 'brokerage.opened', 'Simulated brokerage account opened'), value: undefined });
    });
  }

  /** Places a market or limit order; it fills at once when the market allows. The key makes a retry return the same order. */
  placeOrder(request: OrderRequest, key: string): Promise<ApiResult<Order>> {
    return this.run((state, now) => {
      const result = placeOrder(state, request, key, now);
      if (!result.ok) return result;
      if (result.value.duplicate) return ok({ state, value: result.value.order });
      let next = appendAudit(result.value.state, now, `order.${result.value.order.status}`, summarizeOrder(result.value.order));
      if (!next.learning.milestones['first-investment-order']) {
        next = { ...next, learning: { ...next.learning, milestones: { ...next.learning.milestones, 'first-investment-order': now } } };
      }
      return ok({ state: next, value: result.value.order });
    });
  }

  cancelOrder(orderId: string): Promise<ApiResult<Order>> {
    return this.run((state, now) => {
      const result = cancelOrder(state, orderId);
      if (!result.ok) return result;
      return ok({ state: appendAudit(result.value.state, now, 'order.cancelled', summarizeOrder(result.value.order)), value: result.value.order });
    });
  }

  /** Saves the target mix for the brokerage account or the retirement plan; an empty list clears it. */
  setTargets(account: InvestAccount, lines: TargetLine[]): Promise<ApiResult<void>> {
    return this.run((state) => {
      const result = setTargets(state, account, lines);
      return result.ok ? ok({ state: result.value, value: undefined }) : result;
    });
  }

  /** Places the market orders that bring an account back to its target mix, all or none. */
  rebalance(account: InvestAccount, key: string): Promise<ApiResult<Order[]>> {
    return this.run((state, now) => {
      const result = rebalance(state, account, key, now);
      if (!result.ok) return result;
      if (result.value.duplicate) return ok({ state, value: result.value.orders });
      let next = result.value.state;
      for (const order of result.value.orders) next = appendAudit(next, now, `order.${order.status}`, summarizeOrder(order));
      next = appendAudit(next, now, 'portfolio.rebalanced', `${account === 'retirement' ? 'Retirement plan' : 'Brokerage account'} rebalanced to its target with ${result.value.orders.length} orders`);
      return ok({ state: next, value: result.value.orders });
    });
  }

  /** Adds an investment to the watchlist, or removes it. */
  setWatching(instrumentId: string, watching: boolean): Promise<ApiResult<void>> {
    return this.run((state) => {
      const result = setWatching(state, instrumentId, watching);
      return result.ok ? ok({ state: result.value, value: undefined }) : result;
    });
  }

  // ----- Budgeting ----------------------------------------------------------

  setBudgetLine(month: string, categoryId: string, amount: Cents): Promise<ApiResult<void>> {
    return this.run((state, now) => {
      const result = setBudgetLine(state, month, categoryId, amount, now);
      if (!result.ok) return result;
      const next = result.value.learning.milestones['budget-planned'] || month !== monthKey(state.clock.today)
        ? result.value
        : { ...result.value, learning: { ...result.value.learning, milestones: { ...result.value.learning.milestones, 'budget-planned': now } } };
      return ok({ state: next, value: undefined });
    });
  }

  setPlannedIncome(month: string, amount: Cents): Promise<ApiResult<void>> {
    return this.run((state, now) => {
      const result = setPlannedIncome(state, month, amount, now);
      return result.ok ? ok({ state: result.value, value: undefined }) : result;
    });
  }

  /** Creates the month's plan from the most recent earlier plan, if the month has none yet. */
  startBudgetPlan(month: string): Promise<ApiResult<void>> {
    return this.run((state, now) => {
      const result = startBudgetPlan(state, month, now);
      return result.ok ? ok({ state: result.value, value: undefined }) : result;
    });
  }

  createBudgetCategory(input: { name: string; group: Extract<BudgetGroup, 'needs' | 'wants'> }): Promise<ApiResult<BudgetCategory>> {
    return this.run((state, now) => {
      const result = createBudgetCategory(state, input);
      if (!result.ok) return result;
      return ok({ state: appendAudit(result.value.state, now, 'budget.category.created', `Category “${result.value.category.name}” created`), value: result.value.category });
    });
  }

  // ----- Learning -------------------------------------------------------------

  startLesson(lessonId: string): Promise<ApiResult<void>> {
    return this.run((state, now) => {
      if (!getLesson(lessonId)) return fail('NOT_FOUND', 'Lesson not found');
      if (state.learning.lessons[lessonId]) return ok({ state, value: undefined });
      return ok({ state: { ...state, learning: { ...state.learning, lessons: { ...state.learning.lessons, [lessonId]: { status: 'in_progress', startedAt: now } } } }, value: undefined });
    });
  }

  async answerLessonCheck(lessonId: string, optionId: string): Promise<ApiResult<{ correct: boolean; feedback: string }>> {
    const loaded = await loadOnDemand(() => loadLessonContent(lessonId), 'The question could not be loaded.');
    if (!loaded.ok) return loaded;
    const content = loaded.value;
    return this.run((state, now) => {
      const option = content?.check?.options.find((o) => o.id === optionId);
      if (!option) return fail('NOT_FOUND', 'Question not found');
      const previous = state.learning.lessons[lessonId] ?? { status: 'in_progress' as const, startedAt: now };
      // Keep the first answer as evidence; later answers are practice.
      const progress = previous.checkAnswer ? previous : { ...previous, checkAnswer: optionId, checkCorrect: option.correct };
      return ok({ state: { ...state, learning: { ...state.learning, lessons: { ...state.learning.lessons, [lessonId]: progress } } }, value: { correct: option.correct, feedback: option.feedback } });
    });
  }

  completeLesson(lessonId: string): Promise<ApiResult<void>> {
    return this.run((state, now) => {
      if (!getLesson(lessonId)) return fail('NOT_FOUND', 'Lesson not found');
      const previous = state.learning.lessons[lessonId] ?? { status: 'in_progress' as const, startedAt: now };
      if (previous.status === 'completed') return ok({ state, value: undefined });
      const next = { ...state, learning: { ...state.learning, lessons: { ...state.learning.lessons, [lessonId]: { ...previous, status: 'completed' as const, completedAt: now } } } };
      return ok({ state: appendAudit(next, now, 'lesson.completed', `Lesson ${lessonId} completed`), value: undefined });
    });
  }

  recordMilestone(id: string): Promise<ApiResult<void>> {
    return this.run((state, now) => {
      if (state.learning.milestones[id]) return ok({ state, value: undefined });
      return ok({ state: { ...state, learning: { ...state.learning, milestones: { ...state.learning.milestones, [id]: now } } }, value: undefined });
    });
  }

  /** Simulates the month in fresh challenge accounts, evaluates it and records the attempt. */
  async submitFirstPaycheck(submission: FirstPaycheckSubmission, startedAt: string): Promise<ApiResult<FirstPaycheckAttempt>> {
    // Loaded on first use so the simulation and scoring code stays out of the main bundle.
    const loaded = await loadOnDemand(() => Promise.all([
      import('@/domain/learning/exercises/simulateMonth'),
      import('@/domain/learning/exercises/evaluateFirstPaycheck'),
    ]), 'The challenge could not be scored.');
    if (!loaded.ok) return loaded;
    const [{ simulateFirstPaycheckMonth }, { evaluateFirstPaycheck }] = loaded.value;
    return this.run((state, now) => {
      const attempts = state.learning.attempts.filter((a) => a.exerciseId === FIRST_PAYCHECK_EXERCISE_ID);
      const number = attempts.length + 1;
      const id = `attempt-${FIRST_PAYCHECK_EXERCISE_ID}-${number}`;
      const challengeId = `ch-${number}-${FIRST_PAYCHECK_EXERCISE_ID}`;
      const valid = validateFirstPaycheckSubmission(submission);
      if (!valid.ok) return valid;
      submission = valid.value;
      const simulated = simulateFirstPaycheckMonth(state.ledger, submission, { challengeId, recordedAt: now });
      if (!simulated.ok) return simulated;
      const evaluation = evaluateFirstPaycheck(submission, simulated.value.outcome);
      const attempt: FirstPaycheckAttempt = {
        id, exerciseId: FIRST_PAYCHECK_EXERCISE_ID, exerciseVersion: FIRST_PAYCHECK_VERSION, number, challengeId, startedAt, submittedAt: now,
        submission, evaluation, outcome: simulated.value.outcome,
      };
      // The submitted plan replaces the draft in the same change, so a reload never shows a stale draft.
      let next: AppState = removeExerciseDraft({ ...state, ledger: simulated.value.ledger, learning: { ...state.learning, attempts: [...state.learning.attempts, attempt] } }, FIRST_PAYCHECK_EXERCISE_ID);
      next = appendAudit(next, now, 'exercise.submitted', `${FIRST_PAYCHECK_TITLE} attempt ${number}: ${evaluation.score}/${evaluation.maxScore} (${evaluation.level})`);
      return ok({ state: next, value: attempt });
    });
  }

  /** Runs three statement cycles in fresh challenge accounts, evaluates them and records the attempt. */
  async submitCardPaydown(submission: CardPaydownSubmission, startedAt: string): Promise<ApiResult<CardPaydownAttempt>> {
    // Loaded on first use so the simulation and scoring code stays out of the main bundle.
    const loaded = await loadOnDemand(() => Promise.all([
      import('@/domain/learning/exercises/simulateCardPaydown'),
      import('@/domain/learning/exercises/evaluateCardPaydown'),
    ]), 'The challenge could not be scored.');
    if (!loaded.ok) return loaded;
    const [{ simulateCardPaydown }, { evaluateCardPaydown }] = loaded.value;
    return this.run((state, now) => {
      const number = state.learning.attempts.filter((a) => a.exerciseId === CARD_PAYDOWN_EXERCISE_ID).length + 1;
      const id = `attempt-${CARD_PAYDOWN_EXERCISE_ID}-${number}`;
      const challengeId = `ch-${number}-${CARD_PAYDOWN_EXERCISE_ID}`;
      const valid = validateCardPaydownSubmission(submission);
      if (!valid.ok) return valid;
      const simulated = simulateCardPaydown(state.ledger, valid.value, { challengeId, recordedAt: now });
      if (!simulated.ok) return simulated;
      const evaluation = evaluateCardPaydown(valid.value, simulated.value.outcome);
      const attempt: CardPaydownAttempt = {
        id, exerciseId: CARD_PAYDOWN_EXERCISE_ID, exerciseVersion: CARD_PAYDOWN_VERSION, number, challengeId, startedAt, submittedAt: now,
        submission: valid.value, evaluation, outcome: simulated.value.outcome,
      };
      let next: AppState = removeExerciseDraft({ ...state, ledger: simulated.value.ledger, learning: { ...state.learning, attempts: [...state.learning.attempts, attempt] } }, CARD_PAYDOWN_EXERCISE_ID);
      next = appendAudit(next, now, 'exercise.submitted', `${CARD_PAYDOWN_TITLE} attempt ${number}: ${evaluation.score}/${evaluation.maxScore} (${evaluation.level})`);
      return ok({ state: next, value: attempt });
    });
  }

  /** Invests the plan in fresh challenge accounts, runs the scenario year, evaluates it and records the attempt. */
  async submitPortfolio(submission: PortfolioSubmission, startedAt: string): Promise<ApiResult<PortfolioAttempt>> {
    const loaded = await loadOnDemand(() => Promise.all([
      import('@/domain/learning/exercises/simulatePortfolio'),
      import('@/domain/learning/exercises/evaluatePortfolio'),
    ]), 'The challenge could not be scored.');
    if (!loaded.ok) return loaded;
    const [{ simulatePortfolio }, { evaluatePortfolio }] = loaded.value;
    return this.run((state, now) => {
      const number = state.learning.attempts.filter((a) => a.exerciseId === PORTFOLIO_EXERCISE_ID).length + 1;
      const id = `attempt-${PORTFOLIO_EXERCISE_ID}-${number}`;
      const challengeId = `ch-${number}-${PORTFOLIO_EXERCISE_ID}`;
      const valid = validatePortfolioSubmission(submission);
      if (!valid.ok) return valid;
      const simulated = simulatePortfolio(state.ledger, valid.value, { challengeId, recordedAt: now });
      if (!simulated.ok) return simulated;
      const evaluation = evaluatePortfolio(valid.value, simulated.value.outcome);
      const attempt: PortfolioAttempt = {
        id, exerciseId: PORTFOLIO_EXERCISE_ID, exerciseVersion: PORTFOLIO_VERSION, number, challengeId, startedAt, submittedAt: now,
        submission: valid.value, evaluation, outcome: simulated.value.outcome,
      };
      let next: AppState = removeExerciseDraft({ ...state, ledger: simulated.value.ledger, learning: { ...state.learning, attempts: [...state.learning.attempts, attempt] } }, PORTFOLIO_EXERCISE_ID);
      next = appendAudit(next, now, 'exercise.submitted', `${PORTFOLIO_TITLE} attempt ${number}: ${evaluation.score}/${evaluation.maxScore} (${evaluation.level})`);
      return ok({ state: next, value: attempt });
    });
  }

  /**
   * Saves unsubmitted exercise work (the plan and the learner's place in the
   * exercise). Validated like a submission; never posts to the ledger and is
   * not audited, because it changes nothing financial.
   */
  saveExerciseDraft(exerciseId: string, input: DraftInput): Promise<ApiResult<ExerciseDraft>> {
    return this.run((state, now) => saveExerciseDraft(state, exerciseId, input, now));
  }

  /** Deletes a saved draft when the learner chooses to start over. No-op if there is none. */
  discardExerciseDraft(exerciseId: string): Promise<ApiResult<void>> {
    return this.run((state, now) => {
      const next = removeExerciseDraft(state, exerciseId);
      return ok({ state: next === state ? state : appendAudit(next, now, 'exercise.draft-discarded', `Unsubmitted plan for ${exerciseId} discarded`), value: undefined });
    });
  }

  // ----- Settings & data ---------------------------------------------------------

  updateSettings(patch: Partial<Settings>): Promise<ApiResult<Settings>> {
    return this.run((state) => {
      const settings = { ...state.settings, ...patch };
      return ok({ state: { ...state, settings }, value: settings });
    });
  }

  /** First-run setup: profile, focus, learning mode and emergency-fund target, applied together. */
  completeOnboarding(input: OnboardingInput): Promise<ApiResult<void>> {
    return this.run((state, now) => {
      const result = completeOnboarding(state, input, now);
      return result.ok ? ok({ state: result.value, value: undefined }) : result;
    });
  }

  /** Marks setup as skipped so the learner is not redirected again; defaults are kept. */
  skipOnboarding(): Promise<ApiResult<void>> {
    return this.run((state, now) => ok({ state: skipOnboarding(state, now), value: undefined }));
  }

  updateProfile(patch: Partial<Pick<Profile, 'displayName' | 'experienceLevel'>>): Promise<ApiResult<Profile>> {
    return this.run((state) => {
      if (patch.displayName !== undefined) {
        const name = patch.displayName.trim();
        if (name.length < 1 || name.length > 40) return fail('VALIDATION', 'Display name must be 1–40 characters', 'displayName');
        patch = { ...patch, displayName: name };
      }
      const profile = { ...state.profile, ...patch };
      return ok({ state: { ...state, profile }, value: profile });
    });
  }

  exportData(): string {
    return JSON.stringify({
      notice: 'Finance Sandbox export. All balances, accounts and transactions are simulated and fictional.',
      exportedAt: this.now(),
      reconciliation: reconcile(this.state.ledger),
      state: this.state,
    }, null, 2);
  }

  /** The kept copy of earlier saved data, exactly as it was stored. */
  async exportBackup(): Promise<StoredBackup | null> {
    await this.ready;
    return this.repository.loadBackup();
  }

  /** Deletes the kept copy of earlier saved data. */
  async deleteBackup(): Promise<ApiResult<void>> {
    await this.ready;
    try {
      await this.repository.clearBackup();
    } catch (error) {
      return fail('INVALID_STATE', error instanceof Error ? error.message : 'Could not delete the backup');
    }
    this.backup = null;
    this.emit();
    return ok(undefined);
  }

  /** Starts a fresh simulation. Settings and profile preferences are kept unless `everything` is true. */
  async resetSimulation(options: { everything?: boolean } = {}): Promise<ApiResult<void>> {
    const now = this.now();
    const fresh = createInitialState(now);
    // A plain reset keeps who the learner is (name, setup choices, settings) and replaces the simulated money.
    const keptTarget = this.state.goals.find((g) => g.id === EMERGENCY_GOAL_ID)?.target;
    const next = options.everything
      ? fresh
      : {
          ...fresh,
          settings: this.state.settings,
          goals: fresh.goals.map((g) => (g.id === EMERGENCY_GOAL_ID && keptTarget ? { ...g, target: keptTarget } : g)),
          profile: { ...fresh.profile, displayName: this.state.profile.displayName, experienceLevel: this.state.profile.experienceLevel, focus: this.state.profile.focus, onboarding: this.state.profile.onboarding },
        };
    if (options.everything) {
      await this.repository.clear();
      await this.repository.clearBackup();
      this.backup = null;
    }
    this.status = { kind: 'ready', restored: false, repaired: false };
    await this.commit(appendAudit(next, now, 'simulation.reset', options.everything ? 'All local data deleted and simulation restarted' : 'Simulation reset to fictional seed data'));
    return ok(undefined);
  }
}

function toBackupInfo(backup: StoredBackup | null): BackupInfo | null {
  return backup ? { savedAt: backup.savedAt, reason: backup.reason, fromVersion: backup.fromVersion, size: backup.content.length } : null;
}

function isPersistedDocumentVersion(value: unknown): number | null {
  const version = typeof value === 'object' && value !== null ? (value as { schemaVersion?: unknown }).schemaVersion : undefined;
  return typeof version === 'number' && Number.isSafeInteger(version) ? version : null;
}

export function errorMessage(error: DomainError): string {
  return error.message;
}

/**
 * Awaits code or content that is fetched on first use. A failed fetch (offline,
 * or a chunk removed by a newer release) becomes an UNAVAILABLE result the page
 * can show, instead of an unhandled rejection; nothing in the simulation changes.
 */
async function loadOnDemand<T>(load: () => Promise<T>, what: string): Promise<Result<T>> {
  try {
    return ok(await load());
  } catch {
    return fail('UNAVAILABLE', `${what} Check your connection and reload the page.`);
  }
}
