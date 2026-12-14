/**
 * Simplified take-home pay estimator for learning scenarios.
 *
 * This is an educational approximation, not tax advice. Real withholding
 * depends on filing status, W-4 elections, state and local rules, pre-tax
 * benefits and more. All assumptions are explicit and shown to the learner.
 */
import { applyRatio, sum, type BasisPoints, type Cents } from '../core/money';

export interface TaxBracket {
  /** Upper bound of taxable income for this bracket, in cents; null for the top bracket. */
  upTo: Cents | null;
  rateBps: BasisPoints;
}

export interface TaxAssumptions {
  id: string;
  label: string;
  /** Plain-language description of where the figures come from. */
  provenance: string;
  standardDeduction: Cents;
  federalBrackets: TaxBracket[];
  socialSecurityRateBps: BasisPoints;
  socialSecurityWageBase: Cents;
  medicareRateBps: BasisPoints;
  /** Flat, hypothetical state income tax applied to (gross - standard deduction). */
  stateRateBps: BasisPoints;
  payPeriodsPerYear: number;
}

/**
 * Scenario assumptions modelled on 2025 U.S. federal brackets for a single
 * filer with the standard deduction. The state rate is a hypothetical flat
 * rate chosen for the scenario. Figures must be reviewed before reuse.
 */
export const SCENARIO_TAX_ASSUMPTIONS: TaxAssumptions = {
  id: 'scenario-single-2025-v1',
  label: 'Simplified single-filer estimate',
  provenance:
    'Modelled on 2025 U.S. federal income-tax brackets for a single filer using the standard deduction, plus Social Security and Medicare payroll taxes. The 4% state tax is a hypothetical flat rate for this scenario. Real paychecks will differ.',
  standardDeduction: 15_750_00,
  federalBrackets: [
    { upTo: 11_925_00, rateBps: 1000 },
    { upTo: 48_475_00, rateBps: 1200 },
    { upTo: 103_350_00, rateBps: 2200 },
    { upTo: 197_300_00, rateBps: 2400 },
    { upTo: 250_525_00, rateBps: 3200 },
    { upTo: 626_350_00, rateBps: 3500 },
    { upTo: null, rateBps: 3700 },
  ],
  socialSecurityRateBps: 620,
  socialSecurityWageBase: 176_100_00,
  medicareRateBps: 145,
  stateRateBps: 400,
  payPeriodsPerYear: 26,
};

export interface TakeHomeLine {
  id: 'federal' | 'social_security' | 'medicare' | 'state';
  label: string;
  annual: Cents;
  explanation: string;
}

export interface TakeHomeEstimate {
  grossAnnual: Cents;
  taxableIncome: Cents;
  deductions: TakeHomeLine[];
  totalDeductions: Cents;
  netAnnual: Cents;
  netMonthly: Cents;
  netPerPaycheck: Cents;
  grossMonthly: Cents;
  /** Effective share of gross pay withheld, in basis points. */
  effectiveRateBps: BasisPoints;
  assumptions: TaxAssumptions;
}

export function progressiveTax(taxable: Cents, brackets: readonly TaxBracket[]): Cents {
  let remaining = Math.max(0, taxable);
  let lower = 0;
  let tax = 0;
  for (const bracket of brackets) {
    if (remaining <= 0) break;
    const width = bracket.upTo === null ? remaining : Math.min(remaining, bracket.upTo - lower);
    tax += applyRatio(width, bracket.rateBps, 10_000);
    remaining -= width;
    if (bracket.upTo !== null) lower = bracket.upTo;
  }
  return tax;
}

export function estimateTakeHome(grossAnnual: Cents, assumptions: TaxAssumptions = SCENARIO_TAX_ASSUMPTIONS): TakeHomeEstimate {
  const taxableIncome = Math.max(0, grossAnnual - assumptions.standardDeduction);
  const federal = progressiveTax(taxableIncome, assumptions.federalBrackets);
  const socialSecurity = applyRatio(Math.min(grossAnnual, assumptions.socialSecurityWageBase), assumptions.socialSecurityRateBps, 10_000);
  const medicare = applyRatio(grossAnnual, assumptions.medicareRateBps, 10_000);
  const state = applyRatio(taxableIncome, assumptions.stateRateBps, 10_000);
  const deductions: TakeHomeLine[] = [
    { id: 'federal', label: 'Federal income tax', annual: federal, explanation: 'Progressive: each bracket rate applies only to income within that bracket, after the standard deduction.' },
    { id: 'social_security', label: 'Social Security', annual: socialSecurity, explanation: `${assumptions.socialSecurityRateBps / 100}% of wages up to the annual wage base.` },
    { id: 'medicare', label: 'Medicare', annual: medicare, explanation: `${assumptions.medicareRateBps / 100}% of all wages.` },
    { id: 'state', label: 'State income tax (hypothetical)', annual: state, explanation: `A flat ${assumptions.stateRateBps / 100}% used for this scenario; real state taxes vary widely and some states have none.` },
  ];
  const totalDeductions = sum(deductions.map((d) => d.annual));
  const netAnnual = grossAnnual - totalDeductions;
  return {
    grossAnnual,
    taxableIncome,
    deductions,
    totalDeductions,
    netAnnual,
    netMonthly: applyRatio(netAnnual, 1, 12),
    netPerPaycheck: applyRatio(netAnnual, 1, assumptions.payPeriodsPerYear),
    grossMonthly: applyRatio(grossAnnual, 1, 12),
    effectiveRateBps: grossAnnual === 0 ? 0 : Math.round((totalDeductions * 10_000) / grossAnnual),
    assumptions,
  };
}
