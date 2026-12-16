/** Where the device keeps the signed-in session. The app shell will keep it in the OS keychain (BACKEND-DECISION.md §8). */
export interface StoredSession {
  format: 1;
  token: string;
  userId: string;
  email: string;
}

export interface SessionStore {
  load(): Promise<StoredSession | null>;
  save(session: StoredSession): Promise<void>;
  clear(): Promise<void>;
}

/** Reads a stored session, or null if the text is not one. */
export function parseSession(text: string | null): StoredSession | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<StoredSession>;
    if (value.format !== 1 || typeof value.token !== 'string' || typeof value.userId !== 'string' || typeof value.email !== 'string') return null;
    return { format: 1, token: value.token, userId: value.userId, email: value.email };
  } catch {
    return null;
  }
}

export class InMemorySessionStore implements SessionStore {
  session: StoredSession | null = null;
  async load() { return this.session; }
  async save(session: StoredSession) { this.session = session; }
  async clear() { this.session = null; }
}
