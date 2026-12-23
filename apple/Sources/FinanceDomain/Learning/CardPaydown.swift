import Foundation

/// Exercise: Pay Down a Credit Card. Ported from `src/domain/learning/exercises/`
/// (`cardPaydownRules.ts`, `cardPaydown.ts`, `simulateCardPaydown.ts`, `evaluateCardPaydown.ts`).
public enum CardPaydown {
    public static let exerciseId = "pf-card-paydown-exercise"
    public static let version = 1
    public static let title = "Pay Down a Credit Card"
    public static let hintCount = 3
    public static let maxAmount = 100_000_00
    public static let rationaleMax = 2_000
    public static let questions: [String: [String]] = ["grace": ["a", "b", "c"], "timing": ["a", "b", "c"], "utilization": ["a", "b", "c"]]
    /// Days after a statement closes that an "as soon as the statement arrives" payment is made.
    public static let payAfterStatementDays = 5
    static let everydayDays = [7, 14, 21]
    static let incomeDay = 1
    static let essentialsDay = 3

    public static var definition: Definition { LearningCatalog.standard.exercises.cardPaydown }

    public struct Definition: Decodable, Sendable {
        public struct Card: Decodable, Sendable { public var balance: Cents; public var limit: Cents; public var aprBps: Int; public var minimumFloor: Cents }
        public var id: String
        public var version: Int
        public var moduleId: String
        public var title: String
        public var objectives: [String]
        public var persona: Persona
        public var assumptions: [String]
        public var startDate: SimDate
        public var months: Int
        public var card: Card
        public var startingChecking: Cents
        public var monthlyTakeHome: Cents
        public var monthlyEssentials: Cents
        public var monthlyEveryday: Cents
        public var reasoning: [ReasoningQuestion]
        public var rationaleMinLength: Int
        public var hints: [String]
    }

    public struct Submission: Codable, Sendable, Hashable {
        /// minimum, fixed or statement.
        public var plan: String
        public var fixedAmount: Cents
        /// after_statement or due_date.
        public var timing: String
        /// card or debit.
        public var everyday: String
        public var buffer: Cents
        public var answers: [String: String]
        public var rationale: String
        public var hintsUsed: Int

        public init(plan: String, fixedAmount: Cents, timing: String, everyday: String, buffer: Cents, answers: [String: String], rationale: String, hintsUsed: Int) {
            self.plan = plan; self.fixedAmount = fixedAmount; self.timing = timing; self.everyday = everyday
            self.buffer = buffer; self.answers = answers; self.rationale = rationale; self.hintsUsed = hintsUsed
        }
    }

    public static func emptySubmission() -> Submission {
        Submission(plan: "minimum", fixedAmount: Cents(300_00), timing: "due_date", everyday: "card", buffer: Cents(500_00), answers: [:], rationale: "", hintsUsed: 0)
    }

    public static func validate(_ input: JSONValue?) -> DomainResult<Submission> {
        guard case .object(let o)? = input else { return fail(.validation, "The plan is missing or unreadable") }
        guard case .string(let plan)? = o["plan"], ["minimum", "fixed", "statement"].contains(plan) else { return fail(.validation, "Choose a payment plan", field: "plan") }
        guard let fixed = FirstPaycheck.isAmount(o["fixedAmount"], max: maxAmount) else { return fail(.invalidAmount, "Enter a monthly payment from $0 to $100,000", field: "fixedAmount") }
        if plan == "fixed" && fixed <= 0 { return fail(.invalidAmount, "Enter the fixed monthly payment", field: "fixedAmount") }
        guard case .string(let timing)? = o["timing"], ["after_statement", "due_date"].contains(timing) else { return fail(.validation, "Choose when to pay", field: "timing") }
        guard case .string(let everyday)? = o["everyday"], ["card", "debit"].contains(everyday) else { return fail(.validation, "Choose how to pay for groceries and fuel", field: "everyday") }
        guard let buffer = FirstPaycheck.isAmount(o["buffer"], max: maxAmount) else { return fail(.invalidAmount, "Enter a cushion from $0 to $100,000", field: "buffer") }
        let answers: [String: String]
        switch ExerciseRules.answers(o["answers"], questions: questions) {
        case .failure(let e): return .failure(e)
        case .success(let a): answers = a
        }
        guard case .string(let rationale)? = o["rationale"] else { return fail(.validation, "The explanation is unreadable", field: "rationale") }
        if rationale.utf16.count > rationaleMax { return fail(.validation, "Keep the explanation under 2,000 characters", field: "rationale") }
        guard let hints = ExerciseRules.integer(o["hintsUsed"]), (0...hintCount).contains(hints) else { return fail(.validation, "The hint count is invalid", field: "hintsUsed") }
        return .success(Submission(plan: plan, fixedAmount: Cents(fixed), timing: timing, everyday: everyday, buffer: Cents(buffer), answers: answers, rationale: rationale, hintsUsed: hints))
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
    public struct Accounts: Codable, Sendable, Hashable { public var checking: String; public var card: String }
    public struct Totals: Codable, Sendable, Hashable { public var interest: Cents; public var fees: Cents; public var payments: Cents; public var cardPurchases: Cents }
    public struct Ending: Codable, Sendable, Hashable { public var checking: Cents; public var card: Cents }
    public struct Lowest: Codable, Sendable, Hashable { public var amount: Cents; public var date: SimDate }
    public struct Period: Codable, Sendable, Hashable { public var from: SimDate; public var to: SimDate }

    public struct Outcome: Codable, Sendable, Hashable {
        public var challengeId: String
        public var accountIds: Accounts
        public var timeline: [TimelineEvent]
        public var statements: [CardStatements.Statement]
        public var totals: Totals
        public var ending: Ending
        public var finalUtilizationBps: BasisPoints
        public var lowestChecking: Lowest
        public var missedPayments: Int
        public var period: Period
    }

    /// The scenario ends the day after the last cycle closes, so that cycle's interest is posted.
    public static func scenarioEnd(_ d: Definition) -> SimDate { d.startDate.monthKey.adding(months: d.months).startDate }

    public static func plannedPayment(_ s: Submission, minimumDue: Cents, closingBalance: Cents) -> Cents {
        if s.plan == "statement" { return closingBalance }
        if s.plan == "fixed" { return Swift.max(minimumDue, s.fixedAmount) }
        return minimumDue
    }

    public static func simulate(_ initial: LedgerState, _ s: Submission, challengeId: String, recordedAt: String, _ d: Definition = definition) -> DomainResult<(ledger: LedgerState, outcome: Outcome)> {
        let start = d.startDate
        let end = scenarioEnd(d)
        let ids = Accounts(checking: "\(challengeId):checking", card: "\(challengeId):card")
        var p = ChallengePoster(ledger: initial, challengeId: challengeId, recordedAt: recordedAt)
        let accounts = [
            ExerciseRules.challengeAccount(challengeId, "checking", "Challenge Checking", .checking, openedOn: start),
            ExerciseRules.challengeAccount(challengeId, "card", "Challenge Credit Card", .creditCard, openedOn: start, terms: .creditCard(CreditCardTerms(aprBps: d.card.aprBps, creditLimit: d.card.limit, minimumPayment: d.card.minimumFloor))),
        ]
        if case .failure(let e) = p.open(accounts) { return .failure(e) }
        func cardRoom() -> Int { d.card.limit.rawValue - p.posted(ids.card).rawValue }
        for (id, amount) in [(ids.checking, d.startingChecking), (ids.card, d.card.balance)] where amount.rawValue > 0 {
            if case .failure(let e) = p.post(.openingBalance(accountId: id, amount: amount), start, description: "Scenario starting balance") { return .failure(e) }
        }

        var timeline: [TimelineEvent] = []
        var interest = 0, fees = 0, payments = 0, cardPurchases = 0
        var lowest = Lowest(amount: p.posted(ids.checking), date: start)
        var paid = Set<String>()
        let everydayEach = d.monthlyEveryday.rawValue / everydayDays.count

        var date = start
        while date <= end {
            let inScenario = date < end
            // 1. Issuer charges.
            for charge in CardStatements.dueCharges(p.ledger, ids.card, today: date) {
                let action: FinancialCommand.Action = charge.kind == .interest
                    ? .interestCharged(accountId: ids.card, amount: charge.amount)
                    : .fee(accountId: ids.card, amount: charge.amount, reason: "Late payment")
                switch p.post(action, charge.date, description: charge.description, key: "\(challengeId):\(charge.idempotencyKey)") {
                case .failure(let e): return .failure(e)
                case .success(let id):
                    if charge.kind == .interest {
                        interest += charge.amount.rawValue
                        timeline.append(TimelineEvent(date: charge.date, label: "Interest charged", amount: charge.amount, outcome: "interest", explanation: "The previous statement was not paid in full, so the cycle’s average daily balance was charged interest.", transactionIds: [id]))
                    } else {
                        fees += charge.amount.rawValue
                        timeline.append(TimelineEvent(date: charge.date, label: "Late fee", amount: charge.amount, outcome: "late_fee", explanation: "The minimum payment did not arrive by the due date.", transactionIds: [id]))
                    }
                }
            }
            if !inScenario { break }
            let day = date.day

            // 2. Pay and essentials.
            if day == incomeDay {
                switch p.post(.income(accountId: ids.checking, amount: d.monthlyTakeHome, payer: "Employer (fictional)"), date, description: "Paycheck — one month of take-home pay") {
                case .failure(let e): return .failure(e)
                case .success(let id): timeline.append(TimelineEvent(date: date, label: "Take-home pay deposited", amount: d.monthlyTakeHome, outcome: "received", explanation: "One month of take-home pay.", transactionIds: [id]))
                }
            }
            if day == essentialsDay {
                let amount = d.monthlyEssentials
                if p.available(ids.checking) >= amount {
                    switch p.post(.billPayment(fromAccountId: ids.checking, amount: amount, categoryAccountId: SystemAccounts.Spending.housing, payee: "Rent, utilities and bills"), date, description: "Monthly essentials") {
                    case .failure(let e): return .failure(e)
                    case .success(let id): timeline.append(TimelineEvent(date: date, label: "Essentials paid", amount: amount, outcome: "paid", explanation: "Rent, utilities, phone, insurance and the loan payment, from checking.", transactionIds: [id]))
                    }
                } else {
                    timeline.append(TimelineEvent(date: date, label: "Essentials", amount: amount, outcome: "missed", explanation: "Checking could not cover the month’s essential bills.", transactionIds: []))
                }
            }

            // 3. Groceries and fuel.
            if everydayDays.contains(day) {
                let amount = everydayEach
                let useCard = s.everyday == "card" ? cardRoom() >= amount : p.available(ids.checking).rawValue < amount && cardRoom() >= amount
                if useCard {
                    switch p.post(.expense(fromAccountId: ids.card, amount: Cents(amount), categoryAccountId: SystemAccounts.Spending.groceries, payee: "Groceries and fuel"), date, description: "Groceries and fuel (credit card)") {
                    case .failure(let e): return .failure(e)
                    case .success(let id):
                        cardPurchases += amount
                        timeline.append(TimelineEvent(date: date, label: "Groceries and fuel", amount: Cents(amount), outcome: "charged_to_card", explanation: s.everyday == "card" ? "Put on the card, as planned." : "Checking was too low, so this went on the card.", transactionIds: [id]))
                    }
                } else if p.available(ids.checking).rawValue >= amount {
                    switch p.post(.expense(fromAccountId: ids.checking, amount: Cents(amount), categoryAccountId: SystemAccounts.Spending.groceries, payee: "Groceries and fuel"), date, description: "Groceries and fuel") {
                    case .failure(let e): return .failure(e)
                    case .success(let id): timeline.append(TimelineEvent(date: date, label: "Groceries and fuel", amount: Cents(amount), outcome: "paid", explanation: s.everyday == "debit" ? "Paid from checking, as planned." : "The card was at its limit, so this came from checking.", transactionIds: [id]))
                    }
                } else {
                    timeline.append(TimelineEvent(date: date, label: "Groceries and fuel", amount: Cents(amount), outcome: "missed", explanation: "Neither checking nor the card had room.", transactionIds: []))
                }
            }

            // 4. The card payment for any statement whose planned payment day is today.
            for statement in CardStatements.statements(p.ledger, ids.card, today: date) {
                let payDay = s.timing == "due_date" ? statement.due : statement.close.adding(days: payAfterStatementDays)
                if payDay != date || paid.contains(statement.month.description) || statement.closingBalance.rawValue <= 0 { continue }
                paid.insert(statement.month.description)
                let owed = p.posted(ids.card).rawValue
                let minimum = Swift.min(statement.minimumDue.rawValue, owed)
                let target = Swift.min(plannedPayment(s, minimumDue: statement.minimumDue, closingBalance: statement.closingBalance).rawValue, owed)
                let cash = Swift.max(0, p.available(ids.checking).rawValue)
                let amount = Swift.min(target, Swift.max(Swift.min(minimum, cash), cash - s.buffer.rawValue))
                let label = "Card payment (\(statement.carriedIn ? "opening" : statement.month.formatted()) statement)"
                if amount <= 0 {
                    timeline.append(TimelineEvent(date: date, label: label, amount: Cents(minimum), outcome: "missed", explanation: "There was no money in checking to make a payment.", transactionIds: []))
                    continue
                }
                switch p.post(.creditCardPayment(fromAccountId: ids.checking, cardAccountId: ids.card, amount: Cents(amount)), date, description: label) {
                case .failure(let e): return .failure(e)
                case .success(let id):
                    payments += amount
                    let short = amount < minimum
                    let explanation = short
                        ? "Checking could not cover the minimum, so a late fee will follow."
                        : amount >= statement.closingBalance.rawValue
                            ? "The full statement balance: no interest on the next cycle."
                            : amount < target
                                ? "Less than planned, to keep the cash cushion in checking. Part of the statement carries over and is charged interest."
                                : amount == statement.minimumDue.rawValue ? "The minimum due. The rest of the statement carries over and is charged interest." : "More than the minimum but less than the statement balance, so interest continues."
                    timeline.append(TimelineEvent(date: date, label: label, amount: Cents(amount), outcome: short ? "partial_payment" : "card_payment", explanation: explanation, transactionIds: [id]))
                }
            }

            let checking = p.posted(ids.checking)
            if checking < lowest.amount { lowest = Lowest(amount: checking, date: date) }
            date = date.adding(days: 1)
        }

        let statements = CardStatements.statements(p.ledger, ids.card, today: end).filter { $0.close < end }
        guard let last = statements.last else { return fail(.invalidState, "The scenario produced no statements") }
        let outcome = Outcome(challengeId: challengeId, accountIds: ids, timeline: timeline, statements: statements,
                              totals: Totals(interest: Cents(interest), fees: Cents(fees), payments: Cents(payments), cardPurchases: Cents(cardPurchases)),
                              ending: Ending(checking: p.posted(ids.checking), card: p.posted(ids.card)), finalUtilizationBps: last.utilizationBps,
                              lowestChecking: lowest, missedPayments: statements.filter { $0.status == .missed }.count, period: Period(from: start, to: end))
        return .success((p.ledger, outcome))
    }

    public struct Preview: Codable, Sendable, Hashable {
        public struct Payment: Codable, Sendable, Hashable { public var date: SimDate; public var amount: Cents; public var outcome: String }
        public var opening: CardStatements.Statement
        public var firstPayment: Payment?

        public func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(opening, forKey: .opening)
            try c.encode(firstPayment, forKey: .firstPayment) // null when none, as in TS
        }
    }

    /// The opening statement and the first payment a plan would make, on a scratch ledger. Nothing is recorded.
    public static func preview(_ s: Submission, _ d: Definition = definition) -> Preview? {
        guard let ledger = ExerciseRules.scratchLedger(d.startDate),
              case .success(let result) = simulate(ledger, s, challengeId: "preview", recordedAt: "\(d.startDate)T00:00:00.000Z", d),
              let opening = result.outcome.statements.first else { return nil }
        let payment = result.outcome.timeline.first { $0.label.hasPrefix("Card payment") }
        return Preview(opening: opening, firstPayment: payment.map { Preview.Payment(date: $0.date, amount: $0.amount, outcome: $0.outcome) })
    }

    // MARK: Evaluation

    public static let interestBands: [(upTo: Int, points: Int)] = [(0, 25), (15_00, 22), (50_00, 16), (90_00, 10), (130_00, 5)]
    public static let cushionBands: [(atLeast: Int, points: Int)] = [(400_00, 15), (200_00, 10), (50_00, 5)]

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
        public var baselineInterest: Cents
        public var consequences: [String]
        public var nextSteps: [String]
    }

    /// Minimum payment on the due date with groceries on the card, simulated on a scratch ledger.
    public static func minimumOnlyBaseline(_ d: Definition = definition) -> Outcome? {
        guard let ledger = ExerciseRules.scratchLedger(d.startDate) else { return nil }
        var s = emptySubmission()
        s.plan = "minimum"; s.timing = "due_date"; s.everyday = "card"; s.buffer = .zero
        if case .success(let r) = simulate(ledger, s, challengeId: "baseline", recordedAt: "\(d.startDate)T00:00:00.000Z", d) { return r.outcome }
        return nil
    }

    public static func evaluate(_ s: Submission, _ o: Outcome, _ d: Definition = definition, baseline: Outcome?? = nil) -> Evaluation {
        let base: Outcome? = baseline ?? minimumOnlyBaseline(d)
        let money = { (c: Int) in MoneyFormat.string(Cents(c)) }
        let pct = { (bps: Int) in MoneyMath.formatRate(bps, digits: 0) }
        var criteria: [CriterionResult] = []
        let baselineInterest = base?.totals.interest.rawValue ?? 0

        do {
            let late = o.missedPayments
            let score = late == 0 && o.totals.fees.rawValue == 0 ? 25 : 0
            let line = score > 0 ? "Every statement’s minimum payment arrived by its due date: no late fees."
                : "\(late) statement\(late == 1 ? "" : "s") missed the minimum payment, costing \(money(o.totals.fees.rawValue)) in late fees. Late payments can also be reported to credit bureaus and may trigger a higher penalty rate on a real card."
            criteria.append(CriterionResult("on_time", "On-time payments", skill: "credit-management", score: score, max: 25, feedback: [line]))
        }
        do {
            var feedback: [String] = []
            let interest = o.totals.interest.rawValue
            let score = interestBands.first { interest <= $0.upTo }?.points ?? 2
            feedback.append(interest == 0 ? "No interest at all: the opening statement was paid in full by its due date, so the grace period never ended." : "You paid \(money(interest)) in interest over three statement cycles.")
            if base != nil && interest < baselineInterest { feedback.append("Paying only the minimum on the due date, with groceries on the card, would have cost \(money(baselineInterest)). Your plan saved \(money(baselineInterest - interest)).") }
            if interest > 0 && s.timing == "due_date" && s.plan != "statement" { feedback.append("While a balance is carried, paying soon after the statement arrives lowers the average daily balance, and so the interest.") }
            if interest > 0 && s.everyday == "card" { feedback.append("While the grace period is lost, every grocery purchase on the card is charged interest from the day it is made.") }
            criteria.append(CriterionResult("interest", "Interest cost", skill: "credit-management", score: score, max: 25, feedback: feedback))
        }
        do {
            var feedback: [String] = []
            let bps = o.finalUtilizationBps
            let guideline = CardStatements.utilizationGuidelineBps
            let score = bps <= 1000 ? 15 : bps <= guideline ? 13 : bps <= 5000 ? 7 : bps <= 9000 ? 3 : 0
            feedback.append("The final statement shows \(money(o.statements.last?.closingBalance.rawValue ?? 0)) on a \(money(d.card.limit.rawValue)) limit: \(pct(bps)) utilization, down from \(pct(o.statements.first?.utilizationBps ?? 0)) at the start.")
            if bps > guideline { feedback.append("That is above the common 30% guideline. The statement balance is usually what gets reported, so lowering it before the statement closes is what counts.") }
            else if bps > 1000 { feedback.append("Within the 30% guideline. Under 10% is often cited as better still.") }
            feedback.append("Utilization is one factor in real credit scores. This sandbox does not calculate a score.")
            criteria.append(CriterionResult("utilization", "Reported utilization", skill: "credit-management", score: score, max: 15, feedback: feedback))
        }
        do {
            var feedback: [String] = []
            let low = o.lowestChecking.amount.rawValue
            let score = cushionBands.first { low >= $0.atLeast }?.points ?? 0
            feedback.append("Checking never fell below \(money(low)) (lowest on \(o.lowestChecking.date.formatted())).")
            if score < 15 { feedback.append("This exercise uses \(money(cushionBands[0].atLeast)) as a guideline cushion. A payment that empties checking leaves nothing for a surprise, which can push the next expense onto the card. Remember that spending after the payment draws the cushion down too.") }
            criteria.append(CriterionResult("cushion", "Cash cushion", skill: "cash-flow", score: score, max: 15, feedback: feedback))
        }
        let reasoning = ExerciseRules.reasoning(d.reasoning, s.answers)
        do {
            var feedback: [String] = []
            let correct = reasoning.filter(\.correct).count
            var score = correct * 5
            feedback.append("\(correct) of \(reasoning.count) questions answered correctly.")
            if ExerciseRules.trimmedLength(s.rationale) >= d.rationaleMinLength {
                score += 5
                feedback.append("You explained your plan in your own words. Your explanation is saved with this attempt for review; it is not graded automatically.")
            } else {
                feedback.append("Write at least \(d.rationaleMinLength) characters explaining your plan.")
            }
            criteria.append(CriterionResult("reasoning", "Reasoning", skill: "financial-reasoning", score: score, max: 20, feedback: feedback))
        }

        let score = criteria.reduce(0) { $0 + $1.score }
        let maxScore = criteria.reduce(0) { $0 + $1.max }
        let gateFailed = o.missedPayments > 0
        var level = MasteryLevel.forScore(score)
        if gateFailed && (level == .mastered || level == .proficient) { level = .developing }
        let passed = level == .proficient || level == .mastered

        var consequences = [
            "Card balance: \(money(d.card.balance.rawValue)) at the start, \(money(o.ending.card.rawValue)) after three months (simulated).",
            "You paid \(money(o.totals.payments.rawValue)) to the card; \(money(o.totals.interest.rawValue)) of interest and \(money(o.totals.fees.rawValue)) of fees were charged.",
        ]
        if o.totals.cardPurchases.rawValue > 0 { consequences.append("\(money(o.totals.cardPurchases.rawValue)) of groceries and fuel went on the card.") }
        consequences.append("Checking ended at \(money(o.ending.checking.rawValue)).")

        let weakest = ExerciseRules.weakest(criteria)
        let nextSteps = [
            passed ? "Try a different plan, such as a different payment day or cushion, and compare the outcomes." : "Focus on “\(weakest.label)” first, then retry. Your previous attempts stay saved for comparison.",
            "Use the same habits on your own simulated card: Banking shows its statement, minimum and due date.",
        ]
        let headline = passed
            ? (level == .mastered ? "Excellent: no fees, little or no interest, and a cushion to spare." : "Solid plan. You have shown the core card habits.")
            : (gateFailed ? "Not there yet: a minimum payment was missed." : "Good start. A few changes would cut interest or protect your cushion.")
        return Evaluation(exerciseId: d.id, exerciseVersion: d.version, score: score, maxScore: maxScore, level: level, passed: passed, headline: headline,
                          criteria: criteria, reasoning: reasoning, baselineInterest: Cents(baselineInterest), consequences: consequences, nextSteps: nextSteps)
    }
}
