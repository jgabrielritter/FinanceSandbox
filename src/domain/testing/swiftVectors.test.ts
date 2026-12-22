/// <reference types="node" />
/**
 * Golden vectors for the native Swift engine (apple/Tests/ConformanceTests).
 *
 * The TypeScript engine is the behavioural reference during the migration.
 * This file runs the same inputs through it and compares the results with the
 * committed vector files, so a change to financial behaviour here fails until
 * the vectors (and therefore the Swift port) are updated on purpose.
 *
 * Regenerate after an intended change:
 *   WRITE_SWIFT_VECTORS=1 npx vitest run src/domain/testing/swiftVectors.test.ts
 * then run `swift test` in apple/.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addDays, addMonths, daysBetween, endOfMonth, daysInMonth } from '../core/dates';
import { allocate, applyRatio, divideRoundHalfEven, formatMoney, parseMoney, ratioBps, simpleInterest, toDecimalString } from '../core/money';
import { fingerprint, stableStringify } from '../core/fingerprint';
import { createLedger, computeBalances, openAccount, reconcile, runningBalances } from '../ledger/ledger';
import { cancelPending, processCommand, reverse, type FinancialCommand } from '../ledger/processor';
import { systemAccounts, SPENDING_CATEGORIES, SYS } from '../ledger/systemAccounts';
import { classForKind } from '../ledger/accounts';
import type { Account, AccountKind, AccountTerms, LedgerState } from '../ledger/types';
import { cardStatements, cardChargeDays, projectPayoff } from '../credit/statements';
import { amortizationSchedule } from '../lending/amortization';
import { estimateTakeHome } from '../paycheck/takeHome';
import { computeBudgetView, defaultSpendingCategories, type BudgetState } from '../budget/budget';
import { financialSnapshot, monthlyCashFlow, PROFILE_SCOPE, recentTransactions } from '../identity/summary';
import { createProfileSeed } from '../scenarios/profileSeed';
import { advanceClock, createInitialState } from '@/services/operations';
import type { AppState } from '@/services/appState';
import { migrate } from '@/services/migrations';

// Vitest runs from the repository root.
const OUT_DIR = resolve(process.cwd(), 'apple/Tests/ConformanceTests/Vectors') + '/';
const WRITE = process.env.WRITE_SWIFT_VECTORS === '1';
const NOW = '2026-12-14T12:00:00.000Z';

function check(name: string, value: unknown, dir: string = OUT_DIR): void {
  const text = `${JSON.stringify(value, null, 1)}\n`;
  const path = `${dir}${name}.json`;
  if (WRITE) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path, text);
    return;
  }
  expect(readFileSync(path, 'utf8'), `${name}.json is out of date: regenerate the Swift vectors`).toBe(text);
}

// ----- Pure functions ------------------------------------------------------------

function moneyVectors() {
  const ratios: Array<[number, number, number]> = [[10000, 3, 4], [1, 1, 2], [3, 1, 2], [5, 1, 2], [-5, 1, 2], [-15, 1, 2], [123457, 2299, 120000], [999_999_99, 1, 12], [1_234_567, 1, 26], [7, 2, 3], [0, 5, 9], [-1001, 1, 4]];
  const interest: Array<[number, number, number]> = [[100000, 400, 30], [425000, 400, 31], [1865000, 550, 30], [12345, 2299, 1], [0, 1000, 365], [-5000, 500, 10], [41237, 2299, 31], [9_000_000_000_00, 9999, 365]];
  const allocations: Array<[number, number[]]> = [[100, [1, 1, 1]], [1000, [3, 3, 4]], [-100, [1, 1, 1]], [1, [1, 1]], [999, [5000, 3000, 2000]], [12345, [0, 1, 0]]];
  const ratioBpsCases: Array<[number, number]> = [[1, 3], [2, 3], [9000, 10000], [-50, 200], [5, 0], [33333, 100000]];
  const parse = ['1,234.5', '$20', '19.99', '.5', '-3.25', '', '-', '.', '1.234', 'abc', '  42 ', '00012', '1234567890123', '12345678901234', '$1,000,000.00', '5.'];
  const formats = [0, 1, -1, 1234, -123456, 100000000, 123456789012];
  const halfEven: Array<[number, number]> = [[5, 2], [7, 2], [-5, 2], [-7, 2], [10, 4], [14, 4], [1, -3], [-9, -6]];
  return {
    applyRatio: ratios.map(([a, n, d]) => ({ amount: a, numerator: n, denominator: d, result: applyRatio(a, n, d) })),
    simpleInterest: interest.map(([p, r, days]) => ({ principal: p, rateBps: r, days, result: simpleInterest(p, r, days) })),
    allocate: allocations.map(([total, weights]) => ({ total, weights, result: allocate(total, weights) })),
    ratioBps: ratioBpsCases.map(([part, whole]) => ({ part, whole, result: ratioBps(part, whole) })),
    divideRoundHalfEven: halfEven.map(([n, d]) => ({ numerator: n, denominator: d, result: Number(divideRoundHalfEven(BigInt(n), BigInt(d))) })),
    parseMoney: parse.map((input) => ({ input, result: parseMoney(input) })),
    toDecimalString: formats.map((amount) => ({ amount, result: toDecimalString(amount) })),
    formatMoney: formats.map((amount) => ({ amount, result: formatMoney(amount) })),
  };
}

function dateVectors() {
  const starts = ['2024-02-28', '2024-12-31', '2026-01-31', '2026-03-08', '2026-11-01', '2000-02-29', '1999-12-31'];
  const offsets = [-400, -31, -1, 0, 1, 29, 30, 365, 366, 1000];
  const months = ['2024-01', '2024-02', '2025-02', '2026-12', '2100-02', '2000-02'];
  return {
    addDays: starts.flatMap((date) => offsets.map((days) => ({ date, days, result: addDays(date, days) }))),
    daysBetween: starts.flatMap((from) => starts.map((to) => ({ from, to, result: daysBetween(from, to) }))),
    months: months.map((month) => ({ month, end: endOfMonth(month), days: daysInMonth(month), plus13: addMonths(month, 13), minus14: addMonths(month, -14) })),
  };
}

function fingerprintVectors() {
  const values: unknown[] = [
    { kind: 'deposit', accountId: 'pf:checking', amount: 2500, idempotencyKey: 'abc', source: { context: 'banking' } },
    { b: 1, a: [1, 'two', null, true, false], c: { z: 'é', y: 'emoji 😀', x: 'quote " backslash \\ newline \n tab \t' } },
    { reverse: 'txn_000004', reason: 'Entered twice' },
    'plain text',
    [],
    {},
    { aB: 1, Ab: 2, a: 3, B: 4, _: 5, '1': 6 },
    { control: '\u0001\u001f\u007f', unicode: '日本語', skipped: undefined },
  ];
  return values.map((value) => ({ value: JSON.parse(JSON.stringify(value)) as unknown, stable: stableStringify(value), fingerprint: fingerprint(value) }));
}

// ----- A ledger scenario -----------------------------------------------------------

function account(id: string, name: string, kind: AccountKind, terms?: AccountTerms): Account {
  return { id, name, class: classForKind(kind), kind, scope: 'profile', status: 'open', currency: 'USD', openedOn: '2026-11-01', ...(terms ? { terms } : {}) };
}

function scenarioLedger(): LedgerState {
  let ledger = createLedger();
  const open = (a: Account) => {
    const r = openAccount(ledger, a);
    if (!r.ok) throw new Error(r.error.message);
    ledger = r.value;
  };
  for (const a of systemAccounts('2026-01-01')) open(a);
  open(account('chk', 'Everyday Checking', 'checking'));
  open(account('sav', 'High-Yield Savings', 'savings', { type: 'deposit', apyBps: 400 }));
  open(account('wallet', 'Wallet', 'cash'));
  open(account('card', 'Sandbox Rewards Card', 'credit_card', { type: 'credit_card', aprBps: 2299, creditLimit: 150000, minimumPayment: 3500 }));
  open(account('loan', 'Student Loan', 'loan', { type: 'loan', aprBps: 550, originalPrincipal: 2200000, termMonths: 120, scheduledPayment: 23876, interestPaidThrough: '2026-11-01', loanType: 'student' }));
  return ledger;
}

type Step =
  | { op: 'command'; today: string; command: FinancialCommand }
  | { op: 'reverse'; today: string; transactionId: string; idempotencyKey: string; reason: string }
  | { op: 'cancel'; transactionId: string }
  | { op: 'advance'; to: string };

const banking = { context: 'banking' as const };
const seedSource = { context: 'seed' as const };

const STEPS: Step[] = [
  { op: 'command', today: '2026-11-01', command: { kind: 'opening_balance', accountId: 'chk', amount: 264000, idempotencyKey: 'o1', source: seedSource, description: 'Opening balance' } },
  { op: 'command', today: '2026-11-01', command: { kind: 'opening_balance', accountId: 'sav', amount: 425000, idempotencyKey: 'o2', source: seedSource } },
  { op: 'command', today: '2026-11-01', command: { kind: 'opening_balance', accountId: 'card', amount: 41237, idempotencyKey: 'o3', source: seedSource } },
  { op: 'command', today: '2026-11-01', command: { kind: 'opening_balance', accountId: 'loan', amount: 1865000, idempotencyKey: 'o4', source: seedSource } },
  { op: 'command', today: '2026-11-03', command: { kind: 'expense', fromAccountId: 'card', amount: 5423, categoryAccountId: SPENDING_CATEGORIES.groceries, payee: 'Green Basket Market', idempotencyKey: 'e1', source: banking } },
  // Same key and content: a duplicate. Same key, different content: a conflict.
  { op: 'command', today: '2026-11-03', command: { kind: 'expense', fromAccountId: 'card', amount: 5423, categoryAccountId: SPENDING_CATEGORIES.groceries, payee: 'Green Basket Market', idempotencyKey: 'e1', source: banking } },
  { op: 'command', today: '2026-11-03', command: { kind: 'expense', fromAccountId: 'card', amount: 5424, categoryAccountId: SPENDING_CATEGORIES.groceries, payee: 'Green Basket Market', idempotencyKey: 'e1', source: banking } },
  { op: 'command', today: '2026-11-04', command: { kind: 'transfer', fromAccountId: 'chk', toAccountId: 'sav', amount: 30000, idempotencyKey: 't1', source: banking } },
  { op: 'command', today: '2026-11-04', command: { kind: 'transfer', fromAccountId: 'chk', toAccountId: 'chk', amount: 100, idempotencyKey: 't2', source: banking } },
  { op: 'command', today: '2026-11-04', command: { kind: 'withdrawal', accountId: 'chk', toAccountId: 'wallet', amount: 6000, idempotencyKey: 'w1', source: banking } },
  { op: 'command', today: '2026-11-05', command: { kind: 'loan_payment', fromAccountId: 'chk', loanAccountId: 'loan', amount: 23876, idempotencyKey: 'l1', source: banking } },
  { op: 'command', today: '2026-11-05', command: { kind: 'loan_payment', fromAccountId: 'chk', loanAccountId: 'loan', amount: 1, idempotencyKey: 'l2', source: banking, date: '2026-12-20' } },
  { op: 'command', today: '2026-11-06', command: { kind: 'expense', fromAccountId: 'chk', amount: 999999, categoryAccountId: SPENDING_CATEGORIES.dining, payee: 'Too much', idempotencyKey: 'x1', source: banking } },
  { op: 'command', today: '2026-11-06', command: { kind: 'expense', fromAccountId: 'card', amount: 120000, categoryAccountId: SPENDING_CATEGORIES.personal, payee: 'Over limit', idempotencyKey: 'x2', source: banking } },
  { op: 'command', today: '2026-11-06', command: { kind: 'expense', fromAccountId: 'chk', amount: 0, categoryAccountId: SPENDING_CATEGORIES.dining, payee: 'Zero', idempotencyKey: 'x3', source: banking } },
  { op: 'command', today: '2026-11-06', command: { kind: 'expense', fromAccountId: 'chk', amount: 1250, categoryAccountId: SYS.fees, payee: 'Not a category', idempotencyKey: 'x4', source: banking } },
  { op: 'command', today: '2026-11-07', command: { kind: 'expense', fromAccountId: 'chk', amount: 4210, categoryAccountId: SPENDING_CATEGORIES.dining, payee: '  Corner Bistro  ', idempotencyKey: 'e2', source: banking } },
  { op: 'reverse', today: '2026-11-08', transactionId: 'txn_000009', idempotencyKey: 'r1', reason: 'Charged twice' },
  { op: 'reverse', today: '2026-11-08', transactionId: 'txn_000009', idempotencyKey: 'r2', reason: 'Again' },
  { op: 'reverse', today: '2026-11-08', transactionId: 'txn_000001', idempotencyKey: 'r3', reason: 'Opening balances cannot be reversed' },
  { op: 'command', today: '2026-11-08', command: { kind: 'bill_payment', fromAccountId: 'chk', amount: 145000, categoryAccountId: SPENDING_CATEGORIES.housing, payee: 'Maplewood Apartments', scheduledDate: '2026-11-15', idempotencyKey: 'b1', source: banking } },
  { op: 'command', today: '2026-11-08', command: { kind: 'bill_payment', fromAccountId: 'chk', amount: 6499, categoryAccountId: SPENDING_CATEGORIES.utilities, payee: 'Lumen Fiber Internet', scheduledDate: '2026-11-20', idempotencyKey: 'b2', source: banking } },
  { op: 'command', today: '2026-11-08', command: { kind: 'bill_payment', fromAccountId: 'chk', amount: 2000, categoryAccountId: SPENDING_CATEGORIES.health, payee: 'Summit Fitness', scheduledDate: '2026-11-25', idempotencyKey: 'b3', source: banking } },
  { op: 'command', today: '2026-11-08', command: { kind: 'bill_payment', fromAccountId: 'chk', amount: 2000, categoryAccountId: SPENDING_CATEGORIES.health, payee: 'Past', scheduledDate: '2026-11-01', idempotencyKey: 'b4', source: banking } },
  { op: 'cancel', transactionId: 'txn_000013' },
  { op: 'command', today: '2026-11-08', command: { kind: 'expense', fromAccountId: 'chk', amount: 90000, categoryAccountId: SPENDING_CATEGORIES.personal, payee: 'Laptop', idempotencyKey: 'e3', source: banking } },
  { op: 'advance', to: '2026-12-10' },
  { op: 'command', today: '2026-12-10', command: { kind: 'income', accountId: 'chk', amount: 180000, payer: 'Brightpath Analytics', description: 'Payroll deposit', idempotencyKey: 'i1', source: banking } },
  { op: 'command', today: '2026-12-10', command: { kind: 'credit_card_payment', fromAccountId: 'chk', cardAccountId: 'card', amount: 5000, idempotencyKey: 'c1', source: banking } },
  { op: 'command', today: '2026-12-10', command: { kind: 'credit_card_payment', fromAccountId: 'chk', cardAccountId: 'card', amount: 99999999, idempotencyKey: 'c2', source: banking } },
  { op: 'command', today: '2026-12-11', command: { kind: 'expense', fromAccountId: 'card', amount: 15075, categoryAccountId: SPENDING_CATEGORIES.entertainment, payee: 'Concert', idempotencyKey: 'e4', source: banking } },
  { op: 'command', today: '2026-12-11', command: { kind: 'deposit', accountId: 'chk', amount: 50000, idempotencyKey: 'd1', source: banking, description: 'Birthday money' } },
  { op: 'advance', to: '2027-02-28' },
  { op: 'command', today: '2027-02-28', command: { kind: 'loan_payment', fromAccountId: 'chk', loanAccountId: 'loan', amount: 23876, idempotencyKey: 'l3', source: banking } },
  { op: 'command', today: '2027-02-28', command: { kind: 'credit_card_payment', fromAccountId: 'sav', cardAccountId: 'card', amount: 20000, idempotencyKey: 'c3', source: banking } },
  { op: 'advance', to: '2027-04-02' },
];

function stepOutcome(r: { ok: true; value: { transaction: { id: string }; duplicate?: boolean } } | { ok: false; error: { code: string; message: string; field?: string } }) {
  return r.ok ? { ok: true, transactionId: r.value.transaction.id, duplicate: r.value.duplicate ?? false } : { ok: false, code: r.error.code, message: r.error.message, ...(r.error.field ? { field: r.error.field } : {}) };
}

function runScenario() {
  const initial = scenarioLedger();
  let ledger = initial;
  let today = '2026-11-01';
  const base: AppState = createInitialState(NOW);
  const recurring = [{ id: 'payroll', description: 'Payroll deposit', payer: 'Brightpath Analytics (fictional employer)', accountId: 'chk', amount: 180000, anchorDate: '2026-11-14', everyDays: 14 }];
  const outcomes: unknown[] = [];
  for (const step of STEPS) {
    if (step.op === 'command') {
      today = step.today;
      const r = processCommand(ledger, step.command, { recordedAt: NOW, today });
      if (r.ok) ledger = r.value.ledger;
      outcomes.push(stepOutcome(r));
    } else if (step.op === 'reverse') {
      today = step.today;
      const r = reverse(ledger, step.transactionId, { idempotencyKey: step.idempotencyKey, reason: step.reason }, { recordedAt: NOW, today });
      if (r.ok) ledger = r.value.ledger;
      outcomes.push(stepOutcome(r));
    } else if (step.op === 'cancel') {
      const r = cancelPending(ledger, step.transactionId);
      if (r.ok) ledger = r.value.ledger;
      outcomes.push(stepOutcome({ ...r, ...(r.ok ? { value: { transaction: r.value.transaction, duplicate: false } } : {}) } as never));
    } else {
      const state: AppState = { ...base, ledger, recurring, clock: { today } };
      const r = advanceClock(state, step.to, NOW);
      if (!r.ok) throw new Error(r.error.message);
      ledger = r.value.state.ledger;
      today = step.to;
      outcomes.push({ ok: true, posted: r.value.summary.posted.map((t) => t.id), settled: r.value.summary.settled.map((t) => t.id), returned: r.value.summary.returned.map((t) => t.id) });
    }
  }
  const budget: BudgetState = {
    categories: [...defaultSpendingCategories(), { id: 'save', name: 'Savings transfers', group: 'savings', target: { type: 'savings', accountId: 'sav' }, builtIn: true }, { id: 'loan', name: 'Student loan', group: 'debt', target: { type: 'debt', accountId: 'loan' }, builtIn: true }],
    plans: {
      '2026-11': { month: '2026-11', plannedIncome: 360000, updatedAt: NOW, lines: [{ categoryId: 'housing', planned: 145000 }, { categoryId: 'groceries', planned: 40000 }, { categoryId: 'dining', planned: 4000 }, { categoryId: 'save', planned: 30000 }, { categoryId: 'loan', planned: 23876 }] },
    },
  };
  const months = ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
  return {
    recordedAt: NOW,
    recurring,
    initialLedger: initial,
    steps: STEPS,
    outcomes,
    finalToday: today,
    finalLedger: ledger,
    balances: computeBalances(ledger),
    reconciliation: reconcile(ledger),
    statements: cardStatements(ledger, 'card', today),
    chargeDays: cardChargeDays(ledger, 'card', today),
    cashFlow: months.map((m) => monthlyCashFlow(ledger, PROFILE_SCOPE, m)),
    budget,
    budgetViews: months.map((m) => computeBudgetView(ledger, PROFILE_SCOPE, budget, m)),
    snapshot: financialSnapshot(ledger, PROFILE_SCOPE, today),
    recent: recentTransactions(ledger, PROFILE_SCOPE, 8).map((t) => t.id),
    running: runningBalances(ledger, 'chk').map((r) => ({ id: r.transaction.id, change: r.change, balance: r.balance })),
  };
}

function calculatorVectors() {
  const loans: Array<[number, number, number]> = [[2200000, 550, 120], [1500000, 699, 60], [100000, 0, 12], [100001, 0, 7], [50000000, 650, 360], [1000, 2400, 3]];
  const payoffs: Array<[number, number, { type: 'minimum'; policy: { minimumFloor: number; minimumPaymentBps: number } } | { type: 'fixed'; amount: number }]> = [
    [41237, 2299, { type: 'minimum', policy: { minimumFloor: 3500, minimumPaymentBps: 100 } }],
    [500000, 2499, { type: 'minimum', policy: { minimumFloor: 2500, minimumPaymentBps: 100 } }],
    [500000, 2499, { type: 'fixed', amount: 20000 }],
    [500000, 2499, { type: 'fixed', amount: 10000 }],
    [500000, 2499, { type: 'fixed', amount: 10413 }],
    [0, 2000, { type: 'fixed', amount: 100 }],
  ];
  const salaries = [0, 1_000_000, 4_500_000, 6_500_000, 12_000_000, 25_000_000, 80_000_000];
  return {
    amortization: loans.map(([principal, aprBps, termMonths]) => ({ principal, aprBps, termMonths, schedule: amortizationSchedule(principal, aprBps, termMonths) })),
    payoff: payoffs.map(([balance, aprBps, payment]) => ({ balance, aprBps, payment, result: projectPayoff(balance, aprBps, payment) })),
    takeHome: salaries.map((gross) => {
      const e = estimateTakeHome(gross);
      return { gross, taxableIncome: e.taxableIncome, deductions: e.deductions.map((d) => ({ id: d.id, annual: d.annual, explanation: d.explanation })), totalDeductions: e.totalDeductions, netAnnual: e.netAnnual, netMonthly: e.netMonthly, netPerPaycheck: e.netPerPaycheck, grossMonthly: e.grossMonthly, effectiveRateBps: e.effectiveRateBps };
    }),
  };
}

function seedVectors() {
  const seed = createProfileSeed(NOW);
  return { today: seed.today, ledger: seed.ledger, balances: computeBalances(seed.ledger), reconciliation: reconcile(seed.ledger), budget: seed.budget, goals: seed.goals };
}

function documentVectors() {
  const v1 = JSON.parse(readFileSync(resolve(process.cwd(), 'src/services/migrations/fixtures/v1-before-card-statements.json'), 'utf8')) as unknown;
  const outcome = migrate(v1, { now: NOW });
  if (outcome.kind !== 'migrated') throw new Error(`expected a migration, got ${outcome.kind}`);
  return { now: NOW, v1, migrated: outcome.doc, steps: outcome.steps, initialState: createInitialState(NOW) };
}

describe('Swift conformance vectors', () => {
  it('saved documents', () => check('documents', documentVectors()));
  // The native app starts a guest with the same fictional profile as the web app.
  it('native starting profile', () => check('InitialState', createInitialState(NOW), resolve(process.cwd(), 'apple/App/Resources') + '/'));
  it('money', () => check('money', moneyVectors()));
  it('dates', () => check('dates', dateVectors()));
  it('fingerprint', () => check('fingerprint', fingerprintVectors()));
  it('ledger scenario', () => check('ledger-scenario', runScenario()));
  it('calculators', () => check('calculators', calculatorVectors()));
  it('profile seed', () => check('profile-seed', seedVectors()));
});
