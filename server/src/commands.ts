/**
 * Argument checks for every command a device can send. Each check refuses
 * unknown fields and wrong types; the command then runs through the shared
 * runner in src/services/sync/commands.ts (the same one the app's client
 * uses), so every financial rule is the engine's, not a copy.
 */
import type { Settings } from '@/services/appState';
import { MAX_DRAFT_STEP, type DraftInput } from '@/domain/learning/drafts';
import { MAX_LIMIT_PRICE, MAX_ORDER_UNITS } from '@/domain/markets/orders';
import { FULL_WEIGHT, MAX_TARGET_LINES } from '@/domain/markets/rebalance';
import type { CommandArgs, CommandName } from '@/services/sync/commands';
import { anything, array, boolean, cents, id, integer, month, object, oneOf, simDate, text, timestamp, type Check } from './validate';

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

const INVEST_ACCOUNT = oneOf(['brokerage', 'retirement'] as const);

const EXPERIENCE = oneOf(['beginner', 'intermediate', 'advanced'] as const);

export const ARGUMENT_CHECKS: { readonly [K in CommandName]: Check<CommandArgs[K]> } = {
  // ----- Money (all simulated) -------------------------------------------
  deposit: object({ accountId: id, amount: cents }, { description }),
  withdraw: object({ accountId: id, toAccountId: id, amount: cents }, { description }),
  transfer: object({ fromAccountId: id, toAccountId: id, amount: cents }, { description }),
  recordIncome: object({ accountId: id, amount: cents }, { payer: payee, description }),
  recordExpense: object({ fromAccountId: id, amount: cents, categoryAccountId: id, payee }, { description }),
  payBill: object({ fromAccountId: id, amount: cents, categoryAccountId: id, payee }, { scheduledDate: simDate }),
  payCreditCard: object({ fromAccountId: id, cardAccountId: id, amount: cents }),
  payLoan: object({ fromAccountId: id, loanAccountId: id, amount: cents }),
  reverseTransaction: object({ transactionId: id, reason: text({ max: 500 }) }),
  cancelScheduled: object({ transactionId: id }),
  advanceClock: object({ target: simDate }),

  // ----- Investing (all simulated) -------------------------------------------
  openBrokerageAccount: none,
  placeOrder: object(
    { instrumentId: id, side: oneOf(['buy', 'sell'] as const), type: oneOf(['market', 'limit'] as const), quantityUnits: integer({ min: 1, max: MAX_ORDER_UNITS }) },
    { limitPriceCents: integer({ min: 1, max: MAX_LIMIT_PRICE }), account: INVEST_ACCOUNT },
  ),
  cancelOrder: object({ orderId: id }),
  setWatching: object({ instrumentId: id, watching: boolean }),
  setTargets: object({ account: INVEST_ACCOUNT, lines: array(object({ instrumentId: id, weightBps: integer({ min: 0, max: FULL_WEIGHT }) }), { max: MAX_TARGET_LINES }) }),
  rebalance: object({ account: INVEST_ACCOUNT }),

  // ----- Budgeting --------------------------------------------------------
  setBudgetLine: object({ month, categoryId: id, amount: cents }),
  setPlannedIncome: object({ month, amount: cents }),
  startBudgetPlan: object({ month }),
  createBudgetCategory: object({ name: text({ min: 1, max: 60 }), group: oneOf(['needs', 'wants'] as const) }),

  // ----- Learning -----------------------------------------------------------
  startLesson: object({ lessonId: id }),
  answerLessonCheck: object({ lessonId: id, optionId: id }),
  completeLesson: object({ lessonId: id }),
  recordMilestone: object({ id: oneOf(CLIENT_MILESTONES) }),
  submitFirstPaycheck: object({ submission: anything, startedAt: timestamp }),
  submitCardPaydown: object({ submission: anything, startedAt: timestamp }),
  submitPortfolio: object({ submission: anything, startedAt: timestamp }),
  saveExerciseDraft: object({ exerciseId: id, draft: DRAFT }),
  discardExerciseDraft: object({ exerciseId: id }),

  // ----- Profile, settings and data ------------------------------------------
  updateSettings: SETTINGS,
  completeOnboarding: object({
    displayName: text({ max: 100 }),
    experienceLevel: EXPERIENCE,
    focus: oneOf(['paycheck', 'budget', 'emergency-fund', 'debt', 'investing'] as const),
    mode: oneOf(['guided', 'independent'] as const),
    emergencyFundTarget: cents,
  }),
  skipOnboarding: none,
  updateProfile: object({}, { displayName: text({ max: 100 }), experienceLevel: EXPERIENCE }),
  deleteBackup: none,
  resetSimulation: object({}, { everything: boolean }),
};
