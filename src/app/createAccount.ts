/**
 * The device's account, wired to the real stores and the server at
 * VITE_API_URL (without that address the build is guest-only).
 *
 * - In the installed app (src-tauri): simulations in files in the app's data
 *   folder, the session in the OS keychain, the real platform at sign-in.
 * - In a browser (development and tests): localStorage, platform `web-dev`.
 */
import type { StateRepository } from '@/data/repository';
import { LocalStorageRepository } from '@/data/localStorageRepository';
import { LocalStorageSessionStore } from '@/data/localStorageSessionStore';
import { LocalStorageSyncStore } from '@/data/localStorageSyncStore';
import { devicePlatform, KeychainSessionStore, ShellFiles, ShellRepository, ShellSyncStore, type ShellBridge } from '@/data/shellStores';
import { Account } from '@/services/account/account';
import { HttpAccountApi, type AccountApi, type DevicePlatform } from '@/services/account/accountApi';
import type { SessionStore } from '@/services/account/sessionStore';
import { SimulationApi } from '@/services/simulationApi';
import type { SyncStore } from '@/services/sync/syncedSimulation';

/** Where this device keeps the learner's data. */
export interface DeviceStores {
  kind: 'browser' | 'app';
  sessions: SessionStore;
  guestRepository: () => StateRepository;
  syncStore: (userId: string) => SyncStore;
  platform: DevicePlatform;
}

export function browserStores(): DeviceStores {
  return {
    kind: 'browser',
    sessions: new LocalStorageSessionStore(),
    guestRepository: () => new LocalStorageRepository(),
    syncStore: (userId) => new LocalStorageSyncStore(userId),
    platform: 'web-dev',
  };
}

export function shellStores(bridge: ShellBridge, os: string, screen: { width: number; height: number }): DeviceStores {
  const files = new ShellFiles(bridge); // one queue per file, shared by every store that uses it
  return {
    kind: 'app',
    sessions: new KeychainSessionStore(bridge),
    guestRepository: () => new ShellRepository(files),
    syncStore: (userId) => new ShellSyncStore(files, userId),
    platform: devicePlatform(os, screen),
  };
}

/** Tauri marks its web view with `isTauri` (the check @tauri-apps/api's isTauri() makes). */
export function inInstalledApp(): boolean {
  return (globalThis as { isTauri?: unknown }).isTauri === true;
}

/** The stores for wherever the app is running. The shell's bridge is loaded only inside the installed app. */
export async function deviceStores(): Promise<DeviceStores> {
  if (!inInstalledApp()) return browserStores();
  const { tauriBridge } = await import('@/data/tauriBridge');
  const bridge = tauriBridge();
  // The platform only labels the device in the account's device list; never let it stop the app from opening.
  const os = await bridge.platform().catch(() => 'other');
  return shellStores(bridge, os, window.screen);
}

/** The server's account routes at the build's address, or null for a guest-only build. */
export function accountApi(apiUrl: string | undefined = import.meta.env.VITE_API_URL): AccountApi | null {
  const baseUrl = apiUrl?.trim().replace(/\/+$/, '');
  return baseUrl ? new HttpAccountApi({ baseUrl }) : null;
}

export function createAccount(stores: DeviceStores, api: AccountApi | null = accountApi()): Account {
  return new Account({
    api,
    sessions: stores.sessions,
    guest: () => new SimulationApi({ repository: stores.guestRepository() }),
    syncStore: stores.syncStore,
    // Loaded only for signed-in learners, so guests do not download the sync code.
    createSynced: async (options) => new (await import('@/services/sync/syncedSimulation')).SyncedSimulation(options),
    platform: stores.platform,
  });
}
