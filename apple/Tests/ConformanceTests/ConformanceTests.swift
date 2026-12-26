import Foundation
import Testing
@testable import FinanceDomain

/// Checks the Swift engine against golden vectors produced by the TypeScript
/// engine (`src/domain/testing/swiftVectors.test.ts`). Same inputs, same outputs:
/// amounts, error codes, transaction ids, idempotency fingerprints and the
/// full saved ledger.
enum Vectors {
    static func load(_ name: String) throws -> JSONValue {
        let url = try #require(Bundle.module.url(forResource: name, withExtension: "json", subdirectory: "Vectors"))
        return try JSONDecoder().decode(JSONValue.self, from: Data(contentsOf: url))
    }

    static func list(_ value: JSONValue?) -> [JSONValue] { value?.arrayValue ?? [] }
    static func int(_ value: JSONValue?) -> Int { value?.intValue ?? Int.min }
    static func string(_ value: JSONValue?) -> String? { value?.stringValue }

    /// Encodes through JSONEncoder and back, so values compare as JSON.
    static func json<T: Encodable>(_ value: T) throws -> JSONValue { try JSONValue.from(value) }
}

@Suite("Money and rounding match the TypeScript engine")
struct MoneyConformance {
    let v: JSONValue
    init() throws { v = try Vectors.load("money") }

    @Test func applyRatio() {
        for c in Vectors.list(v["applyRatio"]) {
            #expect(MoneyMath.applyRatio(Cents(Vectors.int(c["amount"])), Vectors.int(c["numerator"]), Vectors.int(c["denominator"])).rawValue == Vectors.int(c["result"]), "\(c)")
        }
    }

    @Test func simpleInterest() {
        for c in Vectors.list(v["simpleInterest"]) {
            let result = MoneyMath.simpleInterest(principal: Cents(Vectors.int(c["principal"])), annualRateBps: Vectors.int(c["rateBps"]), days: Vectors.int(c["days"]))
            #expect(result.rawValue == Vectors.int(c["result"]), "\(c)")
        }
    }

    @Test func allocate() throws {
        for c in Vectors.list(v["allocate"]) {
            let parts = try MoneyMath.allocate(Cents(Vectors.int(c["total"])), weights: Vectors.list(c["weights"]).map { Vectors.int($0) })
            #expect(parts.map(\.rawValue) == Vectors.list(c["result"]).map { Vectors.int($0) }, "\(c)")
        }
    }

    @Test func ratioAndHalfEven() {
        for c in Vectors.list(v["ratioBps"]) {
            #expect(MoneyMath.ratioBps(Cents(Vectors.int(c["part"])), Cents(Vectors.int(c["whole"]))) == Vectors.int(c["result"]), "\(c)")
        }
        for c in Vectors.list(v["divideRoundHalfEven"]) {
            #expect(Int(MoneyMath.divideRoundHalfEven(Int128(Vectors.int(c["numerator"])), Int128(Vectors.int(c["denominator"])))) == Vectors.int(c["result"]), "\(c)")
        }
    }

    @Test func parsingAndFormatting() {
        for c in Vectors.list(v["parseMoney"]) {
            let expected: Int? = c["result"] == .null ? nil : Vectors.int(c["result"])
            #expect(MoneyMath.parse(Vectors.string(c["input"])!)?.rawValue == expected, "\(c)")
        }
        for c in Vectors.list(v["toDecimalString"]) {
            #expect(MoneyMath.toDecimalString(Cents(Vectors.int(c["amount"]))) == Vectors.string(c["result"]), "\(c)")
        }
        for c in Vectors.list(v["formatMoney"]) {
            #expect(MoneyFormat.string(Cents(Vectors.int(c["amount"]))) == Vectors.string(c["result"]), "\(c)")
        }
    }
}

@Suite("Calendar arithmetic matches the TypeScript engine")
struct DateConformance {
    @Test func dates() throws {
        let v = try Vectors.load("dates")
        for c in Vectors.list(v["addDays"]) {
            #expect(SimDate(Vectors.string(c["date"])!)!.adding(days: Vectors.int(c["days"])).description == Vectors.string(c["result"]), "\(c)")
        }
        for c in Vectors.list(v["daysBetween"]) {
            #expect(SimDate.daysBetween(SimDate(Vectors.string(c["from"])!)!, SimDate(Vectors.string(c["to"])!)!) == Vectors.int(c["result"]), "\(c)")
        }
        for c in Vectors.list(v["months"]) {
            let month = MonthKey(Vectors.string(c["month"])!)!
            #expect(month.endDate.description == Vectors.string(c["end"]))
            #expect(month.daysInMonth == Vectors.int(c["days"]))
            #expect(month.adding(months: 13).description == Vectors.string(c["plus13"]))
            #expect(month.adding(months: -14).description == Vectors.string(c["minus14"]))
        }
    }

    @Test func invalidDatesAreRejected() {
        for text in ["2026-02-29", "2026-13-01", "2026-1-01", "26-01-01", "2026-04-31", "abcd-ef-gh", ""] {
            #expect(SimDate(text) == nil, "\(text)")
        }
        // Through the failable `init?(_: String)`: a bare literal would pick the non-failable
        // `ExpressibleByStringLiteral` initializer and the check would always pass.
        let leapDay: String = "2024-02-29"
        #expect(SimDate(leapDay)?.description == "2024-02-29")
    }
}

@Suite("Idempotency fingerprints are byte-compatible")
struct FingerprintConformance {
    @Test func fingerprints() throws {
        for c in try Vectors.load("fingerprint").arrayValue ?? [] {
            let value = c["value"]!
            #expect(Fingerprint.stableStringify(value) == Vectors.string(c["stable"]), "\(c)")
            #expect(Fingerprint.of(value) == Vectors.string(c["fingerprint"]), "\(c)")
        }
    }
}

@Suite("Ledger scenario replays identically")
struct LedgerScenarioConformance {
    let v: JSONValue
    let initial: LedgerState
    init() throws {
        v = try Vectors.load("ledger-scenario")
        initial = try v["initialLedger"]!.decode(as: LedgerState.self)
    }

    /// Runs every step through the Swift engine and returns the outcomes and final ledger.
    func replay() throws -> (outcomes: [JSONValue], ledger: LedgerState, today: SimDate) {
        let now = Vectors.string(v["recordedAt"])!
        let recurring = try v["recurring"]!.decode(as: [RecurringIncomeRule].self)
        var ledger = initial
        var today: SimDate = "2026-11-01"
        var outcomes: [JSONValue] = []
        func outcome(_ result: DomainResult<RecordOutcome>) -> JSONValue {
            switch result {
            case .success(let o):
                ledger = o.ledger
                return .object(["ok": .bool(true), "transactionId": .string(o.transaction.id), "duplicate": .bool(o.duplicate)])
            case .failure(let e):
                var object: [String: JSONValue] = ["ok": .bool(false), "code": .string(e.code.rawValue), "message": .string(e.message)]
                if let field = e.field { object["field"] = .string(field) }
                return .object(object)
            }
        }
        for step in Vectors.list(v["steps"]) {
            switch Vectors.string(step["op"]) {
            case "command":
                today = SimDate(Vectors.string(step["today"])!)!
                let command = try FinancialCommand(json: step["command"]!)
                outcomes.append(outcome(TransactionProcessor.process(ledger, command, PostingContext(recordedAt: now, today: today))))
            case "reverse":
                today = SimDate(Vectors.string(step["today"])!)!
                outcomes.append(outcome(TransactionProcessor.reverse(ledger, Vectors.string(step["transactionId"])!, idempotencyKey: Vectors.string(step["idempotencyKey"])!, reason: Vectors.string(step["reason"])!, PostingContext(recordedAt: now, today: today))))
            case "cancel":
                switch TransactionProcessor.cancelPending(ledger, Vectors.string(step["transactionId"])!) {
                case .success(let r):
                    ledger = r.ledger
                    outcomes.append(.object(["ok": .bool(true), "transactionId": .string(r.transaction.id), "duplicate": .bool(false)]))
                case .failure(let e):
                    outcomes.append(.object(["ok": .bool(false), "code": .string(e.code.rawValue), "message": .string(e.message)]))
                }
            default:
                let target = SimDate(Vectors.string(step["to"])!)!
                let result = SimulationClock.advance(ledger: ledger, investing: .empty, recurring: recurring, from: today, to: target, now: now)
                let r = try result.get()
                ledger = r.ledger
                today = target
                outcomes.append(.object([
                    "ok": .bool(true),
                    "posted": .array(r.summary.posted.map { .string($0.id) }),
                    "settled": .array(r.summary.settled.map { .string($0.id) }),
                    "returned": .array(r.summary.returned.map { .string($0.id) }),
                ]))
            }
        }
        return (outcomes, ledger, today)
    }

    @Test func savedLedgerRoundTrips() throws {
        #expect(try Vectors.json(initial) == v["initialLedger"])
        let finalLedger = try v["finalLedger"]!.decode(as: LedgerState.self)
        #expect(try Vectors.json(finalLedger) == v["finalLedger"])
    }

    @Test func everyStepHasTheSameOutcome() throws {
        let run = try replay()
        let expected = Vectors.list(v["outcomes"])
        #expect(run.outcomes.count == expected.count)
        for (i, (got, want)) in zip(run.outcomes, expected).enumerated() {
            #expect(got == want, "step \(i): \(Vectors.list(v["steps"])[i])")
        }
    }

    @Test func finalLedgerIsIdentical() throws {
        let run = try replay()
        #expect(run.today.description == Vectors.string(v["finalToday"]))
        let got = try Vectors.json(run.ledger)
        let want = v["finalLedger"]!
        if got != want {
            // Narrow the failure to the first differing transaction.
            for (a, b) in zip(Vectors.list(got["transactions"]), Vectors.list(want["transactions"])) where a != b {
                Issue.record("first differing transaction:\nswift: \(a)\nts:    \(b)")
                break
            }
        }
        #expect(got["transactions"] == want["transactions"])
        #expect(got["idempotency"] == want["idempotency"])
        #expect(got["projection"] == want["projection"])
        #expect(got["accounts"] == want["accounts"])
        #expect(got == want)
    }

    @Test func derivedViewsMatch() throws {
        let ledger = try v["finalLedger"]!.decode(as: LedgerState.self)
        let today = SimDate(Vectors.string(v["finalToday"])!)!

        let balances = Ledger.balances(ledger)
        for (id, b) in v["balances"]!.objectValue! {
            #expect(balances[id]?.posted.rawValue == Vectors.int(b["posted"]), "\(id)")
            #expect(balances[id]?.pending.rawValue == Vectors.int(b["pending"]), "\(id)")
            #expect(balances[id]?.available.rawValue == Vectors.int(b["available"]), "\(id)")
        }
        let report = Ledger.reconcile(ledger)
        #expect(report.ok)
        #expect(report.postedTransactionCount == Vectors.int(v["reconciliation"]?["postedTransactionCount"]))
        #expect(report.totalDebits == Vectors.int(v["reconciliation"]?["totalDebits"]))

        let statements = CardStatements.statements(ledger, "card", today: today)
        let expectedStatements = Vectors.list(v["statements"])
        #expect(statements.count == expectedStatements.count)
        for (s, e) in zip(statements, expectedStatements) {
            let got: JSONValue = .object([
                "cardId": .string(s.cardId), "month": .string(s.month.description), "carriedIn": .bool(s.carriedIn),
                "start": .string(s.start.description), "close": .string(s.close.description), "due": .string(s.due.description),
                "previousBalance": .int(s.previousBalance.rawValue), "purchases": .int(s.purchases.rawValue), "payments": .int(s.payments.rawValue),
                "interest": .int(s.interest.rawValue), "fees": .int(s.fees.rawValue), "closingBalance": .int(s.closingBalance.rawValue),
                "minimumDue": .int(s.minimumDue.rawValue), "utilizationBps": .int(s.utilizationBps), "paidByDue": .int(s.paidByDue.rawValue),
                "status": .string(s.status.rawValue), "graceApplied": .bool(s.graceApplied),
            ])
            #expect(got == e)
        }
        #expect(CardStatements.chargeDays(ledger, "card", through: today).map(\.description) == Vectors.list(v["chargeDays"]).compactMap(\.stringValue))

        func amounts(_ list: [CategoryAmount]) -> JSONValue {
            .array(list.map { .object(["accountId": .string($0.accountId), "name": .string($0.name), "amount": .int($0.amount.rawValue)]) })
        }
        for e in Vectors.list(v["cashFlow"]) {
            let f = FinancialSummary.monthlyCashFlow(ledger, .profile, MonthKey(Vectors.string(e["month"])!)!)
            let got: JSONValue = .object([
                "month": .string(f.month.description), "income": .int(f.income.rawValue), "incomeBySource": amounts(f.incomeBySource),
                "spending": .int(f.spending.rawValue), "financingCosts": .int(f.financingCosts.rawValue), "expenses": .int(f.expenses.rawValue),
                "expensesByCategory": amounts(f.expensesByCategory), "savedToSavings": .int(f.savedToSavings.rawValue),
                "debtPrincipalPaid": .int(f.debtPrincipalPaid.rawValue), "net": .int(f.net.rawValue),
            ])
            #expect(got == e)
        }

        let budget = try v["budget"]!.decode(as: BudgetState.self)
        for e in Vectors.list(v["budgetViews"]) {
            let b = Budgeting.view(ledger, .profile, budget, MonthKey(Vectors.string(e["month"])!)!)
            #expect(b.plannedIncome.rawValue == Vectors.int(e["plannedIncome"]))
            #expect(b.actualIncome.rawValue == Vectors.int(e["actualIncome"]))
            #expect(b.totalPlanned.rawValue == Vectors.int(e["totalPlanned"]))
            #expect(b.totalActual.rawValue == Vectors.int(e["totalActual"]))
            #expect(b.unallocated.rawValue == Vectors.int(e["unallocated"]))
            #expect(b.plannedSavingsRateBps == Vectors.int(e["plannedSavingsRateBps"]))
            #expect(b.actualCashFlow.rawValue == Vectors.int(e["actualCashFlow"]))
            #expect(amounts(b.unplannedSpending) == e["unplannedSpending"])
            for (g, eg) in zip(b.groups, Vectors.list(e["groups"])) {
                #expect(g.group.rawValue == Vectors.string(eg["group"]))
                #expect(g.planned.rawValue == Vectors.int(eg["planned"]))
                #expect(g.actual.rawValue == Vectors.int(eg["actual"]))
                for (l, el) in zip(g.lines, Vectors.list(eg["lines"])) {
                    #expect(l.category.id == Vectors.string(el["category"]?["id"]))
                    #expect(l.actual.rawValue == Vectors.int(el["actual"]), "\(l.category.id)")
                    #expect(l.status.rawValue == Vectors.string(el["status"]), "\(l.category.id)")
                    #expect(l.utilizationBps == Vectors.int(el["utilizationBps"]), "\(l.category.id)")
                }
            }
        }

        let snapshot = FinancialSummary.snapshot(ledger, .profile, asOf: today)
        let s = v["snapshot"]!
        #expect(snapshot.netWorth.rawValue == Vectors.int(s["netWorth"]))
        #expect(snapshot.cash.rawValue == Vectors.int(s["cash"]))
        #expect(snapshot.liabilities.rawValue == Vectors.int(s["liabilities"]))
        #expect(snapshot.pendingOutflows.rawValue == Vectors.int(s["pendingOutflows"]))
        #expect(snapshot.accounts.map(\.account.id) == Vectors.list(s["accounts"]).compactMap { $0["account"]?["id"]?.stringValue })

        #expect(FinancialSummary.recentTransactions(ledger, .profile).map(\.id) == Vectors.list(v["recent"]).compactMap(\.stringValue))
        let running = Ledger.runningBalances(ledger, "chk")
        #expect(running.map { JSONValue.object(["id": .string($0.transaction.id), "change": .int($0.change.rawValue), "balance": .int($0.balance.rawValue)]) } == Vectors.list(v["running"]))
    }
}

@Suite("Calculators match the TypeScript engine")
struct CalculatorConformance {
    let v: JSONValue
    init() throws { v = try Vectors.load("calculators") }

    @Test func amortization() {
        for c in Vectors.list(v["amortization"]) {
            let rows = Amortization.schedule(principal: Cents(Vectors.int(c["principal"])), aprBps: Vectors.int(c["aprBps"]), termMonths: Vectors.int(c["termMonths"]))
            let got = rows.map { JSONValue.object(["period": .int($0.period), "payment": .int($0.payment.rawValue), "interest": .int($0.interest.rawValue), "principal": .int($0.principal.rawValue), "balance": .int($0.balance.rawValue)]) }
            #expect(got == Vectors.list(c["schedule"]), "\(c["principal"]!) \(c["aprBps"]!) \(c["termMonths"]!)")
        }
    }

    @Test func payoff() {
        for c in Vectors.list(v["payoff"]) {
            let p = c["payment"]!
            let payment: CardStatements.PayoffPayment = Vectors.string(p["type"]) == "minimum"
                ? .minimum(floor: Cents(Vectors.int(p["policy"]?["minimumFloor"])), percentBps: Vectors.int(p["policy"]?["minimumPaymentBps"]))
                : .fixed(Cents(Vectors.int(p["amount"])))
            let r = CardStatements.projectPayoff(balance: Cents(Vectors.int(c["balance"])), aprBps: Vectors.int(c["aprBps"]), payment: payment)
            let e = c["result"]!
            #expect(r.months == (e["months"] == .null ? nil : Vectors.int(e["months"])), "\(c)")
            #expect(r.totalInterest.rawValue == Vectors.int(e["totalInterest"]), "\(c)")
            #expect(r.totalPaid.rawValue == Vectors.int(e["totalPaid"]), "\(c)")
            #expect(r.firstPayment.rawValue == Vectors.int(e["firstPayment"]), "\(c)")
        }
    }

    @Test func takeHome() {
        for c in Vectors.list(v["takeHome"]) {
            let e = TakeHome.estimate(grossAnnual: Cents(Vectors.int(c["gross"])))
            #expect(e.taxableIncome.rawValue == Vectors.int(c["taxableIncome"]))
            #expect(e.totalDeductions.rawValue == Vectors.int(c["totalDeductions"]))
            #expect(e.netAnnual.rawValue == Vectors.int(c["netAnnual"]))
            #expect(e.netMonthly.rawValue == Vectors.int(c["netMonthly"]))
            #expect(e.netPerPaycheck.rawValue == Vectors.int(c["netPerPaycheck"]))
            #expect(e.grossMonthly.rawValue == Vectors.int(c["grossMonthly"]))
            #expect(e.effectiveRateBps == Vectors.int(c["effectiveRateBps"]))
            let lines = e.deductions.map { JSONValue.object(["id": .string($0.id.rawValue), "annual": .int($0.annual.rawValue), "explanation": .string($0.explanation)]) }
            #expect(lines == Vectors.list(c["deductions"]))
        }
    }
}

@Suite("The web app's seeded profile loads and reconciles")
struct SeedConformance {
    @Test func seedLedger() throws {
        let v = try Vectors.load("profile-seed")
        let ledger = try v["ledger"]!.decode(as: LedgerState.self)
        #expect(try Vectors.json(ledger) == v["ledger"])
        #expect(Ledger.reconcile(ledger).ok)
        let balances = Ledger.balances(ledger)
        for (id, b) in v["balances"]!.objectValue! {
            #expect(balances[id]?.posted.rawValue == Vectors.int(b["posted"]), "\(id)")
            #expect(balances[id]?.available.rawValue == Vectors.int(b["available"]), "\(id)")
        }
        let budget = try v["budget"]!.decode(as: BudgetState.self)
        #expect(try Vectors.json(budget) == v["budget"])
        let goals = try v["goals"]!.decode(as: [SavingsGoal].self)
        #expect(try Vectors.json(goals) == v["goals"])
    }
}
