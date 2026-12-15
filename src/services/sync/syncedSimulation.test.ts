import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import type { AppState } from '@/services/appState';
import { FakeSyncServer } from '@/test/fakeSyncServer';
import { InMemorySyncStore, SyncedSimulation, type SyncedSimulationOptions } from './syncedSimulation';

const USER = '0b4f9f3e-6a43-4f0f-9a43-1f0d2c7e5a10';
let tick = 0;
const now = () => new Date(Date.UTC(2026, 11, 15, 10, 0, tick++)).toISOString();

function balance(state: AppState, accountId: string): number {
  return state.ledger.projection.postedNet[accountId] ?? 0;
}

const clients: SyncedSimulation[] = [];
async function open(server: FakeSyncServer, store = new InMemorySyncStore(), options: Partial<SyncedSimulationOptions> = {}) {
  const client = new SyncedSimulation({ userId: USER, transport: server, store, now, autoSync: false, ...options });
  clients.push(client);
  await client.ready;
  return client;
}

afterEach(() => {
  for (const client of clients.splice(0)) client.dispose();
  vi.useRealTimers();
});

const transfer = (amount: number) => ({ fromAccountId: A.checking, toAccountId: A.savings, amount });

describe('SyncedSimulation', () => {
  it('loads the server document on first sign-in and keeps a copy on the device', async () => {
    const server = new FakeSyncServer();
    const store = new InMemorySyncStore();
    const client = await open(server, store);
    expect(client.getStatus()).toMatchObject({ kind: 'ready' });
    expect(client.getState().ledger).toEqual(server.engine.getState().ledger);
    expect(client.getSyncState()).toMatchObject({ connection: 'synced', queued: 0 });
    expect(JSON.parse(store.text!)).toMatchObject({ format: 1, userId: USER, version: 1, outbox: [] });
  });

  it('shows a change at once, queues it, and sends it with the form key as the command id', async () => {
    const server = new FakeSyncServer();
    const client = await open(server);
    const before = balance(client.getState(), A.savings);
    const key = crypto.randomUUID();

    const result = await client.transfer(transfer(25_00), key);
    expect(result.ok).toBe(true);
    expect(balance(client.getState(), A.savings) - before).toBe(25_00);
    expect(client.getSyncState()).toMatchObject({ connection: 'synced', queued: 1 });
    expect(balance(server.engine.getState(), A.savings)).toBe(before); // not sent yet

    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'synced', queued: 0 });
    expect(server.requests.at(-1)!.commands).toEqual([expect.objectContaining({ id: key, name: 'transfer', args: transfer(25_00) })]);
    expect(server.engine.getState().ledger.transactions.filter((t) => t.idempotencyKey === key)).toHaveLength(1);
    expect(client.getState().ledger).toEqual(server.engine.getState().ledger);
  });

  it('treats a double submit as one change on the device and on the server', async () => {
    const server = new FakeSyncServer();
    const client = await open(server);
    const key = crypto.randomUUID();
    await client.transfer(transfer(10_00), key);
    const second = await client.transfer(transfer(10_00), key);
    expect(second.ok && second.value.duplicate).toBe(true);
    expect(client.getSyncState().queued).toBe(1);
    await client.syncNow();
    // After the server's copy replaces the preview, the key is still recognised.
    const third = await client.transfer(transfer(10_00), key);
    expect(third.ok && third.value.duplicate).toBe(true);
    expect(client.getSyncState().queued).toBe(0);
    expect(server.engine.getState().ledger.transactions.filter((t) => t.idempotencyKey === key)).toHaveLength(1);
  });

  it('does not queue what the engine refuses', async () => {
    const server = new FakeSyncServer();
    const client = await open(server);
    const refused = await client.transfer(transfer(999_999_999_00), crypto.randomUUID());
    expect(refused).toMatchObject({ ok: false, error: { code: 'INSUFFICIENT_FUNDS' } });
    const nul = await client.updateProfile({ displayName: 'A\u0000B' });
    expect(nul).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(client.getSyncState().queued).toBe(0);
  });

  it('keeps working offline, survives a restart, and sends everything in order when back online', async () => {
    const server = new FakeSyncServer();
    const store = new InMemorySyncStore();
    const first = await open(server, store);
    const savings = balance(first.getState(), A.savings);
    server.mode = 'offline';

    // The second transfer is only possible after the first.
    await first.transfer(transfer(50_00), crypto.randomUUID());
    const drain = await first.transfer({ fromAccountId: A.savings, toAccountId: A.checking, amount: savings + 50_00 }, crypto.randomUUID());
    expect(drain.ok).toBe(true);
    await first.syncNow();
    expect(first.getSyncState()).toMatchObject({ connection: 'offline', queued: 2, message: 'The server could not be reached.' });
    first.dispose();

    // The app is closed and opened again, still offline: the queued changes are still shown.
    const second = await open(server, store);
    expect(second.getSyncState().queued).toBe(2);
    expect(balance(second.getState(), A.savings)).toBe(0);

    server.mode = 'online';
    await second.syncNow();
    expect(second.getSyncState()).toMatchObject({ connection: 'synced', queued: 0 });
    expect(server.requests.at(-1)!.commands.map((c) => c.name)).toEqual(['transfer', 'transfer']);
    expect(balance(server.engine.getState(), A.savings)).toBe(0);
    expect(second.getState().ledger).toEqual(server.engine.getState().ledger);
  });

  it('applies a change once when the reply was lost and the device sends it again', async () => {
    const server = new FakeSyncServer();
    const client = await open(server);
    const key = crypto.randomUUID();
    await client.transfer(transfer(5_00), key);
    server.mode = 'lose-reply';
    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'offline', queued: 1 });
    server.mode = 'online';
    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'synced', queued: 0, rejected: [] });
    expect(server.engine.getState().ledger.transactions.filter((t) => t.idempotencyKey === key)).toHaveLength(1);
  });

  it('picks up changes made on another device', async () => {
    const server = new FakeSyncServer();
    const client = await open(server);
    await server.otherDevice('updateSettings', { theme: 'dark' });
    await server.otherDevice('transfer', transfer(7_00));
    await client.syncNow();
    expect(server.requests.at(-1)).toMatchObject({ commands: [], knownVersion: 1 });
    expect(client.getState().settings.theme).toBe('dark');
    expect(client.getState().ledger).toEqual(server.engine.getState().ledger);
    // Nothing new: the reply carries no document and the preview is untouched.
    const state = client.getState();
    await client.syncNow();
    expect(client.getState()).toBe(state);
  });

  it('lists a change the server refused and corrects the preview', async () => {
    const server = new FakeSyncServer();
    const client = await open(server);
    const key = crypto.randomUUID();
    await client.transfer(transfer(5_00), key);
    await client.syncNow();
    const original = client.getState().ledger.transactions.find((t) => t.idempotencyKey === key)!;

    // Offline, this device reverses it; meanwhile another device reverses it first.
    server.mode = 'offline';
    const mine = await client.reverseTransaction({ transactionId: original.id, reason: 'Entered twice' }, crypto.randomUUID());
    expect(mine.ok).toBe(true);
    expect(await server.otherDevice('reverseTransaction', { transactionId: original.id, reason: 'Fixed on the laptop' })).toMatchObject({ ok: true });
    server.mode = 'online';
    await client.syncNow();

    const sync = client.getSyncState();
    expect(sync).toMatchObject({ connection: 'synced', queued: 0 });
    expect(sync.rejected).toEqual([expect.objectContaining({ name: 'reverseTransaction', code: 'ALREADY_REVERSED' })]);
    const reversals = client.getState().ledger.transactions.filter((t) => t.reversalOf === original.id);
    expect(reversals).toHaveLength(1);
    expect(client.getState().ledger).toEqual(server.engine.getState().ledger);
    client.dismissRejected();
    expect(client.getSyncState().rejected).toEqual([]);
  });

  it('replays changes made during a sync on top of the reply', async () => {
    const server = new FakeSyncServer();
    const client = await open(server);
    await client.transfer(transfer(1_00), crypto.randomUUID());
    const syncing = client.syncNow();
    const later = await client.updateSettings({ theme: 'dark' }); // made while the request is out
    expect(later.ok).toBe(true);
    await syncing;
    expect(client.getState().settings.theme).toBe('dark');
    expect(client.getSyncState().queued).toBe(0);
    expect(server.engine.getState().settings.theme).toBe('dark');
  });

  it('sends long queues in batches of 100', async () => {
    const server = new FakeSyncServer();
    const client = await open(server);
    server.mode = 'offline';
    for (let i = 0; i < 150; i += 1) await client.updateSettings({ theme: i % 2 ? 'dark' : 'light' });
    expect(client.getSyncState().queued).toBe(150);
    server.mode = 'online';
    await client.syncNow();
    const sent = server.requests.filter((r) => r.commands.length > 0).map((r) => r.commands.length);
    expect(sent.slice(-2)).toEqual([100, 50]);
    expect(client.getSyncState()).toMatchObject({ connection: 'synced', queued: 0 });
    expect(server.version).toBe(151);
  });

  it('keeps changes when the session ends or the server refuses the request', async () => {
    const server = new FakeSyncServer();
    const client = await open(server);
    await client.transfer(transfer(2_00), crypto.randomUUID());
    server.mode = 'unauthorized';
    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'signed-out', queued: 1 });
    server.mode = 'refused';
    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'error', queued: 1 });
  });

  it('keeps a change an older server does not know, and says why', async () => {
    const server = new FakeSyncServer();
    server.unknown.add('updateSettings');
    const client = await open(server);
    await client.updateSettings({ theme: 'dark' });
    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'error', queued: 1, message: expect.stringMatching(/newer server/) });
    server.unknown.clear();
    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'synced', queued: 0 });
  });

  it('sends a backup deletion even though the device has no backup', async () => {
    const server = new FakeSyncServer();
    const client = await open(server);
    await client.deleteBackup();
    expect(client.getSyncState().queued).toBe(1);
    expect(client.getBackupInfo()).toBeNull();
  });

  it('cannot load on a new device while offline, then loads when the connection returns', async () => {
    const server = new FakeSyncServer();
    server.mode = 'offline';
    const client = await open(server);
    expect(client.getStatus()).toMatchObject({ kind: 'error', reason: 'offline', blocking: true });
    expect(client.getSyncState().connection).toBe('offline');
    expect(await client.skipOnboarding()).toMatchObject({ ok: false, error: { code: 'INVALID_STATE' } });

    server.mode = 'online';
    const seen = vi.fn();
    client.subscribe(seen);
    await client.syncNow();
    expect(client.getStatus()).toMatchObject({ kind: 'ready' });
    expect(seen).toHaveBeenCalled();
  });

  it('ignores a stored copy that belongs to someone else', async () => {
    const server = new FakeSyncServer();
    const store = new InMemorySyncStore();
    const other = new SyncedSimulation({ userId: 'someone-else', transport: server, store, now, autoSync: false });
    clients.push(other);
    await other.ready;
    server.mode = 'offline';
    await other.updateSettings({ theme: 'dark' });
    const mine = await open(server, store);
    expect(mine.getStatus()).toMatchObject({ kind: 'error', reason: 'offline' });
  });

  it('retries on its own with growing waits, and sends new changes straight away', async () => {
    vi.useFakeTimers();
    const server = new FakeSyncServer();
    const client = await open(server, new InMemorySyncStore(), { autoSync: true, retryDelaysMs: [1_000, 4_000] });
    server.mode = 'offline';
    await client.transfer(transfer(3_00), crypto.randomUUID());
    await vi.advanceTimersByTimeAsync(0);
    expect(client.getSyncState()).toMatchObject({ connection: 'offline', queued: 1 });
    expect(client.getSyncState().retryAt).toBeDefined();

    await vi.advanceTimersByTimeAsync(1_000); // first retry, still offline: next wait is 4 s
    const attempts = server.requests.length;
    server.mode = 'online';
    await vi.advanceTimersByTimeAsync(3_000);
    expect(server.requests.length).toBe(attempts);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(client.getSyncState()).toMatchObject({ connection: 'synced', queued: 0 });

    await client.updateSettings({ theme: 'dark' });
    await vi.advanceTimersByTimeAsync(0);
    expect(server.engine.getState().settings.theme).toBe('dark');
  });

  it('fetches the backup from the server and says so when it cannot', async () => {
    const server = new FakeSyncServer();
    const client = await open(server);
    expect(await client.exportBackup()).toBeNull();
    server.mode = 'offline';
    await expect(client.exportBackup()).rejects.toThrow(/could not be reached/);
  });
});
