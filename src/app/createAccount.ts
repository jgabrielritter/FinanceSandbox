/**
 * The device's account, wired to the real stores: guest data and the synced
 * copy in localStorage (the app shell will move both to files and the session
 * to the keychain), and the server at VITE_API_URL. Without that address the
 * build is guest-only.
 */
import { LocalStorageRepository } from '@/data/localStorageRepository';
import { LocalStorageSessionStore } from '@/data/localStorageSessionStore';
import { LocalStorageSyncStore } from '@/data/localStorageSyncStore';
import { Account } from '@/services/account/account';
import { HttpAccountApi } from '@/services/account/accountApi';
import { SimulationApi } from '@/services/simulationApi';

export function createAccount(apiUrl: string | undefined = import.meta.env.VITE_API_URL): Account {
  const baseUrl = apiUrl?.trim().replace(/\/+$/, '');
  return new Account({
    api: baseUrl ? new HttpAccountApi({ baseUrl }) : null,
    sessions: new LocalStorageSessionStore(),
    guest: () => new SimulationApi({ repository: new LocalStorageRepository() }),
    syncStore: (userId) => new LocalStorageSyncStore(userId),
    // Loaded only for signed-in learners, so guests do not download the sync code.
    createSynced: async (options) => new (await import('@/services/sync/syncedSimulation')).SyncedSimulation(options),
    platform: 'web-dev', // the app shell will report ios, ipados, macos or windows
  });
}
