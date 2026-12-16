/**
 * The app's synced client against the real server and Postgres: every command
 * the app can send is accepted as the app builds it, the device ends up with
 * exactly the server's document, and the outbox survives going offline.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PAYEES, PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { emptySubmission, FIRST_PAYCHECK } from '@/domain/learning/exercises/firstPaycheck';
import { emptyCardPaydownSubmission } from '@/domain/learning/exercises/cardPaydown';
import type { AppState } from '@/services/appState';
import { HttpTransport } from '@/services/sync/transport';
import { InMemorySyncStore, SyncedSimulation } from '@/services/sync/syncedSimulation';
import { call, signIn, startServer, type TestServer } from './harness';

describe('synced client against the server', () => {
  let t: TestServer;
  const clients: SyncedSimulation[] = [];
  beforeAll(async () => { t = await startServer(); });
  afterEach(() => { for (const c of clients.splice(0)) c.dispose(); });
  afterAll(async () => { await t.close(); });

  /** A device: its own store, and a switch to cut its network. */
  function device(token: string, userId: string, store = new InMemorySyncStore()) {
    const network = { up: true };
    const transport = new HttpTransport({
      baseUrl: t.base,
      getToken: async () => token,
      fetch: async (url, init) => {
        if (!network.up) throw new TypeError('fetch failed');
        return fetch(url, init);
      },
    });
    const client = new SyncedSimulation({ userId, transport, store, autoSync: false });
    clients.push(client);
    return { client, network, store };
  }

  async function serverState(token: string): Promise<{ version: number; state: AppState }> {
    return (await call(t, 'GET', '/v1/learner', { token })).body;
  }

  it('sends every kind of change the app makes, and the server accepts each as built', async () => {
    const { token, userId } = await signIn(t, 'whole-session@example.com');
    const { client } = device(token, userId);
    await client.ready;
    const rent = PAYEES.find((p) => p.id === 'rent')!;
    const results = [
      await client.completeOnboarding({ displayName: 'Robin', experienceLevel: 'beginner', focus: 'budget', mode: 'guided', emergencyFundTarget: 1_500_00 }),
      await client.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 20_00 }, crypto.randomUUID()),
      await client.deposit({ accountId: A.checking, amount: 15_00, description: 'Birthday money' }, crypto.randomUUID()),
      await client.payBill({ fromAccountId: A.checking, amount: 1_00, categoryAccountId: rent.categoryAccountId, payee: rent.name }, crypto.randomUUID()),
      await client.payCreditCard({ fromAccountId: A.checking, cardAccountId: A.card, amount: 10_00 }, crypto.randomUUID()),
      await client.setBudgetLine('2026-12', 'groceries', 400_00),
      await client.setPlannedIncome('2026-12', 3_900_00),
      await client.createBudgetCategory({ name: 'Concert tickets', group: 'wants' }),
      await client.startLesson('pf-gross-vs-net'),
      await client.answerLessonCheck('pf-gross-vs-net', 'b'),
      await client.completeLesson('pf-gross-vs-net'),
      await client.recordMilestone('viewed-ledger-entries'),
      await client.saveExerciseDraft(FIRST_PAYCHECK.id, { submission: emptySubmission(), step: 1, maxStep: 1, startedAt: '2026-12-15T09:00:00.000Z' }),
      await client.advanceClock('2027-01-15'),
      await client.submitFirstPaycheck(emptySubmission(), '2026-12-15T09:00:00.000Z'),
      await client.submitCardPaydown(emptyCardPaydownSubmission(), '2026-12-15T09:10:00.000Z'),
      await client.updateSettings({ theme: 'dark', textSize: 'large', confirmTransactions: false }),
      await client.updateProfile({ displayName: 'Robin S.' }),
    ];
    expect(results.filter((r) => !r.ok)).toEqual([]);
    const queued = client.getSyncState().queued;
    expect(queued).toBe(results.length);

    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'synced', queued: 0, rejected: [] });
    const server = await serverState(token);
    expect(server.version).toBe(1 + queued);
    expect(client.getState()).toEqual(server.state);
  });

  it('keeps changes through a lost connection and a restart, then delivers them once', async () => {
    const { token, userId } = await signIn(t, 'commuter@example.com');
    const store = new InMemorySyncStore();
    const first = device(token, userId, store);
    await first.client.ready;
    first.network.up = false;
    const key = crypto.randomUUID();
    await first.client.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 12_00 }, key);
    await first.client.syncNow();
    expect(first.client.getSyncState()).toMatchObject({ connection: 'offline', queued: 1 });
    first.client.dispose();

    const second = device(token, userId, store);
    await second.client.ready;
    expect(second.client.getSyncState().queued).toBe(1);
    await second.client.syncNow();
    expect(second.client.getSyncState()).toMatchObject({ connection: 'synced', queued: 0 });

    const server = await serverState(token);
    expect(server.state.ledger.transactions.filter((tx) => tx.idempotencyKey === key)).toHaveLength(1);
    expect(second.client.getState()).toEqual(server.state);
  });

  it('shows one device what another changed', async () => {
    const { token, userId } = await signIn(t, 'two-devices@example.com');
    const phone = device(token, userId);
    const laptop = device(token, userId);
    await Promise.all([phone.client.ready, laptop.client.ready]);
    await laptop.client.updateSettings({ theme: 'dark' });
    await laptop.client.syncNow();
    await phone.client.syncNow();
    expect(phone.client.getState().settings.theme).toBe('dark');
    expect(phone.client.getState()).toEqual(laptop.client.getState());
  });

  it('stops and keeps the queue when the session has ended', async () => {
    const { token, userId } = await signIn(t, 'ended@example.com');
    const { client } = device(token, userId);
    await client.ready;
    await client.updateSettings({ theme: 'light' });
    expect((await call(t, 'POST', '/v1/auth/sign-out', { token })).status).toBe(204);
    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'signed-out', queued: 1 });
  });
});
