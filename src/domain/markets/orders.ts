/**
 * Simulated brokerage orders (docs/technical/INVESTING.md §3).
 *
 * The simulation is end-of-day: each trading day has one closing price per
 * instrument. A market order placed on a trading day fills at once at the
 * latest close; one placed on a weekend waits for the next trading day's
 * close. A limit order fills at the first close at or better than its limit
 * (at or below for a buy, at or above for a sell), and expires after
 * LIMIT_ORDER_DAYS calendar days. Fills always happen at the close, never at
 * the limit, so a learner is never given a better price than the market's.
 *
 * Open buy orders hold back the cash they need, and open sell orders the
 * shares, so two orders cannot spend the same money or sell the same share.
 */
import { addDays, compareDates, type SimDate } from '../core/dates';
import { formatMoney, type Cents } from '../core/money';
import { fail, ok, type Result } from '../core/result';
import { computeBalances } from '../ledger/ledger';
import type { LedgerState } from '../ledger/types';
import { computePositions, extendedValue, formatShares, SHARE_SCALE } from '../holdings/positions';
import { closeOn, findInstrument, isTradingDay, latestPrice, type Instrument, type PriceObservation } from '../scenarios/marketData';

export const BROKERAGE_ACCOUNTS = {
  cash: 'pf:brokerage',
  holdings: 'pf:brokerage:holdings',
} as const;

/**
 * The two accounts a learner can trade in: their own brokerage account, and
 * the workplace retirement plan that every profile starts with. An order or
 * target with no `account` is for the brokerage (orders saved before the plan
 * could be traded have none).
 */
export type InvestAccount = 'brokerage' | 'retirement';

export const INVEST_ACCOUNTS: Record<InvestAccount, { cash: string; holdings: string }> = {
  brokerage: BROKERAGE_ACCOUNTS,
  retirement: { cash: 'pf:retirement', holdings: 'pf:retirement:holdings' },
};

export const accountOf = (o: { account?: InvestAccount }): InvestAccount => o.account ?? 'brokerage';

/** Whether an investment can be held in the account. The retirement plan offers funds only, as most workplace plans do. */
export const offeredIn = (account: InvestAccount, instrument: Instrument): boolean => account === 'brokerage' || instrument.type !== 'stock';

/** Calendar days a limit order stays open before it expires. */
export const LIMIT_ORDER_DAYS = 60;
/** Largest order: one million shares. */
export const MAX_ORDER_UNITS = 1_000_000 * SHARE_SCALE;
/** Highest limit price accepted: $1,000,000 a share. */
export const MAX_LIMIT_PRICE: Cents = 100_000_000;

export type OrderSide = 'buy' | 'sell';
export type OrderType = 'market' | 'limit';
export type OrderStatus = 'open' | 'filled' | 'cancelled' | 'expired' | 'rejected';

export interface Order {
  /** "ord-1", "ord-2", … in the order they were placed. */
  id: string;
  /** Absent for the brokerage account. */
  account?: InvestAccount;
  /** The request that placed it; a retry with the same key returns this order. */
  requestKey: string;
  instrumentId: string;
  side: OrderSide;
  type: OrderType;
  quantityUnits: number;
  limitPriceCents?: Cents;
  placedOn: SimDate;
  /** Last day a limit order can fill. */
  expiresOn?: SimDate;
  status: OrderStatus;
  /** Day the order filled, was cancelled, expired or was rejected. */
  closedOn?: SimDate;
  fillPriceCents?: Cents;
  /** The ledger transaction that recorded the fill. */
  transactionId?: string;
  /** Why an order was rejected (plain language). */
  reason?: string;
}

/** One line of a target allocation: an investment and its share of the account. */
export interface TargetLine {
  instrumentId: string;
  weightBps: number;
}

export interface InvestingState {
  orders: Order[];
  /** Instrument ids the learner follows, in the order they were added. */
  watchlist: string[];
  /** The learner's target mix for each account, adding up to 100%. Absent until one is set. */
  targets?: Partial<Record<InvestAccount, TargetLine[]>>;
}

export const DEFAULT_WATCHLIST: readonly string[] = ['SBXT', 'SBXB'];

export function emptyInvestingState(): InvestingState {
  return { orders: [], watchlist: [...DEFAULT_WATCHLIST] };
}

export interface OrderRequest {
  account?: InvestAccount;
  instrumentId: string;
  side: OrderSide;
  type: OrderType;
  quantityUnits: number;
  limitPriceCents?: Cents;
}

export function hasAccount(ledger: LedgerState, account: InvestAccount): boolean {
  const ids = INVEST_ACCOUNTS[account];
  return ledger.accounts[ids.cash]?.status === 'open' && ledger.accounts[ids.holdings]?.status === 'open';
}

export const hasBrokerage = (ledger: LedgerState): boolean => hasAccount(ledger, 'brokerage');

/** Cash an open buy order holds back: its quantity at the limit, or at the latest close for a market order. */
export function reservedCash(order: Order, today: SimDate): Cents {
  if (order.status !== 'open' || order.side !== 'buy') return 0;
  const price = order.type === 'limit' ? order.limitPriceCents : latestPrice(order.instrumentId, today)?.priceCents;
  return price ? extendedValue(order.quantityUnits, price) : 0;
}

export interface BuyingPower {
  /** Posted cash in the brokerage account, less pending outflows. */
  cash: Cents;
  /** Held back for open buy orders. */
  reserved: Cents;
  /** What a new buy order can use. */
  available: Cents;
}

export function buyingPower(ledger: LedgerState, orders: readonly Order[], today: SimDate, account: InvestAccount = 'brokerage'): BuyingPower {
  const cash = computeBalances(ledger)[INVEST_ACCOUNTS[account].cash]?.available ?? 0;
  const reserved = orders.reduce((total, order) => total + (accountOf(order) === account ? reservedCash(order, today) : 0), 0);
  return { cash, reserved, available: Math.max(0, cash - reserved) };
}

export interface SharesAvailable {
  held: number;
  /** Held back for open sell orders. */
  reserved: number;
  available: number;
}

export function sharesAvailable(ledger: LedgerState, orders: readonly Order[], instrumentId: string, account: InvestAccount = 'brokerage'): SharesAvailable {
  const held = computePositions(ledger).find((p) => p.securitiesAccountId === INVEST_ACCOUNTS[account].holdings && p.instrumentId === instrumentId)?.quantityUnits ?? 0;
  const reserved = orders.filter((o) => o.status === 'open' && o.side === 'sell' && o.instrumentId === instrumentId && accountOf(o) === account).reduce((t, o) => t + o.quantityUnits, 0);
  return { held, reserved, available: Math.max(0, held - reserved) };
}

/** Checks an order before it is placed. Returns the price the checks used. */
export function checkOrder(ledger: LedgerState, orders: readonly Order[], request: OrderRequest, today: SimDate): Result<{ quote: PriceObservation }> {
  const account = accountOf(request);
  if (account !== 'brokerage' && account !== 'retirement') return fail('VALIDATION', 'Choose an account', 'account');
  if (!hasAccount(ledger, account)) return fail('NOT_FOUND', account === 'brokerage' ? 'Open a brokerage account first' : 'This profile has no retirement plan');
  const instrument = findInstrument(request.instrumentId);
  if (!instrument) return fail('NOT_FOUND', 'Choose an investment from the list', 'instrumentId');
  if (request.side === 'buy' && !offeredIn(account, instrument)) return fail('VALIDATION', `The retirement plan offers funds only, so ${instrument.symbol} can be bought in the brokerage account`, 'instrumentId');
  if (request.side !== 'buy' && request.side !== 'sell') return fail('VALIDATION', 'Choose buy or sell', 'side');
  if (request.type !== 'market' && request.type !== 'limit') return fail('VALIDATION', 'Choose a market or limit order', 'type');
  if (!Number.isSafeInteger(request.quantityUnits) || request.quantityUnits <= 0) return fail('VALIDATION', 'Enter a number of shares greater than zero', 'quantity');
  if (request.quantityUnits > MAX_ORDER_UNITS) return fail('VALIDATION', 'Enter at most 1,000,000 shares', 'quantity');
  if (request.type === 'limit') {
    const limit = request.limitPriceCents;
    if (limit === undefined || !Number.isSafeInteger(limit) || limit <= 0) return fail('INVALID_AMOUNT', 'Enter a limit price greater than $0', 'limitPrice');
    if (limit > MAX_LIMIT_PRICE) return fail('INVALID_AMOUNT', 'Enter a limit price of at most $1,000,000', 'limitPrice');
  } else if (request.limitPriceCents !== undefined) {
    return fail('VALIDATION', 'Only limit orders take a limit price', 'limitPrice');
  }
  const quote = latestPrice(instrument.id, today);
  if (!quote) return fail('NOT_FOUND', `${instrument.symbol} has no price yet`, 'instrumentId');

  if (request.side === 'buy') {
    const price = request.type === 'limit' ? request.limitPriceCents! : quote.priceCents;
    const cost = extendedValue(request.quantityUnits, price);
    if (cost <= 0) return fail('INVALID_AMOUNT', 'The order must be worth at least $0.01', 'quantity');
    const power = buyingPower(ledger, orders, today, account);
    if (cost > power.available) {
      return fail('INSUFFICIENT_FUNDS', `This order needs about ${formatMoney(cost)}, and ${formatMoney(power.available)} is available to invest${power.reserved > 0 ? ' after your open orders' : ''}`, 'quantity');
    }
  } else {
    const shares = sharesAvailable(ledger, orders, instrument.id, account);
    if (request.quantityUnits > shares.available) {
      return fail('INSUFFICIENT_HOLDINGS', shares.held === 0
        ? `You do not own any ${instrument.symbol}`
        : `You can sell up to ${formatShares(shares.available)} shares of ${instrument.symbol}${shares.reserved > 0 ? ' after your open orders' : ''}`, 'quantity');
    }
    if (extendedValue(request.quantityUnits, request.type === 'limit' ? request.limitPriceCents! : quote.priceCents) <= 0) {
      return fail('INVALID_AMOUNT', 'The order must be worth at least $0.01', 'quantity');
    }
  }
  return ok({ quote });
}

export type FillDecision =
  | { kind: 'fill'; price: PriceObservation }
  | { kind: 'expire' }
  | { kind: 'wait' };

/**
 * What happens to an open order on `today`. `placing` is true for the check
 * made when the order is placed, which may use the latest close; on later days
 * only that day's own close counts.
 */
export function decideFill(order: Order, today: SimDate, placing: boolean): FillDecision {
  if (order.status !== 'open') return { kind: 'wait' };
  if (order.expiresOn && compareDates(today, order.expiresOn) > 0) return { kind: 'expire' };
  if (!isTradingDay(today)) return { kind: 'wait' };
  const price = placing ? latestPrice(order.instrumentId, today) : closeOn(order.instrumentId, today);
  if (!price) return { kind: 'wait' };
  if (order.type === 'market') return { kind: 'fill', price };
  const limit = order.limitPriceCents!;
  const crosses = order.side === 'buy' ? price.priceCents <= limit : price.priceCents >= limit;
  return crosses ? { kind: 'fill', price } : { kind: 'wait' };
}

export function newOrder(id: string, requestKey: string, request: OrderRequest, today: SimDate): Order {
  return {
    id,
    ...(request.account === 'retirement' ? { account: 'retirement' as const } : {}),
    requestKey,
    instrumentId: request.instrumentId,
    side: request.side,
    type: request.type,
    quantityUnits: request.quantityUnits,
    ...(request.type === 'limit' ? { limitPriceCents: request.limitPriceCents!, expiresOn: addDays(today, LIMIT_ORDER_DAYS) } : {}),
    placedOn: today,
    status: 'open',
  };
}

export function describeOrder(order: Pick<Order, 'side' | 'type' | 'quantityUnits' | 'instrumentId' | 'limitPriceCents' | 'account'>): string {
  const symbol = findInstrument(order.instrumentId)?.symbol ?? order.instrumentId;
  const verb = order.side === 'buy' ? 'Buy' : 'Sell';
  const kind = order.type === 'limit' ? `limit ${formatMoney(order.limitPriceCents ?? 0)}` : 'market';
  return `${verb} ${formatShares(order.quantityUnits)} ${symbol} (${kind}${order.account === 'retirement' ? ', retirement plan' : ''})`;
}

