/**
 * An in-process stand-in for the server's account routes, for fast UI and
 * controller tests: emailed codes (read back with `lastCode`), sessions,
 * import with the server's untouched-or-replace rule, export, deletion, and
 * one FakeSyncServer per account for sync. The real routes are exercised by
 * server/test/account.test.ts.
 */
import type { AccountApi, DevicePlatform, LearnerSummary, SignInSession } from '@/services/account/accountApi';
import type { AppState } from '@/services/appState';
import type { TransportResult } from '@/services/http';
import type { SyncTransport } from '@/services/sync/transport';
import { FakeSyncServer } from './fakeSyncServer';

const OFFLINE = { kind: 'retry', message: 'Finance Sandbox could not be reached. Check your connection and try again.' } as const;
const SIGNED_OUT = { kind: 'unauthorized', message: 'Sign in to continue.' } as const;

export class FakeAccountServer implements AccountApi {
  online = true;
  readonly accounts = new Map<string, { userId: string; server: FakeSyncServer }>();
  readonly sessions = new Map<string, string>();
  readonly platforms: DevicePlatform[] = [];
  private readonly codes = new Map<string, string>();
  private counter = 0;

  /** The code most recently emailed to the address. */
  lastCode(email: string): string {
    const code = this.codes.get(email.trim().toLowerCase());
    if (!code) throw new Error(`No code sent to ${email}`);
    return code;
  }

  /** The account's sync server (its document, versions and command log). */
  serverFor(email: string): FakeSyncServer {
    const account = this.accounts.get(email.trim().toLowerCase());
    if (!account) throw new Error(`No account for ${email}`);
    return account.server;
  }

  /** Creates an account directly, as if it had signed in on another device. */
  createAccount(email: string): FakeSyncServer {
    return this.account(email.trim().toLowerCase()).server;
  }

  async startSignIn(email: string): Promise<TransportResult<{ expiresInMinutes: number }>> {
    if (!this.online) return OFFLINE;
    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return { kind: 'refused', status: 400, code: 'BAD_REQUEST', message: 'Enter an email address like name@example.com.', field: 'email' };
    this.counter += 1;
    this.codes.set(address, String(100_000 + this.counter * 7_919).slice(0, 6));
    return { kind: 'ok', value: { expiresInMinutes: 10 } };
  }

  async verifySignIn(email: string, code: string, device: { platform: DevicePlatform }): Promise<TransportResult<SignInSession>> {
    if (!this.online) return OFFLINE;
    const address = email.trim().toLowerCase();
    if (!this.codes.has(address) || this.codes.get(address) !== code) {
      return { kind: 'unauthorized', message: 'That code is wrong or has expired. Check the latest email, or request a new code.' };
    }
    this.codes.delete(address);
    this.platforms.push(device.platform);
    const newAccount = !this.accounts.has(address);
    const { userId } = this.account(address);
    const token = `token-${(this.counter += 1)}`;
    this.sessions.set(token, userId);
    return { kind: 'ok', value: { token, userId, newAccount, expiresAt: '2027-03-15T00:00:00.000Z' } };
  }

  async signOut(token: string): Promise<TransportResult<null>> {
    if (!this.online) return OFFLINE;
    if (!this.sessions.delete(token)) return SIGNED_OUT;
    return { kind: 'ok', value: null };
  }

  /** Ends every session of the account (as if it expired), keeping the account. */
  endSessions(email: string): void {
    const { userId } = this.accounts.get(email.trim().toLowerCase())!;
    for (const [token, owner] of this.sessions) if (owner === userId) this.sessions.delete(token);
  }

  async getLearner(token: string): Promise<TransportResult<LearnerSummary>> {
    const found = this.byToken(token);
    if (found.kind !== 'ok') return found;
    const { server } = found.value;
    await server.engine.ready;
    return { kind: 'ok', value: { version: server.version, status: server.engine.getStatus(), state: structuredClone(server.engine.getState()) } };
  }

  async importSimulation(token: string, state: AppState, replace?: { expectedVersion: number }): Promise<TransportResult<{ version: number }>> {
    const found = this.byToken(token);
    if (found.kind !== 'ok') return found;
    const account = found.value;
    const untouched = account.server.version === 1;
    if (!untouched && !(replace && replace.expectedVersion === account.server.version)) {
      return { kind: 'refused', status: 409, code: 'CONFLICT', message: 'This account already has progress.' };
    }
    const version = account.server.version + 1;
    account.server = new FakeSyncServer({ saved: structuredClone(state) });
    account.server.version = version;
    return { kind: 'ok', value: { version } };
  }

  async exportData(token: string): Promise<TransportResult<string>> {
    const found = this.byToken(token);
    if (found.kind !== 'ok') return found;
    await found.value.server.engine.ready;
    return { kind: 'ok', value: found.value.server.engine.exportData() };
  }

  async deleteAccount(token: string): Promise<TransportResult<null>> {
    const found = this.byToken(token);
    if (found.kind !== 'ok') return found;
    for (const [email, account] of this.accounts) {
      if (account !== found.value) continue;
      this.accounts.delete(email);
      for (const [t, owner] of this.sessions) if (owner === account.userId) this.sessions.delete(t);
    }
    return { kind: 'ok', value: null };
  }

  transport(getToken: () => Promise<string | null>): SyncTransport {
    const resolve = async () => {
      const token = await getToken();
      return token ? this.byToken(token) : SIGNED_OUT;
    };
    return {
      sync: async (request) => {
        const found = await resolve();
        return found.kind === 'ok' ? found.value.server.sync(request) : found;
      },
      getBackup: async () => {
        const found = await resolve();
        return found.kind === 'ok' ? found.value.server.getBackup() : found;
      },
    };
  }

  private account(address: string) {
    let account = this.accounts.get(address);
    if (!account) {
      account = { userId: crypto.randomUUID(), server: new FakeSyncServer() };
      this.accounts.set(address, account);
    }
    return account;
  }

  private byToken(token: string): TransportResult<{ userId: string; server: FakeSyncServer }> {
    if (!this.online) return OFFLINE;
    const userId = this.sessions.get(token);
    const account = [...this.accounts.values()].find((a) => a.userId === userId);
    return account ? { kind: 'ok', value: account } : SIGNED_OUT;
  }
}
