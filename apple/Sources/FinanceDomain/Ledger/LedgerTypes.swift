/// Ledger data types, field-for-field compatible with `src/domain/ledger/types.ts`.
/// Optional properties are omitted from JSON when nil, as in the saved documents.

public typealias AccountId = String
public typealias TransactionId = String

/// Accounting class: decides the account's normal balance side.
public enum AccountClass: String, Codable, Sendable, CaseIterable {
    case asset, liability, equity, income, expense
}

public enum AccountKind: String, Codable, Sendable, CaseIterable {
    case checking, savings, cash
    case brokerageCash = "brokerage_cash"
    case retirementCash = "retirement_cash"
    case securities
    case creditCard = "credit_card"
    case loan, funding
    case openingEquity = "opening_equity"
    case income, expense
}

/// profile: the learner's persistent identity; challenge: one exercise attempt; system: bookkeeping.
public enum AccountScope: String, Codable, Sendable {
    case profile, challenge, system
}

public enum AccountStatus: String, Codable, Sendable {
    case open, closed
}

public struct DepositTerms: Codable, Hashable, Sendable {
    public var apyBps: BasisPoints
    public init(apyBps: BasisPoints) { self.apyBps = apyBps }
}

public struct CreditCardTerms: Codable, Hashable, Sendable {
    public var aprBps: BasisPoints
    public var creditLimit: Cents
    /// The minimum payment is never below this floor unless the balance is smaller.
    public var minimumPayment: Cents
    public var minimumPaymentBps: BasisPoints?
    public var lateFee: Cents?
    public var dueDays: Int?

    public init(aprBps: BasisPoints, creditLimit: Cents, minimumPayment: Cents, minimumPaymentBps: BasisPoints? = nil, lateFee: Cents? = nil, dueDays: Int? = nil) {
        self.aprBps = aprBps
        self.creditLimit = creditLimit
        self.minimumPayment = minimumPayment
        self.minimumPaymentBps = minimumPaymentBps
        self.lateFee = lateFee
        self.dueDays = dueDays
    }
}

public enum LoanType: String, Codable, Sendable {
    case student, auto, personal, mortgage
}

public struct LoanTerms: Codable, Hashable, Sendable {
    public var aprBps: BasisPoints
    public var originalPrincipal: Cents
    public var termMonths: Int
    public var scheduledPayment: Cents
    /// Interest has been charged through this date.
    public var interestPaidThrough: SimDate
    public var loanType: LoanType

    public init(aprBps: BasisPoints, originalPrincipal: Cents, termMonths: Int, scheduledPayment: Cents, interestPaidThrough: SimDate, loanType: LoanType) {
        self.aprBps = aprBps
        self.originalPrincipal = originalPrincipal
        self.termMonths = termMonths
        self.scheduledPayment = scheduledPayment
        self.interestPaidThrough = interestPaidThrough
        self.loanType = loanType
    }
}

/// Discriminated by `type` in JSON: "deposit", "credit_card" or "loan".
public enum AccountTerms: Codable, Hashable, Sendable {
    case deposit(DepositTerms)
    case creditCard(CreditCardTerms)
    case loan(LoanTerms)

    private enum TypeKey: String, CodingKey { case type }

    public init(from decoder: Decoder) throws {
        let type = try decoder.container(keyedBy: TypeKey.self).decode(String.self, forKey: .type)
        switch type {
        case "deposit": self = .deposit(try DepositTerms(from: decoder))
        case "credit_card": self = .creditCard(try CreditCardTerms(from: decoder))
        case "loan": self = .loan(try LoanTerms(from: decoder))
        default:
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Unknown account terms type \(type)"))
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: TypeKey.self)
        switch self {
        case .deposit(let t): try container.encode("deposit", forKey: .type); try t.encode(to: encoder)
        case .creditCard(let t): try container.encode("credit_card", forKey: .type); try t.encode(to: encoder)
        case .loan(let t): try container.encode("loan", forKey: .type); try t.encode(to: encoder)
        }
    }

    public var deposit: DepositTerms? { if case .deposit(let t) = self { return t }; return nil }
    public var creditCard: CreditCardTerms? { if case .creditCard(let t) = self { return t }; return nil }
    public var loan: LoanTerms? { if case .loan(let t) = self { return t }; return nil }
}

public struct Account: Codable, Hashable, Sendable, Identifiable {
    public var id: AccountId
    public var name: String
    public var accountClass: AccountClass
    public var kind: AccountKind
    public var scope: AccountScope
    /// Present when scope is challenge. Postings never mix challenges.
    public var challengeId: String?
    public var status: AccountStatus
    public var currency: CurrencyCode
    public var openedOn: SimDate
    /// Fictional institution name (always simulated).
    public var institution: String?
    /// Fictional last four digits.
    public var mask: String?
    public var terms: AccountTerms?
    /// For securities sub-ledgers: the brokerage or retirement cash account they belong to.
    public var parentAccountId: AccountId?
    public var category: String?

    enum CodingKeys: String, CodingKey {
        case id, name, kind, scope, challengeId, status, currency, openedOn, institution, mask, terms, parentAccountId, category
        case accountClass = "class"
    }

    public init(id: AccountId, name: String, kind: AccountKind, scope: AccountScope, openedOn: SimDate, challengeId: String? = nil, status: AccountStatus = .open, institution: String? = nil, mask: String? = nil, terms: AccountTerms? = nil, parentAccountId: AccountId? = nil, category: String? = nil) {
        self.id = id
        self.name = name
        self.accountClass = AccountRules.classFor(kind)
        self.kind = kind
        self.scope = scope
        self.challengeId = challengeId
        self.status = status
        self.currency = .usd
        self.openedOn = openedOn
        self.institution = institution
        self.mask = mask
        self.terms = terms
        self.parentAccountId = parentAccountId
        self.category = category
    }
}

public enum EntryDirection: String, Codable, Sendable {
    case debit, credit

    public var opposite: EntryDirection { self == .debit ? .credit : .debit }
}

public struct LedgerEntry: Codable, Hashable, Sendable {
    public var accountId: AccountId
    public var direction: EntryDirection
    /// Always a positive whole number of cents.
    public var amount: Cents
    public var memo: String?

    public init(_ accountId: AccountId, _ direction: EntryDirection, _ amount: Cents, memo: String? = nil) {
        self.accountId = accountId
        self.direction = direction
        self.amount = amount
        self.memo = memo
    }

    public static func debit(_ accountId: AccountId, _ amount: Cents, memo: String? = nil) -> LedgerEntry { LedgerEntry(accountId, .debit, amount, memo: memo) }
    public static func credit(_ accountId: AccountId, _ amount: Cents, memo: String? = nil) -> LedgerEntry { LedgerEntry(accountId, .credit, amount, memo: memo) }

    /// Debit minus credit contribution of this entry.
    var signed: Int { direction == .debit ? amount.rawValue : -amount.rawValue }
}

public enum TransactionType: String, Codable, Sendable, CaseIterable {
    case openingBalance = "opening_balance"
    case deposit, withdrawal, transfer, income, expense
    case billPayment = "bill_payment"
    case creditCardPayment = "credit_card_payment"
    case loanPayment = "loan_payment"
    case interestEarned = "interest_earned"
    case interestCharged = "interest_charged"
    case dividend, fee
    case investmentBuy = "investment_buy"
    case investmentSell = "investment_sell"
    case reversal
}

public enum TransactionStatus: String, Codable, Sendable {
    case pending, posted, voided
}

public enum SourceContext: String, Codable, Sendable {
    case seed, banking, budgeting, exercise, system, brokerage
}

public struct TransactionSource: Codable, Hashable, Sendable {
    public var context: SourceContext
    public var challengeId: String?
    public var attemptId: String?

    public init(_ context: SourceContext, challengeId: String? = nil, attemptId: String? = nil) {
        self.context = context
        self.challengeId = challengeId
        self.attemptId = attemptId
    }
}

/// Type-specific details kept for audit and explanation.
public struct TransactionDetails: Codable, Hashable, Sendable {
    public var payee: String?
    public var categoryAccountId: AccountId?
    public var debtAccountId: AccountId?
    public var principal: Cents?
    public var interest: Cents?
    public var interestDays: Int?
    public var instrumentId: String?
    /// Quantity in share units (see `Holdings.shareScale`).
    public var quantityUnits: Int?
    public var priceCents: Cents?
    public var fee: Cents?
    public var costBasisRemoved: Cents?
    public var realizedGain: Cents?
    public var reason: String?

    public init(payee: String? = nil, categoryAccountId: AccountId? = nil, debtAccountId: AccountId? = nil, principal: Cents? = nil, interest: Cents? = nil, interestDays: Int? = nil, instrumentId: String? = nil, quantityUnits: Int? = nil, priceCents: Cents? = nil, fee: Cents? = nil, costBasisRemoved: Cents? = nil, realizedGain: Cents? = nil, reason: String? = nil) {
        self.payee = payee
        self.categoryAccountId = categoryAccountId
        self.debtAccountId = debtAccountId
        self.principal = principal
        self.interest = interest
        self.interestDays = interestDays
        self.instrumentId = instrumentId
        self.quantityUnits = quantityUnits
        self.priceCents = priceCents
        self.fee = fee
        self.costBasisRemoved = costBasisRemoved
        self.realizedGain = realizedGain
        self.reason = reason
    }
}

public struct LedgerTransaction: Codable, Hashable, Sendable, Identifiable {
    public var id: TransactionId
    /// Monotonic sequence number: the ledger order.
    public var sequence: Int
    public var type: TransactionType
    public var status: TransactionStatus
    public var description: String
    /// Simulation date the transaction takes effect.
    public var effectiveDate: SimDate
    /// Real-world ISO-8601 timestamp the request was recorded.
    public var recordedAt: String
    public var postedAt: String?
    public var postedOn: SimDate?
    public var voidedReason: String?
    public var idempotencyKey: String
    public var entries: [LedgerEntry]
    public var source: TransactionSource
    public var details: TransactionDetails?
    /// For reversals: the transaction being compensated.
    public var reversalOf: TransactionId?
}

public struct IdempotencyRecord: Codable, Hashable, Sendable {
    public var transactionId: TransactionId
    public var fingerprint: String
}

/// Incrementally maintained posted balances (debits minus credits), verified by reconciliation.
public struct BalanceProjection: Codable, Hashable, Sendable {
    public var postedNet: [AccountId: Cents]
}

public struct LedgerState: Codable, Hashable, Sendable {
    public var accounts: [AccountId: Account]
    /// Append-only, in sequence order. Posted transactions are never edited.
    public var transactions: [LedgerTransaction]
    public var idempotency: [String: IdempotencyRecord]
    public var projection: BalanceProjection
    public var nextSequence: Int

    public init() {
        accounts = [:]
        transactions = []
        idempotency = [:]
        projection = BalanceProjection(postedNet: [:])
        nextSequence = 1
    }
}

public struct AccountBalance: Hashable, Sendable {
    public var accountId: AccountId
    /// Natural sign: positive means an asset owned or a debt owed.
    public var posted: Cents
    public var pending: Cents
    /// Posted balance less pending outflows.
    public var available: Cents
}
