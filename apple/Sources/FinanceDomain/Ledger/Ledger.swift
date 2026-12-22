/// The virtual ledger: the single source of truth for simulated money.
///
/// A port of `src/domain/ledger/ledger.ts`. Every operation takes a ledger
/// value and returns either a complete new value or an error with the input
/// untouched, so posting is atomic by construction (Swift structs are values).

public struct PostingContext: Sendable {
    /// Real-world ISO-8601 timestamp, for audit.
    public var recordedAt: String
    /// The current simulation date.
    public var today: SimDate

    public init(recordedAt: String, today: SimDate) {
        self.recordedAt = recordedAt
        self.today = today
    }
}

public struct TransactionDraft: Sendable, Hashable {
    public var type: TransactionType
    public var description: String
    public var effectiveDate: SimDate
    public var idempotencyKey: String
    public var entries: [LedgerEntry]
    public var source: TransactionSource
    public var details: TransactionDetails?
    public var reversalOf: TransactionId?
    /// Defaults to posted. Pending transactions change the available balance only.
    public var status: TransactionStatus?

    public init(type: TransactionType, description: String, effectiveDate: SimDate, idempotencyKey: String, entries: [LedgerEntry], source: TransactionSource, details: TransactionDetails? = nil, reversalOf: TransactionId? = nil, status: TransactionStatus? = nil) {
        self.type = type
        self.description = description
        self.effectiveDate = effectiveDate
        self.idempotencyKey = idempotencyKey
        self.entries = entries
        self.source = source
        self.details = details
        self.reversalOf = reversalOf
        self.status = status
    }

    /// The draft as the TypeScript engine serialises it for its fingerprint.
    var fingerprintValue: JSONValue {
        var object: [String: JSONValue] = [
            "type": .string(type.rawValue),
            "description": .string(description),
            "effectiveDate": .string(effectiveDate.description),
            "idempotencyKey": .string(idempotencyKey),
            "entries": (try? JSONValue.from(entries)) ?? .array([]),
            "source": (try? JSONValue.from(source)) ?? .null,
            "status": .string((status ?? .posted).rawValue),
        ]
        if let details { object["details"] = try? JSONValue.from(details) }
        if let reversalOf { object["reversalOf"] = .string(reversalOf) }
        return .object(object)
    }
}

public struct RecordOutcome: Sendable {
    public var ledger: LedgerState
    public var transaction: LedgerTransaction
    /// True when the same request with the same idempotency key was already recorded.
    public var duplicate: Bool
}

public struct ReconciliationIssue: Hashable, Sendable {
    public enum Kind: String, Sendable { case unbalancedTransaction = "unbalanced_transaction", unknownAccount = "unknown_account", projectionMismatch = "projection_mismatch", trialBalance = "trial_balance", invalidAmount = "invalid_amount", idempotency }
    public var kind: Kind
    public var message: String
    public var accountId: AccountId?
    public var transactionId: TransactionId?
}

public struct ReconciliationReport: Sendable {
    public var ok: Bool { issues.isEmpty }
    public var issues: [ReconciliationIssue]
    public var postedTransactionCount: Int
    public var totalDebits: Int
    public var totalCredits: Int
}

public enum Ledger {
    public static let nonReversibleTypes: Set<TransactionType> = [
        .openingBalance, .loanPayment, .investmentBuy, .investmentSell, .reversal,
        // Charges posted by the simulated issuer or bank are part of the statement record.
        .interestCharged, .interestEarned, .fee,
    ]

    public static func openAccount(_ ledger: LedgerState, _ account: Account) -> DomainResult<LedgerState> {
        if account.id.trimmingCharacters(in: .whitespaces).isEmpty { return fail(.validation, "Account id is required") }
        if ledger.accounts[account.id] != nil { return fail(.validation, "Account \(account.id) already exists") }
        if account.name.trimmingCharacters(in: .whitespaces).isEmpty { return fail(.validation, "Account name is required", field: "name") }
        let expected = AccountRules.classFor(account.kind)
        if expected != account.accountClass { return fail(.validation, "Account kind \(account.kind.rawValue) must have class \(expected.rawValue)") }
        if account.scope == .challenge && account.challengeId == nil { return fail(.validation, "Challenge accounts must reference a challenge") }
        if account.scope != .challenge && account.challengeId != nil { return fail(.validation, "Only challenge accounts may reference a challenge") }
        var next = ledger
        next.accounts[account.id] = account
        next.projection.postedNet[account.id] = .zero
        return .success(next)
    }

    /// Validates a draft: balanced, positive whole amounts, open accounts, and challenge isolation.
    public static func validate(_ ledger: LedgerState, _ draft: TransactionDraft) -> DomainResult<Void> {
        if draft.idempotencyKey.trimmingCharacters(in: .whitespaces).isEmpty { return fail(.validation, "An idempotency key is required") }
        if draft.description.trimmingCharacters(in: .whitespaces).isEmpty { return fail(.validation, "A description is required", field: "description") }
        if draft.entries.count < 2 { return fail(.unbalancedTransaction, "A transaction needs at least two entries") }

        var debits = 0
        var credits = 0
        var debitAccounts = Set<AccountId>()
        var creditAccounts = Set<AccountId>()
        var challengeId: String?
        var usesProfile = false

        for entry in draft.entries {
            if !entry.amount.isSafe || entry.amount.rawValue <= 0 {
                return fail(.invalidAmount, "Every entry amount must be a positive whole number of cents", field: "amount")
            }
            guard let account = ledger.accounts[entry.accountId] else { return fail(.accountNotFound, "Account \(entry.accountId) not found") }
            if account.status != .open { return fail(.accountClosed, "\(account.name) is closed") }
            if draft.effectiveDate < account.openedOn {
                return fail(.invalidDate, "\(account.name) was not open on \(draft.effectiveDate)", field: "date")
            }
            if entry.direction == .debit {
                debits += entry.amount.rawValue
                debitAccounts.insert(entry.accountId)
            } else {
                credits += entry.amount.rawValue
                creditAccounts.insert(entry.accountId)
            }
            if account.scope == .profile { usesProfile = true }
            if account.scope == .challenge {
                if let existing = challengeId, existing != account.challengeId {
                    return fail(.scopeViolation, "A transaction cannot move money between different challenges")
                }
                challengeId = account.challengeId
            }
        }
        if !debitAccounts.isDisjoint(with: creditAccounts) {
            return fail(.validation, "An account cannot be debited and credited in the same transaction")
        }
        if debits != credits { return fail(.unbalancedTransaction, "Debits (\(debits)) must equal credits (\(credits))") }
        if usesProfile && challengeId != nil { return fail(.scopeViolation, "Challenge accounts are isolated from your persistent profile") }
        if let challengeId, draft.source.challengeId != challengeId {
            return fail(.scopeViolation, "Challenge postings must declare their challenge in the source context")
        }
        return .success(())
    }

    static func apply(_ entries: [LedgerEntry], to postedNet: inout [AccountId: Cents]) {
        for entry in entries {
            postedNet[entry.accountId, default: .zero] += Cents(entry.signed)
        }
    }

    static func transactionId(_ sequence: Int) -> TransactionId {
        let digits = String(sequence)
        return "txn_" + String(repeating: "0", count: max(0, 6 - digits.count)) + digits
    }

    /// Records a transaction atomically. A repeated key with identical content returns the
    /// original transaction; a repeated key with different content is refused.
    public static func record(_ ledger: LedgerState, _ draft: TransactionDraft, _ ctx: PostingContext, fingerprint requestFingerprint: String? = nil) -> DomainResult<RecordOutcome> {
        let print = requestFingerprint ?? Fingerprint.of(draft.fingerprintValue)
        if let existing = ledger.idempotency[draft.idempotencyKey] {
            if existing.fingerprint != print { return fail(.idempotencyConflict, "This request key was already used for a different transaction") }
            guard let transaction = ledger.transactions.first(where: { $0.id == existing.transactionId }) else {
                return fail(.invalidState, "Idempotency record references a missing transaction")
            }
            return .success(RecordOutcome(ledger: ledger, transaction: transaction, duplicate: true))
        }
        if case .failure(let error) = validate(ledger, draft) { return .failure(error) }

        let status = draft.status ?? .posted
        let sequence = ledger.nextSequence
        let transaction = LedgerTransaction(
            id: transactionId(sequence),
            sequence: sequence,
            type: draft.type,
            status: status,
            description: draft.description.trimmingCharacters(in: .whitespacesAndNewlines),
            effectiveDate: draft.effectiveDate,
            recordedAt: ctx.recordedAt,
            postedAt: status == .posted ? ctx.recordedAt : nil,
            postedOn: status == .posted ? ctx.today : nil,
            voidedReason: nil,
            idempotencyKey: draft.idempotencyKey,
            entries: draft.entries,
            source: draft.source,
            details: draft.details,
            reversalOf: draft.reversalOf
        )
        var next = ledger
        next.transactions.append(transaction)
        next.idempotency[draft.idempotencyKey] = IdempotencyRecord(transactionId: transaction.id, fingerprint: print)
        if status == .posted { apply(transaction.entries, to: &next.projection.postedNet) }
        next.nextSequence = sequence + 1
        return .success(RecordOutcome(ledger: next, transaction: transaction, duplicate: false))
    }

    public static func find(_ ledger: LedgerState, _ id: TransactionId) -> LedgerTransaction? {
        ledger.transactions.first { $0.id == id }
    }

    private static func replace(_ ledger: inout LedgerState, _ updated: LedgerTransaction) {
        if let index = ledger.transactions.firstIndex(where: { $0.id == updated.id }) { ledger.transactions[index] = updated }
    }

    /// Moves a pending transaction to posted. Posted transactions never change afterwards.
    public static func settlePending(_ ledger: LedgerState, _ id: TransactionId, _ ctx: PostingContext) -> DomainResult<(ledger: LedgerState, transaction: LedgerTransaction)> {
        guard let transaction = find(ledger, id) else { return fail(.transactionNotFound, "Transaction \(id) not found") }
        if transaction.status != .pending { return fail(.invalidState, "Only pending transactions can be settled") }
        let draft = TransactionDraft(type: transaction.type, description: transaction.description, effectiveDate: transaction.effectiveDate, idempotencyKey: transaction.idempotencyKey, entries: transaction.entries, source: transaction.source, details: transaction.details, reversalOf: transaction.reversalOf, status: .posted)
        if case .failure(let error) = validate(ledger, draft) { return .failure(error) }
        var posted = transaction
        posted.status = .posted
        posted.postedAt = ctx.recordedAt
        posted.postedOn = ctx.today
        var next = ledger
        replace(&next, posted)
        apply(posted.entries, to: &next.projection.postedNet)
        return .success((next, posted))
    }

    /// Cancels a pending transaction. It stays in history with its reason.
    public static func voidPending(_ ledger: LedgerState, _ id: TransactionId, reason: String) -> DomainResult<(ledger: LedgerState, transaction: LedgerTransaction)> {
        guard let transaction = find(ledger, id) else { return fail(.transactionNotFound, "Transaction \(id) not found") }
        if transaction.status != .pending { return fail(.invalidState, "Only pending transactions can be cancelled") }
        var voided = transaction
        voided.status = .voided
        voided.voidedReason = reason
        var next = ledger
        replace(&next, voided)
        return .success((next, voided))
    }

    public static func reversal(for id: TransactionId, in ledger: LedgerState) -> LedgerTransaction? {
        ledger.transactions.first { $0.reversalOf == id && $0.status == .posted }
    }

    public static func canReverse(_ ledger: LedgerState, _ transaction: LedgerTransaction) -> DomainResult<Void> {
        if transaction.status != .posted { return fail(.notReversible, "Only posted transactions can be reversed") }
        if nonReversibleTypes.contains(transaction.type) { return fail(.notReversible, "This type of transaction is corrected with new activity, not a reversal") }
        if reversal(for: transaction.id, in: ledger) != nil { return fail(.alreadyReversed, "This transaction has already been reversed") }
        return .success(())
    }

    /// The compensating draft: the same entries with directions swapped.
    public static func reversalDraft(_ ledger: LedgerState, _ id: TransactionId, idempotencyKey: String, reason: String, today: SimDate) -> DomainResult<TransactionDraft> {
        guard let original = find(ledger, id) else { return fail(.transactionNotFound, "Transaction \(id) not found") }
        if case .failure(let error) = canReverse(ledger, original) { return .failure(error) }
        return .success(TransactionDraft(
            type: .reversal,
            description: "Reversal: \(original.description)",
            effectiveDate: today,
            idempotencyKey: idempotencyKey,
            entries: original.entries.map { LedgerEntry($0.accountId, $0.direction.opposite, $0.amount, memo: $0.memo) },
            source: original.source,
            details: TransactionDetails(reason: reason),
            reversalOf: original.id
        ))
    }

    /// Balances for every account: posted from the verified projection, pending folded live.
    public static func balances(_ ledger: LedgerState) -> [AccountId: AccountBalance] {
        var pendingNet: [AccountId: Int] = [:]
        var pendingOutflow: [AccountId: Int] = [:]
        for transaction in ledger.transactions where transaction.status == .pending {
            for entry in transaction.entries {
                pendingNet[entry.accountId, default: 0] += entry.signed
                if entry.direction == .credit { pendingOutflow[entry.accountId, default: 0] += entry.amount.rawValue }
            }
        }
        var result: [AccountId: AccountBalance] = [:]
        for account in ledger.accounts.values {
            let posted = AccountRules.naturalBalance(account.accountClass, debitMinusCredit: ledger.projection.postedNet[account.id]?.rawValue ?? 0)
            let pending = AccountRules.naturalBalance(account.accountClass, debitMinusCredit: pendingNet[account.id] ?? 0)
            let available = account.accountClass == .asset ? posted - Cents(pendingOutflow[account.id] ?? 0) : posted + pending
            result[account.id] = AccountBalance(accountId: account.id, posted: posted, pending: pending, available: available)
        }
        return result
    }

    public static func balance(_ ledger: LedgerState, _ accountId: AccountId) -> AccountBalance? {
        guard let account = ledger.accounts[accountId] else { return nil }
        var pendingNet = 0
        var pendingOutflow = 0
        for transaction in ledger.transactions where transaction.status == .pending {
            for entry in transaction.entries where entry.accountId == accountId {
                pendingNet += entry.signed
                if entry.direction == .credit { pendingOutflow += entry.amount.rawValue }
            }
        }
        let posted = AccountRules.naturalBalance(account.accountClass, debitMinusCredit: ledger.projection.postedNet[accountId]?.rawValue ?? 0)
        let pending = AccountRules.naturalBalance(account.accountClass, debitMinusCredit: pendingNet)
        let available = account.accountClass == .asset ? posted - Cents(pendingOutflow) : posted + pending
        return AccountBalance(accountId: accountId, posted: posted, pending: pending, available: available)
    }

    /// Recomputes balances from raw entries and checks every integrity invariant.
    public static func reconcile(_ ledger: LedgerState) -> ReconciliationReport {
        var issues: [ReconciliationIssue] = []
        var recomputed: [AccountId: Int] = [:]
        var totalDebits = 0
        var totalCredits = 0
        var postedCount = 0
        for transaction in ledger.transactions {
            var debits = 0
            var credits = 0
            for entry in transaction.entries {
                if !entry.amount.isSafe || entry.amount.rawValue <= 0 {
                    issues.append(.init(kind: .invalidAmount, message: "Invalid amount in \(transaction.id)", transactionId: transaction.id))
                }
                if ledger.accounts[entry.accountId] == nil {
                    issues.append(.init(kind: .unknownAccount, message: "\(transaction.id) references unknown account \(entry.accountId)", accountId: entry.accountId, transactionId: transaction.id))
                }
                if entry.direction == .debit { debits += entry.amount.rawValue } else { credits += entry.amount.rawValue }
                if transaction.status == .posted { recomputed[entry.accountId, default: 0] += entry.signed }
            }
            if debits != credits {
                issues.append(.init(kind: .unbalancedTransaction, message: "\(transaction.id) debits \(debits) ≠ credits \(credits)", transactionId: transaction.id))
            }
            if transaction.status == .posted {
                postedCount += 1
                totalDebits += debits
                totalCredits += credits
            }
            let record = ledger.idempotency[transaction.idempotencyKey]
            if record == nil || record?.transactionId != transaction.id {
                issues.append(.init(kind: .idempotency, message: "\(transaction.id) is missing its idempotency record", transactionId: transaction.id))
            }
        }
        if totalDebits != totalCredits {
            issues.append(.init(kind: .trialBalance, message: "Trial balance is off: debits \(totalDebits) ≠ credits \(totalCredits)"))
        }
        let ids = Set(ledger.accounts.keys).union(ledger.projection.postedNet.keys).union(recomputed.keys)
        for id in ids.sorted() {
            let projected = ledger.projection.postedNet[id]?.rawValue ?? 0
            let actual = recomputed[id] ?? 0
            if projected != actual {
                issues.append(.init(kind: .projectionMismatch, message: "Projected balance for \(id) (\(projected)) does not match entries (\(actual))", accountId: id))
            }
        }
        return ReconciliationReport(issues: issues, postedTransactionCount: postedCount, totalDebits: totalDebits, totalCredits: totalCredits)
    }

    /// Rebuilds the projection from posted entries (repairs a corrupted cache).
    public static func rebuildProjection(_ ledger: LedgerState) -> LedgerState {
        var postedNet: [AccountId: Cents] = [:]
        for id in ledger.accounts.keys { postedNet[id] = .zero }
        for transaction in ledger.transactions where transaction.status == .posted { apply(transaction.entries, to: &postedNet) }
        var next = ledger
        next.projection = BalanceProjection(postedNet: postedNet)
        return next
    }

    public struct RunningBalanceRow: Sendable {
        public var transaction: LedgerTransaction
        public var change: Cents
        public var balance: Cents
    }

    /// Posted balance of an account after each of its posted transactions, in ledger order.
    public static func runningBalances(_ ledger: LedgerState, _ accountId: AccountId) -> [RunningBalanceRow] {
        guard let account = ledger.accounts[accountId] else { return [] }
        var net = 0
        var rows: [RunningBalanceRow] = []
        for transaction in ledger.transactions where transaction.status == .posted {
            guard transaction.entries.contains(where: { $0.accountId == accountId }) else { continue }
            let delta = transaction.entries.filter { $0.accountId == accountId }.reduce(0) { $0 + $1.signed }
            net += delta
            rows.append(RunningBalanceRow(transaction: transaction, change: AccountRules.naturalBalance(account.accountClass, debitMinusCredit: delta), balance: AccountRules.naturalBalance(account.accountClass, debitMinusCredit: net)))
        }
        return rows
    }
}

import Foundation
