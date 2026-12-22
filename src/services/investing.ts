/**
 * State transitions for the brokerage: opening the account, placing and
 * cancelling orders, filling open orders as the clock moves, and the
 * watchlist. Pure functions over AppState, like ./operations.
 */
import type { SimDate } from '@/domain/core/dates';
import { fail, ok, type Result } from '@/domain/core/result';
import { classForKind } from '@/domain/ledger/accounts';
import { openAccount } from '@/domain/ledger/ledger';
import { processCommand, type FinancialCommand } from '@/domain/ledger/processor';
import type { LedgerState, LedgerTransaction } from '@/domain/ledger/types';
import { computePositions, formatShares } from '@/domain/holdings/positions';
import { duePayouts } from '@/domain/markets/distributions';
import { formatMoney } from '@/domain/core/money';
import { findInstrument, type PriceObservation } from '@/domain/scenarios/marketData';
import { isTradingDay } from '@/domain/scenarios/marketData';
import { checkTarget, planRebalance } from '@/domain/markets/rebalance';
import {
  accountOf,
  BROKERAGE_ACCOUNTS,
  checkOrder,
  INVEST_ACCOUNTS,
  type InvestAccount,
  type TargetLine,
  decideFill,
  describeOrder,
  hasAccount,
  hasBrokerage,
  newOrder,
  type InvestingState,
  type Order,
  type OrderRequest,
} from '@/domain/markets/orders';
import type { AppState } from './appState';

export const BROKERAGE_INSTITUTION = 'Sandbox Brokerage';

/** Opens the learner's brokerage cash account and its holdings sub-account. Opening again is a no-op. */
export function openBrokerage(state: AppState): Result<{ state: AppState; opened: boolean }> {
  if (hasBrokerage(state.ledger)) return ok({ state, opened: false });
  const openedOn = state.clock.today;
  const cash = openAccount(state.ledger, {
    id: BROKERAGE_ACCOUNTS.cash, name: 'Sandbox Brokerage Account', class: classForKind('brokerage_cash'), kind: 'brokerage_cash',
    scope: 'profile', status: 'open', currency: 'USD', openedOn, institution: BROKERAGE_INSTITUTION, mask: '7720',
  });
  if (!cash.ok) return cash;
  const holdings = openAccount(cash.value, {
    id: BROKERAGE_ACCOUNTS.holdings, name: 'Sandbox Brokerage Account — holdings', class: classForKind('securities'), kind: 'securities',
    scope: 'profile', status: 'open', currency: 'USD', openedOn, institution: BROKERAGE_INSTITUTION, parentAccountId: BROKERAGE_ACCOUNTS.cash,
  });
  if (!holdings.ok) return holdings;
  return ok({ state: { ...state, ledger: holdings.value }, opened: true });
}

function fillCommand(order: Order, price: PriceObservation): FinancialCommand {
  const symbol = findInstrument(order.instrumentId)?.symbol ?? order.instrumentId;
  const ids = INVEST_ACCOUNTS[accountOf(order)];
  const base = {
    cashAccountId: ids.cash,
    securitiesAccountId: ids.holdings,
    instrumentId: order.instrumentId,
    quantityUnits: order.quantityUnits,
    priceCents: price.priceCents,
    fee: 0,
    date: price.asOf > order.placedOn ? price.asOf : order.placedOn,
    idempotencyKey: `order:${order.id}:fill`,
    source: { context: 'brokerage' as const },
    description: `${order.account === 'retirement' ? 'Retirement plan: ' : ''}${order.side === 'buy' ? 'Buy' : 'Sell'} ${formatShares(order.quantityUnits)} ${symbol} at ${formatMoney(price.priceCents)} (${order.type} order ${order.id})`,
  };
  return order.side === 'buy' ? { kind: 'investment_buy', ...base } : { kind: 'investment_sell', ...base };
}

export interface OrderEvent {
  order: Order;
  transaction?: LedgerTransaction;
}

/**
 * Applies a fill decision to one order. A fill that the ledger refuses (the
 * cash or shares are gone) rejects the order with the ledger's reason.
 */
function settleOrder(ledger: LedgerState, order: Order, today: SimDate, placing: boolean, now: string): { ledger: LedgerState; order: Order; transaction?: LedgerTransaction } {
  const decision = decideFill(order, today, placing);
  if (decision.kind === 'wait') return { ledger, order };
  if (decision.kind === 'expire') return { ledger, order: { ...order, status: 'expired', closedOn: today } };
  const posted = processCommand(ledger, fillCommand(order, decision.price), { recordedAt: now, today });
  if (!posted.ok) return { ledger, order: { ...order, status: 'rejected', closedOn: today, reason: posted.error.message } };
  return {
    ledger: posted.value.ledger,
    order: { ...order, status: 'filled', closedOn: today, fillPriceCents: decision.price.priceCents, transactionId: posted.value.transaction.id },
    transaction: posted.value.transaction,
  };
}

/** Places an order and fills it at once when the market allows. A retry with the same key returns the first order unchanged. */
export function placeOrder(state: AppState, request: OrderRequest, requestKey: string, now: string): Result<{ state: AppState; order: Order; duplicate: boolean }> {
  const existing = state.investing.orders.find((o) => o.requestKey === requestKey);
  if (existing) return ok({ state, order: existing, duplicate: true });
  const today = state.clock.today;
  const checked = checkOrder(state.ledger, state.investing.orders, request, today);
  if (!checked.ok) return checked;
  const order = newOrder(`ord-${state.investing.orders.length + 1}`, requestKey, request, today);
  const settled = settleOrder(state.ledger, order, today, true, now);
  const investing: InvestingState = { ...state.investing, orders: [...state.investing.orders, settled.order] };
  return ok({ state: { ...state, ledger: settled.ledger, investing }, order: settled.order, duplicate: false });
}

export function cancelOrder(state: AppState, orderId: string): Result<{ state: AppState; order: Order }> {
  const order = state.investing.orders.find((o) => o.id === orderId);
  if (!order) return fail('NOT_FOUND', 'Order not found');
  if (order.status !== 'open') return fail('INVALID_STATE', `This order is already ${order.status}`);
  const cancelled: Order = { ...order, status: 'cancelled', closedOn: state.clock.today };
  const orders = state.investing.orders.map((o) => (o.id === orderId ? cancelled : o));
  return ok({ state: { ...state, investing: { ...state.investing, orders } }, order: cancelled });
}

export interface PayoutEvent {
  account: InvestAccount;
  instrumentId: string;
  amount: number;
  transaction: LedgerTransaction;
}

/**
 * Pays the dividends and money market interest due today into the cash of
 * each investment account (the brokerage and the retirement plan), on the
 * shares held as the day starts. Used by the clock before orders fill.
 */
export function payDistributions(ledger: LedgerState, today: SimDate, now: string): { ledger: LedgerState; events: PayoutEvent[] } {
  let next = ledger;
  const events: PayoutEvent[] = [];
  for (const account of ['brokerage', 'retirement'] as const) {
    if (!hasAccount(next, account)) continue;
    const ids = INVEST_ACCOUNTS[account];
    const holdings = computePositions(next).filter((p) => p.securitiesAccountId === ids.holdings);
    for (const payout of duePayouts(holdings, today)) {
      const instrument = findInstrument(payout.instrumentId);
      const symbol = instrument?.symbol ?? payout.instrumentId;
      const what = instrument?.assetClass === 'cash_equivalent' ? 'interest dividend' : 'dividend';
      const posted = processCommand(next, {
        kind: 'dividend',
        cashAccountId: ids.cash,
        instrumentId: payout.instrumentId,
        amount: payout.amount,
        date: today,
        idempotencyKey: account === 'brokerage' ? `payout:${payout.instrumentId}:${today}` : `payout:${account}:${payout.instrumentId}:${today}`,
        source: { context: 'brokerage' },
        description: `${account === 'retirement' ? 'Retirement plan: ' : ''}${symbol} ${what} on ${formatShares(payout.quantityUnits)} shares`,
      }, { recordedAt: now, today });
      if (!posted.ok || posted.value.duplicate) continue;
      next = posted.value.ledger;
      events.push({ account, instrumentId: payout.instrumentId, amount: payout.amount, transaction: posted.value.transaction });
    }
  }
  return { ledger: next, events };
}

/** Fills or expires open orders on one simulated day, oldest order first. Used by the clock. */
export function processOpenOrders(ledger: LedgerState, investing: InvestingState, today: SimDate, now: string): { ledger: LedgerState; investing: InvestingState; events: OrderEvent[] } {
  if (!investing.orders.some((o) => o.status === 'open')) return { ledger, investing, events: [] };
  let next = ledger;
  const events: OrderEvent[] = [];
  const orders = investing.orders.map((order) => {
    if (order.status !== 'open') return order;
    const settled = settleOrder(next, order, today, false, now);
    next = settled.ledger;
    if (settled.order !== order) events.push(settled.transaction ? { order: settled.order, transaction: settled.transaction } : { order: settled.order });
    return settled.order;
  });
  return { ledger: next, investing: { ...investing, orders }, events };
}

export function setWatching(state: AppState, instrumentId: string, watching: boolean): Result<AppState> {
  if (!findInstrument(instrumentId)) return fail('NOT_FOUND', 'Choose an investment from the list', 'instrumentId');
  const has = state.investing.watchlist.includes(instrumentId);
  if (has === watching) return ok(state);
  const watchlist = watching ? [...state.investing.watchlist, instrumentId] : state.investing.watchlist.filter((id) => id !== instrumentId);
  return ok({ ...state, investing: { ...state.investing, watchlist } });
}

/** Saves the target mix for an account. An empty list clears it. */
export function setTargets(state: AppState, account: InvestAccount, lines: readonly TargetLine[]): Result<AppState> {
  if (account !== 'brokerage' && account !== 'retirement') return fail('VALIDATION', 'Choose an account', 'account');
  if (!hasAccount(state.ledger, account)) return fail('NOT_FOUND', account === 'brokerage' ? 'Open a brokerage account first' : 'This profile has no retirement plan');
  const checked = checkTarget(account, lines);
  if (!checked.ok) return checked;
  const targets = { ...state.investing.targets };
  if (checked.value.length) targets[account] = checked.value;
  else delete targets[account];
  return ok({ ...state, investing: { ...state.investing, targets } });
}

/**
 * Places the market orders that bring an account back to its target, sells
 * first, in one change: either every order is placed or none is. Only on a
 * weekday, so the sells fill (and free their cash) before the buys are
 * checked. Each order's key is the request key and its position, so a retry
 * returns the first orders and places nothing.
 */
export function rebalance(state: AppState, account: InvestAccount, requestKey: string, now: string): Result<{ state: AppState; orders: Order[]; duplicate: boolean }> {
  const previous = state.investing.orders.filter((o) => o.requestKey.startsWith(`${requestKey}:`));
  if (previous.length) return ok({ state, orders: previous, duplicate: true });
  const target = state.investing.targets?.[account];
  if (!target?.length) return fail('INVALID_STATE', 'Set a target mix first');
  if (!isTradingDay(state.clock.today)) return fail('INVALID_STATE', 'Markets are closed today. Rebalance on a weekday, when orders fill at that day’s close.');
  const plan = planRebalance(state.ledger, state.investing.orders, account, target, state.clock.today);
  if (!plan.orders.length) return fail('INVALID_STATE', 'The account is already on target');
  let next = state;
  const placed: Order[] = [];
  for (const [i, request] of plan.orders.entries()) {
    const result = placeOrder(next, request, `${requestKey}:${i}`, now);
    if (!result.ok) return result;
    if (result.value.order.status !== 'filled') return fail('INVALID_STATE', `${describeOrder(result.value.order)} could not fill, so nothing was traded. ${result.value.order.reason ?? ''}`.trim());
    next = result.value.state;
    placed.push(result.value.order);
  }
  return ok({ state: next, orders: placed, duplicate: false });
}

/** One line for the audit log. */
export function summarizeOrder(order: Order): string {
  const what = describeOrder(order);
  switch (order.status) {
    case 'open': return `${order.id} placed: ${what}`;
    case 'filled': return `${order.id} filled: ${what} at ${formatMoney(order.fillPriceCents ?? 0)}`;
    case 'cancelled': return `${order.id} cancelled: ${what}`;
    case 'expired': return `${order.id} expired unfilled: ${what}`;
    case 'rejected': return `${order.id} rejected: ${what}. ${order.reason ?? ''}`.trim();
  }
}
