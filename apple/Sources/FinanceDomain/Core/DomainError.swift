/// Error codes shared with `src/domain/core/result.ts` and the server's replies.
public enum DomainErrorCode: String, Codable, Sendable, CaseIterable {
    case validation = "VALIDATION"
    case invalidAmount = "INVALID_AMOUNT"
    case accountNotFound = "ACCOUNT_NOT_FOUND"
    case accountClosed = "ACCOUNT_CLOSED"
    case accountKindNotAllowed = "ACCOUNT_KIND_NOT_ALLOWED"
    case insufficientFunds = "INSUFFICIENT_FUNDS"
    case creditLimitExceeded = "CREDIT_LIMIT_EXCEEDED"
    case overpayment = "OVERPAYMENT"
    case unbalancedTransaction = "UNBALANCED_TRANSACTION"
    case scopeViolation = "SCOPE_VIOLATION"
    case idempotencyConflict = "IDEMPOTENCY_CONFLICT"
    case transactionNotFound = "TRANSACTION_NOT_FOUND"
    case notReversible = "NOT_REVERSIBLE"
    case alreadyReversed = "ALREADY_REVERSED"
    case invalidState = "INVALID_STATE"
    case invalidDate = "INVALID_DATE"
    case insufficientHoldings = "INSUFFICIENT_HOLDINGS"
    case notFound = "NOT_FOUND"
    case unreadable = "UNREADABLE"
    case unavailable = "UNAVAILABLE"
    /// Swift-only: the action needs a part of the engine that has not been migrated yet.
    case notYetMigrated = "NOT_YET_MIGRATED"
}

/// A learner-facing failure. Domain operations return these instead of throwing for user errors.
public struct DomainError: Error, Equatable, Sendable, Codable, CustomStringConvertible {
    public let code: DomainErrorCode
    public let message: String
    /// The form field the error belongs to, for accessible inline validation.
    public let field: String?

    public init(_ code: DomainErrorCode, _ message: String, field: String? = nil) {
        self.code = code
        self.message = message
        self.field = field
    }

    public var description: String { "\(code.rawValue): \(message)" }
}

public typealias DomainResult<T> = Result<T, DomainError>

@inline(__always)
func fail<T>(_ code: DomainErrorCode, _ message: String, field: String? = nil) -> DomainResult<T> {
    .failure(DomainError(code, message, field: field))
}

extension Result {
    /// The error of a failed result, or nil.
    public var failureValue: Failure? {
        if case .failure(let error) = self { return error }
        return nil
    }

    /// The value of a successful result, or nil.
    public var successValue: Success? {
        if case .success(let value) = self { return value }
        return nil
    }
}
