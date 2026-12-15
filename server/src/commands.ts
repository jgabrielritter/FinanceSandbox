/**
 * Every change a device can make, by name. Each entry checks the shape of its
 * arguments and then calls the same SimulationApi method the app calls, so
 * the server enforces exactly the rules the app does: no second copy of any
 * financial rule lives here.
 *
 * Financial commands use the command's id as the ledger idempotency key, so a
 * command replayed after its log entry is gone is still posted only once.
 */
import type { SimulationApi, ApiResult } from '@/services/simulationApi';
import type { DraftInput } from '@/domain/learning/drafts';
import type { FirstPaycheckSubmission } from '@/domain/learning/exercises/firstPaycheck';
import type { CardPaydownSubmission } from '@/domain/learning/exercises/cardPaydown';
import type { Settings } from '@/services/appState';
import { MAX_DRAFT_STEP } from '@/domain/learning/drafts';
import { anything, boolean, cents, id, integer, month, object, oneOf, simDate, text, timestamp, type Check } from './validate';

export interface CommandContext {
  /** The command's id from the device; doubles as the ledger idempotency key. */
  commandId: string;
}

interface CommandSpec<A> {
  args: Check<A>;
  run(api: SimulationApi, args: A, context: CommandContext): Promise<ApiResult<unknown>>;
}

function command<A>(args: Check<A>, run: CommandSpec<A>['run']): CommandSpec<unknown> {
  return { args, run } as CommandSpec<unknown>;
}

const description = text({ max: 200 });
const payee = text({ min: 1, max: 100 });
const none = object({});

/** Milestones the app records directly; the rest are awarded by the engine itself. */
export const CLIENT_MILESTONES = ['viewed-ledger-entries'] as const;

const SETTINGS = object({}, {
  mode: oneOf(['guided', 'independent'] as const),
  motion: oneOf(['system', 'reduce', 'full'] as const),
  theme: oneOf(['system', 'light', 'dark'] as const),
  textSize: oneOf(['default', 'large', 'larger'] as const),
  confirmTransactions: boolean,
}) satisfies Check<Partial<Settings>>;

const DRAFT = object(
  { submission: anything, step: integer({ min: 0, max: MAX_DRAFT_STEP }), maxStep: integer({ min: 0, max: MAX_DRAFT_STEP }), startedAt: timestamp },
  { basedOnAttempt: integer({ min: 1, max: 10_000 }) },
) satisfies Check<DraftInput>;

export const COMMANDS: Record<string, CommandSpec<unknown>> = {
  // ----- Money (all simulated) -------------------------------------------
  deposit: command(
    object({ accountId: id, amount: cents }, { description }),
    (api, a, c) => api.deposit(a, c.commandId),
  ),
  withdraw: command(
    object({ accountId: id, toAccountId: id, amount: cents }, { description }),
    (api, a, c) => api.withdraw(a, c.commandId),
  ),
  transfer: command(
    object({ fromAccountId: id, toAccountId: id, amount: cents }, { description }),
    (api, a, c) => api.transfer(a, c.commandId),
  ),
  recordIncome: command(
    object({ accountId: id, amount: cents }, { payer: payee, description }),
    (api, a, c) => api.recordIncome(a, c.commandId),
  ),
  recordExpense: command(
    object({ fromAccountId: id, amount: cents, categoryAccountId: id, payee }, { description }),
    (api, a, c) => api.recordExpense(a, c.commandId),
  ),
  payBill: command(
    object({ fromAccountId: id, amount: cents, categoryAccountId: id, payee }, { scheduledDate: simDate }),
    (api, a, c) => api.payBill(a, c.commandId),
  ),
  payCreditCard: command(
    object({ fromAccountId: id, cardAccountId: id, amount: cents }),
    (api, a, c) => api.payCreditCard(a, c.commandId),
  ),
  payLoan: command(
    object({ fromAccountId: id, loanAccountId: id, amount: cents }),
    (api, a, c) => api.payLoan(a, c.commandId),
  ),
  reverseTransaction: command(
    object({ transactionId: id, reason: text({ max: 500 }) }),
    (api, a, c) => api.reverseTransaction(a, c.commandId),
  ),
  cancelScheduled: command(object({ transactionId: id }), (api, a) => api.cancelScheduled(a.transactionId)),
  advanceClock: command(object({ target: simDate }), (api, a) => api.advanceClock(a.target)),

  // ----- Budgeting --------------------------------------------------------
  setBudgetLine: command(object({ month, categoryId: id, amount: cents }), (api, a) => api.setBudgetLine(a.month, a.categoryId, a.amount)),
  setPlannedIncome: command(object({ month, amount: cents }), (api, a) => api.setPlannedIncome(a.month, a.amount)),
  startBudgetPlan: command(object({ month }), (api, a) => api.startBudgetPlan(a.month)),
  createBudgetCategory: command(
    object({ name: text({ min: 1, max: 60 }), group: oneOf(['needs', 'wants'] as const) }),
    (api, a) => api.createBudgetCategory(a),
  ),

  // ----- Learning -----------------------------------------------------------
  startLesson: command(object({ lessonId: id }), (api, a) => api.startLesson(a.lessonId)),
  answerLessonCheck: command(object({ lessonId: id, optionId: id }), (api, a) => api.answerLessonCheck(a.lessonId, a.optionId)),
  completeLesson: command(object({ lessonId: id }), (api, a) => api.completeLesson(a.lessonId)),
  recordMilestone: command(object({ id: oneOf(CLIENT_MILESTONES) }), (api, a) => api.recordMilestone(a.id)),
  // The submission is checked by the exercise's own validator inside the engine.
  submitFirstPaycheck: command(
    object({ submission: anything, startedAt: timestamp }),
    (api, a) => api.submitFirstPaycheck(a.submission as FirstPaycheckSubmission, a.startedAt),
  ),
  submitCardPaydown: command(
    object({ submission: anything, startedAt: timestamp }),
    (api, a) => api.submitCardPaydown(a.submission as CardPaydownSubmission, a.startedAt),
  ),
  saveExerciseDraft: command(object({ exerciseId: id, draft: DRAFT }), (api, a) => api.saveExerciseDraft(a.exerciseId, a.draft)),
  discardExerciseDraft: command(object({ exerciseId: id }), (api, a) => api.discardExerciseDraft(a.exerciseId)),

  // ----- Profile, settings and data ------------------------------------------
  updateSettings: command(SETTINGS, (api, a) => api.updateSettings(a)),
  completeOnboarding: command(
    object({
      displayName: text({ max: 100 }),
      experienceLevel: oneOf(['beginner', 'intermediate', 'advanced'] as const),
      focus: oneOf(['paycheck', 'budget', 'emergency-fund', 'debt', 'investing'] as const),
      mode: oneOf(['guided', 'independent'] as const),
      emergencyFundTarget: cents,
    }),
    (api, a) => api.completeOnboarding(a),
  ),
  skipOnboarding: command(none, (api) => api.skipOnboarding()),
  updateProfile: command(
    object({}, { displayName: text({ max: 100 }), experienceLevel: oneOf(['beginner', 'intermediate', 'advanced'] as const) }),
    (api, a) => api.updateProfile(a),
  ),
  deleteBackup: command(none, (api) => api.deleteBackup()),
  resetSimulation: command(object({}, { everything: boolean }), (api, a) => api.resetSimulation(a)),
};

export const COMMAND_NAMES = Object.keys(COMMANDS);
