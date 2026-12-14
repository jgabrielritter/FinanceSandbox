/**
 * The virtual ledger: the single source of truth for simulated money.
 *
 * Pure functions over an immutable LedgerState. Every operation either returns
 * a complete new state (all entries posted) or an error with the original state
 * untouched, which makes posting atomic by construction.
 */
import { isCents } from '../core/money';
import { compareDates, isSimDate, type SimDate } from '../core/dates';
import { fail, ok, type Result } from '../core/result';
import { fingerprint } from '../core/fingerprint';
import { classForKind, toNaturalBalance } from './accounts';
import type {
  Account,
  AccountBalance,
  AccountId,
  LedgerEntry,
  LedgerState,
  LedgerTransaction,
  TransactionDetails,
  TransactionId,
  TransactionSource,
  TransactionStatus,
  TransactionType,
} from './types';

export function createLedger(): LedgerState {
  return { accounts: {}, transactions: [], idempotency: {}, projection: { postedNet: {} }, nextSequence: 1 };
}

export function openAccount(ledger: LedgerState, account: Account): Result<LedgerState> {
  if (!account.id.trim()) return fail('VALIDATION', 'Account id is required');
  if (ledger.accounts[account.id]) return fail('VALIDATION', `Account ${account.id} already exists`);
  if (!account.name.trim()) return fail('VALIDATION', 'Account name is required', 'name');
  if (classForKind(account.kind) !== account.class) {
    return fail('VALIDATION', `Account kind ${account.kind} must have class ${classForKind(account.kind)}`);
  }
  if (account.scope === 'challenge' && !account.challengeId) {
    return fail('VALIDATION', 'Challenge accounts must reference a challenge');
  }
  if (account.scope !== 'challenge' && account.challengeId) {
    return fail('VALIDATION', 'Only challenge accounts may reference a challenge');
  }
  if (!isSimDate(account.openedOn)) return fail('INVALID_DATE', 'Account opening date is invalid');
  return ok({
    ...ledger,
    accounts: { ...ledger.accounts, [account.id]: account },
    projection: { postedNet: { ...ledger.projection.postedNet, [account.id]: 0 } },
  });
}

/** Updates descriptive metadata or terms. Never touches balances or history. */
export function updateAccount(ledger: LedgerState, accountId: AccountId, patch: Partial<Pick<Account, 'name' | 'terms' | 'status'>>): Result<LedgerState> {
  const account = ledger.accounts[accountId];
  if (!account) return fail('ACCOUNT_NOT_FOUND', `Account ${accountId} not found`);
  return ok({ ...ledger, accounts: { ...ledger.accounts, [accountId]: { ...account, ...patch } } });
}

export interface TransactionDraft {
  type: TransactionType;
  description: string;
  effectiveDate: SimDate;
  idempotencyKey: string;
  entries: LedgerEntry[];
  source: TransactionSource;
  details?: TransactionDetails;
  reversalOf?: TransactionId;
  /** Defaults to posted. Pending transactions affect available balance only. */
  status?: Extract<TransactionStatus, 'pending' | 'posted'>;
}

export interface PostingContext {
  /** Real-world ISO timestamp for audit. */
  recordedAt: string;
  /** Current simulation date. */
  today: SimDate;
}

export interface RecordOutcome {
  ledger: LedgerState;
  transaction: LedgerTransaction;
  /** True when an identical request with the same idempotency key was already recorded. */
  duplicate: boolean;
}

/** Validates structural integrity of a draft: balanced, positive integer amounts, valid accounts and scope isolation. */
export function validateDraft(ledger: LedgerState, draft: TransactionDraft): Result<true> {
  if (!draft.idempotencyKey.trim()) return fail('VALIDATION', 'An idempotency key is required');
  if (!draft.description.trim()) return fail('VALIDATION', 'A description is required', 'description');
  if (!isSimDate(draft.effectiveDate)) return fail('INVALID_DATE', 'Effective date is invalid', 'date');
  if (draft.entries.length < 2) return fail('UNBALANCED_TRANSACTION', 'A transaction needs at least two entries');

  let debits = 0;
  let credits = 0;
  const debitAccounts = new Set<AccountId>();
  const creditAccounts = new Set<AccountId>();
  let challengeId: string | undefined;
  let usesProfile = false;

  for (const entry of draft.entries) {
    if (!isCents(entry.amount) || entry.amount <= 0) {
      return fail('INVALID_AMOUNT', 'Every entry amount must be a positive whole number of cents', 'amount');
    }
    const account = ledger.accounts[entry.accountId];
    if (!account) return fail('ACCOUNT_NOT_FOUND', `Account ${entry.accountId} not found`);
    if (account.status !== 'open') return fail('ACCOUNT_CLOSED', `${account.name} is closed`);
    if (compareDates(draft.effectiveDate, account.openedOn) < 0) {
      return fail('INVALID_DATE', `${account.name} was not open on ${draft.effectiveDate}`, 'date');
    }
    if (entry.direction === 'debit') {
      debits += entry.amount;
      debitAccounts.add(entry.accountId);
    } else {
      credits += entry.amount;
      creditAccounts.add(entry.accountId);
    }
    if (account.scope === 'profile') usesProfile = true;
    if (account.scope === 'challenge') {
      if (challengeId && challengeId !== account.challengeId) {
        return fail('SCOPE_VIOLATION', 'A transaction cannot move money between different challenges');
      }
      challengeId = account.challengeId;
    }
  }

  for (const id of debitAccounts) {
    if (creditAccounts.has(id)) return fail('VALIDATION', 'An account cannot be debited and credited in the same transaction');
  }
  if (debits !== credits) {
    return fail('UNBALANCED_TRANSACTION', `Debits (${debits}) must equal credits (${credits})`);
  }
  if (usesProfile && challengeId) {
    return fail('SCOPE_VIOLATION', 'Challenge accounts are isolated from your persistent profile');
  }
  if (challengeId && draft.source.challengeId !== challengeId) {
    return fail('SCOPE_VIOLATION', 'Challenge postings must declare their challenge in the source context');
  }
  return ok(true);
}

function applyToProjection(postedNet: Record<AccountId, number>, entries: readonly LedgerEntry[], sign: 1 | -1): Record<AccountId, number> {
  const next = { ...postedNet };
  for (const entry of entries) {
    const delta = entry.direction === 'debit' ? entry.amount : -entry.amount;
    next[entry.accountId] = (next[entry.accountId] ?? 0) + sign * delta;
  }
  return next;
}

function draftFingerprint(draft: TransactionDraft): string {
  return fingerprint({ ...draft, status: draft.status ?? 'posted' });
}

/**
 * Records a transaction atomically. Duplicate submissions with the same
 * idempotency key and identical content return the original transaction;
 * a reused key with different content is rejected.
 */
export function recordTransaction(
  ledger: LedgerState,
  draft: TransactionDraft,
  ctx: PostingContext,
  requestFingerprint: string = draftFingerprint(draft),
): Result<RecordOutcome> {
  const existing = ledger.idempotency[draft.idempotencyKey];
  if (existing) {
    if (existing.fingerprint !== requestFingerprint) {
      return fail('IDEMPOTENCY_CONFLICT', 'This request key was already used for a different transaction');
    }
    const transaction = ledger.transactions.find((t) => t.id === existing.transactionId);
    if (!transaction) return fail('INVALID_STATE', 'Idempotency record references a missing transaction');
    return ok({ ledger, transaction, duplicate: true });
  }

  const valid = validateDraft(ledger, draft);
  if (!valid.ok) return valid;

  const status = draft.status ?? 'posted';
  const sequence = ledger.nextSequence;
  const transaction: LedgerTransaction = {
    id: `txn_${String(sequence).padStart(6, '0')}`,
    sequence,
    type: draft.type,
    status,
    description: draft.description.trim(),
    effectiveDate: draft.effectiveDate,
    recordedAt: ctx.recordedAt,
    idempotencyKey: draft.idempotencyKey,
    entries: draft.entries.map((e) => ({ ...e })),
    source: { ...draft.source },
    ...(draft.details ? { details: { ...draft.details } } : {}),
    ...(draft.reversalOf ? { reversalOf: draft.reversalOf } : {}),
    ...(status === 'posted' ? { postedAt: ctx.recordedAt, postedOn: ctx.today } : {}),
  };

  return ok({
    duplicate: false,
    transaction,
    ledger: {
      ...ledger,
      transactions: [...ledger.transactions, transaction],
      idempotency: { ...ledger.idempotency, [draft.idempotencyKey]: { transactionId: transaction.id, fingerprint: requestFingerprint } },
      projection: status === 'posted' ? { postedNet: applyToProjection(ledger.projection.postedNet, transaction.entries, 1) } : ledger.projection,
      nextSequence: sequence + 1,
    },
  });
}

export function findTransaction(ledger: LedgerState, id: TransactionId): LedgerTransaction | undefined {
  return ledger.transactions.find((t) => t.id === id);
}

function replaceTransaction(ledger: LedgerState, updated: LedgerTransaction): LedgerTransaction[] {
  return ledger.transactions.map((t) => (t.id === updated.id ? updated : t));
}

/** Moves a pending transaction to posted. Posted transactions are immutable thereafter. */
export function settlePending(ledger: LedgerState, id: TransactionId, ctx: PostingContext): Result<{ ledger: LedgerState; transaction: LedgerTransaction }> {
  const transaction = findTransaction(ledger, id);
  if (!transaction) return fail('TRANSACTION_NOT_FOUND', `Transaction ${id} not found`);
  if (transaction.status !== 'pending') return fail('INVALID_STATE', 'Only pending transactions can be settled');
  const valid = validateDraft(ledger, { ...transaction, status: 'posted' });
  if (!valid.ok) return valid;
  const posted: LedgerTransaction = { ...transaction, status: 'posted', postedAt: ctx.recordedAt, postedOn: ctx.today };
  return ok({
    transaction: posted,
    ledger: {
      ...ledger,
      transactions: replaceTransaction(ledger, posted),
      projection: { postedNet: applyToProjection(ledger.projection.postedNet, posted.entries, 1) },
    },
  });
}

/** Cancels a pending transaction. It remains in history with its reason; it never affected posted balances. */
export function voidPending(ledger: LedgerState, id: TransactionId, reason: string): Result<{ ledger: LedgerState; transaction: LedgerTransaction }> {
  const transaction = findTransaction(ledger, id);
  if (!transaction) return fail('TRANSACTION_NOT_FOUND', `Transaction ${id} not found`);
  if (transaction.status !== 'pending') return fail('INVALID_STATE', 'Only pending transactions can be cancelled');
  const voided: LedgerTransaction = { ...transaction, status: 'voided', voidedReason: reason };
  return ok({ transaction: voided, ledger: { ...ledger, transactions: replaceTransaction(ledger, voided) } });
}

/** Transaction types whose effects extend beyond cash (positions, loan interest dates) and are corrected by new activity instead. */
export const NON_REVERSIBLE_TYPES: ReadonlySet<TransactionType> = new Set([
  'opening_balance',
  'loan_payment',
  'investment_buy',
  'investment_sell',
  'reversal',
  // Charges posted by the simulated issuer or bank are part of the statement record; they are not undone by the learner.
  'interest_charged',
  'interest_earned',
  'fee',
]);

export function reversalFor(ledger: LedgerState, id: TransactionId): LedgerTransaction | undefined {
  return ledger.transactions.find((t) => t.reversalOf === id && t.status === 'posted');
}

export function canReverse(ledger: LedgerState, transaction: LedgerTransaction): Result<true> {
  if (transaction.status !== 'posted') return fail('NOT_REVERSIBLE', 'Only posted transactions can be reversed');
  if (NON_REVERSIBLE_TYPES.has(transaction.type)) {
    return fail('NOT_REVERSIBLE', 'This type of transaction is corrected with new activity, not a reversal');
  }
  if (reversalFor(ledger, transaction.id)) return fail('ALREADY_REVERSED', 'This transaction has already been reversed');
  return ok(true);
}

/** Builds the compensating draft for a reversal: identical entries with directions swapped. */
export function buildReversalDraft(
  ledger: LedgerState,
  id: TransactionId,
  options: { idempotencyKey: string; reason: string; today: SimDate },
): Result<TransactionDraft> {
  const original = findTransaction(ledger, id);
  if (!original) return fail('TRANSACTION_NOT_FOUND', `Transaction ${id} not found`);
  const allowed = canReverse(ledger, original);
  if (!allowed.ok) return allowed;
  return ok({
    type: 'reversal',
    description: `Reversal: ${original.description}`,
    effectiveDate: options.today,
    idempotencyKey: options.idempotencyKey,
    entries: original.entries.map((e) => ({ ...e, direction: e.direction === 'debit' ? 'credit' : 'debit' })),
    source: original.source,
    details: { reason: options.reason },
    reversalOf: original.id,
  });
}

const balanceCache = new WeakMap<LedgerState, Record<AccountId, AccountBalance>>();

/**
 * Computes balances for every account by folding ledger entries. Posted
 * balances use the verified projection; pending effects are folded live.
 */
export function computeBalances(ledger: LedgerState): Record<AccountId, AccountBalance> {
  const cached = balanceCache.get(ledger);
  if (cached) return cached;
  const pendingNet: Record<AccountId, number> = {};
  const pendingOutflow: Record<AccountId, number> = {};
  for (const transaction of ledger.transactions) {
    if (transaction.status !== 'pending') continue;
    for (const entry of transaction.entries) {
      const delta = entry.direction === 'debit' ? entry.amount : -entry.amount;
      pendingNet[entry.accountId] = (pendingNet[entry.accountId] ?? 0) + delta;
      if (entry.direction === 'credit') pendingOutflow[entry.accountId] = (pendingOutflow[entry.accountId] ?? 0) + entry.amount;
    }
  }
  const result: Record<AccountId, AccountBalance> = {};
  for (const account of Object.values(ledger.accounts)) {
    const posted = toNaturalBalance(account.class, ledger.projection.postedNet[account.id] ?? 0);
    const pending = toNaturalBalance(account.class, pendingNet[account.id] ?? 0);
    const available = account.class === 'asset' ? posted - (pendingOutflow[account.id] ?? 0) : posted + pending;
    result[account.id] = { accountId: account.id, posted, pending, available };
  }
  balanceCache.set(ledger, result);
  return result;
}

export function getBalance(ledger: LedgerState, accountId: AccountId): AccountBalance {
  const balance = computeBalances(ledger)[accountId];
  if (!balance) throw new Error(`Account ${accountId} not found`);
  return balance;
}

export interface ReconciliationIssue {
  kind: 'unbalanced_transaction' | 'unknown_account' | 'projection_mismatch' | 'trial_balance' | 'invalid_amount' | 'idempotency';
  message: string;
  accountId?: AccountId;
  transactionId?: TransactionId;
}

export interface ReconciliationReport {
  ok: boolean;
  issues: ReconciliationIssue[];
  postedTransactionCount: number;
  totalDebits: number;
  totalCredits: number;
}

/** Recomputes balances from the raw entries and verifies every integrity invariant. */
export function reconcile(ledger: LedgerState): ReconciliationReport {
  const issues: ReconciliationIssue[] = [];
  const recomputed: Record<AccountId, number> = {};
  let totalDebits = 0;
  let totalCredits = 0;
  let postedTransactionCount = 0;

  for (const transaction of ledger.transactions) {
    let debits = 0;
    let credits = 0;
    for (const entry of transaction.entries) {
      if (!isCents(entry.amount) || entry.amount <= 0) {
        issues.push({ kind: 'invalid_amount', message: `Invalid amount in ${transaction.id}`, transactionId: transaction.id });
      }
      if (!ledger.accounts[entry.accountId]) {
        issues.push({ kind: 'unknown_account', message: `${transaction.id} references unknown account ${entry.accountId}`, transactionId: transaction.id, accountId: entry.accountId });
      }
      if (entry.direction === 'debit') debits += entry.amount;
      else credits += entry.amount;
      if (transaction.status === 'posted') {
        recomputed[entry.accountId] = (recomputed[entry.accountId] ?? 0) + (entry.direction === 'debit' ? entry.amount : -entry.amount);
      }
    }
    if (debits !== credits) {
      issues.push({ kind: 'unbalanced_transaction', message: `${transaction.id} debits ${debits} ≠ credits ${credits}`, transactionId: transaction.id });
    }
    if (transaction.status === 'posted') {
      postedTransactionCount += 1;
      totalDebits += debits;
      totalCredits += credits;
    }
    const record = ledger.idempotency[transaction.idempotencyKey];
    if (!record || record.transactionId !== transaction.id) {
      issues.push({ kind: 'idempotency', message: `${transaction.id} is missing its idempotency record`, transactionId: transaction.id });
    }
  }

  if (totalDebits !== totalCredits) {
    issues.push({ kind: 'trial_balance', message: `Trial balance is off: debits ${totalDebits} ≠ credits ${totalCredits}` });
  }

  const accountIds = new Set([...Object.keys(ledger.accounts), ...Object.keys(ledger.projection.postedNet), ...Object.keys(recomputed)]);
  for (const id of accountIds) {
    const projected = ledger.projection.postedNet[id] ?? 0;
    const actual = recomputed[id] ?? 0;
    if (projected !== actual) {
      issues.push({ kind: 'projection_mismatch', message: `Projected balance for ${id} (${projected}) does not match entries (${actual})`, accountId: id });
    }
  }

  return { ok: issues.length === 0, issues, postedTransactionCount, totalDebits, totalCredits };
}

/** Rebuilds the balance projection from posted entries (used to repair a corrupted cache). */
export function rebuildProjection(ledger: LedgerState): LedgerState {
  const postedNet: Record<AccountId, number> = {};
  for (const id of Object.keys(ledger.accounts)) postedNet[id] = 0;
  for (const transaction of ledger.transactions) {
    if (transaction.status !== 'posted') continue;
    for (const entry of transaction.entries) {
      postedNet[entry.accountId] = (postedNet[entry.accountId] ?? 0) + (entry.direction === 'debit' ? entry.amount : -entry.amount);
    }
  }
  return { ...ledger, projection: { postedNet } };
}

/** Running posted balance of an account after each of its posted transactions, in ledger order. */
export function runningBalances(ledger: LedgerState, accountId: AccountId): Array<{ transaction: LedgerTransaction; change: number; balance: number }> {
  const account = ledger.accounts[accountId];
  if (!account) return [];
  let net = 0;
  const rows: Array<{ transaction: LedgerTransaction; change: number; balance: number }> = [];
  for (const transaction of ledger.transactions) {
    if (transaction.status !== 'posted') continue;
    let delta = 0;
    for (const entry of transaction.entries) {
      if (entry.accountId === accountId) delta += entry.direction === 'debit' ? entry.amount : -entry.amount;
    }
    if (delta === 0 && !transaction.entries.some((e) => e.accountId === accountId)) continue;
    net += delta;
    rows.push({ transaction, change: toNaturalBalance(account.class, delta), balance: toNaturalBalance(account.class, net) });
  }
  return rows;
}
