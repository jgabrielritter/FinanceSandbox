/** The on-device StateRepository: the browser's (or app webview's) localStorage. */
import { BACKUP_KEY, isStoredBackup, STORAGE_KEY, type StateRepository, type StoredBackup } from './repository';
import type { AppState } from '@/services/appState';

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
