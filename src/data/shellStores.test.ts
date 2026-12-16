import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { createAccount, shellStores } from '@/app/createAccount';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import type { Account, SyncedClient } from '@/services/account/account';
import { SimulationApi } from '@/services/simulationApi';
import { InMemoryRepository } from './repository';
import { FakeAccountServer } from '@/test/fakeAccountServer';
import { FakeShell } from '@/test/fakeShell';
import { BACKUP_FILE, devicePlatform, KeychainSessionStore, ShellFiles, ShellRepository, ShellSyncStore, STATE_FILE, syncFile } from './shellStores';
import { tauriBridge } from './tauriBridge';

const LAPTOP = { width: 1440, height: 900 };
const EMAIL = 'learner@example.org';

describe('ShellFiles', () => {
  it('lands writes to a file in the order they were made, even when the shell answers out of order', async () => {
    const shell = new FakeShell();
    // The first write takes longest: without ordering, the older text would land last.
    let calls = 0;
    shell.delay = () => [30, 1, 10][calls++] ?? 0;
    const files = new ShellFiles(shell);
    await Promise.all([files.write('state', 'first'), files.write('state', 'second'), files.write('state', 'third')]);
    expect(shell.log).toEqual(['write state first', 'write state second', 'write state third']);
    expect(shell.files.get('state')).toBe('third');
  });

  it('reads after the writes made before it, and lets different files proceed independently', async () => {
    const shell = new FakeShell();
    shell.delay = (_command, name) => (name === 'state' ? 20 : 0);
    const files = new ShellFiles(shell);
    const slow = files.write('state', 'saved');
    const read = files.read('state');
    await files.write('state-backup', 'backup');
    expect(shell.log).toEqual(['write state-backup backup']); // not held up by the slow file
    await slow;
    expect(await read).toBe('saved');
  });

  it('carries on after a failed call, and reports the failure to its caller', async () => {
    const shell = new FakeShell();
    const original = shell.write.bind(shell);
    let fail = true;
    shell.write = async (name, text) => {
      if (fail) {
        fail = false;
        throw new Error('The disk is full.');
      }
      return original(name, text);
    };
    const files = new ShellFiles(shell);
    const [first, second] = await Promise.allSettled([files.write('state', 'a'), files.write('state', 'b')]);
    expect(first).toMatchObject({ status: 'rejected', reason: new Error('The disk is full.') });
    expect(second.status).toBe('fulfilled');
    expect(shell.files.get('state')).toBe('b');
  });
});

describe('the shell stores', () => {
  it('keep the guest simulation and its backup in separate files, and ignore a backup they cannot read', async () => {
    const shell = new FakeShell();
    const repository = new ShellRepository(new ShellFiles(shell));
    const simulation = new SimulationApi({ repository: new InMemoryRepository(), now: () => '2026-12-15T09:00:00.000Z' });
    await simulation.ready;
    const state = simulation.getState();
    await repository.save(state);
    await repository.saveBackup({ savedAt: '2026-12-15T09:00:00.000Z', reason: 'upgraded', fromVersion: 1, content: '{"old":true}' });
    expect(JSON.parse(shell.files.get(STATE_FILE)!)).toEqual(state);
    expect(await repository.load()).toBe(shell.files.get(STATE_FILE));
    expect(await repository.loadBackup()).toMatchObject({ reason: 'upgraded', content: '{"old":true}' });
    await repository.clear();
    expect(shell.files.has(STATE_FILE)).toBe(false);
    expect(shell.files.has(BACKUP_FILE)).toBe(true);
    shell.files.set(BACKUP_FILE, 'not json');
    expect(await repository.loadBackup()).toBeNull();
    await repository.clearBackup();
    expect(shell.files.size).toBe(0);
  });

  it('name each account’s synced copy after its user id, in a name the shell accepts', async () => {
    const shell = new FakeShell();
    const userId = 'B0C2A3D4-1E2F-4A5B-8C9D-0E1F2A3B4C5D';
    const store = new ShellSyncStore(new ShellFiles(shell), userId);
    await store.save('{"queued":[]}');
    expect([...shell.files.keys()]).toEqual(['sync-b0c2a3d4-1e2f-4a5b-8c9d-0e1f2a3b4c5d']);
    expect(syncFile(userId)).toBe('sync-b0c2a3d4-1e2f-4a5b-8c9d-0e1f2a3b4c5d');
    expect(await store.load()).toBe('{"queued":[]}');
    await store.clear();
    expect(shell.files.size).toBe(0);
  });

  it('keep the session in the keychain slot and treat anything else there as no session', async () => {
    const shell = new FakeShell();
    const sessions = new KeychainSessionStore(shell);
    const session = { format: 1 as const, token: 't'.repeat(43), userId: 'u', email: EMAIL };
    await sessions.save(session);
    expect(JSON.parse(shell.keychain!)).toEqual(session);
    expect(await sessions.load()).toEqual(session);
    shell.keychain = 'garbage';
    expect(await sessions.load()).toBeNull();
    await sessions.clear();
    expect(shell.keychain).toBeNull();
  });

  it('name the platform, telling iPad from iPhone by the screen', () => {
    expect(devicePlatform('ios', { width: 393, height: 852 })).toBe('ios');
    expect(devicePlatform('ios', { width: 932, height: 430 })).toBe('ios'); // largest iPhone, landscape
    expect(devicePlatform('ios', { width: 744, height: 1133 })).toBe('ipados'); // iPad mini
    expect(devicePlatform('ios', { width: 1366, height: 1024 })).toBe('ipados');
    expect(devicePlatform('macos', LAPTOP)).toBe('macos');
    expect(devicePlatform('windows', LAPTOP)).toBe('windows');
    expect(devicePlatform('other', LAPTOP)).toBe('web-dev');
  });
});

describe('tauriBridge', () => {
  afterEach(() => clearMocks());

  it('calls the shell’s commands by their Rust names, with the arguments they take', async () => {
    const calls: Array<[string, unknown]> = [];
    mockIPC((command, payload) => {
      calls.push([command, payload]);
      if (command === 'store_read') return '{"saved":true}';
      if (command === 'device_platform') return 'windows';
      return null;
    });
    const bridge = tauriBridge();
    expect(await bridge.read('state')).toBe('{"saved":true}');
    await bridge.write('state', 'text');
    await bridge.remove('state-backup');
    await bridge.readSession();
    await bridge.writeSession('{"format":1}');
    await bridge.clearSession();
    expect(await bridge.platform()).toBe('windows');
    expect(calls).toEqual([
      ['store_read', { name: 'state' }],
      ['store_write', { name: 'state', text: 'text' }],
      ['store_remove', { name: 'state-backup' }],
      ['session_read', {}],
      ['session_write', { text: '{"format":1}' }],
      ['session_clear', {}],
      ['device_platform', {}],
    ]);
  });

  it('turns the shell’s refusal into an Error the stores can report', async () => {
    mockIPC(() => {
      throw 'The device could not read or write the app’s data: No space left on device';
    });
    await expect(tauriBridge().write('state', 'x')).rejects.toEqual(new Error('The device could not read or write the app’s data: No space left on device'));
  });
});

/** Stops a signed-in client's background sync (a guest client has nothing to stop). */
const stop = (account: Account) => (account.getSnapshot().client as Partial<SyncedClient>).dispose?.();

describe('an account in the installed app', () => {
  let account: Account | null = null;
  afterEach(() => {
    if (account) stop(account);
    account = null;
  });

  function start(shell: FakeShell, server: FakeAccountServer) {
    account = createAccount(shellStores(shell, shell.os, LAPTOP), server);
    return account;
  }

  it('keeps the guest simulation in a file, the session only in the keychain, and survives a restart', async () => {
    window.localStorage.clear();
    const shell = new FakeShell();
    const server = new FakeAccountServer();
    let current = start(shell, server);
    await current.ready;
    expect(current.getSnapshot().state.kind).toBe('guest');
    await current.getSnapshot().client.ready;
    expect(shell.files.has(STATE_FILE)).toBe(true);

    expect(await current.startSignIn(EMAIL)).toMatchObject({ ok: true });
    expect(await current.verifySignIn(EMAIL, server.lastCode(EMAIL))).toEqual({ ok: true, value: { next: 'done' } });
    const userId = server.accounts.get(EMAIL)!.userId;
    expect(JSON.parse(shell.keychain!)).toMatchObject({ format: 1, userId, email: EMAIL });
    expect(server.platforms).toEqual(['macos']);
    const transfer = await current.getSnapshot().client.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 25_00 }, crypto.randomUUID());
    expect(transfer.ok).toBe(true);
    await current.getSnapshot().client.syncNow();
    expect(shell.files.has(syncFile(userId))).toBe(true);
    expect(Object.keys(window.localStorage)).toEqual([]); // nothing in the web view's storage

    stop(current);
    current = start(shell, server); // the app is closed and opened again
    await current.ready;
    expect(current.getSnapshot().state).toMatchObject({ kind: 'signed-in', userId });

    await current.signOut();
    expect(shell.keychain).toBeNull();
    expect(shell.files.has(syncFile(userId))).toBe(false);
    expect(shell.files.has(STATE_FILE)).toBe(true); // the guest simulation stays
    expect(current.getSnapshot().state.kind).toBe('guest');
  });

  it('abandons a sign-in, signed out on the server too, when the keychain refuses the session', async () => {
    const shell = new FakeShell();
    shell.keychainRefuses = true;
    const server = new FakeAccountServer();
    const current = start(shell, server);
    await current.ready;
    await current.startSignIn(EMAIL);
    const result = await current.verifySignIn(EMAIL, server.lastCode(EMAIL));
    expect(result).toMatchObject({ ok: false, code: 'DEVICE_STORAGE', retry: true });
    expect(!result.ok && result.message).toMatch(/^This device would not keep you signed in \(User canceled the operation\.\)\. Nothing was changed\./);
    expect(current.getSnapshot().state.kind).toBe('guest');
    await vi.waitFor(() => expect(server.sessions.size).toBe(0));
  });
});
