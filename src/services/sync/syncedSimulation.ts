/**
 * The simulation for a signed-in learner, usable offline.
 *
 * - **Preview.** Every change runs at once on a local SimulationApi (the
 *   preview), so the app answers immediately and refuses what the engine
 *   refuses, exactly as in guest mode.
 * - **Outbox.** A change that altered the preview is queued as a command with a
 *   UUID. The outbox is saved with the last document the server confirmed, so
 *   queued changes survive the app closing.
 * - **Sync.** Commands go to the server in order. The server's reply is the
 *   record: its document replaces the preview, and anything still queued is
 *   replayed on top. A change the server refused is listed in `rejected`, and
 *   the preview loses it.
 *
 * A financial change uses the form's idempotency key (a UUID) as its command
 * id, which is also the ledger key on both sides, so a double submit is one
 * transaction on the device and on the server.
 */
import type { InvestAccount, Order, OrderRequest, TargetLine } from '@/domain/markets/orders';
import { InMemoryRepository, type StoredBackup } from '@/data/repository';
import { fail } from '@/domain/core/result';
import type { SimDate } from '@/domain/core/dates';
import type { Cents } from '@/domain/core/money';
import type { BudgetCategory, BudgetGroup } from '@/domain/budget/budget';
import type { ReconciliationReport } from '@/domain/ledger/ledger';
import type { DraftInput, ExerciseDraft } from '@/domain/learning/drafts';
import type { FirstPaycheckSubmission } from '@/domain/learning/exercises/firstPaycheck';
import type { CardPaydownSubmission } from '@/domain/learning/exercises/cardPaydown';
import type { PortfolioSubmission } from '@/domain/learning/exercises/portfolioChallenge';
import type { CardPaydownAttempt, FirstPaycheckAttempt, PortfolioAttempt } from '@/domain/learning/progress';
import type { AppState, Profile, Settings } from '../appState';
import type { ClockAdvanceSummary, OnboardingInput } from '../operations';
import { SimulationApi, type ApiResult, type BackupInfo, type LoadStatus, type TransactionResult } from '../simulationApi';
import type { SimulationClient } from '../simulationClient';
import { runCommand, type CommandArgs, type CommandName } from './commands';
import { MAX_COMMANDS_PER_SYNC, type OutboxCommand, type SyncResponse } from './contract';
import type { RejectedChange, SyncState } from './syncState';
import type { SyncTransport, TransportResult } from './transport';

/** Where the confirmed document and the outbox are kept on the device (one store per signed-in user). */
export interface SyncStore {
  load(): Promise<string | null>;
  save(text: string): Promise<void>;
  clear(): Promise<void>;
}

export class InMemorySyncStore implements SyncStore {
  text: string | null = null;
  async load(): Promise<string | null> {
    return this.text;
  }
  async save(text: string): Promise<void> {
    this.text = text;
  }
  async clear(): Promise<void> {
    this.text = null;
  }
}

/** What the store holds. Saved after every queued change and every reply. */
interface Snapshot {
  format: 1;
  userId: string;
  /** The server's version of `state`. */
  version: number;
  /** The last document the server confirmed. */
  state: AppState;
  backup: BackupInfo | null;
  outbox: OutboxCommand[];
  rejected: RejectedChange[];
  lastSyncedAt: string | null;
}

export interface SyncedSimulationOptions {
  userId: string;
  transport: SyncTransport;
  store: SyncStore;
  /** Injectable clock for tests. */
  now?: () => string;
  /** Command ids for changes that have no idempotency key. Defaults to crypto.randomUUID. */
  newId?: () => string;
  /** Send changes as they are made and retry on failure. Tests turn this off and call syncNow(). Default true. */
  autoSync?: boolean;
  /** Waits between automatic retries while offline; the last one repeats. */
  retryDelaysMs?: readonly number[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 15_000, 30_000, 60_000];
/** Refused changes kept for the learner to read. */
const MAX_REJECTED = 20;

type Listener = () => void;

export class SyncedSimulation implements SimulationClient {
  private readonly options: SyncedSimulationOptions;
  private readonly now: () => string;
  private readonly newId: () => string;
  private readonly autoSync: boolean;
  private readonly retryDelays: readonly number[];

  private preview: SimulationApi;
  private previewRepository: InMemoryRepository;
  private unsubscribePreview: () => void;
  private snapshot: Snapshot | null = null;
  private listeners = new Set<Listener>();
  private statusOverride: LoadStatus | null = { kind: 'loading' };
  private persistError: string | null = null;
  private sync: SyncState = { connection: 'syncing', queued: 0, lastSyncedAt: null, rejected: [] };
  /** Serializes changes to the preview and the snapshot. */
  private lock: Promise<unknown> = Promise.resolve();
  private flushing: Promise<void> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryCount = 0;
  private disposed = false;
  readonly ready: Promise<void>;

  constructor(options: SyncedSimulationOptions) {
    this.options = options;
    this.now = options.now ?? (() => new Date().toISOString());
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.autoSync = options.autoSync ?? true;
    this.retryDelays = options.retryDelaysMs?.length ? options.retryDelaysMs : DEFAULT_RETRY_DELAYS_MS;
    // Placeholder until the first document is in; the status stays 'loading' meanwhile.
    this.previewRepository = new InMemoryRepository();
    this.preview = new SimulationApi({ repository: this.previewRepository, now: this.now });
    this.unsubscribePreview = this.preview.subscribe(() => this.emit());
    this.ready = this.load();
  }

  // ----- Reading ----------------------------------------------------------

  getState = (): AppState => this.preview.getState();
  getStatus = (): LoadStatus => this.statusOverride ?? this.preview.getStatus();
  getPersistError = (): string | null => this.persistError;
  getBackupInfo = (): BackupInfo | null => this.snapshot?.backup ?? null;
  getSyncState = (): SyncState => this.sync;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  reconcile(): ReconciliationReport {
    return this.preview.reconcile();
  }

  exportData(): string {
    return this.preview.exportData();
  }

  /** The server's kept copy of earlier data. Throws when the server cannot be reached. */
  async exportBackup(): Promise<StoredBackup | null> {
    await this.ready;
    const reply = await this.options.transport.getBackup();
    if (reply.kind === 'ok') return reply.value;
    throw new Error(reply.message);
  }

  /** Forgets a refused change once the learner has seen it (all of them without an id). */
  dismissRejected(id?: string): void {
    if (!this.snapshot) return;
    this.snapshot = { ...this.snapshot, rejected: id ? this.snapshot.rejected.filter((r) => r.id !== id) : [] };
    void this.persist();
    this.updateSync({});
  }

  /** Stops retries, listeners and saving. Whatever the store already holds stays there until it is cleared. */
  dispose(): void {
    this.disposed = true;
    this.clearRetry();
    this.unsubscribePreview();
    this.listeners.clear();
  }

  // ----- Changes ----------------------------------------------------------

  deposit(input: CommandArgs['deposit'], key: string) { return this.change<TransactionResult>('deposit', input, key); }
  withdraw(input: CommandArgs['withdraw'], key: string) { return this.change<TransactionResult>('withdraw', input, key); }
  transfer(input: CommandArgs['transfer'], key: string) { return this.change<TransactionResult>('transfer', input, key); }
  recordIncome(input: CommandArgs['recordIncome'], key: string) { return this.change<TransactionResult>('recordIncome', input, key); }
  recordExpense(input: CommandArgs['recordExpense'], key: string) { return this.change<TransactionResult>('recordExpense', input, key); }
  payBill(input: CommandArgs['payBill'], key: string) { return this.change<TransactionResult>('payBill', input, key); }
  payCreditCard(input: CommandArgs['payCreditCard'], key: string) { return this.change<TransactionResult>('payCreditCard', input, key); }
  payLoan(input: CommandArgs['payLoan'], key: string) { return this.change<TransactionResult>('payLoan', input, key); }
  reverseTransaction(input: { transactionId: string; reason: string }, key: string) { return this.change<TransactionResult>('reverseTransaction', input, key); }
  cancelScheduled(transactionId: string) { return this.change<TransactionResult>('cancelScheduled', { transactionId }); }
  advanceClock(target: SimDate) { return this.change<ClockAdvanceSummary>('advanceClock', { target }); }

  openBrokerageAccount() { return this.change<void>('openBrokerageAccount', {}); }
  placeOrder(request: OrderRequest, key: string) { return this.change<Order>('placeOrder', request, key); }
  cancelOrder(orderId: string) { return this.change<Order>('cancelOrder', { orderId }); }
  setWatching(instrumentId: string, watching: boolean) { return this.change<void>('setWatching', { instrumentId, watching }); }
  setTargets(account: InvestAccount, lines: TargetLine[]) { return this.change<void>('setTargets', { account, lines }); }
  rebalance(account: InvestAccount, key: string) { return this.change<Order[]>('rebalance', { account }, key); }

  setBudgetLine(month: string, categoryId: string, amount: Cents) { return this.change<void>('setBudgetLine', { month, categoryId, amount }); }
  setPlannedIncome(month: string, amount: Cents) { return this.change<void>('setPlannedIncome', { month, amount }); }
  startBudgetPlan(month: string) { return this.change<void>('startBudgetPlan', { month }); }
  createBudgetCategory(input: { name: string; group: Extract<BudgetGroup, 'needs' | 'wants'> }) { return this.change<BudgetCategory>('createBudgetCategory', input); }

  startLesson(lessonId: string) { return this.change<void>('startLesson', { lessonId }); }
  answerLessonCheck(lessonId: string, optionId: string) { return this.change<{ correct: boolean; feedback: string }>('answerLessonCheck', { lessonId, optionId }); }
  completeLesson(lessonId: string) { return this.change<void>('completeLesson', { lessonId }); }
  recordMilestone(id: string) { return this.change<void>('recordMilestone', { id }); }
  submitFirstPaycheck(submission: FirstPaycheckSubmission, startedAt: string) { return this.change<FirstPaycheckAttempt>('submitFirstPaycheck', { submission, startedAt }); }
  submitCardPaydown(submission: CardPaydownSubmission, startedAt: string) { return this.change<CardPaydownAttempt>('submitCardPaydown', { submission, startedAt }); }
  submitPortfolio(submission: PortfolioSubmission, startedAt: string) { return this.change<PortfolioAttempt>('submitPortfolio', { submission, startedAt }); }
  saveExerciseDraft(exerciseId: string, draft: DraftInput) { return this.change<ExerciseDraft>('saveExerciseDraft', { exerciseId, draft }); }
  discardExerciseDraft(exerciseId: string) { return this.change<void>('discardExerciseDraft', { exerciseId }); }

  updateSettings(patch: Partial<Settings>) { return this.change<Settings>('updateSettings', patch); }
  completeOnboarding(input: OnboardingInput) { return this.change<void>('completeOnboarding', input); }
  skipOnboarding() { return this.change<void>('skipOnboarding', {}); }
  updateProfile(patch: Partial<Pick<Profile, 'displayName' | 'experienceLevel'>>) { return this.change<Profile>('updateProfile', patch); }
  deleteBackup() { return this.change<void>('deleteBackup', {}); }
  resetSimulation(options: { everything?: boolean } = {}) { return this.change<void>('resetSimulation', options); }

  /**
   * Runs a change on the preview and, if it changed anything, queues it.
   * A refusal from the preview is returned and nothing is queued: the server,
   * holding the same document plus the same queue, would refuse it too.
   */
  private async change<T>(name: CommandName, args: object, key?: string): Promise<ApiResult<T>> {
    await this.ready;
    if (this.disposed) return fail('INVALID_STATE', 'You signed out, so this change was not made.');
    const status = this.getStatus();
    if (status.kind === 'error' && status.blocking) return fail('INVALID_STATE', status.message);
    // Text with NUL cannot be stored by the server and would block the queue behind it.
    if (JSON.stringify(args).includes('\\u0000')) return fail('VALIDATION', 'Remove unusual characters from the text and try again.');
    const id = key && UUID.test(key) ? key : this.newId();
    const plainArgs = JSON.parse(JSON.stringify(args)) as unknown;

    const result = await this.exclusive(async () => {
      const snapshot = this.snapshot;
      if (!snapshot) return fail('INVALID_STATE', 'Your simulation has not loaded yet.');
      const savesBefore = this.previewRepository.saves;
      const outcome = await runCommand(this.preview, name, plainArgs, id);
      const changed = this.previewRepository.saves > savesBefore;
      // Deleting the backup changes only the server's copy, so it is sent even though the preview is unchanged.
      if (outcome.ok && (changed || name === 'deleteBackup')) {
        const clearsBackup = name === 'deleteBackup' || (name === 'resetSimulation' && (plainArgs as { everything?: boolean }).everything === true);
        this.snapshot = {
          ...snapshot,
          backup: clearsBackup ? null : snapshot.backup,
          outbox: [...snapshot.outbox, { id, name, args: plainArgs, clientRecordedAt: this.now() }],
        };
        await this.persist();
        this.updateSync({});
      }
      return outcome;
    });
    if (result.ok) this.kick();
    return result as ApiResult<T>;
  }

  // ----- Syncing ------------------------------------------------------------

  /** Sends queued changes now (or fetches the latest document if nothing is queued). */
  syncNow(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.clearRetry();
    this.flushing ??= this.flush().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private kick(): void {
    if (this.autoSync && !this.disposed) void this.syncNow();
  }

  private async flush(): Promise<void> {
    if (!this.snapshot) {
      await this.firstPull();
      return;
    }
    while (!this.disposed && this.snapshot) {
      const batch = this.snapshot.outbox.slice(0, MAX_COMMANDS_PER_SYNC);
      this.updateSync({ connection: 'syncing' });
      const reply = await this.options.transport.sync({ commands: batch, knownVersion: this.snapshot.version });
      if (reply.kind !== 'ok') {
        this.onFailure(reply);
        return;
      }
      this.retryCount = 0;
      const more = await this.exclusive(() => this.applyReply(reply.value));
      if (!more) return;
    }
  }

  /** First sign-in on this device: there is no copy yet, so the server's document is needed before anything shows. */
  private async firstPull(): Promise<void> {
    this.updateSync({ connection: 'syncing' });
    const reply = await this.options.transport.sync({ commands: [] });
    if (reply.kind !== 'ok') {
      this.statusOverride = {
        kind: 'error', reason: 'offline', blocking: true,
        message: reply.kind === 'unauthorized'
          ? 'Your session has ended. Sign in again to load your simulation.'
          : 'Your simulation is saved in your account, and this device has no copy yet. Connect to the internet to load it.',
      };
      this.onFailure(reply);
      this.emit();
      return;
    }
    const { status, state, version, backup } = reply.value;
    if (status.kind !== 'ready' || !state) {
      this.statusOverride = status.kind === 'error'
        ? { ...status, blocking: true }
        : { kind: 'error', reason: 'storage', blocking: true, message: 'The server could not load your simulation.' };
      this.updateSync({ connection: 'error', message: this.statusOverride.kind === 'error' ? this.statusOverride.message : undefined });
      this.emit();
      return;
    }
    await this.exclusive(async () => {
      this.snapshot = { format: 1, userId: this.options.userId, version, state, backup, outbox: [], rejected: [], lastSyncedAt: this.now() };
      await this.rebuildPreview();
      await this.persist();
      this.statusOverride = null;
      this.updateSync({ connection: 'synced', message: undefined });
    });
  }

  /** Takes in the server's reply. Returns true if queued changes remain to send. */
  private async applyReply(reply: SyncResponse): Promise<boolean> {
    const snapshot = this.snapshot!;
    const answers = new Map(reply.results.map((result) => [result.id, result]));
    const remaining: OutboxCommand[] = [];
    const rejected = [...snapshot.rejected];
    let blockedBy: string | undefined;
    let answered = 0;
    for (const command of snapshot.outbox) {
      const answer = answers.get(command.id);
      if (!answer) {
        remaining.push(command); // made after this batch left, or beyond its size
        continue;
      }
      if (!answer.ok && answer.error.code === 'UNKNOWN_COMMAND') {
        // The server is older than the app. Keep the change until the server is updated.
        remaining.push(command);
        blockedBy ??= 'Some changes need a newer server and are waiting on this device.';
        continue;
      }
      answered += 1;
      if (!answer.ok) rejected.push({ id: command.id, name: command.name, code: answer.error.code, message: answer.error.message, at: this.now() });
    }

    const serverReady = reply.status.kind === 'ready';
    const stillClearsBackup = remaining.some((c) => c.name === 'deleteBackup' || (c.name === 'resetSimulation' && (c.args as { everything?: boolean }).everything === true));
    const next: Snapshot = {
      ...snapshot,
      version: reply.state ? reply.version : snapshot.version,
      state: reply.state ?? snapshot.state,
      backup: stillClearsBackup ? null : reply.backup,
      outbox: remaining,
      rejected: rejected.slice(-MAX_REJECTED),
      lastSyncedAt: this.now(),
    };
    this.snapshot = next;
    if (reply.state || answered > 0) await this.rebuildPreview();
    await this.persist();
    if (!serverReady) {
      this.updateSync({ connection: 'error', message: reply.status.kind === 'error' ? reply.status.message : 'The server could not load your simulation.' });
      return false;
    }
    if (blockedBy) {
      this.updateSync({ connection: 'error', message: blockedBy });
      return false;
    }
    this.updateSync({ connection: remaining.length ? 'syncing' : 'synced', message: undefined, retryAt: undefined });
    return remaining.length > 0 && answered > 0;
  }

  private onFailure(reply: Exclude<TransportResult<unknown>, { kind: 'ok' }>): void {
    if (reply.kind === 'retry') {
      const delay = reply.retryAfterMs ?? this.retryDelays[Math.min(this.retryCount, this.retryDelays.length - 1)]!;
      this.retryCount += 1;
      const retryAt = new Date(Date.parse(this.now()) + delay).toISOString();
      this.updateSync({ connection: 'offline', message: reply.message, retryAt });
      if (this.autoSync && !this.disposed) {
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          void this.syncNow();
        }, delay);
      }
      return;
    }
    this.updateSync({ connection: reply.kind === 'unauthorized' ? 'signed-out' : 'error', message: reply.message, retryAt: undefined });
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  // ----- Loading and the preview ----------------------------------------------

  private async load(): Promise<void> {
    const cached = await this.readStore();
    if (!cached) {
      await this.firstPull();
      return;
    }
    await this.exclusive(async () => {
      this.snapshot = cached;
      await this.rebuildPreview();
      this.statusOverride = null;
      this.updateSync({ connection: cached.outbox.length ? 'syncing' : 'synced' });
    });
    this.kick(); // send what was queued last time, or pick up changes from other devices
  }

  private async readStore(): Promise<Snapshot | null> {
    let text: string | null;
    try {
      text = await this.options.store.load();
    } catch {
      return null;
    }
    if (!text) return null;
    try {
      const value = JSON.parse(text) as Partial<Snapshot>;
      if (value.format !== 1 || value.userId !== this.options.userId || !Array.isArray(value.outbox) || typeof value.version !== 'number' || !value.state) return null;
      return { rejected: [], lastSyncedAt: null, backup: null, ...value } as Snapshot;
    } catch {
      return null;
    }
  }

  /** The confirmed document with every queued change replayed on top. */
  private async rebuildPreview(): Promise<void> {
    const snapshot = this.snapshot!;
    const repository = new InMemoryRepository(JSON.stringify(snapshot.state));
    const engine = new SimulationApi({ repository, now: this.now });
    await engine.ready;
    for (const command of snapshot.outbox) {
      // A queued change the confirmed document no longer allows stays queued; the server's answer decides.
      await runCommand(engine, command.name, command.args, command.id).catch(() => undefined);
    }
    this.unsubscribePreview();
    this.preview = engine;
    this.previewRepository = repository;
    this.unsubscribePreview = engine.subscribe(() => this.emit());
    this.emit();
  }

  private async persist(): Promise<void> {
    // After dispose (sign-out, account deletion) the store is being cleared; never write it back.
    if (!this.snapshot || this.disposed) return;
    try {
      await this.options.store.save(JSON.stringify(this.snapshot));
      this.persistError = null;
    } catch (error) {
      this.persistError = error instanceof Error ? error.message : 'Could not save changes on this device';
    }
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.lock.then(work, work);
    this.lock = run.catch(() => undefined);
    return run;
  }

  private updateSync(patch: Partial<SyncState>): void {
    const snapshot = this.snapshot;
    const next: SyncState = {
      ...this.sync,
      ...patch,
      queued: snapshot?.outbox.length ?? 0,
      lastSyncedAt: snapshot?.lastSyncedAt ?? null,
      rejected: snapshot?.rejected ?? [],
    };
    if (next.connection !== 'offline') delete next.retryAt;
    if (next.connection === 'synced' || next.connection === 'syncing') delete next.message;
    this.sync = next;
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

