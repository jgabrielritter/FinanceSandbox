import { describe, expect, it } from 'vitest';
import { dollars } from '../core/money';
import { estimateTakeHome, progressiveTax, SCENARIO_TAX_ASSUMPTIONS } from './takeHome';

describe('take-home estimate', () => {
  it('applies progressive brackets only to income inside each bracket', () => {
    // 11,925 * 10% + (48,475 - 11,925) * 12% + (49,250 - 48,475) * 22%
    expect(progressiveTax(dollars(49250), SCENARIO_TAX_ASSUMPTIONS.federalBrackets)).toBe(dollars(1192.5 + 4386 + 170.5));
    expect(progressiveTax(0, SCENARIO_TAX_ASSUMPTIONS.federalBrackets)).toBe(0);
  });

  it('estimates the $65,000 scenario paycheck', () => {
    const estimate = estimateTakeHome(dollars(65000));
    expect(estimate.taxableIncome).toBe(dollars(49250));
    expect(estimate.deductions.map((d) => d.annual)).toEqual([dollars(5749), dollars(4030), dollars(942.5), dollars(1970)]);
    expect(estimate.netAnnual).toBe(dollars(52308.5));
    expect(estimate.netMonthly).toBe(dollars(4359.04));
    expect(estimate.netPerPaycheck).toBe(dollars(2011.87));
    expect(estimate.grossMonthly).toBe(dollars(5416.67));
    expect(estimate.totalDeductions + estimate.netAnnual).toBe(estimate.grossAnnual);
  });

  it('never produces negative taxable income', () => {
    const estimate = estimateTakeHome(dollars(10000));
    expect(estimate.taxableIncome).toBe(0);
    expect(estimate.deductions[0]!.annual).toBe(0);
  });
});
