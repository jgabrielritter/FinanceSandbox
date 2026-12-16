import { describe, expect, it } from 'vitest';
import { dollars } from '../core/money';
import { openAccount, reconcile } from '../ledger/ledger';
import { processCommand, reverse, type CommandInput, type FinancialCommand } from '../ledger/processor';
import { SPENDING_CATEGORIES, SYS } from '../ledger/systemAccounts';
import type { LedgerState } from '../ledger/types';
import { account, baseLedger, key } from '../testing/fixtures';
import { CARD as SCENARIO_CARD, runDayByDay, type CardScenario } from '../testing/cardScenario';
import { cardStatements, dueCardCharges, minimumPaymentFor, projectPayoff, utilization, type CardPolicy } from './statements';

/*
 * Hand-checked scenario: a card opened Feb 1, 2027 with a $1,000 balance
 * carried in (statement closed Jan 31, due Feb 25), 24% APR, $2,500 limit,
 * $35 minimum floor. A $200 purchase posts Feb 10.
 */
const CARD = 'c';
const recordedAt = '2027-03-01T12:00:00.000Z';

function post(ledger: LedgerState, command: CommandInput & { date: string }): LedgerState {
  const result = processCommand(ledger, { ...command, idempotencyKey: key(), source: { context: 'banking' } } as FinancialCommand, { recordedAt, today: command.date });
  if (!result.ok) throw new Error(result.error.message);
  return result.value.ledger;
}

function scenario(payments: Array<[string, number]>): LedgerState {
  let ledger = baseLedger();
  const opened = openAccount(ledger, account(CARD, 'credit_card', { name: 'Test card', openedOn: '2027-02-01', terms: { type: 'credit_card', aprBps: 2400, creditLimit: dollars(2500), minimumPayment: dollars(35) } }));
  if (!opened.ok) throw new Error('fixture');
  ledger = post(opened.value, { kind: 'opening_balance', accountId: 'chk', amount: dollars(5000), date: '2027-02-01' });
  ledger = post(ledger, { kind: 'opening_balance', accountId: CARD, amount: dollars(1000), date: '2027-02-01' });
  ledger = post(ledger, { kind: 'expense', fromAccountId: CARD, amount: dollars(200), categoryAccountId: SPENDING_CATEGORIES.groceries, payee: 'Market', date: '2027-02-10' });
  for (const [date, amount] of payments) ledger = post(ledger, { kind: 'credit_card_payment', fromAccountId: 'chk', cardAccountId: CARD, amount, date });
  return ledger;
}

/** Runs the day-by-day issuer charges from `from` to `to` inclusive, as the clock would. */
function advance(ledger: LedgerState, from: string, to: string): LedgerState {
  let current = ledger;
  for (let day = from; day <= to; day = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) {
    for (const charge of dueCardCharges(current, CARD, day)) {
      const command = charge.kind === 'interest'
        ? { kind: 'interest_charged' as const, accountId: CARD, amount: charge.amount }
        : { kind: 'fee' as const, accountId: CARD, amount: charge.amount, reason: 'Late payment' };
      const result = processCommand(current, { ...command, description: charge.description, date: charge.date, idempotencyKey: charge.idempotencyKey, source: { context: 'system' } }, { recordedAt, today: day });
      if (!result.ok) throw new Error(result.error.message);
      current = result.value.ledger;
    }
  }
  return current;
}

describe('credit card statements', () => {
  it('keeps the grace period when the previous statement is paid in full', () => {
    const ledger = advance(scenario([['2027-02-20', dollars(1000)]]), '2027-02-02', '2027-03-01');
    const [carried, feb] = cardStatements(ledger, CARD, '2027-03-01');
    expect(carried).toMatchObject({ carriedIn: true, close: '2027-01-31', due: '2027-02-25', closingBalance: dollars(1000), minimumDue: dollars(35), paidByDue: dollars(1000), status: 'paid_in_full' });
    expect(feb).toMatchObject({ month: '2027-02', previousBalance: dollars(1000), payments: dollars(1000), purchases: dollars(200), interest: 0, fees: 0, closingBalance: dollars(200), minimumDue: dollars(35), due: '2027-03-25', status: 'open', graceApplied: true, utilizationBps: 800 });
    expect(reconcile(ledger).ok).toBe(true);
  });

  it('charges average-daily-balance interest when only the minimum is paid', () => {
    const ledger = advance(scenario([['2027-02-25', dollars(35)]]), '2027-02-02', '2027-03-01');
    // Daily balances: $1,000 × 9 days + $1,200 × 15 days + $1,165 × 4 days = $31,660.
    // Interest = $31,660 × 24% ÷ 365 = $20.8175… → $20.82 (round half even).
    const feb = cardStatements(ledger, CARD, '2027-03-01')[1]!;
    expect(feb).toMatchObject({ interest: 2082, fees: 0, closingBalance: dollars(1165) + 2082, graceApplied: false });
    // Minimum: 1% of $1,185.82 ($11.86) + $20.82 interest = $32.68, below the $35 floor.
    expect(feb.minimumDue).toBe(dollars(35));
    const interest = ledger.transactions.find((t) => t.type === 'interest_charged')!;
    expect(interest).toMatchObject({ effectiveDate: '2027-02-28', idempotencyKey: `card-interest:${CARD}:2027-02` });
    expect(interest.entries).toEqual(expect.arrayContaining([expect.objectContaining({ accountId: SYS.interestExpense, direction: 'debit', amount: 2082 })]));
    expect(cardStatements(ledger, CARD, '2027-03-01')[0]!.status).toBe('minimum_met');
  });

  it('charges a late fee the day after a missed due date, then interest on the higher balance', () => {
    const ledger = advance(scenario([]), '2027-02-02', '2027-03-01');
    const fee = ledger.transactions.find((t) => t.type === 'fee')!;
    expect(fee).toMatchObject({ effectiveDate: '2027-02-26', idempotencyKey: `card-late-fee:${CARD}:2027-01` });
    const [carried, feb] = cardStatements(ledger, CARD, '2027-03-01');
    expect(carried!.status).toBe('missed');
    // $1,000 × 9 + $1,200 × 16 + $1,230 × 3 = $31,890 → × 24% ÷ 365 = $20.97.
    expect(feb).toMatchObject({ fees: dollars(30), interest: 2097, closingBalance: dollars(1230) + 2097 });
    // Minimum: 1% of $1,250.97 ($12.51) + $20.97 interest + $30 fee = $63.48.
    expect(feb!.minimumDue).toBe(6348);
  });

  it('never charges a late fee larger than the minimum due', () => {
    let ledger = baseLedger();
    const opened = openAccount(ledger, account(CARD, 'credit_card', { openedOn: '2027-02-01', terms: { type: 'credit_card', aprBps: 2400, creditLimit: dollars(2500), minimumPayment: dollars(35) } }));
    if (!opened.ok) throw new Error('fixture');
    ledger = post(opened.value, { kind: 'opening_balance', accountId: CARD, amount: dollars(20), date: '2027-02-01' });
    expect(dueCardCharges(ledger, CARD, '2027-02-26')).toEqual([expect.objectContaining({ kind: 'late_fee', amount: dollars(20) })]);
  });

  it('is idempotent: running the same day again posts nothing new', () => {
    const once = advance(scenario([]), '2027-02-02', '2027-03-01');
    const twice = advance(once, '2027-02-26', '2027-03-01');
    expect(twice.transactions.length).toBe(once.transactions.length);
  });

  it('counts a reversed payment as not paid', () => {
    let ledger = scenario([['2027-02-20', dollars(50)]]);
    const payment = ledger.transactions.find((t) => t.type === 'credit_card_payment')!;
    const reversed = reverse(ledger, payment.id, { idempotencyKey: key(), reason: 'Test' }, { recordedAt, today: '2027-02-21' });
    if (!reversed.ok) throw new Error(reversed.error.message);
    ledger = reversed.value.ledger;
    expect(cardStatements(ledger, CARD, '2027-02-26')[0]).toMatchObject({ paidByDue: 0, status: 'missed' });
  });

  it('issuer charges cannot be reversed by the learner', () => {
    const ledger = advance(scenario([]), '2027-02-02', '2027-02-26');
    const fee = ledger.transactions.find((t) => t.type === 'fee')!;
    const result = reverse(ledger, fee.id, { idempotencyKey: key(), reason: 'Undo' }, { recordedAt, today: '2027-02-27' });
    expect(result.ok).toBe(false);
  });
});

describe('minimum payments, utilization and payoff', () => {
  const policy: Pick<CardPolicy, 'minimumFloor' | 'minimumPaymentBps'> = { minimumFloor: dollars(35), minimumPaymentBps: 100 };

  it('uses the floor, the percentage rule, or the whole balance', () => {
    expect(minimumPaymentFor(dollars(500), 0, 0, policy)).toBe(dollars(35));
    expect(minimumPaymentFor(dollars(6000), dollars(110), 0, policy)).toBe(dollars(170));
    expect(minimumPaymentFor(dollars(20), 0, 0, policy)).toBe(dollars(20));
    expect(minimumPaymentFor(0, 0, 0, policy)).toBe(0);
  });

  it('computes utilization as a share of the limit', () => {
    expect(utilization(dollars(750), dollars(2500)).bps).toBe(3000);
    expect(utilization(-500, dollars(2500)).bps).toBe(0);
    expect(utilization(dollars(10), 0).bps).toBe(0);
  });

  it('projects payoff for a fixed payment and for minimum payments (checked independently)', () => {
    // $1,000 at 24% (2% a month) paying $100: 12 months, $127.04 interest.
    expect(projectPayoff(dollars(1000), 2400, { type: 'fixed', amount: dollars(100) })).toEqual({ months: 12, totalInterest: 12704, totalPaid: 112704, firstPayment: dollars(100) });
    // Minimum payments only: 43 months and $497.61 interest.
    expect(projectPayoff(dollars(1000), 2400, { type: 'minimum', policy })).toMatchObject({ months: 43, totalInterest: 49761 });
    // A payment below the monthly interest never pays the balance off.
    expect(projectPayoff(dollars(1000), 2400, { type: 'fixed', amount: dollars(10) }).months).toBeNull();
  });
});

/*
 * Regressions found by the property tests (statements.property.test.ts),
 * pinned as hand-checked examples so they stay fixed whatever seeds run.
 */
describe('statement edge cases found by property tests', () => {
  const issuer = (ledger: LedgerState) => ledger.transactions
    .filter((t) => t.type === 'interest_charged' || t.type === 'fee')
    .map((t) => ({ type: t.type, date: t.effectiveDate, amount: t.entries[0]!.amount, key: t.idempotencyKey }));
  const scenario = (patch: Omit<Partial<CardScenario>, 'terms'> & { terms: Partial<CardScenario['terms']> }): CardScenario => ({
    openedOn: '2027-01-01', days: 59, opening: 0, purchases: [], payments: [{ rule: { kind: 'none' }, afterClose: 1 }],
    ...patch,
    terms: { type: 'credit_card', aprBps: 2400, creditLimit: dollars(500), minimumPayment: dollars(35), ...patch.terms },
  });

  it('charges interest and late fees on a card at its limit', () => {
    // $500 spent on Jan 1 of a $500 card, never paid. Jan minimum $35 → $30 late fee Feb 26.
    // Feb interest: (25 days × $500 + 3 days × $530) × 24% ÷ 365 = $9.26, dated Feb 28.
    const run = runDayByDay(scenario({ purchases: [{ day: 0, amount: dollars(500) }], terms: {} }));
    expect(run.refusedCharges).toEqual([]);
    expect(issuer(run.ledger)).toEqual([
      { type: 'fee', date: '2027-02-26', amount: dollars(30), key: `card-late-fee:${SCENARIO_CARD}:2027-01` },
      { type: 'interest_charged', date: '2027-02-28', amount: 926, key: `card-interest:${SCENARIO_CARD}:2027-02` },
    ]);
  });

  it('keeps separate late fees for the opening statement and the first cycle of a card opened mid-month', () => {
    // Opened Jan 10 owing $200: opening statement closed Jan 9, due Feb 3; January cycle due Feb 25. Neither paid.
    const run = runDayByDay(scenario({ openedOn: '2027-01-10', days: 50, opening: dollars(200), terms: { aprBps: 0, creditLimit: dollars(1000) } }));
    expect(run.refusedCharges).toEqual([]);
    expect(issuer(run.ledger)).toEqual([
      { type: 'fee', date: '2027-02-04', amount: dollars(30), key: `card-late-fee:${SCENARIO_CARD}:2027-01:opening` },
      { type: 'fee', date: '2027-02-26', amount: dollars(30), key: `card-late-fee:${SCENARIO_CARD}:2027-01` },
    ]);
  });

  it('waits for the opening statement’s due date before deciding the first cycle’s interest', () => {
    // Opened Jan 8 owing $250: opening statement due Feb 1, after the January cycle closes on Jan 31.
    const base = { openedOn: '2027-01-08' as const, days: 30, opening: dollars(250), terms: { creditLimit: dollars(1000) } };
    // Paid in full on the due date: the grace period holds, so January has no interest.
    const paid = runDayByDay(scenario({ ...base, payments: [{ rule: { kind: 'statement' }, afterClose: 25 }] }));
    expect(issuer(paid.ledger)).toEqual([]);
    // Only the minimum paid: January interest (24 days × $250 × 24% ÷ 365 = $3.95) is decided on Feb 2
    // and appears on the February statement, so the January statement never changes after it closes.
    const minimum = runDayByDay(scenario({ ...base, payments: [{ rule: { kind: 'minimum' }, afterClose: 25 }] }));
    expect(issuer(minimum.ledger)).toEqual([{ type: 'interest_charged', date: '2027-02-02', amount: 395, key: `card-interest:${SCENARIO_CARD}:2027-01` }]);
    const statements = cardStatements(minimum.ledger, SCENARIO_CARD, '2027-03-01');
    expect(statements.find((s) => !s.carriedIn && s.month === '2027-01')?.interest).toBe(0);
  });

  it('never offers a zero late fee', () => {
    const run = runDayByDay(scenario({ purchases: [{ day: 0, amount: dollars(100) }], terms: { lateFee: 0 } }));
    expect(run.refusedCharges).toEqual([]);
    expect(issuer(run.ledger).filter((c) => c.type === 'fee')).toEqual([]);
  });
});
