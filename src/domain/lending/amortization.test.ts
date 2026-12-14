import { describe, expect, it } from 'vitest';
import { dollars } from '../core/money';
import { amortizationSchedule, levelPayment, totalInterest } from './amortization';

describe('amortization', () => {
  it('computes the level payment for a 10-year student loan', () => {
    expect(levelPayment(dollars(22000), 550, 120)).toBe(dollars(238.76));
  });

  it('builds a schedule that pays the balance to exactly zero', () => {
    const schedule = amortizationSchedule(dollars(22000), 550, 120);
    expect(schedule).toHaveLength(120);
    expect(schedule.at(-1)!.balance).toBe(0);
    const principalPaid = schedule.reduce((t, r) => t + r.principal, 0);
    expect(principalPaid).toBe(dollars(22000));
    expect(totalInterest(schedule)).toBeGreaterThan(dollars(6600));
    expect(totalInterest(schedule)).toBeLessThan(dollars(6700));
  });

  it('handles zero-interest loans', () => {
    expect(levelPayment(dollars(1200), 0, 12)).toBe(dollars(100));
    expect(amortizationSchedule(dollars(1200), 0, 12).at(-1)!.balance).toBe(0);
  });
});
