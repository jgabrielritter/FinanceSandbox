import { dollars } from '../core/money';
import { createLedger, openAccount, type PostingContext } from '../ledger/ledger';
import { systemAccounts } from '../ledger/systemAccounts';
import { classForKind } from '../ledger/accounts';
import { processCommand, type FinancialCommand } from '../ledger/processor';
import type { Account, AccountKind, AccountScope, AccountTerms, LedgerState } from '../ledger/types';

export const TODAY = '2026-12-01';
export const ctx: PostingContext = { recordedAt: '2026-12-14T12:00:00.000Z', today: TODAY };

export function account(id: string, kind: AccountKind, extra: Partial<Account> & { scope?: AccountScope; terms?: AccountTerms } = {}): Account {
  return {
    id,
    name: extra.name ?? id,
    class: classForKind(kind),
    kind,
    scope: extra.scope ?? 'profile',
    status: 'open',
    currency: 'USD',
    openedOn: '2026-01-01',
    ...extra,
  };
}

function must<T>(result: { ok: true; value: T } | { ok: false; error: { message: string } }): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

/** A ledger with system accounts and a typical learner profile, no balances. */
export function baseLedger(): LedgerState {
  let ledger = createLedger();
  for (const a of systemAccounts('2026-01-01')) ledger = must(openAccount(ledger, a));
  const accounts: Account[] = [
    account('chk', 'checking', { name: 'Checking' }),
    account('sav', 'savings', { name: 'Savings', terms: { type: 'deposit', apyBps: 400 } }),
    account('wallet', 'cash', { name: 'Wallet' }),
    account('card', 'credit_card', { name: 'Card', terms: { type: 'credit_card', aprBps: 2299, creditLimit: dollars(1000), minimumPayment: dollars(35) } }),
    account('loan', 'loan', {
      name: 'Student loan',
      terms: { type: 'loan', aprBps: 550, originalPrincipal: dollars(22000), termMonths: 120, scheduledPayment: dollars(238.76), interestPaidThrough: '2026-11-01', loanType: 'student' },
    }),
    account('brk', 'brokerage_cash', { name: 'Brokerage cash' }),
    account('brk:sec', 'securities', { name: 'Brokerage holdings', parentAccountId: 'brk' }),
    account('ch1:chk', 'checking', { name: 'Challenge checking', scope: 'challenge', challengeId: 'ch1' }),
    account('ch1:sav', 'savings', { name: 'Challenge savings', scope: 'challenge', challengeId: 'ch1' }),
    account('ch2:chk', 'checking', { name: 'Other challenge checking', scope: 'challenge', challengeId: 'ch2' }),
  ];
  for (const a of accounts) ledger = must(openAccount(ledger, a));
  return ledger;
}

let counter = 0;
export function key(): string {
  counter += 1;
  return `test-${counter}`;
}

export function run(ledger: LedgerState, command: FinancialCommand): LedgerState {
  return must(processCommand(ledger, command, ctx)).ledger;
}

export const profileSource = { context: 'banking' as const };

/** Ledger with opening balances: checking $2,000, savings $5,000, card owes $400, loan owes $22,000. */
export function fundedLedger(): LedgerState {
  let ledger = baseLedger();
  const open = (accountId: string, amount: number) =>
    (ledger = run(ledger, { kind: 'opening_balance', accountId, amount, idempotencyKey: key(), source: { context: 'seed' }, date: '2026-11-01' }));
  open('chk', dollars(2000));
  open('sav', dollars(5000));
  open('card', dollars(400));
  open('loan', dollars(22000));
  return ledger;
}
