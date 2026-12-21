import type { SimDate } from '../../core/dates';
import { createLedger, openAccount } from '../../ledger/ledger';
import { systemAccounts } from '../../ledger/systemAccounts';
import type { LedgerState } from '../../ledger/types';

/** An empty ledger with only the system accounts: a scratch space for previews and comparisons. */
export function scratchLedger(openedOn: SimDate): LedgerState | null {
  let ledger: LedgerState = createLedger();
  for (const account of systemAccounts(openedOn)) {
    const opened = openAccount(ledger, account);
    if (!opened.ok) return null;
    ledger = opened.value;
  }
  return ledger;
}
