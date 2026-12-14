/**
 * Random credit-card histories for property tests: a card with random terms,
 * purchases on random days, and a payment rule for each statement (nothing,
 * less than the minimum, the minimum, the statement balance, the current
 * balance, or a fixed amount) paid a random number of days after it closes,
 * which may be after the due date.
 */
import fc from 'fast-check';
import { addDays, compareDates, daysBetween, type SimDate } from '../core/dates';
import type { Cents } from '../core/money';
import { cardStatements, dueCardCharges } from '../credit/statements';
import { computeBalances, createLedger, openAccount } from '../ledger/ledger';
import { processCommand, type FinancialCommand } from '../ledger/processor';
import { SPENDING_CATEGORIES, systemAccounts } from '../ledger/systemAccounts';
import type { CreditCardTerms, LedgerState } from '../ledger/types';
import { account } from './fixtures';

export const CARD = 'prop:card';
export const CHECKING = 'prop:chk';
export const RECORDED_AT = '2026-12-14T12:00:00.000Z';

export type PaymentRule =
  | { kind: 'none' }
  | { kind: 'partial' }
  | { kind: 'minimum' }
  | { kind: 'statement' }
  | { kind: 'current' }
  | { kind: 'fixed'; amount: Cents };

export interface CardScenario {
  openedOn: SimDate;
  days: number;
  terms: CreditCardTerms;
  opening: Cents;
  purchases: Array<{ day: number; amount: Cents }>;
  /** Rule for the n-th statement (the first is the carried-in balance); cycles past the list repeat the last rule. */
  payments: Array<{ rule: PaymentRule; afterClose: number }>;
}

const rule: fc.Arbitrary<PaymentRule> = fc.oneof(
  fc.constant({ kind: 'none' as const }),
  fc.constant({ kind: 'partial' as const }),
  fc.constant({ kind: 'minimum' as const }),
  fc.constant({ kind: 'statement' as const }),
  fc.constant({ kind: 'current' as const }),
  fc.integer({ min: 1, max: 200_000 }).map((amount) => ({ kind: 'fixed' as const, amount })),
);

/**
 * `spendShare` bounds the opening balance plus all purchases as a share of the
 * limit (1 lets purchases reach the limit; lower keeps room for charges).
 */
export function cardScenario(spendShare = 1): fc.Arbitrary<CardScenario> {
  return fc
    .record({
      openedOn: fc.record({ month: fc.integer({ min: 1, max: 12 }), day: fc.integer({ min: 1, max: 28 }) })
        .map(({ month, day }) => `2027-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` as SimDate),
      days: fc.integer({ min: 35, max: 200 }),
      aprBps: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 3_999 })),
      creditLimit: fc.integer({ min: 500_00, max: 10_000_00 }),
      minimumPayment: fc.integer({ min: 0, max: 40_00 }),
      minimumPaymentBps: fc.option(fc.integer({ min: 0, max: 500 }), { nil: undefined }),
      lateFee: fc.option(fc.integer({ min: 0, max: 40_00 }), { nil: undefined }),
      dueDays: fc.option(fc.integer({ min: 21, max: 28 }), { nil: undefined }),
      openingShare: fc.integer({ min: 0, max: 100 }),
      purchases: fc.array(fc.record({ day: fc.nat(), share: fc.integer({ min: 1, max: 1_000 }) }), { maxLength: 40, size: 'max' }),
      payments: fc.array(fc.record({ rule, afterClose: fc.integer({ min: 1, max: 40 }) }), { minLength: 1, maxLength: 8 }),
    })
    .map((r) => {
      const budget = Math.floor(r.creditLimit * spendShare);
      const opening = Math.floor((budget * r.openingShare) / 200); // up to half the budget
      const remaining = budget - opening;
      const shares = r.purchases.reduce((s, p) => s + p.share, 0) || 1;
      const terms: CreditCardTerms = {
        type: 'credit_card', aprBps: r.aprBps, creditLimit: r.creditLimit, minimumPayment: r.minimumPayment,
        ...(r.minimumPaymentBps !== undefined ? { minimumPaymentBps: r.minimumPaymentBps } : {}),
        ...(r.lateFee !== undefined ? { lateFee: r.lateFee } : {}),
        ...(r.dueDays !== undefined ? { dueDays: r.dueDays } : {}),
      };
      return {
        openedOn: r.openedOn,
        days: r.days,
        terms,
        opening,
        purchases: r.purchases
          .map((p) => ({ day: p.day % r.days, amount: Math.floor((remaining * p.share) / shares) }))
          .filter((p) => p.amount > 0),
        payments: r.payments,
      };
    });
}

export function scenarioEnd(s: CardScenario): SimDate {
  return addDays(s.openedOn, s.days);
}

function must<T>(result: { ok: true; value: T } | { ok: false; error: { message: string } }): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

/** A ledger with the card (and its opening balance) and a well-funded checking account. */
export function scenarioLedger(s: CardScenario): LedgerState {
  let ledger = createLedger();
  for (const a of systemAccounts('2026-01-01')) ledger = must(openAccount(ledger, a));
  ledger = must(openAccount(ledger, account(CHECKING, 'checking', { name: 'Checking', openedOn: s.openedOn })));
  ledger = must(openAccount(ledger, account(CARD, 'credit_card', { name: 'Card', openedOn: s.openedOn, terms: s.terms })));
  const ctx = { recordedAt: RECORDED_AT, today: s.openedOn };
  ledger = must(processCommand(ledger, { kind: 'opening_balance', accountId: CHECKING, amount: 100_000_000, date: s.openedOn, idempotencyKey: 'open:chk', source: { context: 'seed' } }, ctx)).ledger;
  if (s.opening > 0) {
    ledger = must(processCommand(ledger, { kind: 'opening_balance', accountId: CARD, amount: s.opening, date: s.openedOn, idempotencyKey: 'open:card', source: { context: 'seed' } }, ctx)).ledger;
  }
  return ledger;
}

/**
 * The learner's commands for `day`, decided from what `ledger` shows that day:
 * purchases, then a payment for any statement whose payment day it is.
 */
export function activityFor(ledger: LedgerState, s: CardScenario, day: SimDate): FinancialCommand[] {
  const offset = daysBetween(s.openedOn, day);
  const commands: FinancialCommand[] = [];
  s.purchases.forEach((p, i) => {
    if (p.day === offset) {
      commands.push({ kind: 'expense', fromAccountId: CARD, amount: p.amount, categoryAccountId: SPENDING_CATEGORIES.other, payee: 'Shop', date: day, idempotencyKey: `buy:${i}`, source: { context: 'banking' } });
    }
  });
  const statements = cardStatements(ledger, CARD, day);
  statements.forEach((statement, n) => {
    const plan = s.payments[Math.min(n, s.payments.length - 1)]!;
    if (compareDates(addDays(statement.close, plan.afterClose), day) !== 0) return;
    const owed = computeBalances(ledger)[CARD]?.posted ?? 0;
    const wanted = {
      none: 0,
      partial: Math.floor(statement.minimumDue / 2),
      minimum: statement.minimumDue,
      statement: statement.closingBalance,
      current: owed,
      fixed: plan.rule.kind === 'fixed' ? plan.rule.amount : 0,
    }[plan.rule.kind];
    const amount = Math.min(wanted, owed);
    if (amount > 0) {
      commands.push({ kind: 'credit_card_payment', fromAccountId: CHECKING, cardAccountId: CARD, amount, date: day, idempotencyKey: `pay:${statement.month}:${statement.carriedIn ? 'in' : 'cycle'}`, source: { context: 'banking' } });
    }
  });
  return commands;
}

/** Posts the issuer charges due on `day`, as the clock does. Refused charges are reported, not hidden. */
export function postIssuerCharges(ledger: LedgerState, day: SimDate): { ledger: LedgerState; refused: string[] } {
  const refused: string[] = [];
  let next = ledger;
  for (const charge of dueCardCharges(next, CARD, day)) {
    const command: FinancialCommand = charge.kind === 'interest'
      ? { kind: 'interest_charged', accountId: CARD, amount: charge.amount, description: charge.description, date: charge.date, idempotencyKey: charge.idempotencyKey, source: { context: 'system' } }
      : { kind: 'fee', accountId: CARD, amount: charge.amount, reason: 'Late payment', description: charge.description, date: charge.date, idempotencyKey: charge.idempotencyKey, source: { context: 'system' } };
    const result = processCommand(next, command, { recordedAt: RECORDED_AT, today: day });
    if (result.ok) next = result.value.ledger;
    else refused.push(`${charge.idempotencyKey} (${charge.amount}): ${result.error.code}`);
  }
  return { ledger: next, refused };
}

/** Runs the scenario a day at a time the way the clock does: issuer charges first, then the learner's activity. */
export function runDayByDay(s: CardScenario): { ledger: LedgerState; refusedCharges: string[]; refusedActivity: string[] } {
  let ledger = scenarioLedger(s);
  const refusedCharges: string[] = [];
  const refusedActivity: string[] = [];
  for (let i = 0; i <= s.days; i += 1) {
    const day = addDays(s.openedOn, i);
    const charged = postIssuerCharges(ledger, day);
    ledger = charged.ledger;
    refusedCharges.push(...charged.refused);
    for (const command of activityFor(ledger, s, day)) {
      const result = processCommand(ledger, command, { recordedAt: RECORDED_AT, today: day });
      if (result.ok) ledger = result.value.ledger;
      else refusedActivity.push(`${command.idempotencyKey}: ${result.error.code}`);
    }
  }
  return { ledger, refusedCharges, refusedActivity };
}
