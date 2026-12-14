/** Explicit success/failure results for domain operations (no thrown control flow for user errors). */

export type DomainErrorCode =
  | 'VALIDATION'
  | 'INVALID_AMOUNT'
  | 'ACCOUNT_NOT_FOUND'
  | 'ACCOUNT_CLOSED'
  | 'ACCOUNT_KIND_NOT_ALLOWED'
  | 'INSUFFICIENT_FUNDS'
  | 'CREDIT_LIMIT_EXCEEDED'
  | 'OVERPAYMENT'
  | 'UNBALANCED_TRANSACTION'
  | 'SCOPE_VIOLATION'
  | 'IDEMPOTENCY_CONFLICT'
  | 'TRANSACTION_NOT_FOUND'
  | 'NOT_REVERSIBLE'
  | 'ALREADY_REVERSED'
  | 'INVALID_STATE'
  | 'INVALID_DATE'
  | 'INSUFFICIENT_HOLDINGS'
  | 'NOT_FOUND'
  | 'UNREADABLE'
  /** Code or content loaded on first use could not be fetched (for example, offline). */
  | 'UNAVAILABLE';

export interface DomainError {
  code: DomainErrorCode;
  message: string;
  /** Optional form field the error relates to, for accessible inline validation. */
  field?: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: DomainError };

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function fail<T = never>(code: DomainErrorCode, message: string, field?: string): Result<T> {
  return { ok: false, error: field ? { code, message, field } : { code, message } };
}
