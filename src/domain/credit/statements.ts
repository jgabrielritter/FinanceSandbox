/**
 * Credit card statement cycle.
 *
 * Model (simplified, stated in the UI and docs):
 * - A statement cycle is a calendar month. It closes on the last day of the
 *   month and payment is due a fixed number of days later (25 by default).
 * - Interest uses the average daily balance: the end-of-day balance for every
 *   day of the cycle, times the daily periodic rate (APR ÷ 365), summed.
 *   It is charged when the cycle closes, unless the grace period applies.
 * - Grace period: no interest is charged for a cycle when the previous
 *   statement balance was paid in full by its due date.
 * - Minimum payment: the larger of the card's floor and 1% of the statement
 *   balance plus that cycle's interest and fees, never more than the balance.
 * - A late fee is charged the day after the due date if payments since the
 *   statement closed are less than the minimum. The fee never exceeds the
 *   minimum payment that was due.
 * - A card's opening balance is treated as the balance of a statement that
 *   closed the day before the card opened in the simulation.
 *
 * Statements are derived from the ledger and the card's terms; nothing about
 * them is stored, so they can never disagree with the transaction history.
 * Interest and fees are real ledger postings created by `dueCardCharges`.
 */
import { addDays, addMonths, compareDates, daysBetween, endOfMonth, monthKey, startOfMonth, type MonthKey, type SimDate } from '../core/dates';
import { divideRoundHalfEven, formatPercentFromBps, ratioBps, simpleInterest, type BasisPoints, type Cents } from '../core/money';
import type { Account, AccountId, LedgerState, LedgerTransaction } from '../ledger/types';

export const CARD_DEFAULTS = {
  /** Percentage of the statement balance in the minimum payment, in basis points (1%). */
  minimumPaymentBps: 100,
  /** Fictional late fee. Real fees vary by issuer and are limited by regulation. */
  lateFee: 30_00 as Cents,
  /** Days from statement close to the payment due date. */
  dueDays: 25,
} as const;

export interface CardPolicy {
  cardId: AccountId;
  aprBps: BasisPoints;
  creditLimit: Cents;
  minimumFloor: Cents;
  minimumPaymentBps: BasisPoints;
  lateFee: Cents;
  dueDays: number;
  openedOn: SimDate;
}

/** The card's statement rules, with defaults for terms saved before statements existed. */
export function cardPolicy(account: Account | undefined): CardPolicy | null {
  if (!account || account.kind !== 'credit_card' || account.terms?.type !== 'credit_card') return null;
  const t = account.terms;
  return {
    cardId: account.id,
    aprBps: t.aprBps,
    creditLimit: t.creditLimit,
    minimumFloor: t.minimumPayment,
    minimumPaymentBps: t.minimumPaymentBps ?? CARD_DEFAULTS.minimumPaymentBps,
    lateFee: t.lateFee ?? CARD_DEFAULTS.lateFee,
    dueDays: t.dueDays ?? CARD_DEFAULTS.dueDays,
    openedOn: account.openedOn,
  };
}

export interface CycleDates {
  month: MonthKey;
  start: SimDate;
  close: SimDate;
  due: SimDate;
}

export function cycleFor(month: MonthKey, policy: Pick<CardPolicy, 'dueDays'>): CycleDates {
  const close = endOfMonth(month);
  return { month, start: startOfMonth(month), close, due: addDays(close, policy.dueDays) };
}

/** Minimum payment for a statement balance, given the cycle's interest and fees. */
export function minimumPaymentFor(balance: Cents, interest: Cents, fees: Cents, policy: Pick<CardPolicy, 'minimumFloor' | 'minimumPaymentBps'>): Cents {
  if (balance <= 0) return 0;
  const percent = Number(divideRoundHalfEven(BigInt(balance) * BigInt(policy.minimumPaymentBps), 10_000n));
  return Math.min(balance, Math.max(policy.minimumFloor, percent + interest + fees));
}

// ----- Reading the card's history from the ledger -------------------------------

const cardDelta = (t: LedgerTransaction, cardId: AccountId): number =>
  t.entries.reduce((sum, e) => (e.accountId !== cardId ? sum : sum + (e.direction === 'credit' ? e.amount : -e.amount)), 0);

/** Date a card transaction counts from. Opening balances count from the day before the card opened. */
const cardDate = (t: LedgerTransaction): SimDate => (t.type === 'opening_balance' ? addDays(t.effectiveDate, -1) : t.effectiveDate);

function cardTransactions(ledger: LedgerState, cardId: AccountId): LedgerTransaction[] {
  return ledger.transactions.filter((t) => t.status === 'posted' && t.entries.some((e) => e.accountId === cardId));
}

/** Balance owed at the end of `date` (positive = owed). */
export function cardBalanceAt(ledger: LedgerState, cardId: AccountId, date: SimDate): Cents {
  let balance = 0;
  for (const t of cardTransactions(ledger, cardId)) if (compareDates(cardDate(t), date) <= 0) balance += cardDelta(t, cardId);
  return balance;
}

function isCardPayment(ledger: LedgerState, t: LedgerTransaction): boolean {
  if (t.type === 'credit_card_payment') return true;
  if (t.type !== 'reversal' || !t.reversalOf) return false;
  return ledger.transactions.find((o) => o.id === t.reversalOf)?.type === 'credit_card_payment';
}

/** Payments to the card with dates after `fromExclusive` up to and including `toInclusive`, net of reversed payments. */
export function cardPaymentsBetween(ledger: LedgerState, cardId: AccountId, fromExclusive: SimDate, toInclusive: SimDate): Cents {
  let total = 0;
  for (const t of cardTransactions(ledger, cardId)) {
    const d = cardDate(t);
    if (compareDates(d, fromExclusive) <= 0 || compareDates(d, toInclusive) > 0 || !isCardPayment(ledger, t)) continue;
    total -= cardDelta(t, cardId);
  }
  return total;
}

function sumOfType(ledger: LedgerState, cardId: AccountId, type: LedgerTransaction['type'], from: SimDate, to: SimDate): Cents {
  let total = 0;
  for (const t of cardTransactions(ledger, cardId)) {
    const d = cardDate(t);
    if (t.type === type && compareDates(d, from) >= 0 && compareDates(d, to) <= 0) total += cardDelta(t, cardId);
  }
  return total;
}

/** Sum of end-of-day balances owed over a date range (days with a credit balance count as zero). */
function dailyBalanceSum(ledger: LedgerState, cardId: AccountId, from: SimDate, to: SimDate, excludeKey?: string): { sum: Cents; days: number } {
  const byDate = new Map<SimDate, number>();
  let balance = 0;
  for (const t of cardTransactions(ledger, cardId)) {
    if (excludeKey && t.idempotencyKey === excludeKey) continue;
    const d = cardDate(t);
    if (compareDates(d, from) < 0) balance += cardDelta(t, cardId);
    else if (compareDates(d, to) <= 0) byDate.set(d, (byDate.get(d) ?? 0) + cardDelta(t, cardId));
  }
  const days = daysBetween(from, to) + 1;
  let sum = 0;
  for (let i = 0; i < days; i += 1) {
    balance += byDate.get(addDays(from, i)) ?? 0;
    sum += Math.max(0, balance);
  }
  return { sum, days };
}

// ----- Statements ------------------------------------------------------------------

export type StatementStatus =
  /** Nothing was owed. */
  | 'no_balance'
  /** The due date has not passed yet. */
  | 'open'
  | 'paid_in_full'
  | 'minimum_met'
  | 'missed';

export interface CardStatement {
  cardId: AccountId;
  month: MonthKey;
  /** The balance carried in when the card was opened, shown as a statement. */
  carriedIn: boolean;
  start: SimDate;
  close: SimDate;
  due: SimDate;
  previousBalance: Cents;
  /** Purchases and other charges, net of refunds: the part of the change not explained below. */
  purchases: Cents;
  /** Payments received during the cycle. */
  payments: Cents;
  interest: Cents;
  fees: Cents;
  closingBalance: Cents;
  minimumDue: Cents;
  utilizationBps: BasisPoints;
  /** Paid between the statement closing and the due date (inclusive). */
  paidByDue: Cents;
  status: StatementStatus;
  /** True when the previous statement was paid in full, so no interest was charged this cycle. */
  graceApplied: boolean;
}

function statementStatus(closing: Cents, minimum: Cents, paidByDue: Cents, due: SimDate, today: SimDate): StatementStatus {
  if (closing <= 0) return 'no_balance';
  if (paidByDue >= closing) return 'paid_in_full';
  if (compareDates(today, due) <= 0) return 'open';
  return paidByDue >= minimum ? 'minimum_met' : 'missed';
}

function carriedInStatement(ledger: LedgerState, policy: CardPolicy, today: SimDate): CardStatement {
  const close = addDays(policy.openedOn, -1);
  const due = addDays(close, policy.dueDays);
  const closing = cardBalanceAt(ledger, policy.cardId, close);
  const minimum = minimumPaymentFor(closing, 0, 0, policy);
  const paidByDue = cardPaymentsBetween(ledger, policy.cardId, close, due);
  return {
    cardId: policy.cardId, month: monthKey(close), carriedIn: true, start: close, close, due,
    previousBalance: 0, purchases: closing, payments: 0, interest: 0, fees: 0, closingBalance: closing,
    minimumDue: minimum, utilizationBps: Math.max(0, ratioBps(closing, policy.creditLimit)), paidByDue,
    status: statementStatus(closing, minimum, paidByDue, due, today), graceApplied: true,
  };
}

/**
 * Every statement that has closed by `today`, oldest first. A cycle has
 * closed once the simulation is past its last day. The first entry is the
 * carried-in balance from when the card was opened.
 */
export function cardStatements(ledger: LedgerState, cardId: AccountId, today: SimDate): CardStatement[] {
  const policy = cardPolicy(ledger.accounts[cardId]);
  if (!policy) return [];
  const statements: CardStatement[] = [carriedInStatement(ledger, policy, today)];
  for (let month = monthKey(policy.openedOn); ; month = addMonths(month, 1)) {
    const cycle = cycleFor(month, policy);
    if (compareDates(cycle.close, today) >= 0) break;
    const previous = statements.at(-1)!;
    const start = compareDates(policy.openedOn, cycle.start) > 0 ? policy.openedOn : cycle.start;
    const closing = cardBalanceAt(ledger, cardId, cycle.close);
    const interest = sumOfType(ledger, cardId, 'interest_charged', start, cycle.close);
    const fees = sumOfType(ledger, cardId, 'fee', start, cycle.close);
    const payments = cardPaymentsBetween(ledger, cardId, addDays(start, -1), cycle.close);
    const minimum = minimumPaymentFor(closing, interest, fees, policy);
    const paidByDue = cardPaymentsBetween(ledger, cardId, cycle.close, cycle.due);
    statements.push({
      cardId, month, carriedIn: false, start, close: cycle.close, due: cycle.due,
      previousBalance: previous.closingBalance,
      purchases: closing - previous.closingBalance - interest - fees + payments,
      payments, interest, fees, closingBalance: closing, minimumDue: minimum,
      utilizationBps: Math.max(0, ratioBps(closing, policy.creditLimit)), paidByDue,
      status: statementStatus(closing, minimum, paidByDue, cycle.due, today),
      graceApplied: previous.closingBalance <= 0 || previous.paidByDue >= previous.closingBalance,
    });
  }
  return statements;
}

/** Interest for a cycle by the average daily balance method, or 0 when the grace period applies. */
export function cycleInterest(ledger: LedgerState, policy: CardPolicy, cycle: CycleDates, previous: CardStatement): Cents {
  const graceApplies = previous.closingBalance <= 0 || cardPaymentsBetween(ledger, policy.cardId, previous.close, previous.due) >= previous.closingBalance;
  if (graceApplies) return 0;
  const start = compareDates(policy.openedOn, cycle.start) > 0 ? policy.openedOn : cycle.start;
  // The cycle's own interest charge (dated the closing day) is not part of the balance it is charged on.
  const { sum } = dailyBalanceSum(ledger, policy.cardId, start, cycle.close, interestKey(policy.cardId, cycle.month));
  // Σ(daily balance × APR ÷ 365) with a single rounding: identical to ADB × daily rate × days.
  return simpleInterest(sum, policy.aprBps, 1);
}

// ----- Automatic charges -------------------------------------------------------------

const interestKey = (cardId: AccountId, month: MonthKey) => `card-interest:${cardId}:${month}`;

export type CardCharge =
  | { kind: 'interest'; cardId: AccountId; month: MonthKey; amount: Cents; date: SimDate; idempotencyKey: string; description: string }
  | { kind: 'late_fee'; cardId: AccountId; month: MonthKey; amount: Cents; date: SimDate; idempotencyKey: string; description: string };

/**
 * The day a cycle's interest is decided: the day after it closes, or, when the
 * previous statement is due later than that (only the first cycle of a card
 * opened mid-month), the day after that due date, so a payment in full made on
 * time always keeps the grace period.
 */
export function interestDecisionDay(statement: Pick<CardStatement, 'close'>, previous: Pick<CardStatement, 'due'>): SimDate {
  return addDays(compareDates(previous.due, statement.close) > 0 ? previous.due : statement.close, 1);
}

/** Late-fee key. The carried-in statement of a card opened mid-month shares its month with the first cycle, so it gets its own suffix. */
function lateFeeKey(cardId: AccountId, statement: CardStatement, policy: CardPolicy): string {
  const shared = statement.carriedIn && statement.month === monthKey(policy.openedOn);
  return `card-late-fee:${cardId}:${statement.month}${shared ? ':opening' : ''}`;
}

/**
 * Charges the issuer posts when the simulation reaches `today`: interest for a
 * cycle whose interest is decided today (normally the day after it closes,
 * dated the closing day), and a late fee for a statement whose due date was
 * yesterday and whose minimum was not paid. The caller posts them through the
 * transaction processor; idempotency keys make re-running safe. Zero amounts
 * are never returned.
 */
export function dueCardCharges(ledger: LedgerState, cardId: AccountId, today: SimDate): CardCharge[] {
  const policy = cardPolicy(ledger.accounts[cardId]);
  if (!policy || ledger.accounts[cardId]?.status !== 'open') return [];
  const charges: CardCharge[] = [];
  const yesterday = addDays(today, -1);
  // Every statement that has closed by yesterday, with payments now on the ledger.
  const statements = cardStatements(ledger, cardId, today);

  for (let n = 1; n < statements.length; n += 1) {
    const statement = statements[n]!;
    const previous = statements[n - 1]!;
    if (interestDecisionDay(statement, previous) !== today) continue;
    const amount = cycleInterest(ledger, policy, cycleFor(statement.month, policy), previous);
    if (amount <= 0) continue;
    // Decided at the close: part of that statement. Decided later: it appears on the next statement.
    const date = yesterday === statement.close ? statement.close : today;
    charges.push({
      kind: 'interest', cardId, month: statement.month, amount, date,
      idempotencyKey: interestKey(cardId, statement.month),
      description: `Interest charged (${formatPercentFromBps(policy.aprBps, 2)} APR on the average daily balance)`,
    });
  }

  // Late fee for a statement due yesterday.
  const dueYesterday = statements.find((s) => s.due === yesterday);
  const fee = dueYesterday ? Math.min(policy.lateFee, dueYesterday.minimumDue) : 0;
  if (dueYesterday && dueYesterday.closingBalance > 0 && dueYesterday.paidByDue < dueYesterday.minimumDue && fee > 0) {
    charges.push({
      kind: 'late_fee', cardId, month: dueYesterday.month, amount: fee, date: today,
      idempotencyKey: lateFeeKey(cardId, dueYesterday, policy),
      description: `Late fee: minimum payment for the ${dueYesterday.carriedIn ? 'opening' : dueYesterday.month} statement not received by the due date`,
    });
  }
  return charges;
}

/**
 * Days on which `dueCardCharges` can return something for this card, up to
 * and including `through`: the day after each cycle closes and the day after
 * each statement's due date, oldest first. Replaying these days in order
 * posts the same charges the clock would have posted day by day.
 */
export function cardChargeDays(ledger: LedgerState, cardId: AccountId, through: SimDate): SimDate[] {
  const policy = cardPolicy(ledger.accounts[cardId]);
  if (!policy) return [];
  const days = new Set<SimDate>([addDays(addDays(policy.openedOn, -1), policy.dueDays + 1)]);
  for (let month = monthKey(policy.openedOn); ; month = addMonths(month, 1)) {
    const cycle = cycleFor(month, policy);
    if (compareDates(cycle.close, through) >= 0) break;
    days.add(addDays(cycle.close, 1));
    days.add(addDays(cycle.due, 1));
  }
  return [...days].filter((day) => compareDates(day, through) <= 0).sort(compareDates);
}

// ----- Utilization and payoff --------------------------------------------------------

export interface Utilization {
  balance: Cents;
  limit: Cents;
  bps: BasisPoints;
}

export function utilization(balance: Cents, limit: Cents): Utilization {
  return { balance, limit, bps: limit > 0 ? Math.max(0, ratioBps(Math.max(0, balance), limit)) : 0 };
}

/** Commonly cited guideline: keep reported utilization under 30%. A rule of thumb, not a scoring formula. */
export const UTILIZATION_GUIDELINE_BPS: BasisPoints = 3_000;

export interface PayoffProjection {
  /** Months until the balance reaches zero, or null if the payment never covers the interest. */
  months: number | null;
  totalInterest: Cents;
  totalPaid: Cents;
  firstPayment: Cents;
}

/**
 * Projects paying off a balance with no new purchases. Interest accrues
 * monthly at APR ÷ 12 (a simplification of daily accrual). Payment is either
 * the card's minimum each month or a fixed amount. Capped at 50 years.
 */
export function projectPayoff(balance: Cents, aprBps: BasisPoints, payment: { type: 'minimum'; policy: Pick<CardPolicy, 'minimumFloor' | 'minimumPaymentBps'> } | { type: 'fixed'; amount: Cents }): PayoffProjection {
  let owed = balance;
  let totalInterest = 0;
  let totalPaid = 0;
  let firstPayment = 0;
  for (let month = 1; month <= 600 && owed > 0; month += 1) {
    const interest = Number(divideRoundHalfEven(BigInt(owed) * BigInt(aprBps), 120_000n));
    const due = owed + interest;
    const planned = payment.type === 'minimum' ? minimumPaymentFor(due, interest, 0, payment.policy) : payment.amount;
    const paid = Math.min(due, planned);
    if (paid <= interest && paid < due) return { months: null, totalInterest: 0, totalPaid: 0, firstPayment: month === 1 ? paid : firstPayment };
    if (month === 1) firstPayment = paid;
    totalInterest += interest;
    totalPaid += paid;
    owed = due - paid;
    if (owed === 0) return { months: month, totalInterest, totalPaid, firstPayment };
  }
  return owed > 0 ? { months: null, totalInterest, totalPaid, firstPayment } : { months: 0, totalInterest, totalPaid, firstPayment };
}
