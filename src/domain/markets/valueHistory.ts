/**
 * The brokerage account's value over time: cash plus holdings at each
 * trading day's close, replayed from the ledger, next to the money the
 * learner has put in (deposits less withdrawals). The gap between the two is
 * what the market, and the account's dividends, have done.
 */
import { addDays, compareDates, type SimDate } from '../core/dates';
import type { Cents } from '../core/money';
import { extendedValue } from '../holdings/positions';
import type { LedgerState, LedgerTransaction } from '../ledger/types';
import { isTradingDay, latestPrice } from '../scenarios/marketData';
import { BROKERAGE_ACCOUNTS } from './orders';

export interface ValuePoint {
  date: SimDate;
  /** Cash plus holdings at that day's close. */
  value: Cents;
  /** Deposits less withdrawals so far. */
  contributed: Cents;
}

/** Most points returned; longer histories are sampled evenly, always keeping the last day. */
export const MAX_VALUE_POINTS = 260;

const TRADE_TYPES = new Set(['investment_buy', 'investment_sell', 'dividend']);
const dateOf = (t: LedgerTransaction) => t.postedOn ?? t.effectiveDate;

export function accountValueHistory(ledger: LedgerState, today: SimDate): ValuePoint[] {
  const account = ledger.accounts[BROKERAGE_ACCOUNTS.cash];
  if (!account) return [];
  const relevant = ledger.transactions
    .filter((t) => t.status === 'posted' && t.entries.some((e) => e.accountId === BROKERAGE_ACCOUNTS.cash || e.accountId === BROKERAGE_ACCOUNTS.holdings))
    .sort((a, b) => compareDates(dateOf(a), dateOf(b)) || a.sequence - b.sequence);

  let cash = 0;
  let contributed = 0;
  const shares = new Map<string, number>();
  const points: ValuePoint[] = [];
  let next = 0;
  for (let date = account.openedOn; compareDates(date, today) <= 0; date = addDays(date, 1)) {
    while (next < relevant.length && compareDates(dateOf(relevant[next]!), date) <= 0) {
      const t = relevant[next]!;
      next += 1;
      const cashChange = t.entries.filter((e) => e.accountId === BROKERAGE_ACCOUNTS.cash).reduce((sum, e) => sum + (e.direction === 'debit' ? e.amount : -e.amount), 0);
      cash += cashChange;
      if (!TRADE_TYPES.has(t.type)) contributed += cashChange;
      const units = t.details?.quantityUnits;
      const instrumentId = t.details?.instrumentId;
      if (instrumentId && units !== undefined && (t.type === 'investment_buy' || t.type === 'investment_sell')) {
        shares.set(instrumentId, (shares.get(instrumentId) ?? 0) + (t.type === 'investment_buy' ? units : -units));
      }
    }
    if (!isTradingDay(date) && date !== today && date !== account.openedOn) continue;
    let value = cash;
    for (const [instrumentId, units] of shares) {
      if (units <= 0) continue;
      const price = latestPrice(instrumentId, date);
      if (price) value += extendedValue(units, price.priceCents);
    }
    points.push({ date, value, contributed });
  }
  if (points.length <= MAX_VALUE_POINTS) return points;
  const step = Math.ceil(points.length / MAX_VALUE_POINTS);
  return points.filter((_, i) => i % step === 0 || i === points.length - 1);
}
