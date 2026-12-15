import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { LocalStorageRepository } from '@/data/localStorageRepository';
import { SimulationApi } from '@/services/simulationApi';
import type { AppState } from '@/services/appState';

const ApiContext = createContext<SimulationApi | null>(null);

export function SimulationProvider({ api, children }: { api?: SimulationApi; children: ReactNode }) {
  const [instance] = useState(() => api ?? new SimulationApi({ repository: new LocalStorageRepository() }));
  return (
    <ApiContext.Provider value={instance}>
      <SettingsEffect api={instance} />
      {children}
    </ApiContext.Provider>
  );
}

export function useApi(): SimulationApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error('useApi must be used inside SimulationProvider');
  return api;
}

/**
 * Subscribes to the immutable simulation state and derives a value from it
 * during render. The store snapshot is the state object itself (stable until
 * the next commit), so selectors may return new arrays or objects without
 * causing render loops; expensive derivations are memoised per state in
 * services/selectors.
 */
export function useAppState<T>(selector: (state: AppState) => T): T {
  const api = useApi();
  const state = useSyncExternalStore(api.subscribe, api.getState, api.getState);
  return selector(state);
}

export function useLoadStatus() {
  const api = useApi();
  return useSyncExternalStore(api.subscribe, api.getStatus, api.getStatus);
}

/** What the backup slot holds (earlier saved data kept on upgrade or when it could not be read). */
export function useBackupInfo() {
  const api = useApi();
  return useSyncExternalStore(api.subscribe, api.getBackupInfo, api.getBackupInfo);
}

/** A fresh idempotency key per form submission; renew it after a confirmed success. */
export function useIdempotencyKey(): [string, () => void] {
  const [key, setKey] = useState(() => crypto.randomUUID());
  return [key, () => setKey(crypto.randomUUID())];
}

/** Applies theme, motion and text-size preferences to the document root. */
function SettingsEffect({ api }: { api: SimulationApi }) {
  const settings = useSyncExternalStore(api.subscribe, () => api.getState().settings, () => api.getState().settings);
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && media.matches);
      root.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    root.dataset.motion = settings.motion;
    root.dataset.textSize = settings.textSize;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [settings.theme, settings.motion, settings.textSize]);
  return null;
}
