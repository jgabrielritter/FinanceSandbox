/**
 * Dividends and money market interest. Fictional instruments pay a steady
 * yield: monthly or quarterly, on the first trading day on or after the 15th
 * of a payment month, to whoever holds shares when that day starts. Each
 * payment is the period's share of the annual yield applied to the holding's
 * value at the previous close.
 *
 * Simplifications, shown to learners: there is no separate ex-dividend or
 * record date, payouts are never reinvested automatically, and prices are not
 * marked down on the payment day as a real fund's would be.
 */
import { addDays, monthKey, startOfMonth, addMonths, type MonthKey, type SimDate } from '../core/dates';
import { applyRatio, type Cents } from '../core/money';
import { extendedValue } from '../holdings/positions';
import { findInstrument, isTradingDay, latestPrice, type Distribution, type Instrument } from '../scenarios/marketData';

/** Day of the month payouts aim for; a weekend moves the payment to the next trading day. */
export const PAYOUT_DAY = 15;
const QUARTER_END_MONTHS = new Set([3, 6, 9, 12]);

export const FREQUENCY_LABELS: Record<Distribution['frequency'], string> = { monthly: 'Monthly', quarterly: 'Quarterly' };

const periodsPerYear = (d: Distribution) => (d.frequency === 'monthly' ? 12 : 4);

export function isPayoutMonth(distribution: Distribution, month: MonthKey): boolean {
  return distribution.frequency === 'monthly' || QUARTER_END_MONTHS.has(Number(month.slice(5, 7)));
}

/** The payment date in a month: the first trading day on or after the 15th. */
export function payoutDate(month: MonthKey): SimDate {
  let date = addDays(startOfMonth(month), PAYOUT_DAY - 1);
  while (!isTradingDay(date)) date = addDays(date, 1);
  return date;
}

/** The instrument's next payment date strictly after `after`, or undefined if it pays nothing. */
export function nextPayoutDate(instrument: Instrument, after: SimDate): SimDate | undefined {
  const distribution = instrument.distribution;
  if (!distribution) return undefined;
  for (let i = 0; i <= 12; i += 1) {
    const month = addMonths(monthKey(after), i);
    if (!isPayoutMonth(distribution, month)) continue;
    const date = payoutDate(month);
    if (date > after) return date;
  }
  return undefined;
}

/** Yearly payout at the stated yield on a holding's value: an estimate, not a promise. */
export function estimatedAnnualIncome(instrument: Instrument, marketValue: Cents): Cents {
  return instrument.distribution && marketValue > 0 ? applyRatio(marketValue, instrument.distribution.yieldBps, 10_000) : 0;
}

export interface DuePayout {
  instrumentId: string;
  quantityUnits: number;
  /** The previous close the payment is based on. */
  priceCents: Cents;
  amount: Cents;
  date: SimDate;
}

/** Payouts due today on the given holdings (shares held as the day starts). */
export function duePayouts(holdings: ReadonlyArray<{ instrumentId: string; quantityUnits: number }>, today: SimDate): DuePayout[] {
  const due: DuePayout[] = [];
  const month = monthKey(today);
  if (payoutDate(month) !== today) return due;
  for (const holding of holdings) {
    const instrument = findInstrument(holding.instrumentId);
    const distribution = instrument?.distribution;
    if (!distribution || holding.quantityUnits <= 0 || !isPayoutMonth(distribution, month)) continue;
    const price = latestPrice(holding.instrumentId, addDays(today, -1));
    if (!price) continue;
    const value = extendedValue(holding.quantityUnits, price.priceCents);
    const amount = applyRatio(value, distribution.yieldBps, 10_000 * periodsPerYear(distribution));
    if (amount > 0) due.push({ instrumentId: holding.instrumentId, quantityUnits: holding.quantityUnits, priceCents: price.priceCents, amount, date: today });
  }
  return due;
}
