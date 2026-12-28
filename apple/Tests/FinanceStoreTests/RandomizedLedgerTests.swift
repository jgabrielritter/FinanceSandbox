import Foundation
import Testing
@testable import FinanceDomain
@testable import FinancePersistence
@testable import FinanceStore

/// Seeded randomized command sequences against the real starting ledger (FI-1).
///
/// Every run uses the same seeds, so a failure names the seed and step that reproduce it. Each
/// sequence mixes valid and invalid commands (bad amounts, unknown accounts, overdrafts, past dates,
/// reused keys with other payloads), retries, reversals, scheduled bills and cancellations, and checks
/// after every step that:
/// - a refused command leaves the ledger exactly as it was,
/// - a retried command (same key, same request) records nothing new,
/// - every recorded transaction balances,
/// - the projection matches balances recomputed from raw entries (`Ledger.reconcile`),
/// - cash never goes below zero, learner charges never take the card past its limit, a card or loan
///   payment is never larger than what is owed, and the loan never goes below zero.
///
/// A card *can* end up with a credit balance: reversing a purchase after the card was paid refunds it
/// to the card, as a real card issuer would. That is allowed and still reconciles.
@Suite("Randomized ledger sequences reconcile")
struct RandomizedLedgerTests {
    /// SplitMix64: small, fast and the same on every platform.
    struct SeededGenerator: RandomNumberGenerator {
        var state: UInt64
        mutating func next() -> UInt64 {
            state &+= 0x9E37_79B9_7F4A_7C15
            var z = state
            z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
            z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
            return z ^ (z >> 31)
        }
    }

    static let sequences = 10_000
    static let stepsPerSequence = 6

    let start: AppDocument
    let ctx: PostingContext
    let cash: [AccountId] = ["pf:checking", "pf:savings", "pf:wallet"]
    let categories: [AccountId] = ["sys:expense:groceries", "sys:expense:dining", "sys:expense:utilities", "sys:expense:housing"]

    init() throws {
        let url = try #require(Bundle.module.url(forResource: "InitialState", withExtension: "json", subdirectory: "Fixtures"))
        start = try AppDocument(json: Data(contentsOf: url))
        ctx = PostingContext(recordedAt: "2026-12-14T10:00:00.000Z", today: start.today)
    }

    enum Step {
        case command(FinancialCommand.Action, key: String)
        case retry(Int)
        case conflictingRetry(Int)
        case reverse(Int)
        case cancel(Int)
    }

    /// An amount that is usually valid, sometimes an edge case.
    func amount(_ rng: inout SeededGenerator) -> Cents {
        switch Int.random(in: 0..<20, using: &rng) {
        case 0: return .zero
        case 1: return Cents(-Int.random(in: 1...10_000, using: &rng))
        case 2: return Cents(Cents.maxSafe + 1)
        case 3: return Cents(Int.random(in: 1_000_000_00...9_000_000_000_00, using: &rng)) // far beyond any balance
        case 4: return 1
        default: return Cents(Int.random(in: 1...250_000, using: &rng))
        }
    }

    func account(_ pool: [AccountId], _ rng: inout SeededGenerator) -> AccountId {
        Int.random(in: 0..<25, using: &rng) == 0 ? "pf:does-not-exist" : pool.randomElement(using: &rng)!
    }

    func action(_ rng: inout SeededGenerator) -> FinancialCommand.Action {
        let a = amount(&rng)
        switch Int.random(in: 0..<9, using: &rng) {
        case 0: return .deposit(accountId: account(cash, &rng), amount: a)
        case 1: return .withdrawal(accountId: account(["pf:checking", "pf:savings"], &rng), toAccountId: "pf:wallet", amount: a)
        case 2:
            var pair = cash.shuffled(using: &rng)
            if Int.random(in: 0..<20, using: &rng) == 0 { pair[1] = pair[0] } // same account both sides
            return .transfer(fromAccountId: pair[0], toAccountId: pair[1], amount: a)
        case 3: return .expense(fromAccountId: account(cash + ["pf:card"], &rng), amount: a, categoryAccountId: categories.randomElement(using: &rng)!, payee: "Store")
        case 4:
            let offset = Int.random(in: -3...20, using: &rng)
            return .billPayment(fromAccountId: account(["pf:checking", "pf:savings"], &rng), amount: a, categoryAccountId: "sys:expense:utilities", payee: "Utility",
                                scheduledDate: offset == 0 ? nil : start.today.adding(days: offset))
        case 5: return .creditCardPayment(fromAccountId: account(["pf:checking", "pf:savings"], &rng), cardAccountId: "pf:card", amount: a)
        case 6: return .loanPayment(fromAccountId: account(["pf:checking", "pf:savings"], &rng), loanAccountId: "pf:student-loan", amount: a)
        case 7: return .income(accountId: account(["pf:checking", "pf:savings"], &rng), amount: a, payer: "Employer")
        // Fees on checking only: issuer-posted card fees and interest are exempt from the credit-limit
        // check by design (`TransactionProcessor.checkFunds`), as a real card can go over limit through
        // fees. The learner cannot post a fee; only the simulation clock does.
        default: return .fee(accountId: account(["pf:checking"], &rng), amount: a, reason: "Service fee")
        }
    }

    func step(_ index: Int, _ previousCount: Int, _ rng: inout SeededGenerator) -> Step {
        guard previousCount > 0 else { return .command(action(&rng), key: "k\(index)") }
        switch Int.random(in: 0..<14, using: &rng) {
        case 0: return .retry(Int.random(in: 0..<previousCount, using: &rng))
        case 1: return .conflictingRetry(Int.random(in: 0..<previousCount, using: &rng))
        case 2: return .reverse(Int.random(in: 0..<previousCount, using: &rng))
        case 3: return .cancel(Int.random(in: 0..<previousCount, using: &rng))
        default: return .command(action(&rng), key: "k\(index)")
        }
    }

    func command(_ action: FinancialCommand.Action, _ key: String) -> FinancialCommand {
        FinancialCommand(action, idempotencyKey: key, source: TransactionSource(.banking), description: "Randomized \(key)")
    }

    func amountOf(_ action: FinancialCommand.Action) -> Cents? {
        switch action {
        case let .deposit(_, a, _), let .withdrawal(_, _, a), let .transfer(_, _, a), let .income(_, a, _, _), let .expense(_, a, _, _),
             let .billPayment(_, a, _, _, _), let .creditCardPayment(_, _, a), let .loanPayment(_, _, a), let .fee(_, a, _),
             let .interestEarned(_, a), let .interestCharged(_, a), let .openingBalance(_, a), let .dividend(_, _, a): return a
        default: return nil
        }
    }

    /// Checks every invariant on a ledger the engine accepted.
    func checkInvariants(_ ledger: LedgerState, _ where_: String) {
        let report = Ledger.reconcile(ledger)
        #expect(report.ok, "\(where_): \(report.issues.prefix(3).map(\.message))")
        #expect(report.totalDebits == report.totalCredits, "\(where_): trial balance")
        for t in ledger.transactions {
            let debits = t.entries.filter { $0.direction == .debit }.reduce(0) { $0 + $1.amount.rawValue }
            let credits = t.entries.filter { $0.direction == .credit }.reduce(0) { $0 + $1.amount.rawValue }
            if debits != credits { Issue.record("\(where_): \(t.id) does not balance"); break }
        }
        let balances = Ledger.balances(ledger)
        for id in cash { #expect((balances[id]?.posted ?? .zero) >= .zero && (balances[id]?.available ?? .zero) >= .zero, "\(where_): \(id) below zero") }
        let limit = ledger.accounts["pf:card"]?.terms?.creditCard?.creditLimit ?? .zero
        let card = balances["pf:card"]
        #expect((card?.posted ?? .zero) + max(.zero, card?.pending ?? .zero) <= limit, "\(where_): card past limit")
        #expect((balances["pf:student-loan"]?.posted ?? .zero) >= .zero, "\(where_): loan overpaid")
    }

    @Test func tenThousandSeededSequences() {
        var accepted = 0, refused = 0, retried = 0
        for seed in 0..<Self.sequences {
            var rng = SeededGenerator(state: UInt64(seed))
            var ledger = start.ledger
            var history: [(command: FinancialCommand, transaction: LedgerTransaction)] = []
            for i in 0..<Self.stepsPerSequence {
                let label = "seed \(seed) step \(i)"
                let before = ledger
                switch step(i, history.count, &rng) {
                case let .command(action, key):
                    let cmd = command(action, key)
                    switch TransactionProcessor.process(ledger, cmd, ctx) {
                    case .failure:
                        refused += 1
                    case .success(let outcome):
                        #expect(!outcome.duplicate, "\(label): fresh key reported as duplicate")
                        if let a = amountOf(action) { #expect(a > .zero && a.isSafe, "\(label): accepted amount \(a)") }
                        #expect(outcome.ledger.transactions.count == before.transactions.count + 1, "\(label): expected one new transaction")
                        let owedBefore = Ledger.balances(before)
                        if case let .creditCardPayment(_, card, a) = action { #expect(a <= (owedBefore[card]?.posted ?? .zero), "\(label): card overpaid") }
                        if case let .loanPayment(_, loan, a) = action { #expect(a <= (owedBefore[loan]?.posted ?? .zero), "\(label): loan overpaid") }
                        ledger = outcome.ledger
                        history.append((cmd, outcome.transaction))
                        accepted += 1
                    }
                case let .retry(n):
                    let original = history[n]
                    switch TransactionProcessor.process(ledger, original.command, ctx) {
                    case .failure(let e): Issue.record("\(label): retry refused: \(e.message)")
                    case .success(let outcome):
                        #expect(outcome.duplicate, "\(label): retry was not a duplicate")
                        #expect(outcome.ledger == before, "\(label): retry changed the ledger")
                        #expect(outcome.transaction.id == original.transaction.id)
                    }
                    retried += 1
                case let .conflictingRetry(n):
                    let reused = command(.deposit(accountId: "pf:checking", amount: 7_77), history[n].command.idempotencyKey)
                    if case .success(let o) = TransactionProcessor.process(ledger, reused, ctx), !(o.duplicate && o.ledger == before) {
                        Issue.record("\(label): a reused key with another request was recorded")
                    }
                case let .reverse(n):
                    if case .success(let outcome) = TransactionProcessor.reverse(ledger, history[n].transaction.id, idempotencyKey: "r\(i)", reason: "Mistake", ctx) {
                        #expect(outcome.transaction.reversalOf == history[n].transaction.id)
                        #expect(outcome.ledger.transactions.contains { $0.id == history[n].transaction.id }, "\(label): original removed")
                        ledger = outcome.ledger
                        accepted += 1
                    } else { refused += 1 }
                case let .cancel(n):
                    if case .success(let result) = TransactionProcessor.cancelPending(ledger, history[n].transaction.id) {
                        #expect(history[n].transaction.status == .pending, "\(label): cancelled a posted transaction")
                        ledger = result.ledger
                        accepted += 1
                    } else { refused += 1 }
                }
                if ledger == before { continue }
                checkInvariants(ledger, label)
            }
            // Scheduled bills settle (or are returned) without breaking anything.
            let settled = TransactionProcessor.settleDuePending(ledger, PostingContext(recordedAt: ctx.recordedAt, today: start.today.adding(days: 30)))
            checkInvariants(settled.ledger, "seed \(seed) settlement")
        }
        // The mix really exercised both paths.
        #expect(accepted > Self.sequences && refused > Self.sequences / 2 && retried > Self.sequences / 10, "accepted \(accepted), refused \(refused), retried \(retried)")
    }

    /// A long seeded sequence saved and reopened: the stored ledger is the same and still reconciles.
    @Test func longSequenceSurvivesSaveAndReload() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("random-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let library = try ProfileLibrary(root: root)
        let slot = try library.createProfile(name: "Random", document: start)
        let session = try library.open(slot.id)
        var doc = session.document
        var rng = SeededGenerator(state: 2026)
        for i in 0..<400 {
            if case .success(let outcome) = TransactionProcessor.process(doc.ledger, command(action(&rng), "long-\(i)"), ctx) {
                doc.ledger = outcome.ledger
                if i % 25 == 0 { try session.save(doc) }
            }
        }
        try session.save(doc)
        library.close(slot.id)
        let reopened = try library.open(slot.id).document
        #expect(reopened.ledger == doc.ledger)
        checkInvariants(reopened.ledger, "after reload")
    }

    /// Amount edges: the largest safe amount is handled without trapping, one past it is refused,
    /// and fractions of a cent never decode.
    @Test func amountEdges() throws {
        let max = Cents(Cents.maxSafe)
        let deposit = TransactionProcessor.process(start.ledger, command(.deposit(accountId: "pf:checking", amount: max), "max"), ctx)
        if case .success(let o) = deposit { checkInvariants(o.ledger, "max deposit") }
        if case .success = TransactionProcessor.process(start.ledger, command(.deposit(accountId: "pf:checking", amount: Cents(Cents.maxSafe + 1)), "over"), ctx) {
            Issue.record("an amount past the safe range was accepted")
        }
        for json in ["12.5", "0.001", "-3.25", "1e20"] {
            #expect(throws: (any Error).self, "\(json)") { _ = try JSONDecoder().decode(Cents.self, from: Data(json.utf8)) }
        }
        #expect(try JSONDecoder().decode(Cents.self, from: Data("12.0".utf8)) == 12)
    }
}
