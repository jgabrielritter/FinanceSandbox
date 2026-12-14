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
import { CARD_PAYDOWN_EXERCISE_ID, FIRST_PAYCHECK_EXERCISE_ID, getLesson } from '@/domain/learning/curriculum';
import { evaluateFirstPaycheck } from '@/domain/learning/exercises/evaluateFirstPaycheck';
import { FIRST_PAYCHECK, type FirstPaycheckSubmission } from '@/domain/learning/exercises/firstPaycheck';
import { simulateFirstPaycheckMonth } from '@/domain/learning/exercises/simulateMonth';
import { validateFirstPaycheckSubmission } from '@/domain/learning/exercises/validateSubmission';
import type { DraftInput, ExerciseDraft } from '@/domain/learning/drafts';
import { CARD_PAYDOWN, validateCardPaydownSubmission, type CardPaydownSubmission } from '@/domain/learning/exercises/cardPaydown';
import type { CardPaydownAttempt, FirstPaycheckAttempt } from '@/domain/learning/progress';
import type { StateRepository } from '@/data/repository';
import type { AppState, Profile, Settings } from './appState';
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

export type ApiResult<T> = Result<T>;

export type LoadStatus =
  | { kind: 'loading' }
  | { kind: 'ready'; restored: boolean; repaired: boolean; discardedUnreadable?: boolean }
  | { kind: 'error'; message: string };

export interface TransactionResult {
  transaction: LedgerTransaction;
  duplicate: boolean;
}

type Listener = () => void;

export interface SimulationApiOptions {
  repository: StateRepository;
  /** Injectable clock for deterministic tests. */
  now?: () => string;
}

export class SimulationApi {
  private state: AppState;
  private listeners = new Set<Listener>();
  private readonly repository: StateRepository;
  private readonly now: () => string;
  private status: LoadStatus = { kind: 'loading' };
  private persistError: string | null = null;
  readonly ready: Promise<void>;

  constructor(options: SimulationApiOptions) {
    this.repository = options.repository;
    this.now = options.now ?? (() => new Date().toISOString());
    this.state = createInitialState(this.now());
    this.ready = this.load();
  }

  // ----- Reading ----------------------------------------------------------

  getState = (): AppState => this.state;
  getStatus = (): LoadStatus => this.status;
  getPersistError = (): string | null => this.persistError;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  reconcile(): ReconciliationReport {
    return reconcile(this.state.ledger);
  }

  // ----- Lifecycle --------------------------------------------------------

  private async load(): Promise<void> {
    try {
      const raw = await this.repository.load();
      if (raw === null) {
        this.status = { kind: 'ready', restored: false, repaired: false };
        await this.persist();
      } else if (isPersistedState(raw)) {
        const verified = verifyOnLoad(raw);
        if (!verified.ok) {
          this.status = { kind: 'error', message: 'Saved simulation data failed integrity checks. You can export it for inspection or reset the simulation.' };
          this.state = raw;
        } else {
          const sanitized = sanitizeLoadedDrafts(verified.state, this.now());
          this.state = sanitized.state;
          this.status = { kind: 'ready', restored: true, repaired: verified.repaired };
          if (sanitized.changed) await this.persist();
        }
      } else {
        this.status = { kind: 'ready', restored: false, repaired: false, discardedUnreadable: true };
        this.state = appendAudit(this.state, this.now(), 'storage.unreadable', 'Saved data was missing or from an unsupported version; started a fresh simulation');
        await this.persist();
      }
    } catch (error) {
      this.status = { kind: 'error', message: error instanceof Error ? error.message : 'Could not load saved data' };
    }
    this.emit();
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
    return this.run((state, now) => {
      const full = { ...command, idempotencyKey, source: { context } } as FinancialCommand;
      const posted = postCommand(state, full, now);
      if (!posted.ok) return posted;
      let next = posted.value.state;
      if (!posted.value.duplicate) {
        const t = posted.value.transaction;
        next = appendAudit(next, now, `transaction.${t.status}`, `${t.id} ${t.type}: ${t.description}`);
        if (context === 'banking' && !next.learning.milestones['first-banking-transaction']) {
          next = { ...next, learning: { ...next.learning, milestones: { ...next.learning.milestones, 'first-banking-transaction': now } } };
        }
      }
      return ok({ state: next, value: { transaction: posted.value.transaction, duplicate: posted.value.duplicate } });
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

  answerLessonCheck(lessonId: string, optionId: string): Promise<ApiResult<{ correct: boolean; feedback: string }>> {
    return this.run((state, now) => {
      const lesson = getLesson(lessonId);
      const option = lesson?.check?.options.find((o) => o.id === optionId);
      if (!lesson || !option) return fail('NOT_FOUND', 'Question not found');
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
  submitFirstPaycheck(submission: FirstPaycheckSubmission, startedAt: string): Promise<ApiResult<FirstPaycheckAttempt>> {
    return this.run((state, now) => {
      const attempts = state.learning.attempts.filter((a) => a.exerciseId === FIRST_PAYCHECK.id);
      const number = attempts.length + 1;
      const id = `attempt-${FIRST_PAYCHECK.id}-${number}`;
      const challengeId = `ch-${number}-${FIRST_PAYCHECK.id}`;
      const valid = validateFirstPaycheckSubmission(submission);
      if (!valid.ok) return valid;
      submission = valid.value;
      const simulated = simulateFirstPaycheckMonth(state.ledger, submission, { challengeId, recordedAt: now });
      if (!simulated.ok) return simulated;
      const evaluation = evaluateFirstPaycheck(submission, simulated.value.outcome);
      const attempt: FirstPaycheckAttempt = {
        id, exerciseId: FIRST_PAYCHECK_EXERCISE_ID, exerciseVersion: FIRST_PAYCHECK.version, number, challengeId, startedAt, submittedAt: now,
        submission, evaluation, outcome: simulated.value.outcome,
      };
      // The submitted plan replaces the draft in the same change, so a reload never shows a stale draft.
      let next: AppState = removeExerciseDraft({ ...state, ledger: simulated.value.ledger, learning: { ...state.learning, attempts: [...state.learning.attempts, attempt] } }, FIRST_PAYCHECK.id);
      next = appendAudit(next, now, 'exercise.submitted', `${FIRST_PAYCHECK.title} attempt ${number}: ${evaluation.score}/${evaluation.maxScore} (${evaluation.level})`);
      return ok({ state: next, value: attempt });
    });
  }

  /** Runs three statement cycles in fresh challenge accounts, evaluates them and records the attempt. */
  async submitCardPaydown(submission: CardPaydownSubmission, startedAt: string): Promise<ApiResult<CardPaydownAttempt>> {
    // Loaded on first use so the simulation and scoring code stays out of the main bundle.
    const [{ simulateCardPaydown }, { evaluateCardPaydown }] = await Promise.all([
      import('@/domain/learning/exercises/simulateCardPaydown'),
      import('@/domain/learning/exercises/evaluateCardPaydown'),
    ]);
    return this.run((state, now) => {
      const number = state.learning.attempts.filter((a) => a.exerciseId === CARD_PAYDOWN.id).length + 1;
      const id = `attempt-${CARD_PAYDOWN.id}-${number}`;
      const challengeId = `ch-${number}-${CARD_PAYDOWN.id}`;
      const valid = validateCardPaydownSubmission(submission);
      if (!valid.ok) return valid;
      const simulated = simulateCardPaydown(state.ledger, valid.value, { challengeId, recordedAt: now });
      if (!simulated.ok) return simulated;
      const evaluation = evaluateCardPaydown(valid.value, simulated.value.outcome);
      const attempt: CardPaydownAttempt = {
        id, exerciseId: CARD_PAYDOWN_EXERCISE_ID, exerciseVersion: CARD_PAYDOWN.version, number, challengeId, startedAt, submittedAt: now,
        submission: valid.value, evaluation, outcome: simulated.value.outcome,
      };
      let next: AppState = removeExerciseDraft({ ...state, ledger: simulated.value.ledger, learning: { ...state.learning, attempts: [...state.learning.attempts, attempt] } }, CARD_PAYDOWN.id);
      next = appendAudit(next, now, 'exercise.submitted', `${CARD_PAYDOWN.title} attempt ${number}: ${evaluation.score}/${evaluation.maxScore} (${evaluation.level})`);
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
    if (options.everything) await this.repository.clear();
    this.status = { kind: 'ready', restored: false, repaired: false };
    await this.commit(appendAudit(next, now, 'simulation.reset', options.everything ? 'All local data deleted and simulation restarted' : 'Simulation reset to fictional seed data'));
    return ok(undefined);
  }
}

export function errorMessage(error: DomainError): string {
  return error.message;
}
