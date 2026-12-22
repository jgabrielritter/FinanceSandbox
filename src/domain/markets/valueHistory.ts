/**
 * An investment account's value over time: cash plus holdings at each
 * trading day's close, replayed from the ledger, next to the money the
 * learner has put in (deposits less withdrawals). The gap between the two is
 * what the market, and the account's dividends, have done.
 *
 * Each point also carries the time-weighted return since the account opened:
 * the growth of each stretch between closes, with that stretch's deposits and
 * withdrawals taken out, chained together. Unlike value against money added,
 * it does not depend on when or how much money was moved in, so it measures
 * the investments rather than the timing of deposits.
 */
import { addDays, compareDates, type SimDate } from '../core/dates';
import type { Cents } from '../core/money';
import { extendedValue } from '../holdings/positions';
import type { LedgerState, LedgerTransaction } from '../ledger/types';
import { isTradingDay, latestPrice } from '../scenarios/marketData';
import { INVEST_ACCOUNTS, type InvestAccount } from './orders';

export interface ValuePoint {
  date: SimDate;
  /** Cash plus holdings at that day's close. */
  value: Cents;
  /** Deposits less withdrawals so far. */
  contributed: Cents;
  /** Time-weighted return since opening, in basis points (rounded for display; not money). */
  returnBps: number;
}

/** Most points returned; longer histories are sampled evenly, always keeping the last day. */
export const MAX_VALUE_POINTS = 260;

const TRADE_TYPES = new Set(['investment_buy', 'investment_sell', 'dividend']);
const dateOf = (t: LedgerTransaction) => t.postedOn ?? t.effectiveDate;

export function accountValueHistory(ledger: LedgerState, today: SimDate, which: InvestAccount = 'brokerage'): ValuePoint[] {
  const ids = INVEST_ACCOUNTS[which];
  const account = ledger.accounts[ids.cash];
  if (!account) return [];
  const relevant = ledger.transactions
    .filter((t) => t.status === 'posted' && t.entries.some((e) => e.accountId === ids.cash || e.accountId === ids.holdings))
    .sort((a, b) => compareDates(dateOf(a), dateOf(b)) || a.sequence - b.sequence);

  let cash = 0;
  let contributed = 0;
  const shares = new Map<string, number>();
  const points: ValuePoint[] = [];
  let next = 0;
  // Chained growth factor, and the value and money added at the previous point.
  let growth = 1;
  let lastValue = 0;
  let lastContributed = 0;
  // Start when money first arrived, if that was after opening (the profile's plan was opened before its first posting).
  const firstPosted = relevant[0] ? dateOf(relevant[0]) : undefined;
  const start = firstPosted && compareDates(firstPosted, account.openedOn) > 0 && compareDates(firstPosted, today) <= 0 ? firstPosted : account.openedOn;
  for (let date = start; compareDates(date, today) <= 0; date = addDays(date, 1)) {
    while (next < relevant.length && compareDates(dateOf(relevant[next]!), date) <= 0) {
      const t = relevant[next]!;
      next += 1;
      const cashChange = t.entries.filter((e) => e.accountId === ids.cash).reduce((sum, e) => sum + (e.direction === 'debit' ? e.amount : -e.amount), 0);
      cash += cashChange;
      if (!TRADE_TYPES.has(t.type)) contributed += cashChange;
      const units = t.details?.quantityUnits;
      const instrumentId = t.details?.instrumentId;
      if (instrumentId && units !== undefined && (t.type === 'investment_buy' || t.type === 'investment_sell')) {
        shares.set(instrumentId, (shares.get(instrumentId) ?? 0) + (t.type === 'investment_buy' ? units : -units));
      }
    }
    if (!isTradingDay(date) && date !== today && date !== start) continue;
    let value = cash;
    for (const [instrumentId, units] of shares) {
      if (units <= 0) continue;
      const price = latestPrice(instrumentId, date);
      if (price) value += extendedValue(units, price.priceCents);
    }
    // Money moved in during a stretch arrives after the earlier close, so it is taken out of the later value.
    // (Trades placed on a day fill at that day's close, after the day's deposits.)
    if (lastValue > 0) growth *= (value - (contributed - lastContributed)) / lastValue;
    lastValue = value;
    lastContributed = contributed;
    points.push({ date, value, contributed, returnBps: Math.round((growth - 1) * 10_000) });
  }
  if (points.length <= MAX_VALUE_POINTS) return points;
  const step = Math.ceil(points.length / MAX_VALUE_POINTS);
  return points.filter((_, i) => i % step === 0 || i === points.length - 1);
}
