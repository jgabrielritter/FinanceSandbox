/**
 * Persistence boundary. The simulation engine never touches storage directly;
 * it talks to a StateRepository. The prototype uses browser localStorage; a
 * production backend can implement the same interface (or replace the whole
 * SimulationApi with an HTTP client) without changing domain code.
 *
 * The repository stores text. Parsing, version checks and upgrades happen in
 * the SimulationApi (see services/migrations), so a repository never has to
 * understand the document it holds and can hand back unreadable data as-is
 * for backup.
 */
import type { AppState } from '@/services/appState';

/** Why a copy of earlier saved data was kept. */
export type BackupReason =
  /** Saved by an earlier version and upgraded; this is the data as it was before the upgrade. */
  | 'upgraded'
  /** Could not be read (not JSON, or not a Finance Sandbox save); a fresh simulation was started. */
  | 'unreadable'
  /** Saved by a newer release of the app. */
  | 'newer-version'
  /** An upgrade step failed. */
  | 'upgrade-failed';

export interface StoredBackup {
  savedAt: string;
  reason: BackupReason;
  /** `schemaVersion` of the backed-up data, when it had one. */
  fromVersion: number | null;
  /** The saved data exactly as it was read, so nothing is lost even if it is not valid JSON. */
  content: string;
}

export interface StateRepository {
  /** Returns the saved document as text, or null if none exists. */
  load(): Promise<string | null>;
  save(state: AppState): Promise<void>;
  /** Removes the saved document (not the backup). */
  clear(): Promise<void>;
  /** One backup slot: saving replaces any earlier backup. */
  loadBackup(): Promise<StoredBackup | null>;
  saveBackup(backup: StoredBackup): Promise<void>;
  clearBackup(): Promise<void>;
}

/** The `v1` suffix is part of the key's name, not the schema version (that is `schemaVersion` inside the data). */
export const STORAGE_KEY = 'finance-sandbox:state:v1';
export const BACKUP_KEY = 'finance-sandbox:state:backup';

export function isStoredBackup(value: unknown): value is StoredBackup {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<StoredBackup>;
  return typeof v.savedAt === 'string' && typeof v.reason === 'string' && typeof v.content === 'string' && (v.fromVersion === null || typeof v.fromVersion === 'number');
}

export class LocalStorageRepository implements StateRepository {
  private readonly key: string;
  private readonly backupKey: string;
  private readonly storage: Storage;

  constructor(key: string = STORAGE_KEY, storage: Storage = window.localStorage, backupKey: string = BACKUP_KEY) {
    this.key = key;
    this.storage = storage;
    this.backupKey = backupKey;
  }

  async load(): Promise<string | null> {
    return this.storage.getItem(this.key);
  }

  async save(state: AppState): Promise<void> {
    this.storage.setItem(this.key, JSON.stringify(state));
  }

  async clear(): Promise<void> {
    this.storage.removeItem(this.key);
  }

  async loadBackup(): Promise<StoredBackup | null> {
    const raw = this.storage.getItem(this.backupKey);
    if (raw === null) return null;
    try {
      const parsed = JSON.parse(raw) as unknown;
      return isStoredBackup(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  async saveBackup(backup: StoredBackup): Promise<void> {
    this.storage.setItem(this.backupKey, JSON.stringify(backup));
  }

  async clearBackup(): Promise<void> {
    this.storage.removeItem(this.backupKey);
  }
}

export class InMemoryRepository implements StateRepository {
  private value: string | null = null;
  private backup: StoredBackup | null = null;
  saves = 0;

  /** `initial` is stored as JSON; pass a string to store exact text (for unreadable-data tests). */
  constructor(initial?: unknown) {
    if (typeof initial === 'string') this.value = initial;
    else if (initial !== undefined) this.value = JSON.stringify(initial);
  }

  async load(): Promise<string | null> {
    return this.value;
  }

  /** The saved document parsed, for assertions. */
  peek(): unknown {
    return this.value === null ? null : (JSON.parse(this.value) as unknown);
  }

  async save(state: AppState): Promise<void> {
    this.saves += 1;
    this.value = JSON.stringify(state);
  }

  async clear(): Promise<void> {
    this.value = null;
  }

  async loadBackup(): Promise<StoredBackup | null> {
    return this.backup;
  }

  async saveBackup(backup: StoredBackup): Promise<void> {
    this.backup = backup;
  }

  async clearBackup(): Promise<void> {
    this.backup = null;
  }
}
