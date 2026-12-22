import { describe, expect, it } from 'vitest';
import { dollars } from '@/domain/core/money';
import { computeBalances, reconcile } from '@/domain/ledger/ledger';
import { computePositions, extendedValue, sharesToUnits } from '@/domain/holdings/positions';
import { BROKERAGE_ACCOUNTS as B, INVEST_ACCOUNTS } from '@/domain/markets/orders';
import { checkTarget, planRebalance } from '@/domain/markets/rebalance';
import { accountValueHistory } from '@/domain/markets/valueHistory';
import { latestPrice } from '@/domain/scenarios/marketData';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { InMemoryRepository } from '@/data/repository';
import { COMMAND_RUNNERS } from './sync/commands';
import { SimulationApi } from './simulationApi';
import { selectAccountPortfolio } from './investingSelectors';

let tick = 0;
const now = () => `2026-12-14T12:00:${String(tick++ % 60).padStart(2, '0')}.000Z`;
const R = INVEST_ACCOUNTS.retirement;

async function fresh() {
  const api = new SimulationApi({ repository: new InMemoryRepository(), now });
  await api.ready;
  return api;
}

const cashOf = (api: SimulationApi, id: string) => computeBalances(api.getState().ledger)[id]!.posted;
const unitsOf = (api: SimulationApi, holdings: string, instrumentId: string) =>
  computePositions(api.getState().ledger).find((p) => p.securitiesAccountId === holdings && p.instrumentId === instrumentId)?.quantityUnits ?? 0;

describe('retirement plan trading and contributions', () => {
  it('takes contributions from checking and never lets money back out', async () => {
    const api = await fresh();
    const before = cashOf(api, R.cash);
    expect((await api.transfer({ fromAccountId: A.checking, toAccountId: R.cash, amount: dollars(200) }, 'c1')).ok).toBe(true);
    expect(cashOf(api, R.cash)).toBe(before + dollars(200));
    const out = await api.transfer({ fromAccountId: R.cash, toAccountId: A.checking, amount: dollars(10) }, 'c2');
    expect(out.ok).toBe(false);
  });

  it('buys and sells funds in the plan, separately from the brokerage account', async () => {
    const api = await fresh();
    await api.transfer({ fromAccountId: A.checking, toAccountId: R.cash, amount: dollars(500) }, 'c');
    const sbxt = unitsOf(api, R.holdings, 'SBXT');
    const bought = await api.placeOrder({ account: 'retirement', instrumentId: 'SBXI', side: 'buy', type: 'market', quantityUnits: sharesToUnits(2) }, 'b');
    expect(bought.ok && bought.value).toMatchObject({ status: 'filled', account: 'retirement' });
    expect(unitsOf(api, R.holdings, 'SBXI')).toBe(sharesToUnits(2));
    const sold = await api.placeOrder({ account: 'retirement', instrumentId: 'SBXT', side: 'sell', type: 'market', quantityUnits: sharesToUnits(4) }, 's');
    expect(sold.ok && sold.value.status).toBe('filled');
    expect(unitsOf(api, R.holdings, 'SBXT')).toBe(sbxt - sharesToUnits(4));
    // Nothing touched the brokerage account, which was never opened.
    expect(api.getState().ledger.accounts[B.cash]).toBeUndefined();
    expect(reconcile(api.getState().ledger).ok).toBe(true);
    const view = selectAccountPortfolio(api.getState(), 'retirement');
    expect(view.opened).toBe(true);
    expect(view.closedOrders.map((o) => o.id)).toEqual(['ord-2', 'ord-1']);
    expect(selectAccountPortfolio(api.getState(), 'brokerage').closedOrders).toEqual([]);
  });

  it('offers funds only, and cannot sell more than the plan holds', async () => {
    const api = await fresh();
    await api.transfer({ fromAccountId: A.checking, toAccountId: R.cash, amount: dollars(500) }, 'c');
    expect(await api.placeOrder({ account: 'retirement', instrumentId: 'LRKS', side: 'buy', type: 'market', quantityUnits: sharesToUnits(1) }, 'x'))
      .toMatchObject({ ok: false, error: { field: 'instrumentId' } });
    expect(await api.placeOrder({ account: 'retirement', instrumentId: 'SBXB', side: 'sell', type: 'market', quantityUnits: sharesToUnits(19) }, 'y'))
      .toMatchObject({ ok: false, error: { code: 'INSUFFICIENT_HOLDINGS' } });
  });
});

describe('target mix and rebalancing', () => {
  it('validates targets', () => {
    expect(checkTarget('brokerage', [{ instrumentId: 'SBXT', weightBps: 6_000 }, { instrumentId: 'SBXB', weightBps: 3_000 }]).ok).toBe(false);
    expect(checkTarget('brokerage', [{ instrumentId: 'SBXT', weightBps: 6_000 }, { instrumentId: 'SBXT', weightBps: 4_000 }]).ok).toBe(false);
    expect(checkTarget('retirement', [{ instrumentId: 'LRKS', weightBps: 10_000 }]).ok).toBe(false);
    expect(checkTarget('brokerage', [{ instrumentId: 'SBXT', weightBps: 10_000 }, { instrumentId: 'SBXB', weightBps: 0 }])).toEqual({ ok: true, value: [{ instrumentId: 'SBXT', weightBps: 10_000 }] });
    expect(checkTarget('brokerage', [])).toEqual({ ok: true, value: [] });
  });

  it('saves and clears a target through the shared command runner', async () => {
    const api = await fresh();
    expect((await COMMAND_RUNNERS.setTargets(api, { account: 'retirement', lines: [{ instrumentId: 'SBXT', weightBps: 7_000 }, { instrumentId: 'SBXB', weightBps: 3_000 }] }, 'k')).ok).toBe(true);
    expect(api.getState().investing.targets?.retirement).toHaveLength(2);
    expect((await api.setTargets('brokerage', [{ instrumentId: 'SBXT', weightBps: 10_000 }])).ok).toBe(false); // no brokerage account yet
    await api.setTargets('retirement', []);
    expect(api.getState().investing.targets?.retirement).toBeUndefined();
  });

  it('rebalances the retirement plan to its target, sells first, all at the latest close', async () => {
    const api = await fresh();
    await api.transfer({ fromAccountId: A.checking, toAccountId: R.cash, amount: dollars(1_000) }, 'c');
    await api.setTargets('retirement', [{ instrumentId: 'SBXT', weightBps: 5_000 }, { instrumentId: 'SBXI', weightBps: 2_000 }, { instrumentId: 'SBXB', weightBps: 3_000 }]);
    const state = api.getState();
    const plan = planRebalance(state.ledger, state.investing.orders, 'retirement', state.investing.targets!.retirement!, state.clock.today);
    expect(plan.orders.length).toBeGreaterThan(0);
    const firstBuy = plan.orders.findIndex((o) => o.side === 'buy');
    expect(plan.orders.slice(firstBuy).every((o) => o.side === 'buy')).toBe(true);

    const result = await api.rebalance('retirement', 'rb');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.every((o) => o.status === 'filled' && o.account === 'retirement')).toBe(true);
    const after = planRebalance(api.getState().ledger, api.getState().investing.orders, 'retirement', state.investing.targets!.retirement!, state.clock.today);
    // Within a rounding error of the target, with only cents left in cash.
    expect(after.maxDriftBps).toBeLessThanOrEqual(5);
    expect(cashOf(api, R.cash)).toBeLessThan(dollars(5));
    expect(cashOf(api, R.cash)).toBeGreaterThanOrEqual(0);
    expect(reconcile(api.getState().ledger).ok).toBe(true);
    // A retry places nothing new.
    const orders = api.getState().investing.orders.length;
    const retry = await api.rebalance('retirement', 'rb');
    expect(retry.ok && retry.value.length).toBe(result.value.length);
    expect(api.getState().investing.orders.length).toBe(orders);
    // And a fresh request says there is nothing to do.
    expect(await api.rebalance('retirement', 'rb2')).toMatchObject({ ok: false, error: { code: 'INVALID_STATE' } });
  });

  it('sells holdings that are not in the target and waits for a weekday', async () => {
    const api = await fresh();
    await api.openBrokerageAccount();
    await api.transfer({ fromAccountId: A.checking, toAccountId: B.cash, amount: dollars(1_000) }, 'f');
    await api.placeOrder({ instrumentId: 'LRKS', side: 'buy', type: 'market', quantityUnits: sharesToUnits(3) }, 'b');
    await api.setTargets('brokerage', [{ instrumentId: 'SBXT', weightBps: 10_000 }]);
    await api.advanceClock('2026-12-05'); // a Saturday
    expect(await api.rebalance('brokerage', 'w')).toMatchObject({ ok: false, error: { code: 'INVALID_STATE' } });
    await api.advanceClock('2026-12-07');
    const done = await api.rebalance('brokerage', 'm');
    expect(done.ok).toBe(true);
    expect(unitsOf(api, B.holdings, 'LRKS')).toBe(0);
    expect(unitsOf(api, B.holdings, 'SBXT')).toBeGreaterThan(0);
  });
});

describe('time-weighted return', () => {
  it('ignores the size and timing of deposits', async () => {
    const api = await fresh();
    await api.openBrokerageAccount();
    await api.transfer({ fromAccountId: A.checking, toAccountId: B.cash, amount: dollars(1_000) }, 'f');
    await api.placeOrder({ instrumentId: 'SBXT', side: 'buy', type: 'market', quantityUnits: sharesToUnits(8) }, 'b');
    const start = latestPrice('SBXT', '2026-12-01')!.priceCents;
    await api.advanceClock('2026-12-10');
    // A large deposit halfway through changes the money-weighted picture but not the time-weighted one.
    await api.transfer({ fromAccountId: A.savings, toAccountId: B.cash, amount: dollars(500) }, 'g');
    await api.advanceClock('2026-12-21');
    const history = accountValueHistory(api.getState().ledger, api.getState().clock.today);
    expect(history[0]!.returnBps).toBe(0);
    const end = latestPrice('SBXT', '2026-12-21')!.priceCents;
    const cash = cashOf(api, B.cash);
    // With cash idle and no SBXT payout before the 15th's close, the return is the fund's move weighted by its share.
    const invested = extendedValue(sharesToUnits(8), start);
    const expectedFirst = (invested * (latestPrice('SBXT', '2026-12-10')!.priceCents / start) + (dollars(1_000) - invested)) / dollars(1_000);
    const point = history.find((p) => p.date === '2026-12-10')!;
    expect(Math.abs(point.returnBps - Math.round((expectedFirst - 1) * 10_000))).toBeLessThanOrEqual(1);
    // After the deposit, the return still follows the investments: value now against value just before, less the deposit.
    const last = history.at(-1)!;
    expect(last.contributed).toBe(dollars(1_500));
    const shareValue = extendedValue(sharesToUnits(8), end);
    expect(last.value).toBe(shareValue + cash);
    const simpleGainBps = Math.round(((last.value - last.contributed) / last.contributed) * 10_000);
    expect(last.returnBps).not.toBe(simpleGainBps);
  });
});
