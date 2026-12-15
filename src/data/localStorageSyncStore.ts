/**
 * Keeps a signed-in learner's confirmed document and outbox in localStorage,
 * under a key per user, so one person's queued changes are never sent as
 * another's. The app shell will replace this with file storage
 * (docs/technical/BACKEND-DECISION.md §8); the interface stays the same.
 */
import type { SyncStore } from '@/services/sync/syncedSimulation';

export const SYNC_KEY_PREFIX = 'finance-sandbox:sync:v1:';

export class LocalStorageSyncStore implements SyncStore {
  private readonly key: string;
  private readonly storage: Storage;

  constructor(userId: string, storage: Storage = window.localStorage) {
    this.key = `${SYNC_KEY_PREFIX}${userId}`;
    this.storage = storage;
  }

  async load(): Promise<string | null> {
    return this.storage.getItem(this.key);
  }

  async save(text: string): Promise<void> {
    this.storage.setItem(this.key, text);
  }

  async clear(): Promise<void> {
    this.storage.removeItem(this.key);
  }
}
