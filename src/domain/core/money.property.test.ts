/**
 * Property-based tests for integer-cent money arithmetic. Each property states
 * a rule that must hold for every input, checked against exact BigInt maths
 * rather than against the implementation.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PROPERTY_TIMEOUT, propertyParams } from '../testing/property';
import { allocate, applyRatio, divideRoundHalfEven, formatMoney, parseMoney, ratioBps, simpleInterest, toDecimalString } from './money';

/** Amounts a learner could plausibly hold, positive or negative (up to ±$10 billion). */
const cents = fc.integer({ min: -1_000_000_000_000, max: 1_000_000_000_000 });
const nonNegative = fc.integer({ min: 0, max: 1_000_000_000_000 });
const bps = fc.integer({ min: 0, max: 10_000 });
const days = fc.integer({ min: 0, max: 3_650 });
const RUNS = 1_000;

describe('money properties', () => {
  it('parsing the decimal text of any amount gives the amount back', () => {
    fc.assert(fc.property(cents, (amount) => {
      expect(parseMoney(toDecimalString(amount))).toBe(amount);
    }), propertyParams(RUNS));
  }, PROPERTY_TIMEOUT);

  it('parsing the displayed currency text of any amount gives the amount back', () => {
    fc.assert(fc.property(cents, (amount) => {
      expect(parseMoney(formatMoney(amount))).toBe(amount);
    }), propertyParams(RUNS));
  }, PROPERTY_TIMEOUT);

  it('parsing never returns a fraction of a cent or an unsafe number', () => {
    fc.assert(fc.property(fc.string({ maxLength: 24 }), (text) => {
      const parsed = parseMoney(text);
      if (parsed !== null) expect(Number.isSafeInteger(parsed)).toBe(true);
    }), propertyParams(RUNS));
  }, PROPERTY_TIMEOUT);

  it('half-to-even division is the nearest integer, and ties go to the even one', () => {
    const big = fc.bigInt({ min: -(10n ** 18n), max: 10n ** 18n });
    const divisor = fc.bigInt({ min: -(10n ** 9n), max: 10n ** 9n }).filter((d) => d !== 0n);
    fc.assert(fc.property(big, divisor, (n, d) => {
      const q = divideRoundHalfEven(n, d);
      const absD = d < 0n ? -d : d;
      const error = n * (d < 0n ? -1n : 1n) - q * absD; // n/d - q, scaled by |d|
      const twice = 2n * (error < 0n ? -error : error);
      expect(twice <= absD).toBe(true);
      if (twice === absD) expect(q % 2n).toBe(0n);
    }), propertyParams(RUNS));
  }, PROPERTY_TIMEOUT);

  it('allocation always sums exactly to the total and each part is within a cent of its share', () => {
    const weights = fc.array(fc.integer({ min: 0, max: 1_000 }), { minLength: 1, maxLength: 12 }).filter((w) => w.some((x) => x > 0));
    fc.assert(fc.property(cents, weights, (total, w) => {
      const parts = allocate(total, w);
      expect(parts).toHaveLength(w.length);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
      const weightSum = BigInt(w.reduce((a, b) => a + b, 0));
      parts.forEach((part, i) => {
        expect(Number.isSafeInteger(part)).toBe(true);
        if (w[i] === 0) expect(part).toBe(0);
        // |part - total·w/Σw| < 1  ⇔  |part·Σw - total·w| < Σw
        const diff = BigInt(part) * weightSum - BigInt(total) * BigInt(w[i]!);
        expect((diff < 0n ? -diff : diff) < weightSum).toBe(true);
      });
    }), propertyParams(RUNS));
  }, PROPERTY_TIMEOUT);

  it('a ratio of k/k leaves an amount unchanged, and proportions preserve order', () => {
    // Proportions (0 ≤ m ≤ k) are how ratios are used: shares, fractional quantities, percentages.
    fc.assert(fc.property(cents, cents, fc.integer({ min: 1, max: 100_000 }), fc.integer({ min: 0, max: 100_000 }), (a, b, k, x) => {
      const m = x % (k + 1);
      expect(applyRatio(a, k, k)).toBe(a);
      if (a <= b) expect(applyRatio(a, m, k)).toBeLessThanOrEqual(applyRatio(b, m, k));
    }), propertyParams(RUNS));
  }, PROPERTY_TIMEOUT);

  it('simple interest is never negative, grows with principal, rate and time, and splits across periods within a cent', () => {
    fc.assert(fc.property(nonNegative, nonNegative, bps, bps, days, days, (p1, p2, r1, r2, d1, d2) => {
      const interest = simpleInterest(p1, r1, d1);
      expect(interest).toBeGreaterThanOrEqual(0);
      expect(simpleInterest(Math.max(p1, p2), r1, d1)).toBeGreaterThanOrEqual(simpleInterest(Math.min(p1, p2), r1, d1));
      expect(simpleInterest(p1, Math.max(r1, r2), d1)).toBeGreaterThanOrEqual(simpleInterest(p1, Math.min(r1, r2), d1));
      expect(simpleInterest(p1, r1, d1 + d2)).toBeGreaterThanOrEqual(interest);
      expect(Math.abs(simpleInterest(p1, r1, d1 + d2) - (interest + simpleInterest(p1, r1, d2)))).toBeLessThanOrEqual(1);
      if (p1 === 0 || r1 === 0 || d1 === 0) expect(interest).toBe(0);
    }), propertyParams(RUNS));
  }, PROPERTY_TIMEOUT);

  it('a ratio of an amount to itself is 100%, and part of a whole is between 0% and 100%', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 1_000_000_000_000 }), fc.integer({ min: 0, max: 1_000_000_000_000 }), (whole, x) => {
      const part = x % (whole + 1);
      expect(ratioBps(whole, whole)).toBe(10_000);
      const r = ratioBps(part, whole);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(10_000);
    }), propertyParams(RUNS));
  }, PROPERTY_TIMEOUT);
});
