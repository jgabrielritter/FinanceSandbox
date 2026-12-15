/**
 * Loading, changing and saving a learner's simulation document.
 *
 * Each request runs the app's own SimulationApi over the stored document,
 * inside one transaction that holds the learner's row lock, so changes for
 * one learner happen one at a time and in order. The engine writes into a
 * DocumentSession (a StateRepository that only remembers what was saved);
 * this module then writes to Postgres itself, so a database error fails the
 * request instead of being swallowed the way an on-device save error is.
 */
import type { StateRepository, StoredBackup, BackupReason } from '@/data/repository';
import { SimulationApi, type BackupInfo, type LoadStatus } from '@/services/simulationApi';
import { SCHEMA_VERSION, type AppState } from '@/services/appState';
import { createInitialState } from '@/services/operations';
import type { Db, Tx } from './db';
import { HttpError } from './http';

/** Largest document the server stores (characters of JSON). About eight times a three-year simulation. */
export const MAX_DOCUMENT_CHARS = 4_000_000;

export class DocumentSession implements StateRepository {
  private text: string | null;
  private backup: StoredBackup | null;
  saves = 0;
  backupChanged = false;

  constructor(text: string | null, backup: StoredBackup | null) {
    this.text = text;
    this.backup = backup;
  }

  async load(): Promise<string | null> {
    return this.text;
  }

  async save(state: AppState): Promise<void> {
    this.text = JSON.stringify(state);
    this.saves += 1;
  }

  /** Only called by a full reset, which saves a fresh document straight after. */
  async clear(): Promise<void> {}

  async loadBackup(): Promise<StoredBackup | null> {
    return this.backup;
  }

  async saveBackup(backup: StoredBackup): Promise<void> {
    this.backup = backup;
    this.backupChanged = true;
  }

  async clearBackup(): Promise<void> {
    this.backup = null;
    this.backupChanged = true;
  }

  currentText(): string | null {
    return this.text;
  }

  currentBackup(): StoredBackup | null {
    return this.backup;
  }
}

export interface StoredDocument {
  schemaVersion: number;
  version: number;
  stateText: string;
  origin: 'server' | 'imported';
  backup: StoredBackup | null;
}

/** Reads the learner's document and locks it until the transaction ends. */
export async function lockDocument(tx: Tx, userId: string): Promise<StoredDocument> {
  const [row] = await tx<{ schema_version: number; version: number; state_text: string; origin: 'server' | 'imported' }[]>`
    select schema_version, version, state::text as state_text, origin
    from learner_documents where user_id = ${userId} for update`;
  if (!row) throw new HttpError('NOT_FOUND', 'No simulation exists for this account.');
  const [backup] = await tx<{ reason: BackupReason; from_version: number | null; content: string; saved_at: Date }[]>`
    select reason, from_version, content, saved_at from document_backups where user_id = ${userId}`;
  return {
    schemaVersion: row.schema_version,
    version: row.version,
    stateText: row.state_text,
    origin: row.origin,
    backup: backup ? { reason: backup.reason, fromVersion: backup.from_version, content: backup.content, savedAt: backup.saved_at.toISOString() } : null,
  };
}

export interface Engine {
  api: SimulationApi;
  session: DocumentSession;
  /** Bumped by one for each command that changed the document. */
  version: number;
  readonly loadedVersion: number;
  origin: 'server' | 'imported';
}

export async function openEngine(doc: StoredDocument, now: () => string): Promise<Engine> {
  const session = new DocumentSession(doc.stateText, doc.backup);
  const api = new SimulationApi({ repository: session, now });
  await api.ready;
  // Upgrading a document saved by an earlier server release counts as a change.
  const version = session.saves > 0 ? doc.version + 1 : doc.version;
  return { api, session, version, loadedVersion: doc.version, origin: doc.origin };
}

/** Runs `change` and returns whether it changed the document (and bumps the version if so). */
export async function track<T>(engine: Engine, change: () => Promise<T>): Promise<{ value: T; changed: boolean }> {
  const before = engine.session.saves;
  const value = await change();
  const changed = engine.session.saves > before;
  if (changed) engine.version += 1;
  return { value, changed };
}

/** Drops what the engine saved during this request, for a handler that wrote the document itself. */
export function discardChanges(engine: Engine): void {
  engine.version = engine.loadedVersion;
  engine.session.backupChanged = false;
}

/** Writes what the engine saved during this request, if anything. */
export async function saveEngine(tx: Tx, userId: string, engine: Engine): Promise<void> {
  if (engine.version !== engine.loadedVersion) {
    const text = engine.session.currentText();
    if (text === null) throw new Error('The engine saved no document');
    if (text.length > MAX_DOCUMENT_CHARS) {
      throw new HttpError('PAYLOAD_TOO_LARGE', 'This simulation has grown past the size the server stores. Reset it or remove old attempts.');
    }
    await tx`
      update learner_documents
      set state = ${text}::text::jsonb, schema_version = ${SCHEMA_VERSION}, version = ${engine.version}, updated_at = now()
      where user_id = ${userId}`;
  }
  if (engine.session.backupChanged) {
    const backup = engine.session.currentBackup();
    if (backup) {
      await tx`
        insert into document_backups (user_id, reason, from_version, content, saved_at)
        values (${userId}, ${backup.reason}, ${backup.fromVersion}, ${backup.content}, ${backup.savedAt})
        on conflict (user_id) do update set reason = excluded.reason, from_version = excluded.from_version, content = excluded.content, saved_at = excluded.saved_at`;
    } else {
      await tx`delete from document_backups where user_id = ${userId}`;
    }
  }
}

/** Opens the learner's document under lock, runs `work`, saves what changed, commits. */
export async function withLearner<T>(sql: Db, userId: string, now: () => string, work: (engine: Engine, tx: Tx) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    const engine = await openEngine(await lockDocument(tx, userId), now);
    const result = await work(engine, tx);
    await saveEngine(tx, userId, engine);
    return result;
  }) as Promise<T>;
}

/** The seed simulation every new account starts with (fictional accounts and money). */
export async function createLearnerDocument(tx: Tx, userId: string, now: string): Promise<void> {
  const state = createInitialState(now);
  await tx`
    insert into learner_documents (user_id, schema_version, version, state)
    values (${userId}, ${SCHEMA_VERSION}, 1, ${JSON.stringify(state)}::text::jsonb)`;
}

export interface LearnerView {
  version: number;
  schemaVersion: number;
  status: LoadStatus;
  /** Null when the document could not be loaded (see status). */
  state: AppState | null;
  backup: BackupInfo | null;
  origin: 'server' | 'imported';
}

export function view(engine: Engine): LearnerView {
  const status = engine.api.getStatus();
  return {
    version: engine.version,
    schemaVersion: SCHEMA_VERSION,
    status,
    state: status.kind === 'ready' ? engine.api.getState() : null,
    backup: engine.api.getBackupInfo(),
    origin: engine.origin,
  };
}

/**
 * Checks an uploaded document (progress made on a device before signing in)
 * with the engine's own load path: upgrade if older, refuse if newer or
 * unreadable, and rebuild and verify every balance from the ledger.
 */
export async function checkUpload(document: unknown, now: () => string): Promise<AppState> {
  const inner = typeof document === 'object' && document !== null && 'notice' in document && 'state' in document
    ? (document as { state: unknown }).state // an export file from the app
    : document;
  const session = new DocumentSession(JSON.stringify(inner), null);
  const api = new SimulationApi({ repository: session, now });
  await api.ready;
  const status = api.getStatus();
  if (status.kind === 'error') throw new HttpError('UNPROCESSABLE', status.message, { details: { reason: status.reason } });
  if (status.kind !== 'ready' || !status.restored || status.discardedUnreadable) {
    throw new HttpError('UNPROCESSABLE', 'This file is not a Finance Sandbox simulation.', { details: { reason: 'unreadable' } });
  }
  return api.getState();
}
