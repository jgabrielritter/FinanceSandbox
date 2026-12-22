import Testing
@testable import FinanceDomain

/// Integrity properties that must hold for any sequence of learner actions.
@Suite("Ledger invariants")
struct LedgerInvariantTests {
    static let ctx = PostingContext(recordedAt: "2026-12-14T12:00:00.000Z", today: "2026-12-01")

    static func ledger() -> LedgerState {
        var l = LedgerState()
        for a in SystemAccounts.all(openedOn: "2026-01-01") { l = try! Ledger.openAccount(l, a).get() }
        let accounts = [
            Account(id: "chk", name: "Checking", kind: .checking, scope: .profile, openedOn: "2026-01-01"),
            Account(id: "sav", name: "Savings", kind: .savings, scope: .profile, openedOn: "2026-01-01", terms: .deposit(DepositTerms(apyBps: 400))),
            Account(id: "card", name: "Card", kind: .creditCard, scope: .profile, openedOn: "2026-01-01", terms: .creditCard(CreditCardTerms(aprBps: 2299, creditLimit: 100_000, minimumPayment: 3500))),
            Account(id: "ch1", name: "Challenge", kind: .checking, scope: .challenge, openedOn: "2026-01-01", challengeId: "c1"),
        ]
        for a in accounts { l = try! Ledger.openAccount(l, a).get() }
        return l
    }

    /// A tiny deterministic generator, so failures reproduce.
    struct Rng { var state: UInt64; mutating func next(_ n: Int) -> Int { state = state &* 6364136223846793005 &+ 1442695040888963407; return Int((state >> 33) % UInt64(n)) } }

    @Test func randomActivityNeverBreaksTheBooks() {
        var rng = Rng(state: 42)
        var ledger = Self.ledger()
        let accounts = ["chk", "sav", "card", "ch1", "nope"]
        for i in 0..<2000 {
            let amount = Cents(rng.next(60_000) - 1000)
            let key = "k\(rng.next(1500))"
            let action: FinancialCommand.Action
            switch rng.next(5) {
            case 0: action = .deposit(accountId: accounts[rng.next(5)], amount: amount)
            case 1: action = .transfer(fromAccountId: accounts[rng.next(5)], toAccountId: accounts[rng.next(5)], amount: amount)
            case 2: action = .expense(fromAccountId: accounts[rng.next(5)], amount: amount, categoryAccountId: SystemAccounts.Spending.dining, payee: "Shop")
            case 3: action = .creditCardPayment(fromAccountId: accounts[rng.next(5)], cardAccountId: "card", amount: amount)
            default: action = .fee(accountId: accounts[rng.next(5)], amount: amount, reason: "Test")
            }
            let before = ledger
            switch TransactionProcessor.process(ledger, FinancialCommand(action, idempotencyKey: key, source: TransactionSource(.banking)), Self.ctx) {
            case .success(let outcome):
                ledger = outcome.ledger
                if outcome.duplicate { #expect(ledger == before) }
            case .failure:
                // A refused action changes nothing at all.
                #expect(ledger == before)
            }
            if i % 100 == 0 { #expect(Ledger.reconcile(ledger).ok) }
            for id in ["chk", "sav"] { #expect(Ledger.balance(ledger, id)!.posted >= .zero, "cash never overdraws") }
        }
        #expect(Ledger.reconcile(ledger).ok)
        #expect(ledger.transactions.count > 100)
    }

    @Test func challengeMoneyNeverMixesWithTheProfile() {
        let ledger = Self.ledger()
        let draft = TransactionDraft(type: .transfer, description: "Leak", effectiveDate: "2026-12-01", idempotencyKey: "leak", entries: [.debit("chk", 100), .credit("ch1", 100)], source: TransactionSource(.exercise, challengeId: "c1"))
        #expect(Ledger.record(ledger, draft, Self.ctx).failureValue?.code == .scopeViolation)
    }

    @Test func unbalancedDraftsAreRefused() {
        let draft = TransactionDraft(type: .deposit, description: "Bad", effectiveDate: "2026-12-01", idempotencyKey: "bad", entries: [.debit("chk", 100), .credit(SystemAccounts.funding, 99)], source: TransactionSource(.banking))
        #expect(Ledger.record(Self.ledger(), draft, Self.ctx).failureValue?.code == .unbalancedTransaction)
    }

    @Test func postedHistoryIsCorrectedByCompensatingEntries() throws {
        var ledger = Self.ledger()
        ledger = try TransactionProcessor.process(ledger, FinancialCommand(.deposit(accountId: "chk", amount: 5000), idempotencyKey: "d", source: TransactionSource(.banking)), Self.ctx).get().ledger
        let original = ledger.transactions.last!
        ledger = try TransactionProcessor.reverse(ledger, original.id, idempotencyKey: "r", reason: "Mistake", Self.ctx).get().ledger
        #expect(ledger.transactions.first { $0.id == original.id } == original, "the original is untouched")
        #expect(Ledger.balance(ledger, "chk")?.posted == .zero)
        #expect(Ledger.reconcile(ledger).ok)
    }

    @Test func moneyParsingNeverUsesFloatingPoint() {
        #expect(MoneyMath.parse("0.29")?.rawValue == 29)
        #expect(MoneyMath.parse("1,000,000.07")?.rawValue == 100_000_007)
        #expect(MoneyMath.parse("19.999") == nil)
    }
}
