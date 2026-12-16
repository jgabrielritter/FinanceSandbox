/**
 * Transaction processor: turns learner-level financial actions into balanced
 * ledger drafts, applying domain rules (funds availability, credit limits,
 * principal/interest split, scheduling) before the ledger posts atomically.
 */
import { compareDates, daysBetween, type SimDate } from '../core/dates';
import { formatMoney, isCents, simpleInterest, type Cents } from '../core/money';
import { fail, ok, type Result } from '../core/result';
import { fingerprint } from '../core/fingerprint';
import { costBasisForSale, computePositions, extendedValue } from '../holdings/positions';
import { CASH_KINDS, TRANSFERABLE_KINDS } from './accounts';
import {
  buildReversalDraft,
  computeBalances,
  recordTransaction,
  settlePending,
  voidPending,
  type PostingContext,
  type RecordOutcome,
  type TransactionDraft,
} from './ledger';
import { SYS, isSpendingCategory } from './systemAccounts';
import type { Account, AccountId, AccountKind, LedgerEntry, LedgerState, LedgerTransaction, LoanTerms, TransactionId, TransactionSource } from './types';

interface CommandBase {
  idempotencyKey: string;
  source: TransactionSource;
  /** Simulation date; defaults to today. */
  date?: SimDate;
  description?: string;
}

export type FinancialCommand =
  | (CommandBase & { kind: 'opening_balance'; accountId: AccountId; amount: Cents })
  | (CommandBase & { kind: 'deposit'; accountId: AccountId; amount: Cents; fromAccountId?: AccountId })
  | (CommandBase & { kind: 'withdrawal'; accountId: AccountId; toAccountId: AccountId; amount: Cents })
  | (CommandBase & { kind: 'transfer'; fromAccountId: AccountId; toAccountId: AccountId; amount: Cents })
  | (CommandBase & { kind: 'income'; accountId: AccountId; amount: Cents; incomeAccountId?: AccountId; payer?: string })
  | (CommandBase & { kind: 'expense'; fromAccountId: AccountId; amount: Cents; categoryAccountId: AccountId; payee: string })
  | (CommandBase & { kind: 'bill_payment'; fromAccountId: AccountId; amount: Cents; categoryAccountId: AccountId; payee: string; scheduledDate?: SimDate })
  | (CommandBase & { kind: 'credit_card_payment'; fromAccountId: AccountId; cardAccountId: AccountId; amount: Cents })
  | (CommandBase & { kind: 'loan_payment'; fromAccountId: AccountId; loanAccountId: AccountId; amount: Cents })
  | (CommandBase & { kind: 'interest_earned'; accountId: AccountId; amount: Cents })
  | (CommandBase & { kind: 'interest_charged'; accountId: AccountId; amount: Cents })
  | (CommandBase & { kind: 'fee'; accountId: AccountId; amount: Cents; reason: string })
  | (CommandBase & { kind: 'dividend'; cashAccountId: AccountId; instrumentId: string; amount: Cents })
  | (CommandBase & { kind: 'investment_buy'; cashAccountId: AccountId; securitiesAccountId: AccountId; instrumentId: string; quantityUnits: number; priceCents: Cents; fee: Cents })
  | (CommandBase & { kind: 'investment_sell'; cashAccountId: AccountId; securitiesAccountId: AccountId; instrumentId: string; quantityUnits: number; priceCents: Cents; fee: Cents });

export type CommandKind = FinancialCommand['kind'];

/** A command without its idempotency key and source, distributed over the union. */
export type CommandInput = FinancialCommand extends infer C ? (C extends FinancialCommand ? Omit<C, 'idempotencyKey' | 'source'> : never) : never;

function requireAccount(ledger: LedgerState, id: AccountId, allowed: ReadonlySet<AccountKind> | AccountKind[], field: string, role: string): Result<Account> {
  const account = ledger.accounts[id];
  if (!account) return fail('ACCOUNT_NOT_FOUND', `Choose a valid ${role}`, field);
  if (account.status !== 'open') return fail('ACCOUNT_CLOSED', `${account.name} is closed`, field);
  const kinds = allowed instanceof Set ? allowed : new Set(allowed);
  if (!kinds.has(account.kind)) return fail('ACCOUNT_KIND_NOT_ALLOWED', `${account.name} can't be used as the ${role}`, field);
  return ok(account);
}

function requirePositiveAmount(amount: number, field = 'amount'): Result<Cents> {
  if (!isCents(amount) || amount <= 0) return fail('INVALID_AMOUNT', 'Enter an amount greater than $0.00', field);
  return ok(amount);
}

function requireExpenseCategory(ledger: LedgerState, id: AccountId): Result<Account> {
  const account = ledger.accounts[id];
  if (!account || account.class !== 'expense' || !isSpendingCategory(id)) return fail('ACCOUNT_NOT_FOUND', 'Choose a spending category', 'category');
  return ok(account);
}

const DEFAULT_DESCRIPTIONS: Record<CommandKind, string> = {
  opening_balance: 'Opening balance',
  deposit: 'Deposit of virtual funds',
  withdrawal: 'Cash withdrawal',
  transfer: 'Transfer between accounts',
  income: 'Income',
  expense: 'Purchase',
  bill_payment: 'Bill payment',
  credit_card_payment: 'Credit card payment',
  loan_payment: 'Loan payment',
  interest_earned: 'Interest earned',
  interest_charged: 'Interest charged',
  fee: 'Fee',
  dividend: 'Dividend',
  investment_buy: 'Investment purchase',
  investment_sell: 'Investment sale',
};

const dr = (accountId: AccountId, amount: Cents, memo?: string): LedgerEntry => ({ accountId, direction: 'debit', amount, ...(memo ? { memo } : {}) });
const cr = (accountId: AccountId, amount: Cents, memo?: string): LedgerEntry => ({ accountId, direction: 'credit', amount, ...(memo ? { memo } : {}) });

/** Accrued, unpaid interest on a loan from its interest-paid-through date to the given date (actual/365). */
export function accruedLoanInterest(ledger: LedgerState, loanAccountId: AccountId, asOf: SimDate): Cents {
  const account = ledger.accounts[loanAccountId];
  if (!account || account.terms?.type !== 'loan') return 0;
  const days = Math.max(0, daysBetween(account.terms.interestPaidThrough, asOf));
  const principal = computeBalances(ledger)[loanAccountId]?.posted ?? 0;
  return simpleInterest(Math.max(0, principal), account.terms.aprBps, days);
}

interface BuildOutcome {
  draft: TransactionDraft;
  /** Account metadata to apply when (and only if) the draft posts. */
  accountPatch?: { accountId: AccountId; terms: LoanTerms };
}

function buildDraft(ledger: LedgerState, command: FinancialCommand, today: SimDate): Result<BuildOutcome> {
  const date = command.date ?? today;
  const description = command.description?.trim() || DEFAULT_DESCRIPTIONS[command.kind];
  const base = { type: command.kind, description, effectiveDate: date, idempotencyKey: command.idempotencyKey, source: command.source };
  const amountCheck = requirePositiveAmount('amount' in command ? command.amount : 1);
  if (!amountCheck.ok) return amountCheck;

  switch (command.kind) {
    case 'opening_balance': {
      const account = ledger.accounts[command.accountId];
      if (!account || account.scope === 'system') return fail('ACCOUNT_NOT_FOUND', 'Choose a valid account');
      const entries = account.class === 'liability'
        ? [dr(SYS.opening, command.amount), cr(account.id, command.amount)]
        : [dr(account.id, command.amount), cr(SYS.opening, command.amount)];
      return ok({ draft: { ...base, entries } });
    }
    case 'deposit': {
      const to = requireAccount(ledger, command.accountId, CASH_KINDS, 'accountId', 'deposit account');
      if (!to.ok) return to;
      const from = command.fromAccountId ?? SYS.funding;
      const fromAccount = ledger.accounts[from];
      if (!fromAccount || (fromAccount.class !== 'equity' && fromAccount.class !== 'income')) {
        return fail('ACCOUNT_KIND_NOT_ALLOWED', 'Deposits must come from virtual funding or an income source');
      }
      return ok({ draft: { ...base, entries: [dr(to.value.id, command.amount), cr(from, command.amount)] } });
    }
    case 'withdrawal': {
      const from = requireAccount(ledger, command.accountId, ['checking', 'savings'], 'accountId', 'withdrawal account');
      if (!from.ok) return from;
      const to = requireAccount(ledger, command.toAccountId, ['cash'], 'toAccountId', 'cash-on-hand account');
      if (!to.ok) return to;
      return ok({ draft: { ...base, entries: [dr(to.value.id, command.amount), cr(from.value.id, command.amount)] } });
    }
    case 'transfer': {
      const from = requireAccount(ledger, command.fromAccountId, TRANSFERABLE_KINDS, 'fromAccountId', 'source account');
      if (!from.ok) return from;
      const to = requireAccount(ledger, command.toAccountId, [...TRANSFERABLE_KINDS, 'retirement_cash'], 'toAccountId', 'destination account');
      if (!to.ok) return to;
      if (from.value.id === to.value.id) return fail('VALIDATION', 'Choose two different accounts', 'toAccountId');
      const description = command.description?.trim() || `Transfer to ${to.value.name}`;
      return ok({ draft: { ...base, description, entries: [dr(to.value.id, command.amount), cr(from.value.id, command.amount)] } });
    }
    case 'income': {
      const to = requireAccount(ledger, command.accountId, CASH_KINDS, 'accountId', 'receiving account');
      if (!to.ok) return to;
      const incomeId = command.incomeAccountId ?? SYS.salary;
      if (ledger.accounts[incomeId]?.class !== 'income') return fail('ACCOUNT_KIND_NOT_ALLOWED', 'Choose an income source');
      return ok({ draft: { ...base, entries: [dr(to.value.id, command.amount), cr(incomeId, command.amount)], details: command.payer ? { payee: command.payer } : undefined } });
    }
    case 'expense': {
      const from = requireAccount(ledger, command.fromAccountId, [...CASH_KINDS, 'credit_card'], 'fromAccountId', 'payment account');
      if (!from.ok) return from;
      const category = requireExpenseCategory(ledger, command.categoryAccountId);
      if (!category.ok) return category;
      if (!command.payee.trim()) return fail('VALIDATION', 'Enter who you paid', 'payee');
      const description = command.description?.trim() || command.payee.trim();
      return ok({
        draft: {
          ...base,
          description,
          entries: [dr(category.value.id, command.amount), cr(from.value.id, command.amount)],
          details: { payee: command.payee.trim(), categoryAccountId: category.value.id },
        },
      });
    }
    case 'bill_payment': {
      const from = requireAccount(ledger, command.fromAccountId, ['checking', 'savings'], 'fromAccountId', 'payment account');
      if (!from.ok) return from;
      const category = requireExpenseCategory(ledger, command.categoryAccountId);
      if (!category.ok) return category;
      if (!command.payee.trim()) return fail('VALIDATION', 'Choose a payee', 'payee');
      const effectiveDate = command.scheduledDate ?? date;
      if (compareDates(effectiveDate, today) < 0) return fail('INVALID_DATE', 'Bill payments cannot be scheduled in the past', 'scheduledDate');
      const status = compareDates(effectiveDate, today) > 0 ? 'pending' : 'posted';
      return ok({
        draft: {
          ...base,
          effectiveDate,
          status,
          description: command.description?.trim() || `Bill payment — ${command.payee.trim()}`,
          entries: [dr(category.value.id, command.amount), cr(from.value.id, command.amount)],
          details: { payee: command.payee.trim(), categoryAccountId: category.value.id },
        },
      });
    }
    case 'credit_card_payment': {
      const from = requireAccount(ledger, command.fromAccountId, ['checking', 'savings'], 'fromAccountId', 'payment account');
      if (!from.ok) return from;
      const card = requireAccount(ledger, command.cardAccountId, ['credit_card'], 'cardAccountId', 'credit card');
      if (!card.ok) return card;
      const owed = computeBalances(ledger)[card.value.id]?.posted ?? 0;
      if (command.amount > owed) return fail('OVERPAYMENT', `The card balance is only ${formatMoney(owed)}`, 'amount');
      return ok({ draft: { ...base, description: command.description?.trim() || `Payment to ${card.value.name}`, entries: [dr(card.value.id, command.amount), cr(from.value.id, command.amount)], details: { debtAccountId: card.value.id } } });
    }
    case 'loan_payment': {
      const from = requireAccount(ledger, command.fromAccountId, ['checking', 'savings'], 'fromAccountId', 'payment account');
      if (!from.ok) return from;
      const loan = requireAccount(ledger, command.loanAccountId, ['loan'], 'loanAccountId', 'loan');
      if (!loan.ok) return loan;
      const terms = loan.value.terms;
      if (terms?.type !== 'loan') return fail('INVALID_STATE', 'Loan terms are missing');
      if (compareDates(date, terms.interestPaidThrough) < 0) return fail('INVALID_DATE', 'Payment date is before the last interest date', 'date');
      const days = daysBetween(terms.interestPaidThrough, date);
      const principalOwed = computeBalances(ledger)[loan.value.id]?.posted ?? 0;
      const interest = simpleInterest(principalOwed, terms.aprBps, days);
      if (command.amount < interest) {
        return fail('VALIDATION', `Payment must cover at least the ${formatMoney(interest)} of accrued interest`, 'amount');
      }
      const principal = command.amount - interest;
      if (principal > principalOwed) {
        return fail('OVERPAYMENT', `The payoff amount today is ${formatMoney(principalOwed + interest)}`, 'amount');
      }
      const entries: LedgerEntry[] = [];
      if (principal > 0) entries.push(dr(loan.value.id, principal, 'Principal'));
      if (interest > 0) entries.push(dr(SYS.interestExpense, interest, 'Interest'));
      entries.push(cr(from.value.id, command.amount));
      return ok({
        draft: {
          ...base,
          description: command.description?.trim() || `Payment to ${loan.value.name}`,
          entries,
          details: { principal, interest, interestDays: days, debtAccountId: loan.value.id },
        },
        accountPatch: { accountId: loan.value.id, terms: { ...terms, interestPaidThrough: date } },
      });
    }
    case 'interest_earned': {
      const account = requireAccount(ledger, command.accountId, CASH_KINDS, 'accountId', 'interest-bearing account');
      if (!account.ok) return account;
      return ok({ draft: { ...base, entries: [dr(account.value.id, command.amount), cr(SYS.interestIncome, command.amount)] } });
    }
    case 'interest_charged': {
      const account = requireAccount(ledger, command.accountId, ['credit_card', 'loan'], 'accountId', 'debt account');
      if (!account.ok) return account;
      return ok({ draft: { ...base, entries: [dr(SYS.interestExpense, command.amount), cr(account.value.id, command.amount)] } });
    }
    case 'fee': {
      const account = requireAccount(ledger, command.accountId, [...CASH_KINDS, 'credit_card'], 'accountId', 'account');
      if (!account.ok) return account;
      return ok({ draft: { ...base, entries: [dr(SYS.fees, command.amount), cr(account.value.id, command.amount)], details: { reason: command.reason } } });
    }
    case 'dividend': {
      const account = requireAccount(ledger, command.cashAccountId, ['brokerage_cash', 'retirement_cash'], 'cashAccountId', 'investment cash account');
      if (!account.ok) return account;
      return ok({ draft: { ...base, entries: [dr(account.value.id, command.amount), cr(SYS.dividends, command.amount)], details: { instrumentId: command.instrumentId } } });
    }
    case 'investment_buy':
    case 'investment_sell': {
      const cash = requireAccount(ledger, command.cashAccountId, ['brokerage_cash', 'retirement_cash'], 'cashAccountId', 'investment cash account');
      if (!cash.ok) return cash;
      const securities = requireAccount(ledger, command.securitiesAccountId, ['securities'], 'securitiesAccountId', 'holdings account');
      if (!securities.ok) return securities;
      if (securities.value.parentAccountId !== cash.value.id) return fail('VALIDATION', 'Holdings must settle to their own cash account');
      if (!Number.isSafeInteger(command.quantityUnits) || command.quantityUnits <= 0) return fail('VALIDATION', 'Enter a quantity greater than zero', 'quantity');
      if (!isCents(command.priceCents) || command.priceCents <= 0) return fail('INVALID_AMOUNT', 'Price must be positive', 'price');
      if (!isCents(command.fee) || command.fee < 0) return fail('INVALID_AMOUNT', 'Fee cannot be negative', 'fee');
      const gross = extendedValue(command.quantityUnits, command.priceCents);
      if (gross <= 0) return fail('INVALID_AMOUNT', 'Order value must be at least $0.01', 'quantity');
      const details = { instrumentId: command.instrumentId, quantityUnits: command.quantityUnits, priceCents: command.priceCents, fee: command.fee };
      if (command.kind === 'investment_buy') {
        const cost = gross + command.fee;
        return ok({ draft: { ...base, entries: [dr(securities.value.id, cost, 'Cost basis incl. fees'), cr(cash.value.id, cost)], details } });
      }
      const position = computePositions(ledger).find((p) => p.securitiesAccountId === securities.value.id && p.instrumentId === command.instrumentId);
      if (!position || position.quantityUnits < command.quantityUnits) return fail('INSUFFICIENT_HOLDINGS', 'You do not hold enough shares to sell', 'quantity');
      if (command.fee > gross) return fail('INVALID_AMOUNT', 'Fee exceeds sale proceeds', 'fee');
      const basis = costBasisForSale(position, command.quantityUnits);
      const gain = gross - basis;
      const entries: LedgerEntry[] = [];
      if (gross - command.fee > 0) entries.push(dr(cash.value.id, gross - command.fee));
      if (command.fee > 0) entries.push(dr(SYS.fees, command.fee, 'Trading fee'));
      if (basis > 0) entries.push(cr(securities.value.id, basis, 'Cost basis removed'));
      if (gain > 0) entries.push(cr(SYS.realizedGains, gain));
      if (gain < 0) entries.push(dr(SYS.realizedLosses, -gain));
      return ok({ draft: { ...base, entries, details: { ...details, costBasisRemoved: basis, realizedGain: gain } } });
    }
  }
}

/** Domain rule: cash accounts cannot overdraw and card purchases cannot exceed the limit (posted plus pending); issuer interest and fees can. */
function checkFunds(ledger: LedgerState, draft: TransactionDraft): Result<true> {
  const balances = computeBalances(ledger);
  const outflows = new Map<AccountId, number>();
  for (const entry of draft.entries) {
    const account = ledger.accounts[entry.accountId];
    if (!account) continue;
    if (CASH_KINDS.has(account.kind) && entry.direction === 'credit') outflows.set(account.id, (outflows.get(account.id) ?? 0) + entry.amount);
    if (account.kind === 'credit_card' && entry.direction === 'credit') outflows.set(account.id, (outflows.get(account.id) ?? 0) + entry.amount);
  }
  for (const [accountId, amount] of outflows) {
    const account = ledger.accounts[accountId]!;
    const balance = balances[accountId]!;
    if (account.kind === 'credit_card') {
      // Interest and fees from the issuer are charged even past the limit (as real issuers do);
      // refusing them would let a maxed-out card escape its charges. Purchases stay limited.
      if (draft.type === 'interest_charged' || draft.type === 'fee') continue;
      const limit = account.terms?.type === 'credit_card' ? account.terms.creditLimit : 0;
      const projected = balance.posted + Math.max(0, balance.pending) + amount;
      if (projected > limit) {
        return fail('CREDIT_LIMIT_EXCEEDED', `This charge would exceed the ${account.name} credit limit`, 'amount');
      }
    } else if (balance.available < amount) {
      return fail('INSUFFICIENT_FUNDS', `${account.name} has ${formatMoney(balance.available)} available`, 'amount');
    }
  }
  return ok(true);
}

export type ProcessOutcome = RecordOutcome;

/** Returns the stored transaction for a repeated key, or a conflict if the key was used for a different request. */
function resolveDuplicate(ledger: LedgerState, idempotencyKey: string, requestFingerprint: string): Result<ProcessOutcome> | undefined {
  const existing = ledger.idempotency[idempotencyKey];
  if (!existing) return undefined;
  if (existing.fingerprint !== requestFingerprint) {
    return fail('IDEMPOTENCY_CONFLICT', 'This request key was already used for a different transaction');
  }
  const transaction = ledger.transactions.find((t) => t.id === existing.transactionId);
  if (!transaction) return fail('INVALID_STATE', 'Idempotency record references a missing transaction');
  return ok({ ledger, transaction, duplicate: true });
}

/**
 * Validates, builds and records a financial command. Returns the new ledger or
 * an error; never a partial update. Retrying the same command with the same
 * idempotency key returns the original transaction without posting again.
 */
export function processCommand(ledger: LedgerState, command: FinancialCommand, ctx: PostingContext): Result<ProcessOutcome> {
  const requestFingerprint = fingerprint(command);
  const duplicate = resolveDuplicate(ledger, command.idempotencyKey, requestFingerprint);
  if (duplicate) return duplicate;
  const built = buildDraft(ledger, command, ctx.today);
  if (!built.ok) return built;
  if (command.kind !== 'opening_balance') {
    const funds = checkFunds(ledger, built.value.draft);
    if (!funds.ok) return funds;
  }
  const recorded = recordTransaction(ledger, built.value.draft, ctx, requestFingerprint);
  if (!recorded.ok) return recorded;
  const patch = built.value.accountPatch;
  if (!patch) return recorded;
  const account = recorded.value.ledger.accounts[patch.accountId]!;
  return ok({ ...recorded.value, ledger: { ...recorded.value.ledger, accounts: { ...recorded.value.ledger.accounts, [patch.accountId]: { ...account, terms: patch.terms } } } });
}

/** Reverses a posted transaction with a compensating entry after checking that no cash account would overdraw. */
export function reverse(ledger: LedgerState, transactionId: TransactionId, options: { idempotencyKey: string; reason: string }, ctx: PostingContext): Result<ProcessOutcome> {
  const requestFingerprint = fingerprint({ reverse: transactionId, reason: options.reason });
  const duplicate = resolveDuplicate(ledger, options.idempotencyKey, requestFingerprint);
  if (duplicate) return duplicate;
  const draft = buildReversalDraft(ledger, transactionId, { ...options, today: ctx.today });
  if (!draft.ok) return draft;
  const funds = checkFunds(ledger, draft.value);
  if (!funds.ok) {
    return funds.error.code === 'CREDIT_LIMIT_EXCEEDED'
      ? fail('CREDIT_LIMIT_EXCEEDED', `Reversal would take the card past its credit limit. ${funds.error.message}.`)
      : fail('INSUFFICIENT_FUNDS', `Reversal would overdraw the account. ${funds.error.message}.`);
  }
  return recordTransaction(ledger, draft.value, ctx, requestFingerprint);
}

export interface SettlementResult {
  ledger: LedgerState;
  settled: LedgerTransaction[];
  returned: LedgerTransaction[];
}

/** Posts every pending transaction due on or before `today`; items without funds are returned (voided). */
export function settleDuePending(ledger: LedgerState, ctx: PostingContext): SettlementResult {
  let current = ledger;
  const settled: LedgerTransaction[] = [];
  const returned: LedgerTransaction[] = [];
  const due = ledger.transactions.filter((t) => t.status === 'pending' && compareDates(t.effectiveDate, ctx.today) <= 0);
  for (const transaction of due) {
    const balances = computeBalances(current);
    const insufficient = transaction.entries.some((entry) => {
      const account = current.accounts[entry.accountId];
      return account && CASH_KINDS.has(account.kind) && entry.direction === 'credit' && (balances[account.id]?.posted ?? 0) < entry.amount;
    });
    if (insufficient) {
      const voided = voidPending(current, transaction.id, 'Returned: insufficient funds on the scheduled date');
      if (voided.ok) {
        current = voided.value.ledger;
        returned.push(voided.value.transaction);
      }
      continue;
    }
    const result = settlePending(current, transaction.id, ctx);
    if (result.ok) {
      current = result.value.ledger;
      settled.push(result.value.transaction);
    }
  }
  return { ledger: current, settled, returned };
}

/** Cancels a scheduled (pending) payment. */
export function cancelPending(ledger: LedgerState, transactionId: TransactionId, reason = 'Cancelled by learner'): Result<{ ledger: LedgerState; transaction: LedgerTransaction }> {
  return voidPending(ledger, transactionId, reason);
}
