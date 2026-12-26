import Foundation
import Testing
@testable import FinanceDomain
@testable import FinancePersistence
@testable import FinanceStore

/// Thirteen months of the main simulation's credit card (FI-2), checked against an independent model.
///
/// The simulation is driven one day at a time with `SimulationClock.advance`, exactly as "Move the
/// clock" does, from 1 Dec 2026 to 31 Dec 2027. Each month the learner makes two purchases and then
/// pays the previous statement in a different way (in full, the minimum, nothing, half, in full but
/// late, a little less than the minimum). The issuer's interest and late fees are posted by the engine.
///
/// The model below recomputes every statement, interest charge and late fee from the card's terms
/// without calling `CardStatements`. Its assumptions are the rules the product documents:
/// - A cycle is a calendar month; it closes on the last day and payment is due 25 days later.
/// - Minimum due = min(balance, max($35 floor, 1% of the balance rounded half-to-even to the cent
///   + the cycle's interest + the cycle's fees)); zero when nothing is owed.
/// - Interest for a cycle is waived (grace period) when the previous statement had nothing owed or was
///   paid in full by its due date. Otherwise it is Σ(end-of-day balance owed, credit balances as 0)
///   × APR ÷ 365 over the cycle's days, rounded once, half-to-even. It is posted the day after the
///   close and dated on the close.
/// - A late fee of min($30, minimum due) is posted the day after the due date when something was owed
///   and payments in (close, due] were less than the minimum.
/// - The opening balance counts from the day before its effective date.
@Suite("Credit card over thirteen months matches an independent model")
struct CreditCardCycleTests {
    let card: AccountId = "pf:card"
    let apr = 2299
    let floor = 35_00
    let lateFee = 30_00
    let dueDays = 25
    let now = "2026-12-14T10:00:00.000Z"

    enum PaymentPlan: CaseIterable { case full, minimum, none, half, fullButLate, underMinimum }

    // MARK: - Independent model

    struct Event { var day: SimDate; var delta: Int; var kind: Kind
        enum Kind { case charge, payment, interest, fee }
    }

    struct ModelStatement: Equatable { var month: MonthKey; var close: SimDate; var due: SimDate; var closing: Int; var interest: Int; var fees: Int; var minimum: Int; var paidByDue: Int }

    static func halfEven(_ n: Int, _ d: Int) -> Int {
        let q = n / d, r = n % d
        if 2 * r > d || (2 * r == d && q % 2 == 1) { return q + 1 }
        return q
    }

    func balance(_ events: [Event], through day: SimDate) -> Int { events.filter { $0.day <= day }.reduce(0) { $0 + $1.delta } }

    func minimum(balance: Int, interest: Int, fees: Int) -> Int {
        guard balance > 0 else { return 0 }
        return min(balance, max(floor, Self.halfEven(balance * 100, 10_000) + interest + fees))
    }

    func statement(_ events: [Event], _ month: MonthKey) -> ModelStatement {
        let close = month.endDate, due = close.adding(days: dueDays)
        let inCycle = events.filter { $0.day >= month.startDate && $0.day <= close }
        let interest = inCycle.filter { $0.kind == .interest }.reduce(0) { $0 + $1.delta }
        let fees = inCycle.filter { $0.kind == .fee }.reduce(0) { $0 + $1.delta }
        let closing = balance(events, through: close)
        let paid = -events.filter { $0.kind == .payment && $0.day > close && $0.day <= due }.reduce(0) { $0 + $1.delta }
        return ModelStatement(month: month, close: close, due: due, closing: closing, interest: interest, fees: fees,
                              minimum: minimum(balance: closing, interest: interest, fees: fees), paidByDue: paid)
    }

    /// Charges the issuer posts at the start of `today`, from events dated before today.
    func charges(_ events: [Event], today: SimDate) -> [Event] {
        let known = events.filter { $0.day < today }
        var out: [Event] = []
        let yesterday = today.adding(days: -1)
        if yesterday == yesterday.monthKey.endDate {
            let month = yesterday.monthKey
            let previous = statement(known, month.adding(months: -1))
            let grace = previous.closing <= 0 || previous.paidByDue >= previous.closing
            if !grace {
                var sum = 0
                var day = month.startDate
                while day <= month.endDate { sum += max(0, balance(known, through: day)); day = day.adding(days: 1) }
                let interest = Self.halfEven(sum * apr, 10_000 * 365)
                if interest > 0 { out.append(Event(day: yesterday, delta: interest, kind: .interest)) }
            }
        }
        // Statement whose due date was yesterday.
        let dueMonth = yesterday.adding(days: -dueDays).monthKey
        if dueMonth.endDate.adding(days: dueDays) == yesterday {
            let s = statement(known, dueMonth)
            let fee = min(lateFee, s.minimum)
            if s.closing > 0 && s.paidByDue < s.minimum && fee > 0 { out.append(Event(day: today, delta: fee, kind: .fee)) }
        }
        return out
    }

    // MARK: - The run

    @Test func thirteenMonthsOfPurchasesPaymentsInterestAndFees() throws {
        let url = try #require(Bundle.module.url(forResource: "InitialState", withExtension: "json", subdirectory: "Fixtures"))
        var doc = try AppDocument(json: Data(contentsOf: url))
        #expect(doc.today == "2026-12-01")
        #expect(doc.ledger.accounts[card]?.terms?.creditCard?.aprBps == apr)

        // Seed the model with the card's history so far.
        var model: [Event] = doc.ledger.transactions.filter { $0.status == .posted }.compactMap { t in
            let delta = t.entries.filter { $0.accountId == card }.reduce(0) { $0 + ($1.direction == .credit ? $1.amount.rawValue : -$1.amount.rawValue) }
            guard delta != 0 else { return nil }
            let kind: Event.Kind = t.type == .creditCardPayment ? .payment : t.type == .interestCharged ? .interest : t.type == .fee ? .fee : .charge
            return Event(day: t.type == .openingBalance ? t.effectiveDate.adding(days: -1) : t.effectiveDate, delta: delta, kind: kind)
        }
        var expectedCharges: [Event] = []
        var plans = PaymentPlan.allCases.makeIterator()
        var plan = PaymentPlan.full
        var counter = 0

        func post(_ action: FinancialCommand.Action, _ day: SimDate) throws -> LedgerTransaction {
            counter += 1
            let command = FinancialCommand(action, idempotencyKey: "cycle-\(counter)", source: TransactionSource(.banking), description: "Cycle test \(counter)")
            let outcome = try TransactionProcessor.process(doc.ledger, command, PostingContext(recordedAt: now, today: day)).get()
            doc.ledger = outcome.ledger
            return outcome.transaction
        }

        var day = doc.today
        let end: SimDate = "2027-12-31"
        var monthIndex = 0
        while day < end {
            let next = day.adding(days: 1)
            let modelCharges = charges(model, today: next)
            let advanced = try SimulationClock.advance(ledger: doc.ledger, investing: doc.investing, recurring: doc.recurring, from: day, to: next, now: now).get()
            doc.ledger = advanced.ledger
            doc.investing = advanced.investing
            doc.today = next
            day = next
            model += modelCharges
            expectedCharges += modelCharges

            // Two purchases a month, different amounts each month.
            if day.day == 5 || day.day == 18 {
                let amount = Cents(day.day == 5 ? 120_00 + monthIndex * 17_13 : 64_99 + monthIndex * 3_01)
                _ = try post(.expense(fromAccountId: card, amount: amount, categoryAccountId: "sys:expense:groceries", payee: "Grocer"), day)
                model.append(Event(day: day, delta: amount.rawValue, kind: .charge))
            }
            // Pay the previous statement on the 20th (before the due date) or the 28th (late).
            if day.day == 1 { plan = plans.next() ?? { plans = PaymentPlan.allCases.makeIterator(); return plans.next()! }(); monthIndex += 1 }
            let payDay = plan == .fullButLate ? 28 : 20
            if day.day == payDay {
                let s = statement(model, day.monthKey.adding(months: -1))
                let owedNow = balance(model, through: day)
                var amount: Int
                switch plan {
                case .full, .fullButLate: amount = s.closing
                case .minimum: amount = s.minimum
                case .none: amount = 0
                case .half: amount = Self.halfEven(s.closing, 2)
                case .underMinimum: amount = max(0, s.minimum - 5_00)
                }
                amount = min(amount, owedNow)
                if amount > 0 {
                    _ = try post(.creditCardPayment(fromAccountId: "pf:checking", cardAccountId: card, amount: Cents(amount)), day)
                    model.append(Event(day: day, delta: -amount, kind: .payment))
                }
            }
            #expect(CardStatements.balanceAt(doc.ledger, card, day).rawValue == balance(model, through: day), "balance on \(day)")
        }

        // Every issuer charge the engine posted is the one the model expected, same amount and date.
        let posted = doc.ledger.transactions.filter { ($0.type == .interestCharged || $0.type == .fee) && $0.entries.contains { $0.accountId == card } && $0.effectiveDate > "2026-12-01" }
        let actual = posted.map { t in "\(t.type == .fee ? "fee" : "interest") \(t.effectiveDate) \(t.entries.first { $0.accountId == card }!.amount.rawValue)" }
        let expected = expectedCharges.map { "\($0.kind == .fee ? "fee" : "interest") \($0.day) \($0.delta)" }
        #expect(actual == expected)
        // The run covered both kinds of charge more than once, and a grace month.
        #expect(expectedCharges.filter { $0.kind == .fee }.count >= 2)
        #expect(expectedCharges.filter { $0.kind == .interest }.count >= 4)

        // Statements: closing balance, interest, fees, minimum due and amount paid by the due date.
        let statements = CardStatements.statements(doc.ledger, card, today: end)
        for s in statements where !s.carriedIn && s.month >= "2026-12" {
            let m = statement(model, s.month)
            #expect(s.closingBalance.rawValue == m.closing, "\(s.month) closing")
            #expect(s.interest.rawValue == m.interest, "\(s.month) interest")
            #expect(s.fees.rawValue == m.fees, "\(s.month) fees")
            #expect(s.minimumDue.rawValue == m.minimum, "\(s.month) minimum")
            #expect(s.due == m.due, "\(s.month) due date")
            if s.due < end { #expect(s.paidByDue.rawValue == m.paidByDue, "\(s.month) paid by due") }
        }
        #expect(statements.filter { !$0.carriedIn && $0.month >= "2026-12" }.count == 12)
        #expect(statements.contains { $0.status == .missed })
        #expect(statements.contains { $0.status == .paidInFull })
        #expect(statements.contains { $0.status == .minimumMet })

        // Re-running a day posts nothing twice, and the whole ledger still reconciles.
        let again = SimulationClock.postDueCardCharges(doc.ledger, today: "2027-12-01", now: now)
        #expect(again.posted.isEmpty)
        #expect(Ledger.reconcile(doc.ledger).ok)
    }
}
