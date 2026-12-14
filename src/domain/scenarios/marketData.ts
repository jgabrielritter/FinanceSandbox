/**
 * Reference data for simulated instruments. Every instrument here is fictional
 * and every price is synthetic scenario data generated for teaching. No real
 * market data is used or redistributed.
 */
import { compareDates, type SimDate } from '../core/dates';
import type { BasisPoints, Cents } from '../core/money';

export type ScenarioDataMode = 'historical' | 'hypothetical' | 'synthetic';

export interface DataProvenance {
  mode: ScenarioDataMode;
  source: string;
  note: string;
}

export interface Instrument {
  id: string;
  symbol: string;
  name: string;
  type: 'etf' | 'mutual_fund' | 'stock';
  assetClass: 'us_equity' | 'international_equity' | 'bonds' | 'cash_equivalent';
  expenseRatioBps?: BasisPoints;
  fictional: true;
  description: string;
}

export interface PriceObservation {
  instrumentId: string;
  asOf: SimDate;
  priceCents: Cents;
  provenance: DataProvenance;
}

export const SYNTHETIC_PROVENANCE: DataProvenance = {
  mode: 'synthetic',
  source: 'Finance Sandbox scenario library',
  note: 'Fictional instrument with hand-authored synthetic prices for teaching. Not real market data and not predictive of any real investment.',
};

export const INSTRUMENTS: Instrument[] = [
  {
    id: 'SBXT',
    symbol: 'SBXT',
    name: 'Sandbox Total Market Index Fund',
    type: 'mutual_fund',
    assetClass: 'us_equity',
    expenseRatioBps: 5,
    fictional: true,
    description: 'A fictional broad stock-market index fund used in Finance Sandbox scenarios.',
  },
  {
    id: 'SBXB',
    symbol: 'SBXB',
    name: 'Sandbox Aggregate Bond Fund',
    type: 'mutual_fund',
    assetClass: 'bonds',
    expenseRatioBps: 7,
    fictional: true,
    description: 'A fictional diversified bond fund used in Finance Sandbox scenarios.',
  },
];

export const PRICE_OBSERVATIONS: PriceObservation[] = [
  { instrumentId: 'SBXT', asOf: '2026-11-02', priceCents: 112_40, provenance: SYNTHETIC_PROVENANCE },
  { instrumentId: 'SBXT', asOf: '2026-11-30', priceCents: 114_85, provenance: SYNTHETIC_PROVENANCE },
  { instrumentId: 'SBXB', asOf: '2026-11-02', priceCents: 48_10, provenance: SYNTHETIC_PROVENANCE },
  { instrumentId: 'SBXB', asOf: '2026-11-30', priceCents: 47_92, provenance: SYNTHETIC_PROVENANCE },
];

export function findInstrument(id: string): Instrument | undefined {
  return INSTRUMENTS.find((i) => i.id === id);
}

/** Latest observation on or before the date. Values are never presented as live quotes. */
export function latestPrice(instrumentId: string, asOf: SimDate, observations: readonly PriceObservation[] = PRICE_OBSERVATIONS): PriceObservation | undefined {
  let best: PriceObservation | undefined;
  for (const observation of observations) {
    if (observation.instrumentId !== instrumentId) continue;
    if (compareDates(observation.asOf, asOf) > 0) continue;
    if (!best || compareDates(observation.asOf, best.asOf) > 0) best = observation;
  }
  return best;
}
