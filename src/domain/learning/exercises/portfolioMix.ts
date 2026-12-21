/**
 * What a portfolio plan is made of: stock, bond and cash shares, how many
 * asset classes it spans, its largest single company and its yearly fund
 * cost. Shared by the plan page's live summary and the evaluation, so the
 * learner sees exactly the numbers they are scored on.
 */
import { ratioBps, type BasisPoints, type Cents } from '../../core/money';
import { ASSET_CLASS_LABELS, findInstrument, type AssetClass, type Instrument } from '../../scenarios/marketData';
import type { PortfolioDefinition, PortfolioSubmission } from './portfolioChallenge';

/** An asset class counts toward diversification once it holds at least this share. */
export const MEANINGFUL_SHARE_BPS = 500;

export interface MixSlice {
  key: AssetClass | 'uninvested';
  label: string;
  value: Cents;
  weightBps: BasisPoints;
}

export interface PortfolioMix {
  allocated: Cents;
  uninvested: Cents;
  /** Stock funds and single companies, as a share of all the money. */
  stockShareBps: BasisPoints;
  bondShareBps: BasisPoints;
  /** Money market fund plus uninvested cash. */
  cashShareBps: BasisPoints;
  slices: MixSlice[];
  /** Asset classes holding at least MEANINGFUL_SHARE_BPS of the money. */
  meaningfulClasses: AssetClass[];
  largestStock?: { instrument: Instrument; weightBps: BasisPoints };
  /** Value-weighted yearly fund cost of the invested money. */
  weightedExpenseRatioBps: BasisPoints;
}

export const isStockClass = (assetClass: AssetClass) => assetClass === 'us_equity' || assetClass === 'international_equity';

export function portfolioMix(submission: Pick<PortfolioSubmission, 'allocations'>, definition: Pick<PortfolioDefinition, 'capital'>): PortfolioMix {
  const capital = definition.capital;
  const byClass = new Map<AssetClass, Cents>();
  let allocated = 0;
  let costWeighted = 0;
  let largestStock: PortfolioMix['largestStock'];
  for (const [instrumentId, amount] of Object.entries(submission.allocations)) {
    const instrument = findInstrument(instrumentId);
    if (!instrument || amount <= 0) continue;
    allocated += amount;
    byClass.set(instrument.assetClass, (byClass.get(instrument.assetClass) ?? 0) + amount);
    costWeighted += amount * (instrument.expenseRatioBps ?? 0);
    if (instrument.type === 'stock') {
      const weightBps = ratioBps(amount, capital);
      if (!largestStock || weightBps > largestStock.weightBps) largestStock = { instrument, weightBps };
    }
  }
  const uninvested = Math.max(0, capital - allocated);
  const share = (cents: Cents) => ratioBps(cents, capital);
  const stocks = (byClass.get('us_equity') ?? 0) + (byClass.get('international_equity') ?? 0);
  const slices: MixSlice[] = [...byClass.entries()].map(([key, value]) => ({ key, label: ASSET_CLASS_LABELS[key], value, weightBps: share(value) }));
  if (uninvested > 0) slices.push({ key: 'uninvested', label: 'Uninvested cash', value: uninvested, weightBps: share(uninvested) });
  slices.sort((a, b) => b.value - a.value);
  return {
    allocated,
    uninvested,
    stockShareBps: share(stocks),
    bondShareBps: share(byClass.get('bonds') ?? 0),
    cashShareBps: share((byClass.get('cash_equivalent') ?? 0) + uninvested),
    slices,
    meaningfulClasses: [...byClass.entries()].filter(([, v]) => share(v) >= MEANINGFUL_SHARE_BPS).map(([k]) => k),
    ...(largestStock ? { largestStock } : {}),
    weightedExpenseRatioBps: allocated > 0 ? Math.round(costWeighted / allocated) : 0,
  };
}
