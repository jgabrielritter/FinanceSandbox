/**
 * Reference data for simulated instruments. Every instrument here is fictional
 * and every price is synthetic scenario data generated for teaching. No real
 * market data is used or redistributed, so no data licence is needed
 * (docs/technical/INVESTING.md §2).
 *
 * Prices are end-of-day closes on weekdays ("trading days"; there are no
 * market holidays in the simulation). Each instrument has one or more
 * hand-authored anchor closes. Between two anchors the series is a random walk
 * bent to hit both ends; before the first anchor it walks back one year for
 * price charts; after the simulation's start date it walks forward for as long
 * as the clock runs.
 *
 * The walk uses only integer arithmetic (a 32-bit generator and
 * round-half-even ratios), so every device and the server compute exactly the
 * same price for the same day. Nothing may read a price after the
 * simulation's today: callers pass `today` as the upper bound.
 */
import { addDays, compareDates, type SimDate } from '../core/dates';
import { applyRatio, type BasisPoints, type Cents } from '../core/money';

export type ScenarioDataMode = 'historical' | 'hypothetical' | 'synthetic';

export interface DataProvenance {
  mode: ScenarioDataMode;
  source: string;
  note: string;
}

export type InstrumentType = 'etf' | 'mutual_fund' | 'stock';
export type AssetClass = 'us_equity' | 'international_equity' | 'bonds' | 'cash_equivalent';

/** How the synthetic series moves. Rates are in basis points. */
export interface PriceModel {
  /** Hand-authored closes on trading days, oldest first. The series passes through each exactly. */
  anchors: ReadonlyArray<{ asOf: SimDate; priceCents: Cents }>;
  /** Average daily move, in basis points (about annual return ÷ 252). */
  driftBpsPerDay: number;
  /** Typical size of a day's move (one standard deviation), in basis points. */
  volatilityBpsPerDay: number;
  /** Seed for this instrument's generator. Changing it changes every generated price. */
  seed: number;
}

export interface Instrument {
  id: string;
  symbol: string;
  name: string;
  type: InstrumentType;
  assetClass: AssetClass;
  /** Annual fund cost, deducted inside the fund's price (funds only). */
  expenseRatioBps?: BasisPoints;
  /** Plain-language risk level shown next to the instrument. */
  risk: 'lower' | 'moderate' | 'higher';
  fictional: true;
  description: string;
  /** What a fund holds, or what a company does. */
  holdingsSummary: string;
  priceModel: PriceModel;
  /** Cash the instrument pays out to holders (dividends; interest for a money market fund). None when absent. */
  distribution?: Distribution;
}

/**
 * A fictional, steady payout. Each payment is the yield's share for one period
 * applied to the holding's value at the previous close.
 */
export interface Distribution {
  /** Annual payout as a share of the price, in basis points. */
  yieldBps: BasisPoints;
  frequency: 'monthly' | 'quarterly';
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
  note: 'Fictional instrument with synthetic prices generated for teaching. Not real market data and not predictive of any real investment.',
};

/** First day of generated history (one year before the simulation starts). */
export const HISTORY_START: SimDate = '2025-12-01';
/** Generated prices after the anchors begin on the first trading day after this date (the simulation's start). */
export const FORWARD_AFTER: SimDate = '2026-12-01';

export const INSTRUMENTS: readonly Instrument[] = [
  {
    id: 'SBXT',
    symbol: 'SBXT',
    name: 'Sandbox Total Market Index Fund',
    type: 'mutual_fund',
    assetClass: 'us_equity',
    expenseRatioBps: 5,
    risk: 'moderate',
    fictional: true,
    description: 'A fictional broad stock-market index fund used in Finance Sandbox scenarios.',
    holdingsSummary: 'About 3,500 fictional U.S. companies of every size, weighted by company value.',
    priceModel: { anchors: [{ asOf: '2026-11-02', priceCents: 112_40 }, { asOf: '2026-11-30', priceCents: 114_85 }], driftBpsPerDay: 3, volatilityBpsPerDay: 95, seed: 7 },
    distribution: { yieldBps: 130, frequency: 'quarterly' },
  },
  {
    id: 'SBXB',
    symbol: 'SBXB',
    name: 'Sandbox Aggregate Bond Fund',
    type: 'mutual_fund',
    assetClass: 'bonds',
    expenseRatioBps: 7,
    risk: 'lower',
    fictional: true,
    description: 'A fictional diversified bond fund used in Finance Sandbox scenarios.',
    holdingsSummary: 'Fictional government and high-grade company bonds maturing over 1 to 30 years.',
    priceModel: { anchors: [{ asOf: '2026-11-02', priceCents: 48_10 }, { asOf: '2026-11-30', priceCents: 47_92 }], driftBpsPerDay: 1, volatilityBpsPerDay: 28, seed: 5 },
    distribution: { yieldBps: 380, frequency: 'monthly' },
  },
  {
    id: 'SBXL',
    symbol: 'SBXL',
    name: 'Sandbox Large-Cap Index ETF',
    type: 'etf',
    assetClass: 'us_equity',
    expenseRatioBps: 3,
    risk: 'moderate',
    fictional: true,
    description: 'A fictional exchange-traded fund that follows the 500 largest companies in the simulation.',
    holdingsSummary: 'The 500 largest fictional U.S. companies, weighted by company value.',
    priceModel: { anchors: [{ asOf: '2026-11-30', priceCents: 243_50 }], driftBpsPerDay: 3, volatilityBpsPerDay: 100, seed: 7 },
    distribution: { yieldBps: 120, frequency: 'quarterly' },
  },
  {
    id: 'SBXI',
    symbol: 'SBXI',
    name: 'Sandbox International Index ETF',
    type: 'etf',
    assetClass: 'international_equity',
    expenseRatioBps: 8,
    risk: 'moderate',
    fictional: true,
    description: 'A fictional exchange-traded fund holding companies outside the United States.',
    holdingsSummary: 'About 4,000 fictional companies in developed and emerging markets outside the U.S.',
    priceModel: { anchors: [{ asOf: '2026-11-30', priceCents: 61_20 }], driftBpsPerDay: 2, volatilityBpsPerDay: 105, seed: 32 },
    distribution: { yieldBps: 290, frequency: 'quarterly' },
  },
  {
    id: 'SBXM',
    symbol: 'SBXM',
    name: 'Sandbox Money Market Fund',
    type: 'mutual_fund',
    assetClass: 'cash_equivalent',
    expenseRatioBps: 11,
    risk: 'lower',
    fictional: true,
    description: 'A fictional money market fund that aims to hold its price at $1.00 a share.',
    holdingsSummary: 'Very short-term fictional government debt. Like real money market funds, it pays the interest it earns to holders as monthly dividends.',
    priceModel: { anchors: [{ asOf: '2026-11-30', priceCents: 1_00 }], driftBpsPerDay: 0, volatilityBpsPerDay: 0, seed: 505 },
    distribution: { yieldBps: 390, frequency: 'monthly' },
  },
  {
    id: 'LRKS',
    symbol: 'LRKS',
    name: 'Larkspur Robotics',
    type: 'stock',
    assetClass: 'us_equity',
    risk: 'higher',
    fictional: true,
    description: 'A fictional young company that builds warehouse robots. One company, so its price swings far more than a fund’s.',
    holdingsSummary: 'A single fictional company: fast-growing, not yet profitable.',
    priceModel: { anchors: [{ asOf: '2026-11-30', priceCents: 38_75 }], driftBpsPerDay: 4, volatilityBpsPerDay: 320, seed: 376 },
  },
  {
    id: 'MDWB',
    symbol: 'MDWB',
    name: 'Meadowbrook Grocers',
    type: 'stock',
    assetClass: 'us_equity',
    risk: 'higher',
    fictional: true,
    description: 'A fictional regional grocery chain. A steadier single company, but still one company.',
    holdingsSummary: 'A single fictional company: mature and profitable, with slow growth.',
    priceModel: { anchors: [{ asOf: '2026-11-30', priceCents: 72_10 }], driftBpsPerDay: 2, volatilityBpsPerDay: 140, seed: 80 },
    distribution: { yieldBps: 240, frequency: 'quarterly' },
  },
];

export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  us_equity: 'U.S. stocks',
  international_equity: 'International stocks',
  bonds: 'Bonds',
  cash_equivalent: 'Cash equivalents',
};

export const INSTRUMENT_TYPE_LABELS: Record<InstrumentType, string> = {
  etf: 'Exchange-traded fund',
  mutual_fund: 'Mutual fund',
  stock: 'Stock',
};

export function findInstrument(id: string): Instrument | undefined {
  return INSTRUMENTS.find((i) => i.id === id);
}

/** Weekdays are trading days. The simulation has no market holidays. */
export function isTradingDay(date: SimDate): boolean {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day !== 0 && day !== 6;
}

/** The first trading day strictly after `date`. */
export function nextTradingDay(date: SimDate): SimDate {
  let next = addDays(date, 1);
  while (!isTradingDay(next)) next = addDays(next, 1);
  return next;
}

// ----- Generator ----------------------------------------------------------------

/** mulberry32: a small 32-bit generator. Integer-only, so identical on every engine. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/**
 * A day's move in basis points: drift plus a bell-shaped shock built from the
 * sum of four uniform draws (mean 1,998, standard deviation about 577).
 */
function dailyMoveBps(next: () => number, model: PriceModel): number {
  if (model.volatilityBpsPerDay === 0) return model.driftBpsPerDay;
  let sum = 0;
  for (let i = 0; i < 4; i += 1) sum += next() % 1000;
  const shock = Math.round((model.volatilityBpsPerDay * (sum - 1998)) / 577);
  // Keep a single day within ±40% so prices stay positive and plausible.
  return Math.max(-4000, Math.min(4000, model.driftBpsPerDay + shock));
}

function forwardStep(price: Cents, moveBps: number): Cents {
  return Math.max(1, applyRatio(price, 10_000 + moveBps, 10_000));
}

function backwardStep(price: Cents, moveBps: number): Cents {
  return Math.max(1, applyRatio(price, 10_000, 10_000 + moveBps));
}

interface Series {
  dates: SimDate[];
  prices: Cents[];
  /** Generator and last close for extending the forward walk. */
  forward: { next: () => number; last: Cents; lastDate: SimDate };
}

const SERIES = new Map<string, Series>();

function tradingDaysBetween(from: SimDate, to: SimDate): SimDate[] {
  // Trading days strictly after `from`, up to and including `to`.
  const days: SimDate[] = [];
  for (let d = addDays(from, 1); compareDates(d, to) <= 0; d = addDays(d, 1)) if (isTradingDay(d)) days.push(d);
  return days;
}

function buildSeries(instrument: Instrument): Series {
  const model = instrument.priceModel;
  const anchors = model.anchors;
  const first = anchors[0]!;
  const dates: SimDate[] = [];
  const prices: Cents[] = [];

  // History before the first anchor: walk backward from it, then reverse.
  const back = generator(model.seed ^ 0x5bd1e995);
  const before = tradingDaysBetween(addDays(HISTORY_START, -1), addDays(first.asOf, -1)).reverse();
  let price = first.priceCents;
  const history: Cents[] = [];
  for (let i = 0; i < before.length; i += 1) {
    price = backwardStep(price, dailyMoveBps(back, model));
    history.push(price);
  }
  for (let i = before.length - 1; i >= 0; i -= 1) {
    dates.push(before[i]!);
    prices.push(history[i]!);
  }
  dates.push(first.asOf);
  prices.push(first.priceCents);

  // Between anchors: a forward walk, bent by a straight-line correction so it lands on the next anchor.
  const bridge = generator(model.seed ^ 0x27d4eb2f);
  for (let a = 1; a < anchors.length; a += 1) {
    const start = anchors[a - 1]!;
    const end = anchors[a]!;
    const days = tradingDaysBetween(start.asOf, end.asOf);
    const walk: Cents[] = [];
    let p = start.priceCents;
    for (let i = 0; i < days.length; i += 1) {
      p = forwardStep(p, dailyMoveBps(bridge, model));
      walk.push(p);
    }
    const gap = end.priceCents - (walk[walk.length - 1] ?? start.priceCents);
    for (let i = 0; i < days.length; i += 1) {
      const correction = applyRatio(gap, i + 1, days.length);
      dates.push(days[i]!);
      prices.push(i === days.length - 1 ? end.priceCents : Math.max(1, walk[i]! + correction));
    }
  }

  const last = anchors[anchors.length - 1]!;
  const forwardFrom = compareDates(last.asOf, FORWARD_AFTER) > 0 ? last.asOf : FORWARD_AFTER;
  return { dates, prices, forward: { next: generator(model.seed), last: last.priceCents, lastDate: forwardFrom } };
}

function seriesThrough(instrumentId: string, through: SimDate): Series | undefined {
  const instrument = findInstrument(instrumentId);
  if (!instrument) return undefined;
  let series = SERIES.get(instrumentId);
  if (!series) {
    series = buildSeries(instrument);
    SERIES.set(instrumentId, series);
  }
  const forward = series.forward;
  while (compareDates(forward.lastDate, through) < 0) {
    const day = nextTradingDay(forward.lastDate);
    if (compareDates(day, through) > 0) break;
    forward.last = forwardStep(forward.last, dailyMoveBps(forward.next, instrument.priceModel));
    forward.lastDate = day;
    series.dates.push(day);
    series.prices.push(forward.last);
  }
  return series;
}

/** Index of the last close on or before `date`, or -1. */
function indexOnOrBefore(series: Series, date: SimDate): number {
  let lo = 0;
  let hi = series.dates.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (compareDates(series.dates[mid]!, date) <= 0) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

function observation(instrumentId: string, asOf: SimDate, priceCents: Cents): PriceObservation {
  return { instrumentId, asOf, priceCents, provenance: SYNTHETIC_PROVENANCE };
}

/** Latest close on or before the date. Values are never presented as live quotes. */
export function latestPrice(instrumentId: string, asOf: SimDate): PriceObservation | undefined {
  const series = seriesThrough(instrumentId, asOf);
  if (!series) return undefined;
  const index = indexOnOrBefore(series, asOf);
  return index < 0 ? undefined : observation(instrumentId, series.dates[index]!, series.prices[index]!);
}

/** The close on exactly this date, if it is a trading day with a price. */
export function closeOn(instrumentId: string, date: SimDate): PriceObservation | undefined {
  const price = latestPrice(instrumentId, date);
  return price && price.asOf === date ? price : undefined;
}

/** Closes from `from` to `to`, inclusive, oldest first. */
export function priceHistory(instrumentId: string, from: SimDate, to: SimDate): PriceObservation[] {
  const series = seriesThrough(instrumentId, to);
  if (!series) return [];
  const out: PriceObservation[] = [];
  for (let i = 0; i < series.dates.length; i += 1) {
    const date = series.dates[i]!;
    if (compareDates(date, from) < 0) continue;
    if (compareDates(date, to) > 0) break;
    out.push(observation(instrumentId, date, series.prices[i]!));
  }
  return out;
}

export interface PriceChange {
  from: PriceObservation;
  to: PriceObservation;
  change: Cents;
  /** Change as a share of the starting price, in basis points. */
  changeBps: number;
}

/** Change from the latest close on or before `from` to the latest close on or before `to`. */
export function priceChange(instrumentId: string, from: SimDate, to: SimDate): PriceChange | undefined {
  const start = latestPrice(instrumentId, from);
  const end = latestPrice(instrumentId, to);
  if (!start || !end) return undefined;
  const change = end.priceCents - start.priceCents;
  return { from: start, to: end, change, changeBps: applyRatio(change, 10_000, start.priceCents) };
}
