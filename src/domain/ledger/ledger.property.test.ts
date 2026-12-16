/**
 * Property-based tests for the ledger and transaction processor.
 *
 * fast-check generates sequences of learner and system actions (every command
 * kind, retries, reused keys, reversals, cancellations and clock moves), with
 * valid and invalid inputs mixed in. After every step the ledger must still
 * satisfy the rules in LEDGER-SPECIFICATION. A failing sequence is shrunk to
 * the shortest one that still breaks a rule. See testing/property.ts to replay.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, compareDates, type SimDate } from '../core/dates';
import { computePositions } from '../holdings/positions';
import { ctx, fundedLedger, TODAY } from '../testing/fixtures';
import { deepFreeze, PROPERTY_TIMEOUT, propertyParams } from '../testing/property';
import { CASH_KINDS } from './accounts';
import { computeBalances, reconcile, reversalFor } from './ledger';
import { accruedLoanInterest, cancelPending, processCommand, reverse, settleDuePending, type FinancialCommand } from './processor';
import { SPENDING_CATEGORIES } from './systemAccounts';
import type { LedgerState, TransactionSource } from './types';

// ----- Generators -----------------------------------------------------------------

const PROFILE_CASH = ['chk', 'sav', 'wallet', 'brk'] as const;
const CHALLENGE_CASH = ['ch1:chk', 'ch1:sav', 'ch2:chk'] as const;
const ANY_CASH = [...PROFILE_CASH, ...CHALLENGE_CASH] as const;
const CATEGORIES = Object.values(SPENDING_CATEGORIES);

/** Mostly valid amounts in cents, sometimes values the processor must refuse. */
const amount = fc.oneof(
  { weight: 6, arbitrary: fc.integer({ min: 1, max: 250_000 }) },
  { weight: 8, arbitrary: fc.integer({ min: 1, max: 20_000 }) },
  { weight: 1, arbitrary: fc.constantFrom(0, -100, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2) },
);

/** The source a learner's request would carry: usually right for the accounts, sometimes not. */
const source = fc.constantFrom<TransactionSource>(
  { context: 'banking' },
  { context: 'banking' },
  { context: 'exercise', challengeId: 'ch1' },
  { context: 'exercise', challengeId: 'ch2' },
);

type CommandSpec = Omit<FinancialCommand, 'idempotencyKey'> & { loanExtra?: number; scheduleOffset?: number };

const commandSpec: fc.Arbitrary<CommandSpec> = fc.oneof(
  fc.record({ kind: fc.constant('deposit' as const), accountId: fc.constantFrom(...ANY_CASH), amount, source }),
  fc.record({ kind: fc.constant('withdrawal' as const), accountId: fc.constantFrom('chk', 'sav', 'ch1:chk'), toAccountId: fc.constant('wallet'), amount, source }),
  fc.record({ kind: fc.constant('transfer' as const), fromAccountId: fc.constantFrom(...ANY_CASH), toAccountId: fc.constantFrom(...ANY_CASH), amount, source }),
  fc.record({ kind: fc.constant('income' as const), accountId: fc.constantFrom(...ANY_CASH), amount, source }),
  fc.record({ kind: fc.constant('expense' as const), fromAccountId: fc.constantFrom('chk', 'wallet', 'card', 'ch1:chk'), amount, categoryAccountId: fc.constantFrom(...CATEGORIES), payee: fc.constantFrom('Shop', 'Shop', 'Shop', ' '), source }),
  fc.record({ kind: fc.constant('bill_payment' as const), fromAccountId: fc.constantFrom('chk', 'sav'), amount, categoryAccountId: fc.constantFrom(...CATEGORIES), payee: fc.constant('Utility'), scheduleOffset: fc.integer({ min: -1, max: 14 }), source }),
  fc.record({ kind: fc.constant('credit_card_payment' as const), fromAccountId: fc.constantFrom('chk', 'sav'), cardAccountId: fc.constant('card'), amount, source }),
  fc.record({ kind: fc.constant('loan_payment' as const), fromAccountId: fc.constantFrom('chk', 'sav'), loanAccountId: fc.constant('loan'), amount, loanExtra: fc.integer({ min: -50, max: 50_000 }), source }),
  fc.record({ kind: fc.constant('interest_earned' as const), accountId: fc.constantFrom('sav', 'ch1:sav'), amount, source }),
  fc.record({ kind: fc.constant('interest_charged' as const), accountId: fc.constantFrom('card', 'loan'), amount, source }),
  fc.record({ kind: fc.constant('fee' as const), accountId: fc.constantFrom('chk', 'card'), amount, reason: fc.constant('Test fee'), source }),
  fc.record({ kind: fc.constant('investment_buy' as const), cashAccountId: fc.constant('brk'), securitiesAccountId: fc.constant('brk:sec'), instrumentId: fc.constantFrom('IDX', 'BND'), quantityUnits: fc.integer({ min: 1, max: 20_000 }), priceCents: fc.integer({ min: 1, max: 50_000 }), fee: fc.integer({ min: 0, max: 500 }), source }),
  fc.record({ kind: fc.constant('investment_sell' as const), cashAccountId: fc.constant('brk'), securitiesAccountId: fc.constant('brk:sec'), instrumentId: fc.constantFrom('IDX', 'BND'), quantityUnits: fc.integer({ min: 1, max: 20_000 }), priceCents: fc.integer({ min: 1, max: 50_000 }), fee: fc.integer({ min: 0, max: 500 }), source }),
) as fc.Arbitrary<CommandSpec>;

type Action =
  | { t: 'command'; spec: CommandSpec }
  | { t: 'retry'; pick: number }
  | { t: 'reuse-key'; pick: number }
  | { t: 'reverse'; pick: number }
  | { t: 'reverse-again'; pick: number }
  | { t: 'cancel'; pick: number }
  | { t: 'advance'; days: number };

const action: fc.Arbitrary<Action> = fc.oneof(
  { weight: 10, arbitrary: commandSpec.map((spec) => ({ t: 'command' as const, spec })) },
  { weight: 2, arbitrary: fc.nat().map((pick) => ({ t: 'retry' as const, pick })) },
  { weight: 1, arbitrary: fc.nat().map((pick) => ({ t: 'reuse-key' as const, pick })) },
  { weight: 2, arbitrary: fc.nat().map((pick) => ({ t: 'reverse' as const, pick })) },
  { weight: 1, arbitrary: fc.nat().map((pick) => ({ t: 'reverse-again' as const, pick })) },
  { weight: 1, arbitrary: fc.nat().map((pick) => ({ t: 'cancel' as const, pick })) },
  { weight: 2, arbitrary: fc.integer({ min: 0, max: 6 }).map((days) => ({ t: 'advance' as const, days })) },
);

// ----- Model ----------------------------------------------------------------------

interface Model {
  ledger: LedgerState;
  today: SimDate;
  /** Commands that were accepted, with the exact request, for retries. */
  accepted: FinancialCommand[];
  keys: number;
}

function toCommand(spec: CommandSpec, model: Model): FinancialCommand {
  const { loanExtra, scheduleOffset, ...rest } = spec;
  const idempotencyKey = `prop-${(model.keys += 1)}`;
  if (rest.kind === 'loan_payment' && loanExtra !== undefined) {
    return { ...rest, amount: accruedLoanInterest(model.ledger, 'loan', model.today) + loanExtra, idempotencyKey } as FinancialCommand;
  }
  if (rest.kind === 'bill_payment' && scheduleOffset !== undefined) {
    return { ...rest, scheduledDate: addDays(model.today, scheduleOffset), idempotencyKey } as FinancialCommand;
  }
  return { ...rest, idempotencyKey } as FinancialCommand;
}

const posting = (model: Model) => ({ recordedAt: ctx.recordedAt, today: model.today });

/** The shared fixture plus brokerage cash, so investment orders can succeed. */
function startLedger(): LedgerState {
  const result = processCommand(fundedLedger(), { kind: 'deposit', accountId: 'brk', amount: 500_000, idempotencyKey: 'prop-brk', source: { context: 'banking' } }, ctx);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.ledger;
}

const newModel = (): Model => ({ ledger: deepFreeze(startLedger()), today: TODAY, accepted: [], keys: 0 });

/** Every rule that must hold for any ledger the processor produced. */
function expectInvariants(ledger: LedgerState): void {
  const report = reconcile(ledger);
  expect(report.issues).toEqual([]);
  expect(report.totalDebits).toBe(report.totalCredits);

  const balances = computeBalances(ledger);
  for (const account of Object.values(ledger.accounts)) {
    const b = balances[account.id]!;
    if (CASH_KINDS.has(account.kind)) {
      // No overdrafts: neither the posted balance nor what is left after scheduled payments goes below zero.
      expect(b.posted, `${account.id} posted`).toBeGreaterThanOrEqual(0);
      expect(b.available, `${account.id} available`).toBeGreaterThanOrEqual(0);
    }
    if (account.kind === 'credit_card' && account.terms?.type === 'credit_card') {
      // Purchases never take a card past its limit; only issuer interest and fees can.
      const issuerCharges = ledger.transactions
        .filter((t) => t.status === 'posted' && (t.type === 'interest_charged' || t.type === 'fee'))
        .flatMap((t) => t.entries)
        .filter((e) => e.accountId === account.id && e.direction === 'credit')
        .reduce((sum, e) => sum + e.amount, 0);
      expect(b.posted + Math.max(0, b.pending) - issuerCharges, `${account.id} vs limit`).toBeLessThanOrEqual(account.terms.creditLimit);
    }
    if (account.kind === 'loan') expect(b.posted, 'loan principal').toBeGreaterThanOrEqual(0);
  }
  for (const position of computePositions(ledger)) {
    expect(position.quantityUnits).toBeGreaterThanOrEqual(0);
    expect(position.costBasis).toBeGreaterThanOrEqual(0);
  }

  const ids = new Set<string>();
  let lastSequence = 0;
  for (const t of ledger.transactions) {
    expect(ids.has(t.id), `duplicate id ${t.id}`).toBe(false);
    ids.add(t.id);
    expect(t.sequence).toBeGreaterThan(lastSequence);
    lastSequence = t.sequence;
    expect(ledger.idempotency[t.idempotencyKey]?.transactionId).toBe(t.id);

    // Isolation: one transaction never touches two challenges, or a challenge and the profile.
    const scopes = new Set(t.entries.map((e) => {
      const a = ledger.accounts[e.accountId]!;
      return a.scope === 'challenge' ? `challenge:${a.challengeId}` : a.scope === 'profile' ? 'profile' : null;
    }).filter((s) => s !== null));
    expect(scopes.size, `${t.id} scopes`).toBeLessThanOrEqual(1);

    if (t.type === 'reversal') {
      const original = ledger.transactions.find((o) => o.id === t.reversalOf);
      expect(original?.status).toBe('posted');
      expect(t.entries.map((e) => ({ ...e, direction: e.direction === 'debit' ? 'credit' : 'debit' }))).toEqual(original!.entries);
    }
  }
  expect(ledger.nextSequence).toBeGreaterThan(lastSequence);
  for (const t of ledger.transactions) {
    expect(ledger.transactions.filter((r) => r.reversalOf === t.id && r.status === 'posted').length).toBeLessThanOrEqual(1);
  }
}

function step(model: Model, a: Action): void {
  const before = model.ledger;
  const pick = <T,>(list: T[], n: number): T | undefined => (list.length ? list[n % list.length] : undefined);

  switch (a.t) {
    case 'command': {
      const command = toCommand(a.spec, model);
      const result = processCommand(before, command, posting(model));
      if (!result.ok) return;
      expect(result.value.duplicate).toBe(false);
      expect(result.value.ledger.transactions).toHaveLength(before.transactions.length + 1);
      expect(result.value.ledger.transactions.at(-1)).toBe(result.value.transaction);
      expect(result.value.transaction.idempotencyKey).toBe(command.idempotencyKey);
      if (command.kind === 'expense' && command.fromAccountId === 'card') {
        const card = computeBalances(result.value.ledger).card!;
        expect(card.posted + Math.max(0, card.pending)).toBeLessThanOrEqual(1_000_00);
      }
      model.ledger = result.value.ledger;
      model.accepted.push(command);
      return;
    }
    case 'retry': {
      // A retried request returns the original transaction and posts nothing.
      const command = pick(model.accepted, a.pick);
      if (!command) return;
      const result = processCommand(before, command, posting(model));
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.duplicate).toBe(true);
        expect(result.value.ledger).toBe(before);
        expect(result.value.transaction.id).toBe(before.idempotency[command.idempotencyKey]!.transactionId);
      }
      return;
    }
    case 'reuse-key': {
      // The same key with a different request is refused, never applied.
      const command = pick(model.accepted, a.pick);
      if (!command || !('amount' in command)) return;
      const result = processCommand(before, { ...command, amount: command.amount + 1 } as FinancialCommand, posting(model));
      expect(result.ok ? 'accepted' : result.error.code).toBe('IDEMPOTENCY_CONFLICT');
      return;
    }
    case 'reverse': {
      // Mostly recent transactions, which are the ones a learner corrects.
      const recent = before.transactions.slice(-8);
      const target = pick(recent, a.pick);
      if (!target) return;
      const result = reverse(before, target.id, { idempotencyKey: `prop-rev-${(model.keys += 1)}`, reason: 'test' }, posting(model));
      if (!result.ok) return;
      // Original plus reversal net to zero on every account it touched.
      const net = new Map<string, number>();
      for (const e of [...target.entries, ...result.value.transaction.entries]) {
        net.set(e.accountId, (net.get(e.accountId) ?? 0) + (e.direction === 'debit' ? e.amount : -e.amount));
      }
      for (const value of net.values()) expect(value).toBe(0);
      model.ledger = result.value.ledger;
      return;
    }
    case 'reverse-again': {
      const reversed = before.transactions.filter((t) => reversalFor(before, t.id));
      const target = pick(reversed, a.pick);
      if (!target) return;
      const result = reverse(before, target.id, { idempotencyKey: `prop-rev-${(model.keys += 1)}`, reason: 'again' }, posting(model));
      expect(result.ok ? 'accepted' : result.error.code).toBe('ALREADY_REVERSED');
      return;
    }
    case 'cancel': {
      const pending = before.transactions.filter((t) => t.status === 'pending');
      const target = pick(pending, a.pick);
      if (!target) return;
      const result = cancelPending(before, target.id);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.transaction.status).toBe('voided');
        model.ledger = result.value.ledger;
      }
      return;
    }
    case 'advance': {
      model.today = addDays(model.today, a.days);
      const result = settleDuePending(before, posting(model));
      for (const t of result.settled) expect(t.status).toBe('posted');
      // Scheduling reserves the money (it counts against the available balance), so nothing
      // can spend it first and a scheduled payment is never returned for lack of funds.
      expect(result.returned).toEqual([]);
      // Nothing due by today is left pending.
      expect(result.ledger.transactions.filter((t) => t.status === 'pending' && compareDates(t.effectiveDate, model.today) <= 0)).toEqual([]);
      model.ledger = result.ledger;
      return;
    }
  }
}

describe('ledger properties', () => {
  it('keeps every ledger rule after any sequence of actions', () => {
    fc.assert(
      fc.property(fc.array(action, { minLength: 1, maxLength: 80, size: 'max' }), (actions) => {
        // Frozen: any code path that mutates an existing ledger instead of copying it throws.
        const model = newModel();
        for (const a of actions) {
          step(model, a);
          deepFreeze(model.ledger);
          expectInvariants(model.ledger);
        }
      }),
      propertyParams(300),
    );
  }, PROPERTY_TIMEOUT);

  it('a reversal right after a transaction restores every posted balance', () => {
    const reversible = commandSpec.filter((spec) => !['loan_payment', 'interest_earned', 'interest_charged', 'fee', 'investment_buy', 'investment_sell'].includes(spec.kind));
    fc.assert(
      fc.property(fc.array(commandSpec, { maxLength: 25, size: 'max' }), reversible, (setup, spec) => {
        const model = newModel();
        for (const s of setup) step(model, { t: 'command', spec: s });
        const before = computeBalances(model.ledger);
        const posted = processCommand(model.ledger, toCommand(spec, model), posting(model));
        fc.pre(posted.ok && posted.value.transaction.status === 'posted');
        if (!posted.ok) return;
        const reversed = reverse(posted.value.ledger, posted.value.transaction.id, { idempotencyKey: 'undo', reason: 'test' }, posting(model));
        // Undoing the latest posting succeeds, except a card payment while issuer charges keep
        // the card over its limit: putting the debt back would exceed the limit (KNOWN-ISSUES #21).
        if (!reversed.ok) {
          expect(reversed.error.code).toBe('CREDIT_LIMIT_EXCEEDED');
          expect(spec.kind).toBe('credit_card_payment');
          const card = computeBalances(posted.value.ledger).card!;
          expect(card.posted + Math.max(0, card.pending) + ('amount' in spec ? Number(spec.amount) : 0)).toBeGreaterThan(1_000_00);
          return;
        }
        const after = computeBalances(reversed.value.ledger);
        for (const id of Object.keys(before)) expect(after[id]!.posted, id).toBe(before[id]!.posted);
      }),
      propertyParams(300),
    );
  }, PROPERTY_TIMEOUT);

  it('a refused command never changes the ledger it was given', () => {
    fc.assert(
      fc.property(fc.array(commandSpec, { maxLength: 25, size: 'max' }), commandSpec, (setup, spec) => {
        const model: Model = { ...newModel(), ledger: startLedger() };
        for (const s of setup) step(model, { t: 'command', spec: s });
        const snapshot = JSON.stringify(model.ledger);
        const result = processCommand(model.ledger, toCommand(spec, model), posting(model));
        if (result.ok) return;
        expect(result.error.message.length).toBeGreaterThan(0);
        expect(JSON.stringify(model.ledger)).toBe(snapshot);
      }),
      propertyParams(300),
    );
  }, PROPERTY_TIMEOUT);
});
