/**
 * Target allocations and rebalancing (docs/technical/INVESTING.md §8).
 *
 * A target is a list of investments and the share of the account each should
 * hold, adding up to exactly 100%. Rebalancing works out the market orders
 * that bring the account back to its target at the latest close: it sells
 * what is above target (and anything not in the target) first, then buys
 * what is below target with the proceeds and the account's available cash.
 * Buys are scaled down, if needed, so they never need more cash than the
 * sells free up plus what is already available.
 */
import { applyRatio, ratioBps, type Cents } from '../core/money';
import { fail, ok, type Result } from '../core/result';
import type { SimDate } from '../core/dates';
import { computePositions, extendedValue, SHARE_SCALE } from '../holdings/positions';
import type { LedgerState } from '../ledger/types';
import { findInstrument, latestPrice } from '../scenarios/marketData';
import { buyingPower, INVEST_ACCOUNTS, offeredIn, type InvestAccount, type Order, type OrderRequest, type TargetLine } from './orders';

export const FULL_WEIGHT = 10_000;
/** Most lines a target can have (there are only seven investments). */
export const MAX_TARGET_LINES = 10;
/** Trades smaller than this are skipped: they would change the mix by a rounding error. */
export const MIN_TRADE: Cents = 100;

/** Checks a target before it is saved. An empty list clears the target. */
export function checkTarget(account: InvestAccount, lines: readonly TargetLine[]): Result<TargetLine[]> {
  if (!Array.isArray(lines) || lines.length > MAX_TARGET_LINES) return fail('VALIDATION', 'A target can list up to 10 investments', 'targets');
  const seen = new Set<string>();
  const kept: TargetLine[] = [];
  for (const line of lines) {
    const instrument = findInstrument(line.instrumentId);
    if (!instrument) return fail('NOT_FOUND', 'Choose investments from the list', 'targets');
    if (!offeredIn(account, instrument)) return fail('VALIDATION', `The retirement plan offers funds only, so ${instrument.symbol} cannot be part of its target`, 'targets');
    if (seen.has(instrument.id)) return fail('VALIDATION', `${instrument.symbol} is listed twice`, 'targets');
    if (!Number.isSafeInteger(line.weightBps) || line.weightBps < 0 || line.weightBps > FULL_WEIGHT) return fail('VALIDATION', 'Each share must be between 0% and 100%', 'targets');
    seen.add(instrument.id);
    if (line.weightBps > 0) kept.push({ instrumentId: instrument.id, weightBps: line.weightBps });
  }
  const total = kept.reduce((t, l) => t + l.weightBps, 0);
  if (kept.length > 0 && total !== FULL_WEIGHT) return fail('VALIDATION', `The shares add up to ${(total / 100).toFixed(2).replace(/\.?0+$/, '')}%; make them add up to 100%`, 'targets');
  return ok(kept);
}

export interface DriftLine {
  instrumentId: string;
  /** Value now, at the latest close. */
  value: Cents;
  currentBps: number;
  targetBps: number;
  /** Target value less current value: positive means buy. */
  gap: Cents;
}

export interface RebalancePlan {
  /** Holdings plus available cash: what the target is applied to. */
  total: Cents;
  lines: DriftLine[];
  /** The largest gap between a current and a target share, in basis points. */
  maxDriftBps: number;
  /** Sells first, then buys. Market orders, in whole units of 1/10,000 share. */
  orders: OrderRequest[];
}

/**
 * Compares an account with its target and works out the orders that would
 * rebalance it at the latest close. Cash held back for open orders is left
 * alone, and so are shares held back for open sells.
 */
export function planRebalance(ledger: LedgerState, orders: readonly Order[], account: InvestAccount, target: readonly TargetLine[], today: SimDate): RebalancePlan {
  const ids = INVEST_ACCOUNTS[account];
  const reservedShares = new Map<string, number>();
  for (const o of orders) {
    if (o.status === 'open' && o.side === 'sell' && (o.account ?? 'brokerage') === account) reservedShares.set(o.instrumentId, (reservedShares.get(o.instrumentId) ?? 0) + o.quantityUnits);
  }
  const held = new Map<string, number>();
  for (const p of computePositions(ledger)) {
    if (p.securitiesAccountId !== ids.holdings) continue;
    const free = p.quantityUnits - (reservedShares.get(p.instrumentId) ?? 0);
    if (free > 0) held.set(p.instrumentId, free);
  }
  const cash = buyingPower(ledger, orders, today, account).available;
  const priceOf = (id: string) => latestPrice(id, today)?.priceCents ?? 0;
  const valueOf = (id: string, units: number) => extendedValue(units, priceOf(id));

  const instrumentIds = [...new Set([...held.keys(), ...target.map((l) => l.instrumentId)])].filter((id) => priceOf(id) > 0);
  const holdingsValue = instrumentIds.reduce((t, id) => t + valueOf(id, held.get(id) ?? 0), 0);
  const total = holdingsValue + cash;
  const lines: DriftLine[] = instrumentIds.map((instrumentId) => {
    const value = valueOf(instrumentId, held.get(instrumentId) ?? 0);
    const targetBps = target.find((l) => l.instrumentId === instrumentId)?.weightBps ?? 0;
    return { instrumentId, value, currentBps: ratioBps(value, total), targetBps, gap: applyRatio(total, targetBps, FULL_WEIGHT) - value };
  }).sort((a, b) => b.targetBps - a.targetBps || b.value - a.value);
  const maxDriftBps = lines.reduce((m, l) => Math.max(m, Math.abs(l.currentBps - l.targetBps)), 0);

  const sells: OrderRequest[] = [];
  let proceeds = 0;
  for (const line of lines) {
    if (line.gap > -MIN_TRADE) continue;
    const units = held.get(line.instrumentId) ?? 0;
    const sellAll = line.targetBps === 0;
    const quantityUnits = sellAll ? units : Math.min(units, Math.floor((-line.gap * SHARE_SCALE) / priceOf(line.instrumentId)));
    if (quantityUnits <= 0) continue;
    proceeds += valueOf(line.instrumentId, quantityUnits);
    sells.push(order(account, line.instrumentId, 'sell', quantityUnits));
  }

  const wanted = lines.filter((l) => l.gap >= MIN_TRADE);
  const wantedTotal = wanted.reduce((t, l) => t + l.gap, 0);
  const spendable = cash + proceeds;
  const buys: OrderRequest[] = [];
  let spent = 0;
  for (const line of wanted) {
    const amount = wantedTotal > spendable ? Math.floor((line.gap * spendable) / wantedTotal) : line.gap;
    const price = priceOf(line.instrumentId);
    // Round down to a whole unit, and never let rounding up the cost overshoot what is left.
    let quantityUnits = Math.floor((Math.min(amount, spendable - spent) * SHARE_SCALE) / price);
    while (quantityUnits > 0 && spent + Math.ceil((quantityUnits * price) / SHARE_SCALE) > spendable) quantityUnits -= 1;
    if (quantityUnits <= 0 || valueOf(line.instrumentId, quantityUnits) < MIN_TRADE) continue;
    spent += Math.ceil((quantityUnits * price) / SHARE_SCALE);
    buys.push(order(account, line.instrumentId, 'buy', quantityUnits));
  }
  return { total, lines, maxDriftBps, orders: [...sells, ...buys] };
}

function order(account: InvestAccount, instrumentId: string, side: 'buy' | 'sell', quantityUnits: number): OrderRequest {
  return { ...(account === 'retirement' ? { account } : {}), instrumentId, side, type: 'market', quantityUnits };
}
