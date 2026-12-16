import { InMemoryRepository } from '@/data/repository';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import type { AppState } from '../appState';
import { SimulationApi } from '../simulationApi';
import { InMemorySyncStore, SyncedSimulation } from '../sync/syncedSimulation';
import { FakeAccountServer } from '@/test/fakeAccountServer';
import { Account } from './account';
import { hasLearnerProgress } from './progress';
import { InMemorySessionStore } from './sessionStore';

const EMAIL = 'Learner@Example.org';
const now = () => '2026-12-15T09:00:00.000Z';
const posted = (state: AppState, id: string) => state.ledger.projection.postedNet[id] ?? 0;

/** One device: its guest data, session and synced copies survive a "restart" (a new Account over the same stores). */
function device(server: FakeAccountServer | null) {
  const guestRepository = new InMemoryRepository();
  const sessions = new InMemorySessionStore();
  const stores = new Map<string, InMemorySyncStore>();
  const syncStore = (userId: string) => {
    if (!stores.has(userId)) stores.set(userId, new InMemorySyncStore());
    return stores.get(userId)!;
  };
  const start = () => new Account({
    api: server,
    sessions,
    guest: () => new SimulationApi({ repository: guestRepository, now }),
    syncStore,
    createSynced: async (options) => new SyncedSimulation({ ...options, autoSync: false, now }),
    platform: 'macos',
  });
  return { start, guestRepository, sessions, stores };
}

async function signIn(account: Account, server: FakeAccountServer, email = EMAIL) {
  expect(await account.startSignIn(email)).toMatchObject({ ok: true });
  return account.verifySignIn(email, server.lastCode(email));
}

async function guestTransfer(account: Account, cents = 40_00) {
  const result = await account.getSnapshot().client.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: cents }, crypto.randomUUID());
  expect(result.ok).toBe(true);
}

describe('Account', () => {
  it('is a guest without a server address, and says accounts are unavailable', async () => {
    const account = device(null).start();
    await account.ready;
    expect(account.getSnapshot()).toMatchObject({ available: false, state: { kind: 'guest' }, generation: 0 });
    expect(await account.startSignIn(EMAIL)).toEqual({ ok: false, code: 'UNAVAILABLE', message: 'Accounts are not available in this version of the app.' });
  });

  it('signs in straight away when the guest simulation has no progress, and stays signed in after a restart', async () => {
    const server = new FakeAccountServer();
    const d = device(server);
    const account = d.start();
    await account.ready;
    const guestClient = account.getSnapshot().client;
    expect(await signIn(account, server)).toEqual({ ok: true, value: { next: 'done' } });
    const snapshot = account.getSnapshot();
    expect(snapshot.state).toMatchObject({ kind: 'signed-in', email: 'learner@example.org' });
    expect(snapshot.client).not.toBe(guestClient);
    expect(snapshot.client.getSyncState().connection).toBe('synced');
    expect(server.platforms).toEqual(['macos']);
    expect(d.sessions.session).toMatchObject({ format: 1, email: 'learner@example.org' });

    const again = d.start();
    await again.ready;
    expect(again.getSnapshot().state).toMatchObject({ kind: 'signed-in', email: 'learner@example.org' });
    expect(again.getSnapshot().client.getSyncState().connection).toBe('synced');
  });

  it('moves guest progress to a new account, and the guest simulation starts over', async () => {
    const server = new FakeAccountServer();
    const account = device(server).start();
    await account.ready;
    const guest = account.getSnapshot().client;
    expect(await guest.completeOnboarding({ displayName: 'Sam', experienceLevel: 'beginner', focus: 'budget', mode: 'guided', emergencyFundTarget: 3_000_00 })).toMatchObject({ ok: true });
    const savingsBefore = posted(guest.getState(), A.savings);
    await guestTransfer(account);
    expect(hasLearnerProgress(guest.getState())).toBe(true);

    expect(await signIn(account, server)).toEqual({ ok: true, value: { next: 'choose' } });
    expect(account.getSnapshot().state).toMatchObject({ kind: 'choosing', accountHasProgress: false });
    expect(account.getSnapshot().client).toBe(guest); // nothing switches until the learner chooses

    expect(await account.chooseGuestProgress('upload')).toEqual({ ok: true, value: undefined });
    const synced = account.getSnapshot().client;
    expect(account.getSnapshot().state.kind).toBe('signed-in');
    expect(posted(synced.getState(), A.savings)).toBe(savingsBefore + 40_00);
    expect(posted(server.serverFor(EMAIL).engine.getState(), A.savings)).toBe(savingsBefore + 40_00);
    expect(server.serverFor(EMAIL).version).toBe(2);
    expect(hasLearnerProgress(guest.getState())).toBe(false);
    expect(posted(guest.getState(), A.savings)).toBe(savingsBefore);
    // Signing out later returns to a fresh simulation, not to first-run setup.
    expect(guest.getState().profile).toMatchObject({ displayName: 'Sam', onboarding: { status: 'completed' } });
  });

  it('can keep guest progress on the device, then later replace the account\'s simulation with it', async () => {
    const server = new FakeAccountServer();
    const theirs = server.createAccount(EMAIL);
    await theirs.otherDevice('completeLesson', { lessonId: 'pf-gross-vs-net' });
    await theirs.otherDevice('startLesson', { lessonId: 'pf-monthly-budget' });
    const account = device(server).start();
    await account.ready;
    await guestTransfer(account, 12_00);
    const guestState = account.getSnapshot().client.getState();

    expect(await signIn(account, server)).toEqual({ ok: true, value: { next: 'choose' } });
    expect(account.getSnapshot().state).toMatchObject({ kind: 'choosing', accountHasProgress: true });
    expect(await account.chooseGuestProgress('keep-on-device')).toMatchObject({ ok: true });
    expect(account.getSnapshot().client.getState().learning.lessons['pf-monthly-budget']).toBeDefined();
    expect(theirs.version).toBe(3);

    await account.signOut();
    expect(account.getSnapshot().state.kind).toBe('guest');
    expect(account.getSnapshot().client.getState()).toEqual(guestState); // the guest simulation was left alone

    expect(await signIn(account, server)).toEqual({ ok: true, value: { next: 'choose' } });
    expect(await account.chooseGuestProgress('upload')).toMatchObject({ ok: true });
    const replaced = server.serverFor(EMAIL);
    expect(replaced.version).toBe(4);
    expect(replaced.engine.getState().learning.lessons['pf-monthly-budget']).toBeUndefined();
    expect(replaced.engine.getState().ledger).toEqual(guestState.ledger);
  });

  it('asks again instead of overwriting when the account changes while the learner chooses', async () => {
    const server = new FakeAccountServer();
    const theirs = server.createAccount(EMAIL);
    await theirs.otherDevice('completeLesson', { lessonId: 'pf-gross-vs-net' });
    const account = device(server).start();
    await account.ready;
    await guestTransfer(account);
    await signIn(account, server);
    await theirs.otherDevice('startLesson', { lessonId: 'pf-monthly-budget' }); // another device, meanwhile

    expect(await account.chooseGuestProgress('upload')).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(account.getSnapshot().state).toMatchObject({ kind: 'choosing', accountHasProgress: true });
    expect(theirs.engine.getState().learning.lessons['pf-monthly-budget']).toBeDefined();
    expect(await account.chooseGuestProgress('upload')).toMatchObject({ ok: true }); // now against the version it was shown
  });

  it('cancelling at the choice leaves the device a guest and ends the new session', async () => {
    const server = new FakeAccountServer();
    const account = device(server).start();
    await account.ready;
    await guestTransfer(account);
    await signIn(account, server);
    await account.cancelSignIn();
    expect(account.getSnapshot().state.kind).toBe('guest');
    expect(server.sessions.size).toBe(0);
  });

  it('reports a wrong code, a malformed address and no connection without signing in', async () => {
    const server = new FakeAccountServer();
    const account = device(server).start();
    await account.ready;
    expect(await account.startSignIn('not an address')).toMatchObject({ ok: false, code: 'BAD_REQUEST', field: 'email' });
    await account.startSignIn(EMAIL);
    expect(await account.verifySignIn(EMAIL, '000000')).toMatchObject({ ok: false, code: 'UNAUTHORIZED', message: expect.stringMatching(/wrong or has expired/) });
    server.online = false;
    expect(await account.verifySignIn(EMAIL, server.lastCode(EMAIL))).toMatchObject({ ok: false, code: 'OFFLINE', retry: true });
    expect(account.getSnapshot().state.kind).toBe('guest');
  });

  it('signs out even offline, removing the account\'s copy and unsent changes from the device', async () => {
    const server = new FakeAccountServer();
    const d = device(server);
    const account = d.start();
    await account.ready;
    await signIn(account, server);
    const { userId } = account.getSnapshot().state as { userId: string };
    server.online = false;
    await guestTransfer(account); // queued on the synced client
    expect(account.getSnapshot().client.getSyncState().queued).toBe(1);

    await account.signOut();
    expect(account.getSnapshot().state.kind).toBe('guest');
    expect(d.stores.get(userId)!.text).toBeNull();
    expect(d.sessions.session).toBeNull();
    const restarted = d.start();
    await restarted.ready;
    expect(restarted.getSnapshot().state.kind).toBe('guest');
  });

  it('uploads nothing when the device will not keep the session, and the learner stays a guest with their simulation', async () => {
    const server = new FakeAccountServer();
    const d = device(server);
    const account = d.start();
    await account.ready;
    const guest = account.getSnapshot().client;
    await guestTransfer(account);
    expect(await signIn(account, server)).toEqual({ ok: true, value: { next: 'choose' } });

    d.sessions.save = async () => { throw new Error('User canceled the operation.'); };
    const result = await account.chooseGuestProgress('upload');
    expect(result).toMatchObject({ ok: false, code: 'DEVICE_STORAGE', retry: true });
    expect(server.serverFor(EMAIL).version).toBe(1); // nothing was imported
    expect(account.getSnapshot()).toMatchObject({ state: { kind: 'guest' }, client: guest });
    expect(hasLearnerProgress(guest.getState())).toBe(true);
    expect(await account.chooseGuestProgress('upload')).toMatchObject({ ok: false, code: 'INVALID_STATE' });
    await vi.waitFor(() => expect(server.sessions.size).toBe(0));
  });

  it('signs out on the device even when its stores refuse, and a fresh sign-in starts from the server', async () => {
    const server = new FakeAccountServer();
    const d = device(server);
    const account = d.start();
    await account.ready;
    await signIn(account, server);
    const { userId } = account.getSnapshot().state as { userId: string };
    server.online = false;
    await guestTransfer(account); // queued, never sent
    const store = d.stores.get(userId)!;
    const clear = store.clear.bind(store);
    store.clear = async () => { throw new Error('The disk is not available.'); };
    d.sessions.clear = async () => { throw new Error('The keychain is locked.'); };

    await account.signOut();
    expect(account.getSnapshot().state.kind).toBe('guest');
    expect(store.text).not.toBeNull(); // left behind by the failed clear

    store.clear = clear;
    server.online = true;
    expect(await signIn(account, server)).toEqual({ ok: true, value: { next: 'done' } });
    const client = account.getSnapshot().client;
    expect(client.getSyncState().queued).toBe(0); // the change the learner discarded is not sent
    await client.syncNow();
    expect(server.serverFor(EMAIL).version).toBe(1);
  });

  it('after the session ends, signing in as the same account keeps and sends the queued changes', async () => {
    const server = new FakeAccountServer();
    const account = device(server).start();
    await account.ready;
    await signIn(account, server);
    const client = account.getSnapshot().client;
    const generation = account.getSnapshot().generation;
    server.endSessions(EMAIL);
    await guestTransfer(account, 7_00);
    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'signed-out', queued: 1 });

    expect(await signIn(account, server)).toEqual({ ok: true, value: { next: 'done' } });
    expect(account.getSnapshot().client).toBe(client);
    expect(account.getSnapshot().generation).toBe(generation);
    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'synced', queued: 0 });
    expect(server.serverFor(EMAIL).version).toBe(2);
  });

  it('signing in as another account removes the first account\'s copy from the device', async () => {
    const server = new FakeAccountServer();
    const d = device(server);
    const account = d.start();
    await account.ready;
    await signIn(account, server);
    const first = (account.getSnapshot().state as { userId: string }).userId;
    await signIn(account, server, 'other@example.org');
    expect(account.getSnapshot().state).toMatchObject({ kind: 'signed-in', email: 'other@example.org' });
    expect(d.stores.get(first)!.text).toBeNull();
  });

  it('deletes the account only when the server confirms, then returns to the guest simulation', async () => {
    const server = new FakeAccountServer();
    const d = device(server);
    const account = d.start();
    await account.ready;
    await signIn(account, server);
    const { userId } = account.getSnapshot().state as { userId: string };

    server.online = false;
    expect(await account.deleteAccount()).toMatchObject({ ok: false, code: 'OFFLINE' });
    expect(account.getSnapshot().state.kind).toBe('signed-in');

    server.online = true;
    expect(await account.exportAccountData()).toMatchObject({ ok: true, value: expect.stringContaining('simulated') });
    expect(await account.deleteAccount()).toEqual({ ok: true, value: undefined });
    expect(server.accounts.size).toBe(0);
    expect(account.getSnapshot().state.kind).toBe('guest');
    expect(d.stores.get(userId)!.text).toBeNull();
    expect(d.sessions.session).toBeNull();
  });
});

describe('hasLearnerProgress', () => {
  it('ignores what happens without the learner, and counts from the last reset', async () => {
    let second = 0;
    const ticking = () => `2026-12-15T09:00:${String(second++).padStart(2, '0')}.000Z`;
    const api = new SimulationApi({ repository: new InMemoryRepository(), now: ticking });
    await api.ready;
    expect(hasLearnerProgress(api.getState())).toBe(false);
    await api.skipOnboarding();
    await api.updateSettings({ theme: 'dark' });
    expect(hasLearnerProgress(api.getState())).toBe(false);
    await api.startLesson('pf-gross-vs-net');
    expect(hasLearnerProgress(api.getState())).toBe(true);
    await api.resetSimulation();
    expect(hasLearnerProgress(api.getState())).toBe(false);
    await api.setPlannedIncome('2026-12', 4_100_00);
    expect(hasLearnerProgress(api.getState())).toBe(true);
    await api.resetSimulation();
    expect(hasLearnerProgress(api.getState())).toBe(false);
    await api.advanceClock('2026-12-20');
    expect(hasLearnerProgress(api.getState())).toBe(true);
  });
});
