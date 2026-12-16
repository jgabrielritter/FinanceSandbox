/**
 * The app's Account (sign-in, the guest-progress choice, sign-out, deletion)
 * through the real HTTP account API and sync transport, against the real
 * server and Postgres.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InMemoryRepository } from '@/data/repository';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { Account } from '@/services/account/account';
import { HttpAccountApi } from '@/services/account/accountApi';
import { InMemorySessionStore } from '@/services/account/sessionStore';
import type { AppState } from '@/services/appState';
import type { Fetch } from '@/services/http';
import { SimulationApi } from '@/services/simulationApi';
import { InMemorySyncStore, SyncedSimulation } from '@/services/sync/syncedSimulation';
import { call, startServer, type TestServer } from './harness';

const posted = (state: AppState, id: string) => state.ledger.projection.postedNet[id] ?? 0;

describe('Account against the server', () => {
  let t: TestServer;
  let deviceCount = 0;
  beforeAll(async () => { t = await startServer(); });
  afterAll(async () => { await t.close(); });

  /** A device with its own network address (so per-network sign-in limits do not interfere) and a switch to cut its network. */
  function device() {
    deviceCount += 1;
    const network = { up: true };
    const doFetch: Fetch = async (url, init) => {
      if (!network.up) throw new TypeError('fetch failed');
      return fetch(url, { ...init, headers: { ...init.headers, 'x-forwarded-for': `10.9.0.${deviceCount}` } });
    };
    const guestRepository = new InMemoryRepository();
    const sessions = new InMemorySessionStore();
    const stores = new Map<string, InMemorySyncStore>();
    const start = () => new Account({
      api: new HttpAccountApi({ baseUrl: t.base, fetch: doFetch }),
      sessions,
      guest: () => new SimulationApi({ repository: guestRepository }),
      syncStore: (userId) => {
        if (!stores.has(userId)) stores.set(userId, new InMemorySyncStore());
        return stores.get(userId)!;
      },
      createSynced: async (options) => new SyncedSimulation({ ...options, autoSync: false }),
      platform: 'macos',
    });
    return { start, network, sessions, stores };
  }

  async function signIn(account: Account, email: string) {
    const started = await account.startSignIn(email);
    expect(started).toEqual({ ok: true, value: { expiresInMinutes: 10 } });
    return account.verifySignIn(email, t.mailer.lastCode(email));
  }

  it('moves guest progress into a new account, and another device then opens it', async () => {
    const laptop = device().start();
    await laptop.ready;
    const guest = laptop.getSnapshot().client;
    const savings = posted(guest.getState(), A.savings);
    await guest.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 31_00 }, crypto.randomUUID());

    expect(await signIn(laptop, 'Mover@Example.org')).toEqual({ ok: true, value: { next: 'choose' } });
    expect(laptop.getSnapshot().state).toMatchObject({ kind: 'choosing', accountHasProgress: false });
    expect(await laptop.chooseGuestProgress('upload')).toEqual({ ok: true, value: undefined });
    const token = (laptop as unknown as { session: { token: string } }).session.token;
    const onServer = (await call(t, 'GET', '/v1/learner', { token })).body as { version: number; origin: string; state: AppState };
    expect(onServer).toMatchObject({ version: 2, origin: 'imported' });
    expect(posted(onServer.state, A.savings)).toBe(savings + 31_00);
    expect(laptop.getSnapshot().client.getState().ledger).toEqual(onServer.state.ledger);

    const phone = device().start();
    await phone.ready;
    expect(await signIn(phone, 'mover@example.org')).toEqual({ ok: true, value: { next: 'done' } });
    expect(posted(phone.getSnapshot().client.getState(), A.savings)).toBe(savings + 31_00);
  });

  it('keeps guest progress on the device, or replaces the account\'s simulation with it', async () => {
    const email = 'chooser@example.org';
    const other = device().start();
    await other.ready;
    await signIn(other, email);
    await other.getSnapshot().client.startLesson('pf-gross-vs-net');
    await other.getSnapshot().client.syncNow();

    const d = device();
    const laptop = d.start();
    await laptop.ready;
    await laptop.getSnapshot().client.startLesson('pf-monthly-budget');
    expect(await signIn(laptop, email)).toEqual({ ok: true, value: { next: 'choose' } });
    expect(laptop.getSnapshot().state).toMatchObject({ kind: 'choosing', accountHasProgress: true });
    expect(await laptop.chooseGuestProgress('keep-on-device')).toMatchObject({ ok: true });
    expect(laptop.getSnapshot().client.getState().learning.lessons['pf-gross-vs-net']).toBeDefined();
    await laptop.signOut();
    expect(laptop.getSnapshot().client.getState().learning.lessons['pf-monthly-budget']).toBeDefined();

    // Meanwhile the other device changes the account: the replacement must not go over that unseen.
    await signIn(laptop, email);
    await other.getSnapshot().client.completeLesson('pf-gross-vs-net');
    await other.getSnapshot().client.syncNow();
    expect(await laptop.chooseGuestProgress('upload')).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(await laptop.chooseGuestProgress('upload')).toMatchObject({ ok: true });
    await other.getSnapshot().client.syncNow();
    const lessons = other.getSnapshot().client.getState().learning.lessons;
    expect(lessons['pf-monthly-budget']).toBeDefined();
    expect(lessons['pf-gross-vs-net']).toBeUndefined();
  });

  it('signs out offline, and the server session ends when it is next told', async () => {
    const d = device();
    const account = d.start();
    await account.ready;
    await signIn(account, 'leaver@example.org');
    const token = (account as unknown as { session: { token: string } }).session.token;
    await account.signOut();
    expect(account.getSnapshot().state.kind).toBe('guest');
    expect(d.sessions.session).toBeNull();
    await expect.poll(async () => (await call(t, 'GET', '/v1/me', { token })).status).toBe(401);

    await signIn(account, 'leaver@example.org');
    d.network.up = false;
    await account.signOut(); // no connection: still signed out here
    expect(account.getSnapshot().state.kind).toBe('guest');
    expect([...d.stores.values()].every((s) => s.text === null)).toBe(true);
  });

  it('after a revoked session, signing in again sends the change that waited', async () => {
    const email = 'returner@example.org';
    const account = device().start();
    await account.ready;
    await signIn(account, email);
    const client = account.getSnapshot().client;
    const { userId } = account.getSnapshot().state as { userId: string };
    await t.sql`update sessions set revoked_at = now() where user_id = ${userId}`;
    const savings = posted(client.getState(), A.savings);
    await client.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 6_00 }, crypto.randomUUID());
    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'signed-out', queued: 1 });

    expect(await signIn(account, email)).toEqual({ ok: true, value: { next: 'done' } });
    expect(account.getSnapshot().client).toBe(client);
    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'synced', queued: 0 });
    const [row] = await t.sql<{ state: AppState }[]>`select state from learner_documents where user_id = ${userId}`;
    expect(posted(row!.state, A.savings)).toBe(savings + 6_00);
  });

  it('downloads the account data, then deletes the account and everything in it', async () => {
    const account = device().start();
    await account.ready;
    await signIn(account, 'deleter@example.org');
    const { userId } = account.getSnapshot().state as { userId: string };
    const exported = await account.exportAccountData();
    expect(exported.ok && JSON.parse(exported.value)).toMatchObject({ notice: expect.stringMatching(/simulated/) });

    expect(await account.deleteAccount()).toEqual({ ok: true, value: undefined });
    expect(account.getSnapshot().state.kind).toBe('guest');
    const [count] = await t.sql<{ n: number }[]>`select count(*)::int as n from users where id = ${userId}`;
    expect(count!.n).toBe(0);
  });

  it('reports a wrong code and a malformed address from the server', async () => {
    const account = device().start();
    await account.ready;
    expect(await account.startSignIn('nobody')).toMatchObject({ ok: false, code: 'BAD_REQUEST', field: 'email' });
    await account.startSignIn('typo@example.org');
    expect(await account.verifySignIn('typo@example.org', '000000')).toMatchObject({ ok: false, code: 'UNAUTHORIZED', message: expect.stringMatching(/wrong or has expired/) });
  });
});
