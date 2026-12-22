import { describe, expect, it } from 'vitest';
import type { SimDate } from '@/domain/core/dates';
import { applyRatio, dollars } from '@/domain/core/money';
import { computeBalances, reconcile } from '@/domain/ledger/ledger';
import { computePositions, extendedValue, sharesToUnits } from '@/domain/holdings/positions';
import { BROKERAGE_ACCOUNTS as B, buyingPower, LIMIT_ORDER_DAYS, type Order } from '@/domain/markets/orders';
import { closeOn, latestPrice, priceHistory } from '@/domain/scenarios/marketData';
import { addDays } from '@/domain/core/dates';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { InMemoryRepository } from '@/data/repository';
import { SimulationApi } from './simulationApi';
import { selectSnapshot } from './selectors';
import { selectPortfolio } from './investingSelectors';

let tick = 0;
const now = () => `2026-12-14T12:00:${String(tick++ % 60).padStart(2, '0')}.000Z`;

async function funded(amount = dollars(1_000)) {
  const repository = new InMemoryRepository();
  const api = new SimulationApi({ repository, now });
  await api.ready;
  expect((await api.openBrokerageAccount()).ok).toBe(true);
  expect((await api.transfer({ fromAccountId: A.checking, toAccountId: B.cash, amount }, 'fund')).ok).toBe(true);
  return { api, repository };
}

const cash = (api: SimulationApi) => computeBalances(api.getState().ledger)[B.cash]!.posted;
const held = (api: SimulationApi, instrumentId: string) =>
  computePositions(api.getState().ledger).find((p) => p.securitiesAccountId === B.holdings && p.instrumentId === instrumentId)?.quantityUnits ?? 0;
const order = (api: SimulationApi, id: string): Order => api.getState().investing.orders.find((o) => o.id === id)!;

/** First trading-day close after `from` (exclusive) that satisfies `test`, within `days`. */
function firstClose(instrumentId: string, from: SimDate, days: number, test: (price: number) => boolean) {
  return priceHistory(instrumentId, addDays(from, 1), addDays(from, days)).find((p) => test(p.priceCents));
}

describe('brokerage account', () => {
  it('starts with no brokerage, an empty order list and a default watchlist', async () => {
    const api = new SimulationApi({ repository: new InMemoryRepository(), now });
    await api.ready;
    expect(api.getState().ledger.accounts[B.cash]).toBeUndefined();
    expect(api.getState().investing).toEqual({ orders: [], watchlist: ['SBXT', 'SBXB'] });
    const refused = await api.placeOrder({ instrumentId: 'SBXT', side: 'buy', type: 'market', quantityUnits: sharesToUnits(1) }, 'k');
    expect(refused).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('opens a cash account with a holdings sub-account, once, without moving money', async () => {
    const api = new SimulationApi({ repository: new InMemoryRepository(), now });
    await api.ready;
    const transactions = api.getState().ledger.transactions.length;
    await api.openBrokerageAccount();
    const state = api.getState();
    expect(state.ledger.accounts[B.cash]).toMatchObject({ kind: 'brokerage_cash', scope: 'profile', status: 'open' });
    expect(state.ledger.accounts[B.holdings]).toMatchObject({ kind: 'securities', parentAccountId: B.cash });
    expect(state.ledger.transactions).toHaveLength(transactions);
    expect(state.audit.at(-1)?.type).toBe('brokerage.opened');
    await api.openBrokerageAccount();
    expect(api.getState()).toBe(state);
  });
});

describe('orders', () => {
  it('fills a market buy at once at the latest close and records it in the ledger', async () => {
    const { api } = await funded();
    const quote = latestPrice('SBXT', '2026-12-01')!;
    const result = await api.placeOrder({ instrumentId: 'SBXT', side: 'buy', type: 'market', quantityUnits: sharesToUnits(5) }, 'buy-1');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({ id: 'ord-1', status: 'filled', fillPriceCents: quote.priceCents, closedOn: '2026-12-01' });
    const cost = extendedValue(sharesToUnits(5), quote.priceCents);
    expect(cash(api)).toBe(dollars(1_000) - cost);
    expect(held(api, 'SBXT')).toBe(sharesToUnits(5));
    const transaction = api.getState().ledger.transactions.find((t) => t.id === result.value.transactionId)!;
    expect(transaction).toMatchObject({ type: 'investment_buy', idempotencyKey: 'order:ord-1:fill', source: { context: 'brokerage' } });
    expect(api.getState().learning.milestones['first-investment-order']).toBeDefined();
    expect(reconcile(api.getState().ledger).ok).toBe(true);
  });

  it('returns the first order for a retried request instead of buying twice', async () => {
    const { api } = await funded();
    const request = { instrumentId: 'SBXB', side: 'buy' as const, type: 'market' as const, quantityUnits: sharesToUnits(2) };
    const first = await api.placeOrder(request, 'same');
    const again = await api.placeOrder(request, 'same');
    expect(again).toEqual(first);
    expect(api.getState().investing.orders).toHaveLength(1);
    expect(held(api, 'SBXB')).toBe(sharesToUnits(2));
  });

  it('refuses a buy larger than the cash available, counting what open orders hold back', async () => {
    const { api } = await funded(dollars(500));
    const tooBig = await api.placeOrder({ instrumentId: 'SBXL', side: 'buy', type: 'market', quantityUnits: sharesToUnits(3) }, 'big');
    expect(tooBig).toMatchObject({ ok: false, error: { code: 'INSUFFICIENT_FUNDS', field: 'quantity' } });

    // A limit buy far below the market stays open and holds back its cost.
    const open = await api.placeOrder({ instrumentId: 'SBXT', side: 'buy', type: 'limit', quantityUnits: sharesToUnits(4), limitPriceCents: dollars(50) }, 'low');
    expect(open).toMatchObject({ ok: true, value: { status: 'open', limitPriceCents: dollars(50), expiresOn: addDays('2026-12-01', LIMIT_ORDER_DAYS) } });
    const state = api.getState();
    expect(buyingPower(state.ledger, state.investing.orders, state.clock.today)).toEqual({ cash: dollars(500), reserved: dollars(200), available: dollars(300) });
    const blocked = await api.placeOrder({ instrumentId: 'SBXB', side: 'buy', type: 'market', quantityUnits: sharesToUnits(7) }, 'blocked');
    expect(blocked).toMatchObject({ ok: false, error: { code: 'INSUFFICIENT_FUNDS' } });
    expect(!blocked.ok && blocked.error.message).toContain('after your open orders');
  });

  it('checks the request: instrument, quantity and limit price', async () => {
    const { api } = await funded();
    const place = (request: object) => api.placeOrder({ instrumentId: 'SBXT', side: 'buy', type: 'market', quantityUnits: 10_000, ...request } as never, `k-${JSON.stringify(request)}`);
    expect(await place({ instrumentId: 'REAL' })).toMatchObject({ ok: false, error: { field: 'instrumentId' } });
    expect(await place({ quantityUnits: 0 })).toMatchObject({ ok: false, error: { field: 'quantity' } });
    expect(await place({ quantityUnits: 1.5 })).toMatchObject({ ok: false, error: { field: 'quantity' } });
    expect(await place({ type: 'limit' })).toMatchObject({ ok: false, error: { field: 'limitPrice' } });
    expect(await place({ type: 'limit', limitPriceCents: -5 })).toMatchObject({ ok: false, error: { field: 'limitPrice' } });
    expect(await place({ limitPriceCents: 100 })).toMatchObject({ ok: false, error: { field: 'limitPrice' } });
    expect(api.getState().investing.orders).toHaveLength(0);
  });

  it('sells at the latest close, removes average cost and records the gain or loss', async () => {
    const { api } = await funded();
    await api.placeOrder({ instrumentId: 'MDWB', side: 'buy', type: 'market', quantityUnits: sharesToUnits(4) }, 'b');
    await api.advanceClock('2027-01-15');
    const quote = latestPrice('MDWB', '2027-01-15')!;
    const tooMany = await api.placeOrder({ instrumentId: 'MDWB', side: 'sell', type: 'market', quantityUnits: sharesToUnits(5) }, 's0');
    expect(tooMany).toMatchObject({ ok: false, error: { code: 'INSUFFICIENT_HOLDINGS' } });
    const sold = await api.placeOrder({ instrumentId: 'MDWB', side: 'sell', type: 'market', quantityUnits: sharesToUnits(1) }, 's1');
    expect(sold).toMatchObject({ ok: true, value: { status: 'filled', fillPriceCents: quote.priceCents } });
    expect(held(api, 'MDWB')).toBe(sharesToUnits(3));
    const sale = api.getState().ledger.transactions.at(-1)!;
    const cost = extendedValue(sharesToUnits(1), latestPrice('MDWB', '2026-12-01')!.priceCents);
    expect(sale.details).toMatchObject({ costBasisRemoved: cost, realizedGain: quote.priceCents - cost });
    expect(reconcile(api.getState().ledger).ok).toBe(true);
  });

  it('holds back shares for an open sell order', async () => {
    const { api } = await funded();
    await api.placeOrder({ instrumentId: 'SBXB', side: 'buy', type: 'market', quantityUnits: sharesToUnits(3) }, 'b');
    const open = await api.placeOrder({ instrumentId: 'SBXB', side: 'sell', type: 'limit', quantityUnits: sharesToUnits(2), limitPriceCents: dollars(500) }, 's');
    expect(open).toMatchObject({ ok: true, value: { status: 'open' } });
    const second = await api.placeOrder({ instrumentId: 'SBXB', side: 'sell', type: 'market', quantityUnits: sharesToUnits(2) }, 's2');
    expect(second).toMatchObject({ ok: false, error: { code: 'INSUFFICIENT_HOLDINGS' } });
    expect(!second.ok && second.error.message).toContain('up to 1 shares');
  });

  it('fills a limit buy at the first close at or below the limit, at that close, as the clock moves', async () => {
    const { api } = await funded(dollars(1_500));
    const start = latestPrice('LRKS', '2026-12-01')!.priceCents;
    const limit = Math.round(start * 0.95);
    const expected = firstClose('LRKS', '2026-12-01', LIMIT_ORDER_DAYS, (p) => p <= limit);
    await api.placeOrder({ instrumentId: 'LRKS', side: 'buy', type: 'limit', quantityUnits: sharesToUnits(10), limitPriceCents: limit }, 'lim');
    expect(order(api, 'ord-1').status).toBe('open');
    const result = await api.advanceClock(addDays('2026-12-01', LIMIT_ORDER_DAYS + 2));
    expect(result).toMatchObject({ ok: true });
    // The synthetic series is fixed, so this order does reach its limit; the expiry path has its own test.
    if (!expected) throw new Error('expected LRKS to reach the limit within the order window');
    expect(order(api, 'ord-1')).toMatchObject({ status: 'filled', closedOn: expected.asOf, fillPriceCents: expected.priceCents });
    expect(expected.priceCents).toBeLessThanOrEqual(limit);
    expect(result.ok && result.value.orders.map((e) => e.order.status)).toEqual(['filled']);
    expect(held(api, 'LRKS')).toBe(sharesToUnits(10));
  });

  it('expires a limit order that never reaches its price, and the cash is free again', async () => {
    const { api } = await funded();
    await api.placeOrder({ instrumentId: 'SBXT', side: 'buy', type: 'limit', quantityUnits: sharesToUnits(1), limitPriceCents: dollars(1) }, 'never');
    await api.advanceClock(addDays('2026-12-01', LIMIT_ORDER_DAYS));
    expect(order(api, 'ord-1').status).toBe('open');
    await api.advanceClock(addDays('2026-12-01', LIMIT_ORDER_DAYS + 1));
    expect(order(api, 'ord-1')).toMatchObject({ status: 'expired', closedOn: addDays('2026-12-01', LIMIT_ORDER_DAYS + 1) });
    const state = api.getState();
    expect(buyingPower(state.ledger, state.investing.orders, state.clock.today).reserved).toBe(0);
  });

  it('queues a market order placed at the weekend and fills it at the next trading day’s close', async () => {
    const { api } = await funded();
    await api.advanceClock('2026-12-05'); // Saturday
    const placed = await api.placeOrder({ instrumentId: 'SBXI', side: 'buy', type: 'market', quantityUnits: sharesToUnits(2) }, 'wkd');
    expect(placed).toMatchObject({ ok: true, value: { status: 'open' } });
    await api.advanceClock('2026-12-07');
    expect(order(api, 'ord-1')).toMatchObject({ status: 'filled', closedOn: '2026-12-07', fillPriceCents: closeOn('SBXI', '2026-12-07')!.priceCents });
    const fill = api.getState().ledger.transactions.find((t) => t.id === order(api, 'ord-1').transactionId)!;
    expect(fill.effectiveDate).toBe('2026-12-07');
  });

  it('cancels an open order once', async () => {
    const { api } = await funded();
    await api.placeOrder({ instrumentId: 'SBXT', side: 'buy', type: 'limit', quantityUnits: sharesToUnits(1), limitPriceCents: dollars(10) }, 'c');
    expect(await api.cancelOrder('ord-1')).toMatchObject({ ok: true, value: { status: 'cancelled', closedOn: '2026-12-01' } });
    expect(await api.cancelOrder('ord-1')).toMatchObject({ ok: false, error: { code: 'INVALID_STATE' } });
    expect(await api.cancelOrder('ord-9')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    await api.advanceClock('2027-03-01');
    expect(order(api, 'ord-1').status).toBe('cancelled');
  });

  it('rejects an open order whose cash was moved out before it could fill', async () => {
    const { api } = await funded(dollars(300));
    const start = latestPrice('LRKS', '2026-12-01')!.priceCents;
    // A limit above the market fills on the next close, whatever it is.
    await api.advanceClock('2026-12-05');
    await api.placeOrder({ instrumentId: 'LRKS', side: 'buy', type: 'limit', quantityUnits: sharesToUnits(2), limitPriceCents: start * 2 }, 'r');
    expect((await api.transfer({ fromAccountId: B.cash, toAccountId: A.checking, amount: dollars(300) }, 'out')).ok).toBe(true);
    await api.advanceClock('2026-12-07');
    expect(order(api, 'ord-1')).toMatchObject({ status: 'rejected', closedOn: '2026-12-07' });
    expect(order(api, 'ord-1').reason).toBeTruthy();
    expect(held(api, 'LRKS')).toBe(0);
  });

  it('persists orders and holdings, and a reload reconciles', async () => {
    const { api, repository } = await funded();
    await api.placeOrder({ instrumentId: 'SBXT', side: 'buy', type: 'market', quantityUnits: sharesToUnits(1.5) }, 'p1');
    await api.placeOrder({ instrumentId: 'SBXB', side: 'buy', type: 'limit', quantityUnits: sharesToUnits(1), limitPriceCents: dollars(10) }, 'p2');
    const reloaded = new SimulationApi({ repository, now });
    await reloaded.ready;
    expect(reloaded.getStatus()).toMatchObject({ kind: 'ready', restored: true });
    expect(reloaded.getState().investing).toEqual(api.getState().investing);
    expect(held(reloaded, 'SBXT')).toBe(sharesToUnits(1.5));
    expect(reconcile(reloaded.getState().ledger).ok).toBe(true);
  });

  it('values holdings at later closes as the clock moves, in the portfolio and in net worth', async () => {
    const { api } = await funded();
    await api.placeOrder({ instrumentId: 'SBXL', side: 'buy', type: 'market', quantityUnits: sharesToUnits(2) }, 'v');
    const before = selectSnapshot(api.getState());
    await api.advanceClock('2027-02-26');
    const later = latestPrice('SBXL', '2027-02-26')!;
    expect(later.asOf).toBe('2027-02-26');
    const portfolio = selectPortfolio(api.getState());
    const holding = portfolio.holdings.find((h) => h.instrument.id === 'SBXL')!;
    expect(holding.marketValue).toBe(extendedValue(sharesToUnits(2), later.priceCents));
    expect(portfolio.unrealizedGain).toBe(holding.marketValue - holding.costBasis);
    const brokerage = selectSnapshot(api.getState()).accounts.find((v) => v.account.id === B.cash)!;
    expect(brokerage.totalValue).toBe(portfolio.totalValue);
    expect(before.accounts.find((v) => v.account.id === B.cash)!.holdingsValue).toBe(extendedValue(sharesToUnits(2), latestPrice('SBXL', '2026-12-01')!.priceCents));
  });

  it('notes concentration in one company and the funds\' yearly cost', async () => {
    const { api } = await funded();
    await api.placeOrder({ instrumentId: 'LRKS', side: 'buy', type: 'market', quantityUnits: sharesToUnits(10) }, 'c1');
    await api.placeOrder({ instrumentId: 'SBXT', side: 'buy', type: 'market', quantityUnits: sharesToUnits(1) }, 'c2');
    const ids = selectPortfolio(api.getState()).insights.map((i) => i.id);
    expect(ids).toContain('concentration');
    expect(ids).toContain('fees');
    expect(ids).toContain('single-asset-class');
  });
});

describe('watchlist', () => {
  it('adds and removes investments, and refuses unknown ones', async () => {
    const api = new SimulationApi({ repository: new InMemoryRepository(), now });
    await api.ready;
    await api.setWatching('LRKS', true);
    await api.setWatching('LRKS', true);
    await api.setWatching('SBXB', false);
    expect(api.getState().investing.watchlist).toEqual(['SBXT', 'LRKS']);
    expect(await api.setWatching('NOPE', true)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });
});

describe('dividends and money market interest', () => {
  it('pays monthly and quarterly payouts on the shares held, once, into brokerage cash', async () => {
    const { api } = await funded(dollars(1_500));
    await api.placeOrder({ instrumentId: 'SBXM', side: 'buy', type: 'market', quantityUnits: sharesToUnits(500) }, 'mm');
    await api.placeOrder({ instrumentId: 'SBXT', side: 'buy', type: 'market', quantityUnits: sharesToUnits(4) }, 'fund');
    await api.placeOrder({ instrumentId: 'LRKS', side: 'buy', type: 'market', quantityUnits: sharesToUnits(2) }, 'stock');
    const before = cash(api);
    // December 15, 2026 is a Tuesday: a monthly and a quarterly payment month.
    const advanced = await api.advanceClock('2026-12-16');
    expect(advanced.ok).toBe(true);
    if (!advanced.ok) return;
    const payouts = advanced.value.payouts.filter((p) => p.account === 'brokerage');
    expect(payouts.map((p) => p.instrumentId).sort()).toEqual(['SBXM', 'SBXT']);
    // The retirement plan's funds pay too, into the plan's own cash.
    expect(advanced.value.payouts.filter((p) => p.account === 'retirement').map((p) => p.instrumentId).sort()).toEqual(['SBXB', 'SBXT']);
    // $500 of the money market fund at 3.90% a year: one month is $1.625, rounded half to even to $1.62.
    expect(payouts.find((p) => p.instrumentId === 'SBXM')?.amount).toBe(1_62);
    const sbxt = latestPrice('SBXT', '2026-12-14')!;
    const expected = applyRatio(extendedValue(sharesToUnits(4), sbxt.priceCents), 130, 40_000);
    expect(payouts.find((p) => p.instrumentId === 'SBXT')?.amount).toBe(expected);
    expect(cash(api)).toBe(before + 1_62 + expected);
    const tx = payouts[0]!.transaction;
    expect(tx).toMatchObject({ type: 'dividend', effectiveDate: '2026-12-15', source: { context: 'brokerage' } });
    expect(selectPortfolio(api.getState()).dividendsReceived).toBe(1_62 + expected);
    expect(reconcile(api.getState().ledger).ok).toBe(true);
    // January pays the monthly fund only; nothing is paid twice.
    const january = await api.advanceClock('2027-01-31');
    expect(january.ok && january.value.payouts.filter((p) => p.account === 'brokerage').map((p) => p.instrumentId)).toEqual(['SBXM']);
  });

  it('charts the account value from the day it opened, next to the money added', async () => {
    const { api } = await funded(dollars(1_000));
    await api.placeOrder({ instrumentId: 'SBXT', side: 'buy', type: 'market', quantityUnits: sharesToUnits(5) }, 'b');
    await api.advanceClock('2026-12-31');
    const { selectValueHistory } = await import('./investingSelectors');
    const history = selectValueHistory(api.getState());
    expect(history[0]).toMatchObject({ date: '2026-12-01', value: dollars(1_000), contributed: dollars(1_000) });
    const last = history.at(-1)!;
    expect(last.date).toBe('2026-12-31');
    expect(last.contributed).toBe(dollars(1_000));
    expect(last.value).toBe(selectPortfolio(api.getState()).totalValue);
    expect(history.every((p) => p.date === '2026-12-01' || p.date === '2026-12-31' || ![0, 6].includes(new Date(`${p.date}T00:00:00Z`).getUTCDay()))).toBe(true);
  });
});
