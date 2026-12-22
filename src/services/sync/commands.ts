/**
 * The commands a device can send, and how each one runs on a SimulationApi.
 *
 * Shared by the app's synced client (which runs a command on its local preview
 * before sending it) and the API server (which checks the arguments' shape and
 * then runs the same function on the learner's document). One mapping, so the
 * device and the server cannot drift.
 *
 * Money commands use the command's id as the ledger idempotency key.
 */
import type { Cents } from '@/domain/core/money';
import type { SimDate } from '@/domain/core/dates';
import type { DraftInput } from '@/domain/learning/drafts';
import type { FirstPaycheckSubmission } from '@/domain/learning/exercises/firstPaycheck';
import type { CardPaydownSubmission } from '@/domain/learning/exercises/cardPaydown';
import type { PortfolioSubmission } from '@/domain/learning/exercises/portfolioChallenge';
import type { OnboardingInput } from '../operations';
import type { Profile, Settings } from '../appState';
import type { ApiResult, SimulationApi } from '../simulationApi';
import type { InvestAccount, OrderRequest, TargetLine } from '@/domain/markets/orders';

type NoArgs = Record<never, never>;

export interface CommandArgs {
  deposit: { accountId: string; amount: Cents; description?: string };
  withdraw: { accountId: string; toAccountId: string; amount: Cents; description?: string };
  transfer: { fromAccountId: string; toAccountId: string; amount: Cents; description?: string };
  recordIncome: { accountId: string; amount: Cents; payer?: string; description?: string };
  recordExpense: { fromAccountId: string; amount: Cents; categoryAccountId: string; payee: string; description?: string };
  payBill: { fromAccountId: string; amount: Cents; categoryAccountId: string; payee: string; scheduledDate?: SimDate };
  payCreditCard: { fromAccountId: string; cardAccountId: string; amount: Cents };
  payLoan: { fromAccountId: string; loanAccountId: string; amount: Cents };
  reverseTransaction: { transactionId: string; reason: string };
  cancelScheduled: { transactionId: string };
  advanceClock: { target: SimDate };
  openBrokerageAccount: NoArgs;
  placeOrder: OrderRequest;
  cancelOrder: { orderId: string };
  setWatching: { instrumentId: string; watching: boolean };
  setTargets: { account: InvestAccount; lines: TargetLine[] };
  rebalance: { account: InvestAccount };
  setBudgetLine: { month: string; categoryId: string; amount: Cents };
  setPlannedIncome: { month: string; amount: Cents };
  startBudgetPlan: { month: string };
  createBudgetCategory: { name: string; group: 'needs' | 'wants' };
  startLesson: { lessonId: string };
  answerLessonCheck: { lessonId: string; optionId: string };
  completeLesson: { lessonId: string };
  recordMilestone: { id: string };
  /** Checked by the exercise's own validator inside the engine. */
  submitFirstPaycheck: { submission: unknown; startedAt: string };
  submitCardPaydown: { submission: unknown; startedAt: string };
  submitPortfolio: { submission: unknown; startedAt: string };
  saveExerciseDraft: { exerciseId: string; draft: DraftInput };
  discardExerciseDraft: { exerciseId: string };
  updateSettings: Partial<Settings>;
  completeOnboarding: OnboardingInput;
  skipOnboarding: NoArgs;
  updateProfile: Partial<Pick<Profile, 'displayName' | 'experienceLevel'>>;
  deleteBackup: NoArgs;
  resetSimulation: { everything?: boolean };
}

export type CommandName = keyof CommandArgs;

type Runner<K extends CommandName> = (api: SimulationApi, args: CommandArgs[K], commandId: string) => Promise<ApiResult<unknown>>;

export const COMMAND_RUNNERS: { readonly [K in CommandName]: Runner<K> } = {
  deposit: (api, a, id) => api.deposit(a, id),
  withdraw: (api, a, id) => api.withdraw(a, id),
  transfer: (api, a, id) => api.transfer(a, id),
  recordIncome: (api, a, id) => api.recordIncome(a, id),
  recordExpense: (api, a, id) => api.recordExpense(a, id),
  payBill: (api, a, id) => api.payBill(a, id),
  payCreditCard: (api, a, id) => api.payCreditCard(a, id),
  payLoan: (api, a, id) => api.payLoan(a, id),
  reverseTransaction: (api, a, id) => api.reverseTransaction(a, id),
  cancelScheduled: (api, a) => api.cancelScheduled(a.transactionId),
  advanceClock: (api, a) => api.advanceClock(a.target),
  openBrokerageAccount: (api) => api.openBrokerageAccount(),
  placeOrder: (api, a, id) => api.placeOrder(a, id),
  cancelOrder: (api, a) => api.cancelOrder(a.orderId),
  setWatching: (api, a) => api.setWatching(a.instrumentId, a.watching),
  setTargets: (api, a) => api.setTargets(a.account, a.lines),
  rebalance: (api, a, id) => api.rebalance(a.account, id),
  setBudgetLine: (api, a) => api.setBudgetLine(a.month, a.categoryId, a.amount),
  setPlannedIncome: (api, a) => api.setPlannedIncome(a.month, a.amount),
  startBudgetPlan: (api, a) => api.startBudgetPlan(a.month),
  createBudgetCategory: (api, a) => api.createBudgetCategory(a),
  startLesson: (api, a) => api.startLesson(a.lessonId),
  answerLessonCheck: (api, a) => api.answerLessonCheck(a.lessonId, a.optionId),
  completeLesson: (api, a) => api.completeLesson(a.lessonId),
  recordMilestone: (api, a) => api.recordMilestone(a.id),
  submitFirstPaycheck: (api, a) => api.submitFirstPaycheck(a.submission as FirstPaycheckSubmission, a.startedAt),
  submitCardPaydown: (api, a) => api.submitCardPaydown(a.submission as CardPaydownSubmission, a.startedAt),
  submitPortfolio: (api, a) => api.submitPortfolio(a.submission as PortfolioSubmission, a.startedAt),
  saveExerciseDraft: (api, a) => api.saveExerciseDraft(a.exerciseId, a.draft),
  discardExerciseDraft: (api, a) => api.discardExerciseDraft(a.exerciseId),
  updateSettings: (api, a) => api.updateSettings(a),
  completeOnboarding: (api, a) => api.completeOnboarding(a),
  skipOnboarding: (api) => api.skipOnboarding(),
  updateProfile: (api, a) => api.updateProfile(a),
  deleteBackup: (api) => api.deleteBackup(),
  resetSimulation: (api, a) => api.resetSimulation(a),
};

export function isCommandName(name: string): name is CommandName {
  return Object.hasOwn(COMMAND_RUNNERS, name);
}

/** Runs a command whose arguments were checked elsewhere (by the server's validators, or because the app built them). */
export function runCommand(api: SimulationApi, name: CommandName, args: unknown, commandId: string): Promise<ApiResult<unknown>> {
  const runner = COMMAND_RUNNERS[name] as Runner<CommandName>;
  return runner(api, args as never, commandId);
}
