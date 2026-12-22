import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reconcile } from '@/domain/ledger/ledger';
import { BROKERAGE_ACCOUNTS as B } from '@/domain/markets/orders';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import type { AppState } from '@/services/appState';
import { command, signIn, startServer, syncAs, type TestServer } from './harness';

describe('investing commands on the server', () => {
  let t: TestServer;
  beforeAll(async () => { t = await startServer(); });
  afterAll(async () => { await t.close(); });

  it('opens a brokerage, funds it, fills and queues orders, and fills them as the clock moves', async () => {
    const { token } = await signIn(t, 'investor@example.com');
    const reply = await syncAs(t, token, [
      command('openBrokerageAccount'),
      command('transfer', { fromAccountId: A.checking, toAccountId: B.cash, amount: 1_000_00 }),
      command('placeOrder', { instrumentId: 'SBXT', side: 'buy', type: 'market', quantityUnits: 20_000 }),
      command('placeOrder', { instrumentId: 'SBXB', side: 'buy', type: 'limit', quantityUnits: 10_000, limitPriceCents: 1_00 }),
      command('placeOrder', { instrumentId: 'SBXB', side: 'sell', type: 'market', quantityUnits: 10_000 }),
      command('cancelOrder', { orderId: 'ord-2' }),
      command('setWatching', { instrumentId: 'LRKS', watching: true }),
      command('advanceClock', { target: '2026-12-05' }),
      command('placeOrder', { instrumentId: 'MDWB', side: 'buy', type: 'market', quantityUnits: 10_000 }),
      command('advanceClock', { target: '2026-12-07' }),
    ]);
    expect(reply.status).toBe(200);
    expect(reply.body.results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true, true, true, false, true, true, true, true, true]);
    expect(reply.body.results[4].error).toMatchObject({ code: 'INSUFFICIENT_HOLDINGS' });
    const state = reply.body.state as AppState;
    expect(state.investing.orders.map((o) => [o.id, o.status])).toEqual([['ord-1', 'filled'], ['ord-2', 'cancelled'], ['ord-3', 'filled']]);
    expect(state.investing.orders[2]).toMatchObject({ placedOn: '2026-12-05', closedOn: '2026-12-07' });
    expect(state.investing.watchlist).toEqual(['SBXT', 'SBXB', 'LRKS']);
    expect(reconcile(state.ledger).ok).toBe(true);
  });

  it('refuses malformed order arguments without running them', async () => {
    const { token } = await signIn(t, 'badorder@example.com');
    for (const args of [
      { instrumentId: 'SBXT', side: 'short', type: 'market', quantityUnits: 1 },
      { instrumentId: 'SBXT', side: 'buy', type: 'stop', quantityUnits: 1 },
      { instrumentId: 'SBXT', side: 'buy', type: 'market', quantityUnits: 0.5 },
      { instrumentId: 'SBXT', side: 'buy', type: 'limit', quantityUnits: 1, limitPriceCents: -1 },
      { instrumentId: 'SBXT', side: 'buy', type: 'market', quantityUnits: 1, extra: true },
      { instrumentId: 'SBXT', side: 'buy', type: 'market', quantityUnits: 1, account: 'ira' },
    ]) {
      const reply = await syncAs(t, token, [command('placeOrder', args)]);
      expect(reply.body.results[0]).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    }
  });

  it('pays dividends as the clock moves and scores a portfolio challenge on the server', async () => {
    const { token } = await signIn(t, 'portfolio@example.com');
    const reply = await syncAs(t, token, [
      command('openBrokerageAccount'),
      command('transfer', { fromAccountId: A.checking, toAccountId: B.cash, amount: 1_000_00 }),
      command('placeOrder', { instrumentId: 'SBXM', side: 'buy', type: 'market', quantityUnits: 5_000_000 }),
      command('advanceClock', { target: '2026-12-16' }),
      command('submitPortfolio', {
        submission: { allocations: { SBXT: 10_000_00, SBXI: 5_000_00, SBXB: 9_000_00, SBXM: 1_000_00 }, dropResponse: 'hold', answers: {}, rationale: '', hintsUsed: 0 },
        startedAt: '2026-12-16T10:00:00.000Z',
      }),
    ]);
    expect(reply.body.results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true, true, true, true]);
    const payouts = reply.body.results[3].value.payouts as Array<{ account: string; instrumentId: string; amount: number }>;
    expect(payouts.filter((p) => p.account === 'brokerage')).toEqual([expect.objectContaining({ instrumentId: 'SBXM', amount: 1_62 })]);
    // The retirement plan's two funds pay into the plan.
    expect(payouts.filter((p) => p.account === 'retirement').map((p) => p.instrumentId).sort()).toEqual(['SBXB', 'SBXT']);
    expect(reply.body.results[4].value).toMatchObject({ exerciseId: 'inv-portfolio-exercise', number: 1 });
    const state = reply.body.state as AppState;
    expect(state.ledger.accounts['ch-1-inv-portfolio-exercise:brokerage']?.scope).toBe('challenge');
    expect(reconcile(state.ledger).ok).toBe(true);
  });

  it('trades and rebalances the retirement plan, and refuses malformed targets', async () => {
    const { token } = await signIn(t, 'retirement@example.com');
    const reply = await syncAs(t, token, [
      command('transfer', { fromAccountId: A.checking, toAccountId: 'pf:retirement', amount: 500_00 }),
      command('placeOrder', { account: 'retirement', instrumentId: 'SBXI', side: 'buy', type: 'market', quantityUnits: 10_000 }),
      command('placeOrder', { account: 'retirement', instrumentId: 'LRKS', side: 'buy', type: 'market', quantityUnits: 10_000 }),
      command('setTargets', { account: 'retirement', lines: [{ instrumentId: 'SBXT', weightBps: 6_000 }, { instrumentId: 'SBXB', weightBps: 4_000 }] }),
      command('rebalance', { account: 'retirement' }),
      command('setTargets', { account: 'retirement', lines: [{ instrumentId: 'SBXT', weightBps: 60.5 }] }),
      command('setTargets', { account: 'margin', lines: [] }),
    ]);
    expect(reply.status).toBe(200);
    expect(reply.body.results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true, false, true, true, false, false]);
    expect(reply.body.results[5].error).toMatchObject({ code: 'VALIDATION' });
    const state = reply.body.state as AppState;
    expect(state.investing.targets?.retirement).toHaveLength(2);
    const rebalanced = reply.body.results[4].value as Array<{ account: string; status: string; instrumentId: string; side: string }>;
    expect(rebalanced.every((o) => o.account === 'retirement' && o.status === 'filled')).toBe(true);
    // SBXI is not in the target, so it was sold.
    expect(rebalanced).toContainEqual(expect.objectContaining({ instrumentId: 'SBXI', side: 'sell' }));
    expect(reconcile(state.ledger).ok).toBe(true);
  });
});
