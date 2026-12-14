import { describe, expect, it } from 'vitest';
import { allocate, applyRatio, divideRoundHalfEven, dollars, formatMoney, parseMoney, ratioBps, simpleInterest, sum, toDecimalString } from './money';

describe('money', () => {
  it('parses user input into integer cents without floating point error', () => {
    expect(parseMoney('19.99')).toBe(1999);
    expect(parseMoney('$1,234.5')).toBe(123450);
    expect(parseMoney('0.1')).toBe(10);
    expect(parseMoney('.07')).toBe(7);
    expect(parseMoney('-20')).toBe(-2000);
    expect(parseMoney('1.234')).toBeNull();
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('')).toBeNull();
  });

  it('avoids the classic 0.1 + 0.2 float problem', () => {
    expect(sum([parseMoney('0.10')!, parseMoney('0.20')!])).toBe(30);
  });

  it('formats cents for display and decimal input', () => {
    expect(formatMoney(123456)).toBe('$1,234.56');
    expect(formatMoney(-500)).toBe('-$5.00');
    expect(formatMoney(2500, { signDisplay: 'always' })).toBe('+$25.00');
    expect(formatMoney(500000, { compact: true })).toBe('$5,000');
    expect(toDecimalString(-1205)).toBe('-12.05');
  });

  it('rejects non-integer cents', () => {
    expect(() => sum([1.5])).toThrow();
    expect(() => formatMoney(0.5)).toThrow();
  });

  it('rounds half to even', () => {
    expect(divideRoundHalfEven(5n, 2n)).toBe(2n);
    expect(divideRoundHalfEven(7n, 2n)).toBe(4n);
    expect(divideRoundHalfEven(-5n, 2n)).toBe(-2n);
    expect(applyRatio(1001, 1, 2)).toBe(500);
    expect(applyRatio(1003, 1, 2)).toBe(502);
  });

  it('calculates simple daily interest on an actual/365 basis', () => {
    // $22,000 at 5.50% for 30 days = 22000 * 0.055 * 30 / 365 = 99.452...
    expect(simpleInterest(dollars(22000), 550, 30)).toBe(9945);
    expect(simpleInterest(dollars(1000), 0, 30)).toBe(0);
    expect(simpleInterest(dollars(1000), 500, 0)).toBe(0);
  });

  it('allocates totals exactly using largest remainders', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(1000, [50, 30, 20])).toEqual([500, 300, 200]);
    const parts = allocate(dollars(4359.04), [3, 7, 11]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(dollars(4359.04));
  });

  it('computes ratios in basis points', () => {
    expect(ratioBps(1650_00, 4359_04)).toBe(3785);
    expect(ratioBps(5, 0)).toBe(0);
  });
});
