import type { BasisPoints, Cents, CurrencyCode } from '../core/money';
import type { SimDate } from '../core/dates';

export type AccountId = string;
export type TransactionId = string;

/** Accounting class determines the normal balance side. */
export type AccountClass = 'asset' | 'liability' | 'equity' | 'income' | 'expense';

/**
 * Product-level account kind. Learner-facing kinds appear in simulations;
 * the rest are bookkeeping accounts that keep every posting balanced.
 */
export type AccountKind =
  | 'checking'
  | 'savings'
  | 'cash'
  | 'brokerage_cash'
  | 'retirement_cash'
  | 'securities'
  | 'credit_card'
  | 'loan'
  | 'funding'
  | 'opening_equity'
  | 'income'
  | 'expense';

/**
 * Where an account lives:
 * - profile: the learner's persistent simulated financial identity
 * - challenge: isolated accounts belonging to one exercise attempt
 * - system: shared bookkeeping accounts (income/expense categories, funding)
 */
export type AccountScope = 'profile' | 'challenge' | 'system';

export interface DepositTerms {
  type: 'deposit';
  apyBps: BasisPoints;
}

export interface CreditCardTerms {
  type: 'credit_card';
  aprBps: BasisPoints;
  creditLimit: Cents;
  /** Minimum-payment floor: the minimum is never below this unless the balance is smaller. */
  minimumPayment: Cents;
  /** Share of the statement balance in the minimum payment (default 1%). See domain/credit/statements. */
  minimumPaymentBps?: BasisPoints;
  /** Fee charged when the minimum is not paid by the due date (default $30, never above the minimum due). */
  lateFee?: Cents;
  /** Days from statement close to the due date (default 25). */
  dueDays?: number;
}

export interface LoanTerms {
  type: 'loan';
  aprBps: BasisPoints;
  originalPrincipal: Cents;
  termMonths: number;
  scheduledPayment: Cents;
  /** Interest has been charged through this date (inclusive of payments up to it). */
  interestPaidThrough: SimDate;
  loanType: 'student' | 'auto' | 'personal' | 'mortgage';
}

export type AccountTerms = DepositTerms | CreditCardTerms | LoanTerms;

export interface Account {
  id: AccountId;
  name: string;
  class: AccountClass;
  kind: AccountKind;
  scope: AccountScope;
  /** Present when scope === 'challenge'. Postings may never mix challenges. */
  challengeId?: string;
  status: 'open' | 'closed';
  currency: CurrencyCode;
  openedOn: SimDate;
  /** Fictional institution name (always simulated). */
  institution?: string;
  /** Fictional last four digits for display. */
  mask?: string;
  terms?: AccountTerms;
  /** For securities sub-ledgers: the brokerage/retirement cash account they belong to. */
  parentAccountId?: AccountId;
  /** Free-form grouping for income/expense accounts (e.g. budget category). */
  category?: string;
}

export type EntryDirection = 'debit' | 'credit';

export interface LedgerEntry {
  accountId: AccountId;
  direction: EntryDirection;
  /** Always a positive integer number of cents. */
  amount: Cents;
  memo?: string;
}

export type TransactionType =
  | 'opening_balance'
  | 'deposit'
  | 'withdrawal'
  | 'transfer'
  | 'income'
  | 'expense'
  | 'bill_payment'
  | 'credit_card_payment'
  | 'loan_payment'
  | 'interest_earned'
  | 'interest_charged'
  | 'dividend'
  | 'fee'
  | 'investment_buy'
  | 'investment_sell'
  | 'reversal';

export type TransactionStatus = 'pending' | 'posted' | 'voided';

export type SourceContext = 'seed' | 'banking' | 'budgeting' | 'exercise' | 'system' | 'brokerage';

export interface TransactionSource {
  context: SourceContext;
  challengeId?: string;
  attemptId?: string;
}

/** Structured, type-specific details retained for audit and explanation. */
export interface TransactionDetails {
  payee?: string;
  categoryAccountId?: AccountId;
  /** Debt account a loan or card payment was applied to. */
  debtAccountId?: AccountId;
  principal?: Cents;
  interest?: Cents;
  interestDays?: number;
  instrumentId?: string;
  /** Quantity in share units (see SHARE_SCALE). */
  quantityUnits?: number;
  priceCents?: Cents;
  fee?: Cents;
  costBasisRemoved?: Cents;
  realizedGain?: Cents;
  reason?: string;
}

export interface LedgerTransaction {
  id: TransactionId;
  /** Monotonic sequence number; the ledger order. */
  sequence: number;
  type: TransactionType;
  status: TransactionStatus;
  description: string;
  /** Simulation date the transaction takes effect. */
  effectiveDate: SimDate;
  /** Real-world timestamp the request was recorded (ISO-8601). */
  recordedAt: string;
  /** Real-world timestamp the transaction posted (ISO-8601), when posted. */
  postedAt?: string;
  /** Simulation date of posting (may differ from effectiveDate for settled pending items). */
  postedOn?: SimDate;
  voidedReason?: string;
  idempotencyKey: string;
  entries: LedgerEntry[];
  source: TransactionSource;
  details?: TransactionDetails;
  /** For reversal transactions: the original transaction being compensated. */
  reversalOf?: TransactionId;
}

export interface IdempotencyRecord {
  transactionId: TransactionId;
  fingerprint: string;
}

/** Incrementally maintained projection of posted balances, verified by reconciliation. */
export interface BalanceProjection {
  /** Sum of posted debits minus posted credits, per account (signed). */
  postedNet: Record<AccountId, Cents>;
}

export interface LedgerState {
  accounts: Record<AccountId, Account>;
  /** Append-only list in sequence order. Posted transactions are never edited. */
  transactions: LedgerTransaction[];
  idempotency: Record<string, IdempotencyRecord>;
  projection: BalanceProjection;
  nextSequence: number;
}

export interface AccountBalance {
  accountId: AccountId;
  /** Balance in the account's natural sign: positive = normal balance (asset owned, liability owed). */
  posted: Cents;
  /** Net effect of pending transactions (natural sign). */
  pending: Cents;
  /** Posted balance reduced by pending outflows (inflows are not available until posted). */
  available: Cents;
}
