/**
 * Keeps the session in localStorage until the app shell provides the OS
 * keychain (BACKEND-DECISION.md §8, KNOWN-ISSUES). The token is the only secret
 * the app holds; the server stores only its hash and can revoke it.
 */
import { parseSession, type SessionStore, type StoredSession } from '@/services/account/sessionStore';

export const SESSION_KEY = 'finance-sandbox:session:v1';

export class LocalStorageSessionStore implements SessionStore {
  private readonly storage: Storage;

  constructor(storage: Storage = window.localStorage) {
    this.storage = storage;
  }

  async load(): Promise<StoredSession | null> {
    return parseSession(this.storage.getItem(SESSION_KEY));
  }

  async save(session: StoredSession): Promise<void> {
    this.storage.setItem(SESSION_KEY, JSON.stringify(session));
  }

  async clear(): Promise<void> {
    this.storage.removeItem(SESSION_KEY);
  }
}
