/**
 * Persistence boundary. The simulation engine never touches storage directly;
 * it talks to a StateRepository. The prototype uses browser localStorage; a
 * production backend can implement the same interface (or replace the whole
 * SimulationApi with an HTTP client) without changing domain code.
 */
import type { AppState } from '@/services/appState';

export interface StateRepository {
  /** Returns the raw persisted document, or null if none exists. */
  load(): Promise<unknown>;
  save(state: AppState): Promise<void>;
  clear(): Promise<void>;
}

export const STORAGE_KEY = 'finance-sandbox:state:v1';

export class LocalStorageRepository implements StateRepository {
  private readonly key: string;
  private readonly storage: Storage;

  constructor(key: string = STORAGE_KEY, storage: Storage = window.localStorage) {
    this.key = key;
    this.storage = storage;
  }

  async load(): Promise<unknown> {
    const raw = this.storage.getItem(this.key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return { corrupt: true };
    }
  }

  async save(state: AppState): Promise<void> {
    this.storage.setItem(this.key, JSON.stringify(state));
  }

  async clear(): Promise<void> {
    this.storage.removeItem(this.key);
  }
}

export class InMemoryRepository implements StateRepository {
  private value: string | null = null;
  saves = 0;

  constructor(initial?: unknown) {
    if (initial !== undefined) this.value = JSON.stringify(initial);
  }

  async load(): Promise<unknown> {
    return this.value === null ? null : (JSON.parse(this.value) as unknown);
  }

  async save(state: AppState): Promise<void> {
    this.saves += 1;
    this.value = JSON.stringify(state);
  }

  async clear(): Promise<void> {
    this.value = null;
  }
}
