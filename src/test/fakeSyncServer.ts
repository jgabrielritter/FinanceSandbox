/**
 * An in-process stand-in for the API server's sync endpoint, for fast client
 * tests. It keeps the server's rules (the engine runs every command; each
 * command id is answered once and then replayed; the version counts changes)
 * and can go offline, end the session, or lose a reply. The real server is
 * exercised by server/test/client.test.ts.
 */
import { InMemoryRepository, type StoredBackup } from '@/data/repository';
import { SimulationApi } from '@/services/simulationApi';
import { SCHEMA_VERSION } from '@/services/appState';
import { isCommandName, runCommand, type CommandName } from '@/services/sync/commands';
import type { CommandOutcome, SyncRequest, SyncResponse } from '@/services/sync/contract';
import type { SyncTransport, TransportResult } from '@/services/sync/transport';

type Mode = 'online' | 'offline' | 'unauthorized' | 'refused' | 'lose-reply';

export class FakeSyncServer implements SyncTransport {
  readonly repository: InMemoryRepository;
  readonly engine: SimulationApi;
  version = 1;
  mode: Mode = 'online';
  /** Command names this server does not know (an older server). */
  unknown = new Set<string>();
  readonly requests: SyncRequest[] = [];
  private readonly log = new Map<string, { name: string; args: string; outcome: CommandOutcome }>();

  /** `saved` is the learner's document as the server holds it before the first request (default: a new account). */
  constructor({ now = () => '2026-12-15T09:00:00.000Z', saved }: { now?: () => string; saved?: unknown } = {}) {
    this.repository = new InMemoryRepository(saved);
    this.engine = new SimulationApi({ repository: this.repository, now });
  }

  async sync(request: SyncRequest): Promise<TransportResult<SyncResponse>> {
    await this.engine.ready;
    this.requests.push(structuredClone(request));
    if (this.mode === 'offline') return { kind: 'retry', message: 'The server could not be reached.' };
    if (this.mode === 'unauthorized') return { kind: 'unauthorized', message: 'Your session has ended. Sign in again.' };
    if (this.mode === 'refused') return { kind: 'refused', status: 400, code: 'BAD_REQUEST', message: 'body.commands[0].id: has an unexpected format' };

    const results: CommandOutcome[] = [];
    for (const command of request.commands) {
      const args = JSON.stringify(command.args);
      const logged = this.log.get(command.id);
      if (logged) {
        results.push(logged.name === command.name && logged.args === args
          ? { ...logged.outcome, replayed: true }
          : { id: command.id, ok: false, error: { code: 'IDEMPOTENCY_CONFLICT', message: 'Reused id' }, replayed: false, version: this.version });
        continue;
      }
      if (!isCommandName(command.name) || this.unknown.has(command.name)) {
        results.push({ id: command.id, ok: false, error: { code: 'UNKNOWN_COMMAND', message: `Unknown command ${command.name}` }, replayed: false, version: this.version });
        continue;
      }
      const result = await this.apply(command.name, command.args, command.id);
      const outcome: CommandOutcome = result.ok
        ? { id: command.id, ok: true, value: result.value ?? null, replayed: false, version: this.version }
        : { id: command.id, ok: false, error: result.error, replayed: false, version: this.version };
      this.log.set(command.id, { name: command.name, args, outcome });
      results.push(outcome);
    }
    // The reply is built and the commands are applied, then (optionally) lost on the way back.
    if (this.mode === 'lose-reply') return { kind: 'retry', message: 'The connection dropped.' };
    const response: SyncResponse = {
      results, version: this.version, schemaVersion: SCHEMA_VERSION, status: this.engine.getStatus(), backup: this.engine.getBackupInfo(),
    };
    if (request.knownVersion !== this.version) response.state = structuredClone(this.engine.getState());
    return { kind: 'ok', value: response };
  }

  async getBackup(): Promise<TransportResult<StoredBackup | null>> {
    if (this.mode !== 'online') return { kind: 'retry', message: 'The server could not be reached.' };
    return { kind: 'ok', value: await this.engine.exportBackup() };
  }

  /** A change made on another device (it reaches the server directly). */
  async otherDevice(name: CommandName, args: unknown, id: string = crypto.randomUUID()) {
    await this.engine.ready;
    return this.apply(name, args, id);
  }

  private async apply(name: CommandName, args: unknown, id: string) {
    const before = this.repository.saves;
    const result = await runCommand(this.engine, name, args, id);
    if (this.repository.saves > before) this.version += 1;
    return result;
  }
}
