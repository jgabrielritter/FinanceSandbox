/**
 * Runs a card-paydown plan through three statement cycles in isolated
 * challenge accounts. Payments, purchases, interest and late fees are real,
 * balanced postings made through the transaction processor, and interest and
 * fees come from the same statement engine as the learner's own card.
 */
import { addDays, addMonths, compareDates, formatMonth, monthKey, startOfMonth, type SimDate } from '../../core/dates';
import type { BasisPoints, Cents } from '../../core/money';
import { fail, ok, type Result } from '../../core/result';
import { classForKind } from '../../ledger/accounts';
import { computeBalances, createLedger, openAccount } from '../../ledger/ledger';
import { processCommand, type CommandInput, type FinancialCommand } from '../../ledger/processor';
import { SPENDING_CATEGORIES, systemAccounts } from '../../ledger/systemAccounts';
import type { Account, AccountKind, AccountTerms, LedgerState } from '../../ledger/types';
import { cardStatements, dueCardCharges, type CardStatement } from '../../credit/statements';
import { CARD_PAYDOWN, type CardPaydownDefinition, type CardPaydownSubmission } from './cardPaydown';

export type CardTimelineOutcome = 'received' | 'paid' | 'charged_to_card' | 'card_payment' | 'partial_payment' | 'missed' | 'interest' | 'late_fee';

export interface CardTimelineEvent {
  date: SimDate;
  label: string;
  amount: Cents;
  outcome: CardTimelineOutcome;
  explanation: string;
  transactionIds: string[];
}

export interface CardPaydownOutcome {
  challengeId: string;
  accountIds: { checking: string; card: string };
  timeline: CardTimelineEvent[];
  /** Every statement in the scenario, oldest first, as of the last simulated day. */
  statements: CardStatement[];
  totals: { interest: Cents; fees: Cents; payments: Cents; cardPurchases: Cents };
  ending: { checking: Cents; card: Cents };
  /** Utilization on the last statement of the scenario: what would likely be reported. */
  finalUtilizationBps: BasisPoints;
  lowestChecking: { amount: Cents; date: SimDate };
  /** Statements whose minimum was not paid by the due date. */
  missedPayments: number;
  /** Simulated date range: first day and the last day processed (the day after the final close). */
  period: { from: SimDate; to: SimDate };
}

export interface SimulateCardOptions {
  challengeId: string;
  recordedAt: string;
}

/** Days after a statement closes that an "as soon as the statement arrives" payment is made. */
export const PAY_AFTER_STATEMENT_DAYS = 5;
const EVERYDAY_DAYS = [7, 14, 21] as const;
const INCOME_DAY = 1;
const ESSENTIALS_DAY = 3;

function challengeAccount(challengeId: string, suffix: string, name: string, kind: AccountKind, openedOn: SimDate, terms?: AccountTerms): Account {
  return {
    id: `${challengeId}:${suffix}`, name, class: classForKind(kind), kind, scope: 'challenge', challengeId,
    status: 'open', currency: 'USD', openedOn, institution: 'Sandbox Bank (challenge)', ...(terms ? { terms } : {}),
  };
}

const dayOfMonth = (date: SimDate) => Number(date.slice(8, 10));

/** The scenario ends the day after the last cycle closes, so that cycle's interest is posted. */
export function scenarioEnd(definition: CardPaydownDefinition): SimDate {
  return startOfMonth(addMonths(monthKey(definition.startDate), definition.months));
}

/** Amount the plan pays toward one statement, before checking whether the money is there. */
export function plannedPayment(submission: Pick<CardPaydownSubmission, 'plan' | 'fixedAmount'>, statement: Pick<CardStatement, 'minimumDue' | 'closingBalance'>): Cents {
  if (submission.plan === 'statement') return statement.closingBalance;
  if (submission.plan === 'fixed') return Math.max(statement.minimumDue, submission.fixedAmount);
  return statement.minimumDue;
}

export function simulateCardPaydown(
  initial: LedgerState,
  submission: CardPaydownSubmission,
  options: SimulateCardOptions,
  definition: CardPaydownDefinition = CARD_PAYDOWN,
): Result<{ ledger: LedgerState; outcome: CardPaydownOutcome }> {
  const { challengeId, recordedAt } = options;
  const start = definition.startDate;
  const end = scenarioEnd(definition);
  const ids = { checking: `${challengeId}:checking`, card: `${challengeId}:card` };
  const accounts = [
    challengeAccount(challengeId, 'checking', 'Challenge Checking', 'checking', start),
    challengeAccount(challengeId, 'card', 'Challenge Credit Card', 'credit_card', start, {
      type: 'credit_card', aprBps: definition.card.aprBps, creditLimit: definition.card.limit, minimumPayment: definition.card.minimumFloor,
    }),
  ];

  let ledger = initial;
  for (const account of accounts) {
    if (ledger.accounts[account.id]) return fail('INVALID_STATE', 'This attempt has already been simulated');
    const opened = openAccount(ledger, account);
    if (!opened.ok) return opened;
    ledger = opened.value;
  }

  const source = { context: 'exercise' as const, challengeId, attemptId: challengeId };
  let sequence = 0;
  const post = (command: CommandInput, date: SimDate, idempotencyKey?: string): Result<string> => {
    sequence += 1;
    const full = { ...command, idempotencyKey: idempotencyKey ?? `${challengeId}:${sequence}`, source, date } as FinancialCommand;
    const result = processCommand(ledger, full, { recordedAt, today: date });
    if (!result.ok) return result;
    ledger = result.value.ledger;
    return ok(result.value.transaction.id);
  };
  const balance = (accountId: string) => computeBalances(ledger)[accountId] ?? { posted: 0, available: 0 };
  const cardRoom = () => definition.card.limit - balance(ids.card).posted;

  const openings: Array<[string, Cents]> = [[ids.checking, definition.startingChecking], [ids.card, definition.card.balance]];
  for (const [accountId, amount] of openings) {
    if (amount <= 0) continue;
    const result = post({ kind: 'opening_balance', accountId, amount, description: 'Scenario starting balance' }, start);
    if (!result.ok) return result;
  }

  const timeline: CardTimelineEvent[] = [];
  const totals = { interest: 0, fees: 0, payments: 0, cardPurchases: 0 };
  let lowestChecking = { amount: balance(ids.checking).posted, date: start };
  const paid = new Set<string>();
  const everydayEach = Math.floor(definition.monthlyEveryday / EVERYDAY_DAYS.length);

  for (let date = start; compareDates(date, end) <= 0; date = addDays(date, 1)) {
    const inScenario = compareDates(date, end) < 0;

    // 1. Issuer charges: interest for a cycle that closed yesterday, a late fee for a missed due date.
    for (const charge of dueCardCharges(ledger, ids.card, date)) {
      const command: CommandInput = charge.kind === 'interest'
        ? { kind: 'interest_charged', accountId: ids.card, amount: charge.amount, description: charge.description }
        : { kind: 'fee', accountId: ids.card, amount: charge.amount, reason: 'Late payment', description: charge.description };
      const result = post(command, charge.date, `${challengeId}:${charge.idempotencyKey}`);
      if (!result.ok) return result;
      if (charge.kind === 'interest') {
        totals.interest += charge.amount;
        timeline.push({ date: charge.date, label: 'Interest charged', amount: charge.amount, outcome: 'interest', explanation: 'The previous statement was not paid in full, so the cycle’s average daily balance was charged interest.', transactionIds: [result.value] });
      } else {
        totals.fees += charge.amount;
        timeline.push({ date: charge.date, label: 'Late fee', amount: charge.amount, outcome: 'late_fee', explanation: 'The minimum payment did not arrive by the due date.', transactionIds: [result.value] });
      }
    }
    if (!inScenario) break;
    const day = dayOfMonth(date);

    // 2. Pay and essentials.
    if (day === INCOME_DAY) {
      const result = post({ kind: 'income', accountId: ids.checking, amount: definition.monthlyTakeHome, payer: 'Employer (fictional)', description: 'Paycheck — one month of take-home pay' }, date);
      if (!result.ok) return result;
      timeline.push({ date, label: 'Take-home pay deposited', amount: definition.monthlyTakeHome, outcome: 'received', explanation: 'One month of take-home pay.', transactionIds: [result.value] });
    }
    if (day === ESSENTIALS_DAY) {
      const amount = definition.monthlyEssentials;
      if (balance(ids.checking).available >= amount) {
        const result = post({ kind: 'bill_payment', fromAccountId: ids.checking, amount, categoryAccountId: SPENDING_CATEGORIES.housing, payee: 'Rent, utilities and bills', description: 'Monthly essentials' }, date);
        if (!result.ok) return result;
        timeline.push({ date, label: 'Essentials paid', amount, outcome: 'paid', explanation: 'Rent, utilities, phone, insurance and the loan payment, from checking.', transactionIds: [result.value] });
      } else {
        timeline.push({ date, label: 'Essentials', amount, outcome: 'missed', explanation: 'Checking could not cover the month’s essential bills.', transactionIds: [] });
      }
    }

    // 3. Groceries and fuel.
    if ((EVERYDAY_DAYS as readonly number[]).includes(day)) {
      const amount = everydayEach;
      const useCard = submission.everyday === 'card' ? cardRoom() >= amount : balance(ids.checking).available < amount && cardRoom() >= amount;
      if (useCard) {
        const result = post({ kind: 'expense', fromAccountId: ids.card, amount, categoryAccountId: SPENDING_CATEGORIES.groceries, payee: 'Groceries and fuel', description: 'Groceries and fuel (credit card)' }, date);
        if (!result.ok) return result;
        totals.cardPurchases += amount;
        timeline.push({ date, label: 'Groceries and fuel', amount, outcome: 'charged_to_card', explanation: submission.everyday === 'card' ? 'Put on the card, as planned.' : 'Checking was too low, so this went on the card.', transactionIds: [result.value] });
      } else if (balance(ids.checking).available >= amount) {
        const result = post({ kind: 'expense', fromAccountId: ids.checking, amount, categoryAccountId: SPENDING_CATEGORIES.groceries, payee: 'Groceries and fuel', description: 'Groceries and fuel' }, date);
        if (!result.ok) return result;
        timeline.push({ date, label: 'Groceries and fuel', amount, outcome: 'paid', explanation: submission.everyday === 'debit' ? 'Paid from checking, as planned.' : 'The card was at its limit, so this came from checking.', transactionIds: [result.value] });
      } else {
        timeline.push({ date, label: 'Groceries and fuel', amount, outcome: 'missed', explanation: 'Neither checking nor the card had room.', transactionIds: [] });
      }
    }

    // 4. The card payment for any statement whose planned payment day is today.
    for (const statement of cardStatements(ledger, ids.card, date)) {
      const payDay = submission.timing === 'due_date' ? statement.due : addDays(statement.close, PAY_AFTER_STATEMENT_DAYS);
      if (payDay !== date || paid.has(statement.month) || statement.closingBalance <= 0) continue;
      paid.add(statement.month);
      const owed = balance(ids.card).posted;
      const minimum = Math.min(statement.minimumDue, owed);
      const target = Math.min(plannedPayment(submission, statement), owed);
      const cash = Math.max(0, balance(ids.checking).available);
      // The minimum is always paid if checking can cover it; anything more only uses money above the cushion.
      const amount = Math.min(target, Math.max(Math.min(minimum, cash), cash - submission.buffer));
      const label = `Card payment (${statement.carriedIn ? 'opening' : formatMonth(statement.month)} statement)`;
      if (amount <= 0) {
        timeline.push({ date, label, amount: minimum, outcome: 'missed', explanation: 'There was no money in checking to make a payment.', transactionIds: [] });
        continue;
      }
      const result = post({ kind: 'credit_card_payment', fromAccountId: ids.checking, cardAccountId: ids.card, amount, description: label }, date);
      if (!result.ok) return result;
      totals.payments += amount;
      const short = amount < minimum;
      const explanation = short
        ? 'Checking could not cover the minimum, so a late fee will follow.'
        : amount >= statement.closingBalance
          ? 'The full statement balance: no interest on the next cycle.'
          : amount < target
            ? 'Less than planned, to keep the cash cushion in checking. Part of the statement carries over and is charged interest.'
            : amount === statement.minimumDue ? 'The minimum due. The rest of the statement carries over and is charged interest.' : 'More than the minimum but less than the statement balance, so interest continues.';
      timeline.push({ date, label, amount, outcome: short ? 'partial_payment' : 'card_payment', explanation, transactionIds: [result.value] });
    }

    const checking = balance(ids.checking).posted;
    if (checking < lowestChecking.amount) lowestChecking = { amount: checking, date };
  }

  const statements = cardStatements(ledger, ids.card, end).filter((s) => compareDates(s.close, end) < 0);
  const last = statements.at(-1)!;
  const outcome: CardPaydownOutcome = {
    challengeId,
    accountIds: ids,
    timeline,
    statements,
    totals,
    ending: { checking: balance(ids.checking).posted, card: balance(ids.card).posted },
    finalUtilizationBps: last.utilizationBps,
    lowestChecking,
    missedPayments: statements.filter((s) => s.status === 'missed').length,
    period: { from: start, to: end },
  };
  return ok({ ledger, outcome });
}

/** An empty ledger with only the system accounts: a scratch space for previews and comparisons. */
export function scratchLedger(openedOn: SimDate): LedgerState | null {
  let ledger: LedgerState = createLedger();
  for (const account of systemAccounts(openedOn)) {
    const opened = openAccount(ledger, account);
    if (!opened.ok) return null;
    ledger = opened.value;
  }
  return ledger;
}

export interface CardPlanPreview {
  /** The statement Alex starts with. */
  opening: CardStatement;
  /** What the plan pays toward it, and when. */
  firstPayment: { date: SimDate; amount: Cents; outcome: CardTimelineOutcome } | null;
}

/**
 * Previews a plan on a scratch ledger that is thrown away: the opening
 * statement and the first payment the plan would make. Nothing is recorded.
 */
export function previewCardPlan(submission: CardPaydownSubmission, definition: CardPaydownDefinition = CARD_PAYDOWN): CardPlanPreview | null {
  const ledger = scratchLedger(definition.startDate);
  if (!ledger) return null;
  const result = simulateCardPaydown(ledger, submission, { challengeId: 'preview', recordedAt: `${definition.startDate}T00:00:00.000Z` }, definition);
  if (!result.ok) return null;
  const { statements, timeline } = result.value.outcome;
  const payment = timeline.find((e) => e.label.startsWith('Card payment'));
  return {
    opening: statements[0]!,
    firstPayment: payment ? { date: payment.date, amount: payment.amount, outcome: payment.outcome } : null,
  };
}
