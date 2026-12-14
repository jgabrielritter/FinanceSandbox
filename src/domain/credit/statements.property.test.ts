/**
 * Property-based tests for the credit-card statement engine. Random card
 * terms, purchases and payment habits are run a day at a time the way the
 * clock runs them; the resulting statements and issuer charges must follow
 * the rules in SIMULATION-ENGINE §6 for every history. See testing/property.ts
 * to replay a failure.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, compareDates, daysBetween } from '../core/dates';
import { simpleInterest } from '../core/money';
import { reconcile } from '../ledger/ledger';
import { CARD, cardScenario, runDayByDay, scenarioEnd, postIssuerCharges } from '../testing/cardScenario';
import { PROPERTY_TIMEOUT, propertyParams } from '../testing/property';
import { cardBalanceAt, cardPaymentsBetween, cardPolicy, cardStatements, cycleFor, cycleInterest, interestDecisionDay } from './statements';

const RUNS = 150;

const chargesOf = (ledger: ReturnType<typeof runDayByDay>['ledger'], type: 'interest_charged' | 'fee') =>
  new Map(ledger.transactions.filter((t) => t.type === type && t.entries.some((e) => e.accountId === CARD))
    .map((t) => [t.idempotencyKey, { amount: t.entries[0]!.amount, date: t.effectiveDate }]));

describe('card statement properties', () => {
  it('every charge the issuer owes is accepted, so none is silently lost', () => {
    fc.assert(fc.property(cardScenario(1), (s) => {
      const run = runDayByDay(s);
      expect(run.refusedCharges).toEqual([]);
      expect(reconcile(run.ledger).issues).toEqual([]);
    }), propertyParams(RUNS));
  }, PROPERTY_TIMEOUT);

  it('statements chain together and agree with the ledger', () => {
    fc.assert(fc.property(cardScenario(1), (s) => {
      const { ledger } = runDayByDay(s);
      const policy = cardPolicy(ledger.accounts[CARD])!;
      const statements = cardStatements(ledger, CARD, scenarioEnd(s));
      expect(statements[0]!.carriedIn).toBe(true);
      statements.forEach((st, n) => {
        expect(st.closingBalance).toBe(cardBalanceAt(ledger, CARD, st.close));
        expect(st.paidByDue).toBe(cardPaymentsBetween(ledger, CARD, st.close, st.due));
        expect(compareDates(st.close, st.due)).toBeLessThan(0);
        // The minimum is never more than is owed, and covers the floor when the balance allows.
        expect(st.minimumDue).toBeGreaterThanOrEqual(0);
        expect(st.minimumDue).toBeLessThanOrEqual(Math.max(0, st.closingBalance));
        if (st.closingBalance > 0) expect(st.minimumDue).toBeGreaterThanOrEqual(Math.min(st.closingBalance, policy.minimumFloor));
        if (n === 0) return;
        const previous = statements[n - 1]!;
        expect(st.previousBalance).toBe(previous.closingBalance);
        expect(st.start).toBe(n === 1 ? (compareDates(policy.openedOn, st.start) > 0 ? policy.openedOn : st.start) : addDays(previous.close, 1));
        expect(st.previousBalance + st.purchases + st.interest + st.fees - st.payments).toBe(st.closingBalance);
      });
    }), propertyParams(RUNS));
  }, PROPERTY_TIMEOUT);

  it('interest follows the grace period, is decided only after the previous due date, and never exceeds the most that could accrue', () => {
    fc.assert(fc.property(cardScenario(1), (s) => {
      const { ledger } = runDayByDay(s);
      const policy = cardPolicy(ledger.accounts[CARD])!;
      const end = scenarioEnd(s);
      const statements = cardStatements(ledger, CARD, end);
      const interest = chargesOf(ledger, 'interest_charged');
      for (let n = 1; n < statements.length; n += 1) {
        const st = statements[n]!;
        const previous = statements[n - 1]!;
        const decided = interestDecisionDay(st, previous);
        const posted = interest.get(`card-interest:${CARD}:${st.month}`);
        if (compareDates(decided, end) > 0) {
          expect(posted).toBeUndefined();
          continue;
        }
        // Paying the previous statement in full by its due date means no interest for the cycle.
        const graceKept = previous.closingBalance <= 0 || previous.paidByDue >= previous.closingBalance;
        const expected = graceKept ? 0 : cycleInterest(ledger, policy, cycleFor(st.month, policy), previous);
        expect(posted?.amount ?? 0).toBe(expected);
        // Dated the closing day when decided at the close; otherwise the day it was decided (next statement).
        if (posted) expect(posted.date).toBe(decided === addDays(st.close, 1) ? st.close : decided);
        // Upper bound: the highest end-of-day balance in the cycle, charged every day of it.
        let highest = 0;
        for (let d = st.start; compareDates(d, st.close) <= 0; d = addDays(d, 1)) highest = Math.max(highest, cardBalanceAt(ledger, CARD, d));
        expect(expected).toBeLessThanOrEqual(simpleInterest(highest, policy.aprBps, daysBetween(st.start, st.close) + 1) + 1);
      }
      // Each statement's interest is exactly the interest postings dated inside its cycle.
      for (const st of statements.slice(1)) {
        const inCycle = [...interest.values()].filter((i) => compareDates(i.date, st.start) >= 0 && compareDates(i.date, st.close) <= 0);
        expect(st.interest).toBe(inCycle.reduce((sum, i) => sum + i.amount, 0));
      }
    }), propertyParams(RUNS));
  }, PROPERTY_TIMEOUT);

  it('a late fee is charged exactly when the minimum was not paid by the due date, and never exceeds it', () => {
    fc.assert(fc.property(cardScenario(1), (s) => {
      const { ledger } = runDayByDay(s);
      const policy = cardPolicy(ledger.accounts[CARD])!;
      const end = scenarioEnd(s);
      const fees = [...chargesOf(ledger, 'fee').values()];
      const expected = cardStatements(ledger, CARD, end)
        .filter((st) => compareDates(addDays(st.due, 1), end) <= 0)
        .filter((st) => st.closingBalance > 0 && st.paidByDue < st.minimumDue)
        .map((st) => ({ date: addDays(st.due, 1), amount: Math.min(policy.lateFee, st.minimumDue) }))
        .filter((fee) => fee.amount > 0);
      expect(fees.map((f) => ({ date: f.date, amount: f.amount })).sort((a, b) => compareDates(a.date, b.date))).toEqual(expected);
    }), propertyParams(RUNS));
  }, PROPERTY_TIMEOUT);

  it('re-running the issuer for every past day posts nothing new', () => {
    fc.assert(fc.property(cardScenario(1), (s) => {
      const { ledger } = runDayByDay(s);
      let again = ledger;
      for (let i = 0; i <= s.days; i += 1) {
        const result = postIssuerCharges(again, addDays(s.openedOn, i));
        expect(result.refused).toEqual([]);
        again = result.ledger;
      }
      expect(again.transactions).toHaveLength(ledger.transactions.length);
    }), propertyParams(60));
  }, PROPERTY_TIMEOUT);
});
