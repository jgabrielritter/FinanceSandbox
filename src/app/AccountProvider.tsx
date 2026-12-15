import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { Account, AccountSnapshot } from '@/services/account/account';
import { SimulationProvider } from './SimulationProvider';

const AccountContext = createContext<Account | null>(null);

/**
 * Provides the account, and the simulation of whoever is using the app. When
 * the learner signs in or out the simulation is replaced, and everything under
 * it starts over with the new one (the `key`), so no page keeps reading the old.
 */
export function AccountProvider({ account, children }: { account: Account; children: ReactNode }) {
  return (
    <AccountContext.Provider value={account}>
      <AccountSimulation account={account}>{children}</AccountSimulation>
    </AccountContext.Provider>
  );
}

function AccountSimulation({ account, children }: { account: Account; children: ReactNode }) {
  const { client, generation } = useSyncExternalStore(account.subscribe, account.getSnapshot, account.getSnapshot);
  return <SimulationProvider key={generation} api={client}>{children}</SimulationProvider>;
}

export function useAccountActions(): Account {
  const account = useContext(AccountContext);
  if (!account) throw new Error('useAccountActions must be used inside AccountProvider');
  return account;
}

export function useAccount(): AccountSnapshot {
  const account = useAccountActions();
  return useSyncExternalStore(account.subscribe, account.getSnapshot, account.getSnapshot);
}
