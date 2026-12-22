import Foundation

/// Exercise: Managing Your First Paycheck. Ported from `src/domain/learning/exercises/`
/// (`firstPaycheck.ts`, `validateSubmission.ts`, `simulateMonth.ts`, `evaluateFirstPaycheck.ts`).
public enum FirstPaycheck {
    public static let exerciseId = "pf-first-paycheck-exercise"
    public static let version = 1
    public static let title = "Managing Your First Paycheck"
    public static let hintCount = 3
    public static let maxPlanLine = 1_000_000_00
    public static let maxCustomLines = 12
    public static let customLineNameMax = 40
    public static let rationaleMaxLength = 2_000
    public static let emergencyMonths = 1...6

    public static let categories: [(id: String, label: String)] = [
        ("housing", "Housing"), ("utilities", "Utilities & phone"), ("groceries", "Groceries"), ("transportation", "Transportation"),
        ("debt", "Student loan payment"), ("emergency", "Emergency savings"), ("discretionary", "Discretionary spending"),
    ]
    public static let questions: [String: [String]] = ["housing-tradeoff": ["a", "b", "c"], "surprise-expense": ["a", "b", "c"], "gross-net": ["a", "b", "c"]]

    public static var definition: Definition { LearningCatalog.standard.exercises.firstPaycheck }

    // MARK: Definition

    public struct Definition: Decodable, Sendable {
        public struct AllocationOption: Decodable, Sendable, Hashable { public var label: String; public var amount: Cents; public var note: String }
        public struct Category: Decodable, Sendable, Hashable, Identifiable {
            public var id: String
            public var label: String
            public var group: String
            public var description: String
            public var hint: String
            public var options: [AllocationOption]?
        }
        public struct StudentLoan: Decodable, Sendable { public var balance: Cents; public var aprBps: Int; public var termMonths: Int; public var minimumPayment: Cents; public var interestPaidThrough: SimDate }
        public struct CreditCard: Decodable, Sendable { public var limit: Cents; public var aprBps: Int }
        public struct Surprise: Decodable, Sendable { public var day: Int; public var amount: Cents; public var description: String }
        public var id: String
        public var version: Int
        public var moduleId: String
        public var title: String
        public var objectives: [String]
        public var prerequisites: [String]
        public var persona: Persona
        public var grossAnnual: Cents
        public var month: String
        public var startDate: SimDate
        public var assumptions: [String]
        public var startingSavings: Cents
        public var studentLoan: StudentLoan
        public var creditCard: CreditCard
        public var surpriseExpense: Surprise
        public var categories: [Category]
        public var reasoning: [ReasoningQuestion]
        public var rationaleMinLength: Int
        public var hints: [String]

        public var takeHome: TakeHome.Estimate { TakeHome.estimate(grossAnnual: grossAnnual) }
    }

    // MARK: Submission

    public struct CustomLine: Codable, Sendable, Hashable, Identifiable {
        public var id: String
        public var name: String
        public var group: String
        public var amount: Cents
        public init(id: String, name: String, group: String, amount: Cents) { self.id = id; self.name = name; self.group = group; self.amount = amount }
    }

    public struct Submission: Codable, Sendable, Hashable {
        /// Amounts by category id (`categories`).
        public var allocations: [String: Cents]
        public var customLines: [CustomLine]
        public var emergencyTargetMonths: Int
        public var answers: [String: String]
        public var rationale: String
        public var hintsUsed: Int

        public init(allocations: [String: Cents], customLines: [CustomLine], emergencyTargetMonths: Int, answers: [String: String], rationale: String, hintsUsed: Int) {
            self.allocations = allocations; self.customLines = customLines; self.emergencyTargetMonths = emergencyTargetMonths
            self.answers = answers; self.rationale = rationale; self.hintsUsed = hintsUsed
        }

        public func amount(_ category: String) -> Cents { allocations[category] ?? .zero }
    }

    public static func emptySubmission(_ d: Definition = definition) -> Submission {
        Submission(allocations: ["housing": .zero, "utilities": .zero, "groceries": .zero, "transportation": .zero, "debt": d.studentLoan.minimumPayment, "emergency": .zero, "discretionary": .zero],
                   customLines: [], emergencyTargetMonths: 3, answers: [:], rationale: "", hintsUsed: 0)
    }

    static func isAmount(_ v: JSONValue?, max: Int) -> Int? {
        guard let n = ExerciseRules.integer(v), n >= 0, n <= max else { return nil }
        return n
    }

    /// Shape and bounds check on a plan from the UI, a saved draft or a file; returns a clean copy.
    public static func validate(_ input: JSONValue?) -> DomainResult<Submission> {
        guard case .object(let o)? = input else { return fail(.validation, "The plan is missing or unreadable") }
        guard case .object(let rawAllocations)? = o["allocations"] else { return fail(.validation, "The plan has no budget amounts", field: "allocations") }
        var allocations: [String: Cents] = [:]
        for category in categories {
            guard let amount = isAmount(rawAllocations[category.id], max: maxPlanLine) else {
                return fail(.invalidAmount, "\(category.label) must be a whole number of cents from $0 to $1,000,000", field: category.id)
            }
            allocations[category.id] = Cents(amount)
        }
        if rawAllocations.keys.contains(where: { key in !categories.contains { $0.id == key } }) {
            return fail(.validation, "The plan contains an unknown budget category", field: "allocations")
        }
        guard case .array(let rawLines)? = o["customLines"] else { return fail(.validation, "Other budget lines are unreadable", field: "customLines") }
        if rawLines.count > maxCustomLines { return fail(.validation, "Use at most \(maxCustomLines) other budget lines", field: "customLines") }
        var lines: [CustomLine] = []
        for raw in rawLines {
            guard case .object(let line) = raw, case .string(let id)? = line["id"], !id.isEmpty, case .string(let rawName)? = line["name"] else {
                return fail(.validation, "An other budget line is unreadable", field: "customLines")
            }
            let name = rawName.trimmingCharacters(in: .whitespacesAndNewlines)
            if name.utf16.count < 2 || name.utf16.count > customLineNameMax { return fail(.validation, "Budget line names must be 2–\(customLineNameMax) characters", field: "customLines") }
            guard case .string(let group)? = line["group"], group == "needs" || group == "wants" else { return fail(.validation, "“\(name)” must be a need or a want", field: "customLines") }
            guard let amount = isAmount(line["amount"], max: maxPlanLine) else { return fail(.invalidAmount, "\(name) must be a whole number of cents from $0 to $1,000,000", field: "customLines") }
            if lines.contains(where: { $0.id == id || $0.name.lowercased() == name.lowercased() }) { return fail(.validation, "“\(name)” appears more than once", field: "customLines") }
            lines.append(CustomLine(id: id, name: name, group: group, amount: Cents(amount)))
        }
        guard let months = ExerciseRules.integer(o["emergencyTargetMonths"]), emergencyMonths.contains(months) else {
            return fail(.validation, "The emergency-fund target must be \(emergencyMonths.lowerBound)–\(emergencyMonths.upperBound) months", field: "emergencyTargetMonths")
        }
        let answers: [String: String]
        switch ExerciseRules.answers(o["answers"], questions: questions) {
        case .failure(let e): return .failure(e)
        case .success(let a): answers = a
        }
        guard case .string(let rationale)? = o["rationale"] else { return fail(.validation, "The trade-off explanation is unreadable", field: "rationale") }
        if rationale.utf16.count > rationaleMaxLength { return fail(.validation, "Keep the trade-off explanation under 2,000 characters", field: "rationale") }
        guard let hints = ExerciseRules.integer(o["hintsUsed"]), (0...hintCount).contains(hints) else { return fail(.validation, "The hint count is invalid", field: "hintsUsed") }
        return .success(Submission(allocations: allocations, customLines: lines, emergencyTargetMonths: months, answers: answers, rationale: rationale, hintsUsed: hints))
    }

    // MARK: Plan arithmetic

    public struct PlanSummary: Codable, Sendable, Hashable {
        public var takeHome: Cents
        public var totalPlanned: Cents
        public var surplus: Cents
        public var essentials: Cents
        public var needs: Cents
        public var wants: Cents
        public var savings: Cents
        public var debt: Cents
        public var emergencyTarget: Cents
        /// Months to reach the target from starting savings; nil if never at this rate.
        public var monthsToTarget: Int?

        public func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(takeHome, forKey: .takeHome); try c.encode(totalPlanned, forKey: .totalPlanned); try c.encode(surplus, forKey: .surplus)
            try c.encode(essentials, forKey: .essentials); try c.encode(needs, forKey: .needs); try c.encode(wants, forKey: .wants)
            try c.encode(savings, forKey: .savings); try c.encode(debt, forKey: .debt); try c.encode(emergencyTarget, forKey: .emergencyTarget)
            try c.encode(monthsToTarget, forKey: .monthsToTarget) // null when never, as in TS
        }
    }

    public static func summarize(_ s: Submission, _ d: Definition = definition) -> PlanSummary {
        let customNeeds = s.customLines.filter { $0.group == "needs" }.reduce(0) { $0 + $1.amount.rawValue }
        let customWants = s.customLines.filter { $0.group == "wants" }.reduce(0) { $0 + $1.amount.rawValue }
        let needs = s.amount("housing").rawValue + s.amount("utilities").rawValue + s.amount("groceries").rawValue + s.amount("transportation").rawValue + customNeeds
        let debt = s.amount("debt").rawValue
        let savings = s.amount("emergency").rawValue
        let wants = s.amount("discretionary").rawValue + customWants
        let total = needs + debt + savings + wants
        let takeHome = d.takeHome.netMonthly.rawValue
        let essentials = needs + min(debt, d.studentLoan.minimumPayment.rawValue)
        let target = essentials * max(0, s.emergencyTargetMonths)
        let remaining = max(0, target - d.startingSavings.rawValue)
        let months: Int? = remaining == 0 ? 0 : savings > 0 ? (remaining + savings - 1) / savings : nil
        return PlanSummary(takeHome: Cents(takeHome), totalPlanned: Cents(total), surplus: Cents(takeHome - total), essentials: Cents(essentials), needs: Cents(needs),
                           wants: Cents(wants), savings: Cents(savings), debt: Cents(debt), emergencyTarget: Cents(target), monthsToTarget: months)
    }

    // MARK: Simulation

    public struct TimelineEvent: Codable, Sendable, Hashable {
        public var date: SimDate
        public var label: String
        public var amount: Cents
        public var outcome: String
        public var explanation: String
        public var transactionIds: [String]
    }

    public struct Accounts: Codable, Sendable, Hashable { public var checking: String; public var savings: String; public var card: String; public var loan: String }
    public struct Ending: Codable, Sendable, Hashable { public var checking: Cents; public var savings: Cents; public var card: Cents; public var loan: Cents }

    public struct Outcome: Codable, Sendable, Hashable {
        public var challengeId: String
        public var accountIds: Accounts
        public var timeline: [TimelineEvent]
        public var ending: Ending
        public var loanInterestPaid: Cents
        public var loanPrincipalPaid: Cents
        public var cardInterestProjection: Cents
        /// savings, checking, credit_card, mixed or unpaid.
        public var surpriseCoveredBy: String
        public var missedObligations: [String]
    }

    /// Runs the plan through one simulated month in fresh challenge accounts. Every consequence is
    /// a real, balanced posting through the transaction processor.
    public static func simulate(_ initial: LedgerState, _ s: Submission, challengeId: String, recordedAt: String, _ d: Definition = definition) -> DomainResult<(ledger: LedgerState, outcome: Outcome)> {
        let openedOn: SimDate = "2026-12-01"
        let ids = Accounts(checking: "\(challengeId):checking", savings: "\(challengeId):savings", card: "\(challengeId):card", loan: "\(challengeId):loan")
        var p = ChallengePoster(ledger: initial, challengeId: challengeId, recordedAt: recordedAt)
        let accounts = [
            ExerciseRules.challengeAccount(challengeId, "checking", "Challenge Checking", .checking, openedOn: openedOn),
            ExerciseRules.challengeAccount(challengeId, "savings", "Challenge Savings", .savings, openedOn: openedOn, terms: .deposit(DepositTerms(apyBps: 0))),
            ExerciseRules.challengeAccount(challengeId, "card", "Challenge Credit Card", .creditCard, openedOn: openedOn, terms: .creditCard(CreditCardTerms(aprBps: d.creditCard.aprBps, creditLimit: d.creditCard.limit, minimumPayment: Cents(25_00)))),
            ExerciseRules.challengeAccount(challengeId, "loan", "Challenge Student Loan", .loan, openedOn: openedOn, terms: .loan(LoanTerms(aprBps: d.studentLoan.aprBps, originalPrincipal: d.studentLoan.balance, termMonths: d.studentLoan.termMonths, scheduledPayment: d.studentLoan.minimumPayment, interestPaidThrough: d.studentLoan.interestPaidThrough, loanType: .student))),
        ]
        if case .failure(let e) = p.open(accounts) { return .failure(e) }
        for (id, amount) in [(ids.savings, d.startingSavings), (ids.loan, d.studentLoan.balance)] {
            if case .failure(let e) = p.post(.openingBalance(accountId: id, amount: amount), openedOn, description: "Scenario starting balance") { return .failure(e) }
        }

        var timeline: [TimelineEvent] = []
        var missed: [String] = []
        func day(_ n: Int) -> SimDate { d.startDate.adding(days: n - 1) }
        func cardRoom() -> Int { d.creditCard.limit.rawValue - p.posted(ids.card).rawValue }

        func spend(_ label: String, _ category: String, _ amount: Int, _ date: SimDate, bill: Bool = false) -> DomainResult<Void> {
            guard amount > 0 else { return .success(()) }
            if p.available(ids.checking).rawValue >= amount {
                let action: FinancialCommand.Action = bill
                    ? .billPayment(fromAccountId: ids.checking, amount: Cents(amount), categoryAccountId: category, payee: label)
                    : .expense(fromAccountId: ids.checking, amount: Cents(amount), categoryAccountId: category, payee: label)
                switch p.post(action, date, description: label) {
                case .failure(let e): return .failure(e)
                case .success(let id): timeline.append(TimelineEvent(date: date, label: label, amount: Cents(amount), outcome: "paid", explanation: "Paid from checking.", transactionIds: [id]))
                }
                return .success(())
            }
            if cardRoom() >= amount {
                switch p.post(.expense(fromAccountId: ids.card, amount: Cents(amount), categoryAccountId: category, payee: label), date, description: "\(label) (credit card)") {
                case .failure(let e): return .failure(e)
                case .success(let id): timeline.append(TimelineEvent(date: date, label: label, amount: Cents(amount), outcome: "paid_with_card", explanation: "Checking could not cover this, so it went on the credit card and became debt.", transactionIds: [id]))
                }
                return .success(())
            }
            missed.append(label)
            timeline.append(TimelineEvent(date: date, label: label, amount: Cents(amount), outcome: "missed", explanation: "Neither checking nor the card had room. In real life this could mean late fees or going without.", transactionIds: []))
            return .success(())
        }

        var steps: [(date: SimDate, run: () -> DomainResult<Void>)] = []
        let takeHome = d.takeHome.netMonthly
        steps.append((day(1), {
            switch p.post(.income(accountId: ids.checking, amount: takeHome, payer: "Employer (fictional)"), day(1), description: "Paycheck — one month of take-home pay") {
            case .failure(let e): return .failure(e)
            case .success(let id): timeline.append(TimelineEvent(date: day(1), label: "Take-home pay deposited", amount: takeHome, outcome: "received", explanation: "Net pay after the estimated taxes and deductions.", transactionIds: [id]))
            }
            return .success(())
        }))
        steps.append((day(1), { spend("Rent", SystemAccounts.Spending.housing, s.amount("housing").rawValue, day(1), bill: true) }))
        steps.append((day(2), {
            let planned = s.amount("emergency").rawValue
            guard planned > 0 else { return .success(()) }
            let amount = min(planned, max(0, p.available(ids.checking).rawValue))
            if amount <= 0 {
                timeline.append(TimelineEvent(date: day(2), label: "Emergency savings transfer", amount: Cents(planned), outcome: "missed", explanation: "There was no money left in checking to save.", transactionIds: []))
                return .success(())
            }
            switch p.post(.transfer(fromAccountId: ids.checking, toAccountId: ids.savings, amount: Cents(amount)), day(2), description: "Pay yourself first — emergency savings") {
            case .failure(let e): return .failure(e)
            case .success(let id):
                timeline.append(TimelineEvent(date: day(2), label: "Emergency savings transfer", amount: Cents(amount), outcome: amount < planned ? "partially_funded" : "transferred",
                                              explanation: amount < planned ? "Only part of the planned \(JS.number(Double(planned) / 100)) could be saved." : "Saved at the start of the month, before discretionary spending.",
                                              transactionIds: [id]))
            }
            return .success(())
        }))
        steps.append((day(2), { spend("Transportation", SystemAccounts.Spending.transportation, s.amount("transportation").rawValue, day(2)) }))
        steps.append((day(5), { spend("Utilities & phone", SystemAccounts.Spending.utilities, s.amount("utilities").rawValue, day(5), bill: true) }))
        steps.append((day(5), {
            let amount = s.amount("debt").rawValue
            let label = "Student loan payment"
            let minimum = d.studentLoan.minimumPayment.rawValue
            if amount <= 0 || p.available(ids.checking).rawValue < amount {
                missed.append(label)
                timeline.append(TimelineEvent(date: day(5), label: label, amount: Cents(max(amount, minimum)), outcome: "missed", explanation: "The required payment was not made. Lenders can charge late fees and report missed payments to credit bureaus.", transactionIds: []))
                return .success(())
            }
            switch p.post(.loanPayment(fromAccountId: ids.checking, loanAccountId: ids.loan, amount: Cents(amount)), day(5), description: label) {
            case .failure(let e):
                missed.append(label)
                timeline.append(TimelineEvent(date: day(5), label: label, amount: Cents(amount), outcome: "missed", explanation: e.message, transactionIds: []))
            case .success(let id):
                let txn = p.ledger.transactions.first { $0.id == id }
                let interest = txn?.details?.interest ?? .zero
                let principal = txn?.details?.principal ?? .zero
                if amount < minimum { missed.append("Full minimum loan payment") }
                timeline.append(TimelineEvent(date: day(5), label: label, amount: Cents(amount), outcome: amount < minimum ? "partially_funded" : "paid",
                                              explanation: "\(MoneyFormat.string(interest)) went to interest and \(MoneyFormat.string(principal)) reduced the principal.\(amount < minimum ? " This is below the required minimum." : "")",
                                              transactionIds: [id]))
            }
            return .success(())
        }))
        for (i, amount) in ((try? MoneyMath.allocate(s.amount("groceries"), weights: [1, 1, 1, 1])) ?? []).enumerated() {
            let date = day(3 + i * 7)
            steps.append((date, { spend("Groceries (week \(i + 1))", SystemAccounts.Spending.groceries, amount.rawValue, date) }))
        }
        for line in s.customLines {
            let date = line.group == "needs" ? day(6) : day(12)
            steps.append((date, { spend(line.name, line.group == "needs" ? SystemAccounts.Spending.other : SystemAccounts.Spending.personal, line.amount.rawValue, date) }))
        }
        for (i, amount) in ((try? MoneyMath.allocate(s.amount("discretionary"), weights: [1, 1, 1])) ?? []).enumerated() {
            let date = day(8 + i * 7)
            steps.append((date, { spend("Discretionary spending (\(i + 1) of 3)", SystemAccounts.Spending.entertainment, amount.rawValue, date) }))
        }

        var coveredBy = "unpaid"
        let surpriseDate = day(d.surpriseExpense.day)
        steps.append((surpriseDate, {
            let total = d.surpriseExpense.amount.rawValue
            let label = d.surpriseExpense.description
            var ids2: [String] = []
            let fromSavings = min(total, max(0, p.available(ids.savings).rawValue))
            if fromSavings > 0 {
                switch p.post(.transfer(fromAccountId: ids.savings, toAccountId: ids.checking, amount: Cents(fromSavings)), surpriseDate, description: "Emergency fund withdrawal") {
                case .failure(let e): return .failure(e)
                case .success(let id): ids2.append(id)
                }
            }
            let fromChecking = min(total, max(0, p.available(ids.checking).rawValue))
            if fromChecking > 0 {
                switch p.post(.expense(fromAccountId: ids.checking, amount: Cents(fromChecking), categoryAccountId: SystemAccounts.Spending.health, payee: "Dental clinic (fictional)"), surpriseDate, description: label) {
                case .failure(let e): return .failure(e)
                case .success(let id): ids2.append(id)
                }
            }
            let remainder = total - fromChecking
            var onCard = 0
            if remainder > 0 && cardRoom() >= remainder {
                switch p.post(.expense(fromAccountId: ids.card, amount: Cents(remainder), categoryAccountId: SystemAccounts.Spending.health, payee: "Dental clinic (fictional)"), surpriseDate, description: "\(label) (credit card)") {
                case .failure(let e): return .failure(e)
                case .success(let id): ids2.append(id)
                }
                onCard = remainder
            }
            let unpaid = remainder - onCard
            let fromOtherChecking = max(0, fromChecking - fromSavings)
            if unpaid > 0 { coveredBy = "unpaid"; missed.append(label) }
            else if fromSavings == total { coveredBy = "savings" }
            else if onCard == total { coveredBy = "credit_card" }
            else if fromOtherChecking == total { coveredBy = "checking" }
            else { coveredBy = "mixed" }
            let explanation: String
            switch coveredBy {
            case "savings": explanation = "Your emergency fund covered the full cost — no new debt."
            case "checking": explanation = "Leftover checking money covered it, but that money was not set aside on purpose."
            case "credit_card": explanation = "With no cash available, the full cost went on the credit card."
            case "mixed":
                explanation = "Covered by \(fromSavings > 0 ? "\(MoneyFormat.string(Cents(fromSavings))) of savings" : "no savings")\(fromOtherChecking > 0 ? ", \(MoneyFormat.string(Cents(fromOtherChecking))) of leftover checking" : "")\(onCard > 0 ? " and \(MoneyFormat.string(Cents(onCard))) of credit-card debt" : "")."
            default: explanation = "Part of the bill could not be paid at all."
            }
            let outcome = coveredBy == "savings" ? "covered_by_savings" : coveredBy == "credit_card" ? "paid_with_card" : coveredBy == "unpaid" ? "missed" : coveredBy == "checking" ? "paid" : "covered_mixed"
            timeline.append(TimelineEvent(date: surpriseDate, label: label, amount: Cents(total), outcome: outcome, explanation: explanation, transactionIds: ids2))
            return .success(())
        }))

        // Stable sort by date keeps the authored order within a day.
        for step in JS.stableSorted(steps, by: { $0.date < $1.date }) {
            if case .failure(let e) = step.run() { return .failure(e) }
        }

        let loanEvent = timeline.first { $0.label == "Student loan payment" && !$0.transactionIds.isEmpty }
        let loanDetails = loanEvent.flatMap { e in p.ledger.transactions.first { $0.id == e.transactionIds[0] }?.details }
        let ending = Ending(checking: p.posted(ids.checking), savings: p.posted(ids.savings), card: p.posted(ids.card), loan: p.posted(ids.loan))
        var seen = Set<String>()
        let uniqueMissed = missed.filter { seen.insert($0).inserted }
        let outcome = Outcome(challengeId: challengeId, accountIds: ids, timeline: timeline, ending: ending,
                              loanInterestPaid: loanDetails?.interest ?? .zero, loanPrincipalPaid: loanDetails?.principal ?? .zero,
                              cardInterestProjection: MoneyMath.simpleInterest(principal: ending.card, annualRateBps: d.creditCard.aprBps, days: 30),
                              surpriseCoveredBy: coveredBy, missedObligations: uniqueMissed)
        return .success((p.ledger, outcome))
    }

    // MARK: Evaluation

    public struct Evaluation: Codable, Sendable, Hashable {
        public var exerciseId: String
        public var exerciseVersion: Int
        public var score: Int
        public var maxScore: Int
        public var level: MasteryLevel
        public var passed: Bool
        public var headline: String
        public var criteria: [CriterionResult]
        public var reasoning: [ReasoningResult]
        public var plan: PlanSummary
        public var consequences: [String]
        public var nextSteps: [String]
    }

    static func money(_ c: Int) -> String { MoneyFormat.string(Cents(c), compact: true) }

    public static func evaluate(_ s: Submission, _ outcome: Outcome?, _ d: Definition = definition) -> Evaluation {
        let plan = summarize(s, d)
        let minimum = d.studentLoan.minimumPayment.rawValue
        let takeHome = plan.takeHome.rawValue, surplus = plan.surplus.rawValue
        var criteria: [CriterionResult] = []

        do { // 1. Completeness
            var feedback: [String] = []
            let essentials = [("housing", "housing"), ("utilities", "utilities"), ("groceries", "groceries"), ("transportation", "transportation")]
            var score = essentials.filter { s.amount($0.0).rawValue > 0 }.count * 3
            let missing = essentials.filter { s.amount($0.0).rawValue <= 0 }.map(\.1)
            feedback.append(missing.isEmpty ? "Every essential category has a planned amount." : "No amount planned for \(missing.joined(separator: ", ")). Every essential category needs a realistic estimate, even if it is small.")
            let slack = MoneyMath.ratioBps(Cents(abs(surplus)), plan.takeHome)
            if surplus < 0 {
                feedback.append("The plan spends more than take-home pay, so not every dollar can be covered.")
            } else if slack <= 250 {
                score += 8
                feedback.append("Nearly every dollar of take-home pay has a job.")
            } else {
                score += 4
                feedback.append("\(money(surplus)) is left unassigned. Unassigned money tends to be spent without a decision; consider directing it to savings, extra debt payments or a named spending goal.")
            }
            criteria.append(CriterionResult("completeness", "Budget completeness", skill: "budget-construction", score: score, max: 20, feedback: feedback))
        }
        do { // 2. Cash flow
            let score: Int, line: String
            if surplus >= 0 { score = 20; line = "Planned outflows of \(money(plan.totalPlanned.rawValue)) fit within \(money(takeHome)) of take-home pay." }
            else if surplus >= -100_00 { score = 8; line = "The plan runs a \(money(-surplus)) monthly deficit. Small deficits still have to be funded by savings or debt every month." }
            else { score = 0; line = "The plan runs a \(money(-surplus)) monthly deficit — about \(money(-surplus * 12)) a year that would have to be borrowed or drawn from savings." }
            criteria.append(CriterionResult("cash_flow", "Cash flow", skill: "cash-flow", score: score, max: 20, feedback: [line]))
        }
        do { // 3. Savings
            var feedback: [String] = []
            let rate = MoneyMath.ratioBps(plan.savings, plan.takeHome)
            let score = rate >= 1000 ? 20 : rate >= 500 ? 14 : plan.savings.rawValue > 0 ? 8 : 0
            feedback.append(plan.savings.rawValue > 0
                ? "You plan to save \(money(plan.savings.rawValue)) a month — \(JS.toFixed(Double(rate) / 100, 1))% of take-home pay."
                : "No money is directed to savings, so the next surprise expense will have to be paid from leftovers or debt.")
            if rate < 1000 { feedback.append("This scenario uses 10% of take-home pay as a guideline for a strong start. Your own circumstances may justify a different rate.") }
            criteria.append(CriterionResult("savings", "Savings allocation", skill: "saving", score: score, max: 20, feedback: feedback))
        }
        do { // 4. Prioritization
            var feedback: [String] = []
            var score = 0
            let debt = s.amount("debt").rawValue, housing = s.amount("housing").rawValue
            if debt >= minimum {
                score += 10
                feedback.append(debt > minimum ? "The minimum loan payment is covered, plus \(money(debt - minimum)) extra toward principal." : "The required minimum loan payment is covered.")
            } else {
                feedback.append("The student loan requires at least \(money(minimum)). Paying less risks late fees and credit damage.")
            }
            let share = MoneyMath.ratioBps(Cents(housing), plan.takeHome)
            let pct = JS.toFixed(Double(share) / 100, 0)
            if housing > 0 && share <= 3500 { score += 5; feedback.append("Housing is \(pct)% of take-home pay, leaving room for other priorities.") }
            else if housing > 0 && share <= 4500 { score += 3; feedback.append("Housing is \(pct)% of take-home pay. That can work, but it narrows what is left for savings and surprises.") }
            else if housing > 0 { feedback.append("Housing is \(pct)% of take-home pay, well above common affordability guidelines. A change in income or a surprise bill would be hard to absorb.") }
            if surplus < 0 && plan.wants.rawValue > 0 {
                feedback.append("The plan is in deficit while funding \(money(plan.wants.rawValue)) of wants. Needs and obligations should be covered before discretionary spending.")
            } else {
                score += 5
                if surplus >= 0 { feedback.append("Needs and obligations are covered before discretionary spending.") }
            }
            criteria.append(CriterionResult("prioritization", "Expense prioritization", skill: "debt-prioritization", score: score, max: 20, feedback: feedback))
        }
        do { // 5. Emergency fund
            var feedback: [String] = []
            var score = 0
            let months = s.emergencyTargetMonths
            if months >= 3 && months <= 6 { score += 6; feedback.append("A \(months)-month target (\(money(plan.emergencyTarget.rawValue))) is within the common 3–6 month guideline for essential expenses.") }
            else if months > 6 { score += 5; feedback.append("A \(months)-month target is cautious. That can suit unstable income, but money beyond your needs may be better used elsewhere.") }
            else if months >= 1 { score += 3; feedback.append("A \(months)-month target is a reasonable starter goal; consider growing it toward 3 months over time.") }
            else { feedback.append("No emergency-fund target was set.") }
            if let m = plan.monthsToTarget {
                if m <= 24 { score += 4; feedback.append("At \(money(plan.savings.rawValue)) a month you would reach it in about \(m) month\(m == 1 ? "" : "s").") }
                else if m <= 48 { score += 2; feedback.append("At this rate the target takes about \(m) months. Small increases in monthly savings shorten that noticeably.") }
                else { feedback.append("At this rate the target takes about \(m) months — over four years.") }
            } else {
                feedback.append("At this savings rate the target would never be reached.")
            }
            criteria.append(CriterionResult("emergency_plan", "Emergency-fund plan", skill: "saving", score: score, max: 10, feedback: feedback))
        }
        let reasoning = ExerciseRules.reasoning(d.reasoning, s.answers)
        do { // 6. Reasoning
            var feedback: [String] = []
            let correct = reasoning.filter(\.correct).count
            var score = correct * 3
            feedback.append("\(correct) of \(reasoning.count) trade-off questions answered correctly.")
            if ExerciseRules.trimmedLength(s.rationale) >= d.rationaleMinLength {
                score += 1
                feedback.append("You explained your plan in your own words. Your explanation is saved with this attempt for review; it is not graded automatically.")
            } else {
                feedback.append("Write at least \(d.rationaleMinLength) characters explaining your biggest trade-off.")
            }
            criteria.append(CriterionResult("reasoning", "Trade-off reasoning", skill: "financial-reasoning", score: score, max: 10, feedback: feedback))
        }

        let score = criteria.reduce(0) { $0 + $1.score }
        let maxScore = criteria.reduce(0) { $0 + $1.max }
        let gateFailed = surplus < 0 || s.amount("debt").rawValue < minimum
        var level = MasteryLevel.forScore(score)
        if gateFailed && (level == .mastered || level == .proficient) { level = .developing }
        let passed = level == .proficient || level == .mastered

        var consequences: [String] = []
        if let o = outcome {
            switch o.surpriseCoveredBy {
            case "savings": consequences.append("Your emergency savings absorbed the $650 surprise without new debt.")
            case "checking": consequences.append("Leftover checking money covered the $650 surprise — it worked this time, but the money was not set aside on purpose.")
            case "credit_card": consequences.append("The $650 surprise went on the credit card. Carried for a month at \(JS.number(Double(d.creditCard.aprBps) / 100))% APR, that costs about \(money(o.cardInterestProjection.rawValue)) in interest.")
            case "mixed": consequences.append("The $650 surprise was covered by a mix of savings\(o.ending.card.rawValue > 0 ? ", checking and the credit card" : " and checking").")
            default: consequences.append("Part of the $650 surprise could not be paid at all.")
            }
            if o.ending.card.rawValue > 0 && o.surpriseCoveredBy != "credit_card" {
                consequences.append("You ended the month owing \(money(o.ending.card.rawValue)) on the credit card (≈ \(money(o.cardInterestProjection.rawValue)) interest next month if unpaid).")
            }
            if o.loanPrincipalPaid.rawValue > 0 {
                consequences.append("Your loan payment split into \(money(o.loanInterestPaid.rawValue)) of interest and \(money(o.loanPrincipalPaid.rawValue)) of principal.")
            }
            for m in o.missedObligations { consequences.append("Missed: \(m).") }
            consequences.append("Month-end balances (simulated): checking \(money(o.ending.checking.rawValue)), savings \(money(o.ending.savings.rawValue)), credit card \(money(o.ending.card.rawValue)) owed.")
        }

        let weakest = ExerciseRules.weakest(criteria)
        var nextSteps: [String] = []
        nextSteps.append(passed ? "Try an alternative plan (for example, a different housing choice) and compare the outcomes." : "Focus on “\(weakest.label)” first, then retry. Your previous attempts stay saved for comparison.")
        if s.hintsUsed == 0 && !passed { nextSteps.append("Hints are available in each step if you get stuck.") }
        let headline = passed
            ? (level == .mastered ? "Excellent — a complete, resilient plan with clear reasoning." : "Solid plan. You have demonstrated the core skills.")
            : (gateFailed ? "Not there yet: the plan needs to cover required payments within take-home pay." : "Good start. A few adjustments will make this plan more resilient.")
        return Evaluation(exerciseId: d.id, exerciseVersion: d.version, score: score, maxScore: maxScore, level: level, passed: passed, headline: headline,
                          criteria: criteria, reasoning: reasoning, plan: plan, consequences: consequences, nextSteps: nextSteps)
    }
}
