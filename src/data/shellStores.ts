/**
 * The installed app's device storage (src-tauri, docs/technical/APP-SHELL.md):
 * - the guest simulation, its backup and each account's synced copy are files
 *   in the app's data folder, written whole or not at all;
 * - the signed-in session is in the OS keychain (Keychain on Apple platforms,
 *   Credential Manager on Windows), never in the web view's storage;
 * - the platform name sent at sign-in comes from the shell.
 *
 * The same interfaces as the browser's stores, so nothing above this file
 * knows which one it is using.
 */
import { isStoredBackup, type StateRepository, type StoredBackup } from './repository';
import type { DevicePlatform } from '@/services/account/accountApi';
import { parseSession, type SessionStore, type StoredSession } from '@/services/account/sessionStore';
import type { AppState } from '@/services/appState';
import type { SyncStore } from '@/services/sync/syncedSimulation';

/** What the shell offers the app. `tauriBridge` is the real one; tests use an in-memory one. */
export interface ShellBridge {
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
  readSession(): Promise<string | null>;
  writeSession(text: string): Promise<void>;
  clearSession(): Promise<void>;
  /** The operating system the app was built for. */
  platform(): Promise<string>;
}

/** File names in the app's data folder (`<name>.json`). */
export const STATE_FILE = 'state';
export const BACKUP_FILE = 'state-backup';
export const syncFile = (userId: string): string => `sync-${userId.toLowerCase()}`;

/**
 * Runs each file's reads and writes in the order the app asked for them. Calls
 * to the shell can finish out of order; without this, an older save could land
 * after a newer one.
 */
export class ShellFiles {
  private readonly bridge: ShellBridge;
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(bridge: ShellBridge) {
    this.bridge = bridge;
  }

  read(name: string): Promise<string | null> {
    return this.inOrder(name, () => this.bridge.read(name));
  }

  write(name: string, text: string): Promise<void> {
    return this.inOrder(name, () => this.bridge.write(name, text));
  }

  remove(name: string): Promise<void> {
    return this.inOrder(name, () => this.bridge.remove(name));
  }

  private inOrder<T>(name: string, work: () => Promise<T>): Promise<T> {
    const run = (this.queues.get(name) ?? Promise.resolve()).then(work, work);
    const settled = run.then(() => undefined, () => undefined);
    this.queues.set(name, settled);
    // Forget an idle queue, so a long session does not keep one per file ever touched.
    void settled.then(() => {
      if (this.queues.get(name) === settled) this.queues.delete(name);
    });
    return run;
  }
}

export class ShellRepository implements StateRepository {
  private readonly files: ShellFiles;

  constructor(files: ShellFiles) {
    this.files = files;
  }

  load(): Promise<string | null> {
    return this.files.read(STATE_FILE);
  }

  save(state: AppState): Promise<void> {
    return this.files.write(STATE_FILE, JSON.stringify(state));
  }

  clear(): Promise<void> {
    return this.files.remove(STATE_FILE);
  }

  async loadBackup(): Promise<StoredBackup | null> {
    const raw = await this.files.read(BACKUP_FILE);
    if (raw === null) return null;
    try {
      const parsed = JSON.parse(raw) as unknown;
      return isStoredBackup(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  saveBackup(backup: StoredBackup): Promise<void> {
    return this.files.write(BACKUP_FILE, JSON.stringify(backup));
  }

  clearBackup(): Promise<void> {
    return this.files.remove(BACKUP_FILE);
  }
}

export class ShellSyncStore implements SyncStore {
  private readonly files: ShellFiles;
  private readonly name: string;

  constructor(files: ShellFiles, userId: string) {
    this.files = files;
    this.name = syncFile(userId);
  }

  load(): Promise<string | null> {
    return this.files.read(this.name);
  }

  save(text: string): Promise<void> {
    return this.files.write(this.name, text);
  }

  clear(): Promise<void> {
    return this.files.remove(this.name);
  }
}

export class KeychainSessionStore implements SessionStore {
  private readonly bridge: ShellBridge;

  constructor(bridge: ShellBridge) {
    this.bridge = bridge;
  }

  async load(): Promise<StoredSession | null> {
    return parseSession(await this.bridge.readSession());
  }

  save(session: StoredSession): Promise<void> {
    return this.bridge.writeSession(JSON.stringify(session));
  }

  clear(): Promise<void> {
    return this.bridge.clearSession();
  }
}

/**
 * The platform name for the server's device list. iPhone and iPad run the same
 * build, so the screen tells them apart: the smallest iPad screen is 744
 * points across, the largest iPhone 440.
 */
export function devicePlatform(os: string, screen: { width: number; height: number }): DevicePlatform {
  if (os === 'ios') return Math.min(screen.width, screen.height) >= 744 ? 'ipados' : 'ios';
  if (os === 'macos' || os === 'windows') return os;
  return 'web-dev'; // a development build on another system
}
