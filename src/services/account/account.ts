/**
 * Who is using the app on this device, and which simulation the screens talk to.
 *
 * - **Guest:** no account; the simulation is saved on this device only (SimulationApi).
 * - **Signed in:** a SyncedSimulation for the account, sending changes to the server.
 *
 * Signing in when the guest simulation has progress asks what to do with it
 * first (`choosing`): move it to a new account, replace the account's
 * simulation with it, or leave it on the device and open the account's.
 * Signing out or deleting the account removes the account's copy from the
 * device and returns to the guest simulation.
 *
 * No React here: screens read it with useSyncExternalStore (app/AccountProvider).
 */
import type { AppState } from '../appState';
import type { TransportResult } from '../http';
import type { SimulationClient } from '../simulationClient';
import type { SyncStore } from '../sync/syncedSimulation';
import type { SyncTransport } from '../sync/transport';
import type { AccountApi, DevicePlatform } from './accountApi';
import { hasLearnerProgress } from './progress';
import type { SessionStore, StoredSession } from './sessionStore';

export type AccountState =
  | { kind: 'guest' }
  | { kind: 'signed-in'; userId: string; email: string }
  /**
   * Signed in, waiting for the learner to decide about the guest simulation's
   * progress. `accountHasProgress`: the account's simulation would be replaced
   * by an upload, on every device.
   */
  | { kind: 'choosing'; userId: string; email: string; accountHasProgress: boolean };

export interface AccountSnapshot {
  /** False when this build has no server address: only guest use is possible. */
  available: boolean;
  state: AccountState;
  /** The simulation the screens use. */
  client: SimulationClient;
  /** Changes whenever `client` is replaced, so the screens can start over with the new one. */
  generation: number;
}

/** A synced simulation as the account needs it: a SimulationClient it can stop. */
export type SyncedClient = SimulationClient & { dispose(): void };

export interface AccountOptions {
  /** null when the build has no server address. */
  api: AccountApi | null;
  sessions: SessionStore;
  /** The guest simulation, created once on first use. */
  guest: () => SimulationClient;
  /** The device store for one account's synced copy. */
  syncStore: (userId: string) => SyncStore;
  createSynced: (options: { userId: string; transport: SyncTransport; store: SyncStore }) => Promise<SyncedClient>;
  platform: DevicePlatform;
}

export type AccountResult<T = void> =
  | { ok: true; value: T }
  | { ok: false; code: string; message: string; field?: string; retry?: boolean };

/** `upload`: the guest simulation becomes the account's. `keep-on-device`: it stays as this device's guest simulation. */
export type GuestChoice = 'upload' | 'keep-on-device';

interface Pending {
  session: StoredSession;
  accountVersion: number;
  accountHasProgress: boolean;
}

type Listener = () => void;

const UNAVAILABLE: AccountResult<never> = { ok: false, code: 'UNAVAILABLE', message: 'Accounts are not available in this version of the app.' };

function failure(result: Exclude<TransportResult<unknown>, { kind: 'ok' }>): AccountResult<never> {
  if (result.kind === 'refused') return { ok: false, code: result.code, message: result.message, ...(result.field ? { field: result.field } : {}) };
  if (result.kind === 'unauthorized') return { ok: false, code: 'UNAUTHORIZED', message: result.message };
  return { ok: false, code: 'OFFLINE', message: result.message, retry: true };
}

export class Account {
  readonly ready: Promise<void>;
  private readonly options: AccountOptions;
  private guestClient: SimulationClient | null = null;
  private synced: SyncedClient | null = null;
  private session: StoredSession | null = null;
  private pending: Pending | null = null;
  private snapshot: AccountSnapshot;
  private listeners = new Set<Listener>();

  constructor(options: AccountOptions) {
    this.options = options;
    this.snapshot = { available: options.api !== null, state: { kind: 'guest' }, client: this.guest(), generation: 0 };
    this.ready = this.restore();
  }

  getSnapshot = (): AccountSnapshot => this.snapshot;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  // ----- Signing in ---------------------------------------------------------

  /** Emails a six-digit code to the address. */
  async startSignIn(email: string): Promise<AccountResult<{ expiresInMinutes: number }>> {
    const api = this.options.api;
    if (!api) return UNAVAILABLE;
    const result = await api.startSignIn(email.trim());
    return result.kind === 'ok' ? { ok: true, value: result.value } : failure(result);
  }

  /**
   * Checks the code. Signs in straight away, unless the guest simulation has
   * progress: then the state becomes `choosing` until `chooseGuestProgress`.
   * Signing in again as the same account (after the session ended) keeps the
   * device's copy and sends what it queued.
   */
  async verifySignIn(email: string, code: string): Promise<AccountResult<{ next: 'done' | 'choose' }>> {
    const api = this.options.api;
    if (!api) return UNAVAILABLE;
    const result = await api.verifySignIn(email.trim(), code.trim(), { platform: this.options.platform });
    if (result.kind !== 'ok') return failure(result);
    const session: StoredSession = { format: 1, token: result.value.token, userId: result.value.userId, email: email.trim().toLowerCase() };

    const current = this.session;
    if (current && current.userId === session.userId && this.synced) {
      // The same account again (its session had ended): keep the device copy, send what is queued.
      const kept = await this.keepSession(session);
      if (kept) return kept;
      this.session = session;
      this.set({ kind: 'signed-in', userId: session.userId, email: session.email });
      void this.synced.syncNow();
      return { ok: true, value: { next: 'done' } };
    }
    if (current) await this.leave(current, { tellServer: true }); // another account was signed in on this device

    const guest = this.guest();
    await guest.ready;
    const guestProgress = guest.getStatus().kind === 'ready' && hasLearnerProgress(guest.getState());
    if (!guestProgress) {
      const kept = await this.keepSession(session);
      if (kept) return kept;
      await this.enter(session, { fresh: true });
      return { ok: true, value: { next: 'done' } };
    }
    const learner = await api.getLearner(session.token);
    if (learner.kind !== 'ok') {
      await api.signOut(session.token);
      return failure(learner);
    }
    const accountHasProgress = learner.value.state === null || hasLearnerProgress(learner.value.state);
    this.pending = { session, accountVersion: learner.value.version, accountHasProgress };
    this.set({ kind: 'choosing', userId: session.userId, email: session.email, accountHasProgress });
    return { ok: true, value: { next: 'choose' } };
  }

  /**
   * What to do with the guest simulation's progress:
   * - `upload`: it becomes the account's simulation (replacing what the account
   *   had, on every device), and the guest simulation on this device starts over;
   * - `keep-on-device`: it stays as the guest simulation, and the account's opens.
   */
  async chooseGuestProgress(choice: GuestChoice): Promise<AccountResult> {
    const api = this.options.api;
    const pending = this.pending;
    if (!api || !pending) return { ok: false, code: 'INVALID_STATE', message: 'Sign in first.' };
    // Before anything moves: a device that cannot keep the session must not upload, then fail to open the account.
    const kept = await this.keepSession(pending.session);
    if (kept) {
      this.pending = null;
      return kept;
    }
    if (choice !== 'keep-on-device') {
      const guest = this.guest();
      const state: AppState = guest.getState();
      // A never-changed account (version 1) takes a plain import; anything else is a deliberate replacement of the version the learner saw.
      const result = await api.importSimulation(pending.session.token, state, pending.accountVersion > 1 ? { expectedVersion: pending.accountVersion } : undefined);
      if (result.kind !== 'ok') {
        if (result.kind === 'refused' && result.code === 'CONFLICT') {
          // The account changed meanwhile (another device): look again before overwriting anything.
          const learner = await api.getLearner(pending.session.token);
          await this.options.sessions.clear().catch(() => undefined);
          if (learner.kind === 'ok') {
            this.pending = { ...pending, accountVersion: learner.value.version, accountHasProgress: true };
            this.set({ kind: 'choosing', userId: pending.session.userId, email: pending.session.email, accountHasProgress: true });
          }
          return { ok: false, code: 'CONFLICT', message: 'Your account changed on another device while you were choosing. Check the choices again.' };
        }
        await this.options.sessions.clear().catch(() => undefined); // still choosing: not signed in on this device yet
        return failure(result);
      }
      // The simulation now lives in the account. The guest one starts over (keeping the learner's name, setup
      // and display settings, so signing out later does not mean setting up again), and is never uploaded twice.
      await guest.resetSimulation();
    }
    this.pending = null;
    await this.enter(pending.session, { fresh: true });
    return { ok: true, value: undefined };
  }

  /** Abandons a sign-in at the choice step: the device stays a guest, with its simulation untouched. */
  async cancelSignIn(): Promise<void> {
    const pending = this.pending;
    this.pending = null;
    if (pending) await this.options.api?.signOut(pending.session.token);
    this.set({ kind: 'guest' });
  }

  // ----- Signed in ------------------------------------------------------------

  /**
   * Signs out on this device: the account's copy and any changes not yet sent
   * are removed from it, and the guest simulation returns. Works offline; the
   * server is told when it can be reached.
   */
  async signOut(): Promise<void> {
    const session = this.session;
    if (!session) return;
    await this.leave(session, { tellServer: true });
    this.switchTo(this.guest(), { kind: 'guest' });
  }

  /** Deletes the account and its simulation on the server, then signs out here. Needs a connection. */
  async deleteAccount(): Promise<AccountResult> {
    const api = this.options.api;
    const session = this.session;
    if (!api || !session) return { ok: false, code: 'INVALID_STATE', message: 'Sign in first.' };
    const result = await api.deleteAccount(session.token);
    if (result.kind !== 'ok') return failure(result);
    await this.leave(session, { tellServer: false });
    this.switchTo(this.guest(), { kind: 'guest' });
    return { ok: true, value: undefined };
  }

  /** The server's export file for the account (what the server holds, not the device's unsent changes). */
  async exportAccountData(): Promise<AccountResult<string>> {
    const api = this.options.api;
    const session = this.session;
    if (!api || !session) return { ok: false, code: 'INVALID_STATE', message: 'Sign in first.' };
    const result = await api.exportData(session.token);
    return result.kind === 'ok' ? { ok: true, value: result.value } : failure(result);
  }

  // ----- Internals --------------------------------------------------------------

  private guest(): SimulationClient {
    this.guestClient ??= this.options.guest();
    return this.guestClient;
  }

  /**
   * Saves the session where the device keeps it (the OS keychain in the app).
   * If the device refuses, the sign-in is abandoned with a message rather than
   * leaving an account open that the next launch would not find.
   */
  private async keepSession(session: StoredSession): Promise<AccountResult<never> | null> {
    try {
      await this.options.sessions.save(session);
      return null;
    } catch (error) {
      void this.options.api?.signOut(session.token);
      this.pending = null;
      this.set(this.synced && this.session ? { kind: 'signed-in', userId: this.session.userId, email: this.session.email } : { kind: 'guest' });
      const reason = error instanceof Error ? ` (${error.message})` : '';
      return { ok: false, code: 'DEVICE_STORAGE', message: `This device would not keep you signed in${reason}. Nothing was changed. Try again, or keep using the app without an account.`, retry: true };
    }
  }

  private async restore(): Promise<void> {
    if (!this.options.api) return;
    const session = await this.options.sessions.load().catch(() => null);
    if (session) await this.enter(session);
  }

  /**
   * Opens the account's synced simulation. The session is already saved (keepSession, or restored from the device).
   * A fresh sign-in starts from what the server holds: a copy left by a sign-out the device could not finish is removed.
   */
  private async enter(session: StoredSession, { fresh = false } = {}): Promise<void> {
    const api = this.options.api!;
    if (fresh) await this.options.syncStore(session.userId).clear().catch(() => undefined);
    this.session = session;
    const client = await this.options.createSynced({
      userId: session.userId,
      transport: api.transport(async () => this.session?.token ?? null),
      store: this.options.syncStore(session.userId),
    });
    await client.ready; // the screens switch once there is something to show (or a reason there is not)
    this.synced = client;
    this.switchTo(client, { kind: 'signed-in', userId: session.userId, email: session.email });
  }

  /** Forgets an account on this device: stops its sync, clears its copy and the session. */
  private async leave(session: StoredSession, { tellServer }: { tellServer: boolean }): Promise<void> {
    this.synced?.dispose();
    this.synced = null;
    this.session = null;
    // Signing out always completes on the device. If a store refuses, the server still revokes the session
    // (a session left behind opens as "session ended"), and a fresh sign-in removes a copy left behind (enter).
    await this.options.syncStore(session.userId).clear().catch(() => undefined);
    await this.options.sessions.clear().catch(() => undefined);
    // Best effort: an unreachable server lets the session expire on its own.
    if (tellServer) void this.options.api?.signOut(session.token);
  }

  private switchTo(client: SimulationClient, state: AccountState): void {
    this.snapshot = { ...this.snapshot, client, state, generation: this.snapshot.generation + 1 };
    this.emit();
  }

  private set(state: AccountState): void {
    this.snapshot = { ...this.snapshot, state };
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
