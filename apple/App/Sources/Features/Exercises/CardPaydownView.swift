import SwiftUI
import FinanceDomain
import FinancePersistence

/// "Pay Down a Credit Card", ported from `src/features/challenges/CardPaydownPage.tsx` and
/// `CardPaydownResults.tsx`. Statements, interest, fees and scores come from `CardPaydown`.
struct CardPaydownView: View {
    @Environment(AppModel.self) private var model
    @State private var work: ExerciseWork<CardPaydown.Submission>?

    var body: some View {
        Group {
            if let work { CardPaydownScreen(work: work) } else { ProgressView() }
        }
        .navigationTitle(CardPaydown.title)
        .onAppear {
            if work == nil {
                work = ExerciseWork(model: model, exerciseId: CardPaydown.exerciseId, steps: CardPaydownScreen.steps, reviseStep: 2,
                                    empty: { CardPaydown.emptySubmission() }, wrap: { .cardPaydown($0) },
                                    unwrap: { if case .cardPaydown(let s) = $0 { s } else { nil } })
            }
        }
    }
}

extension ExerciseAttempt {
    var cardPaydown: (submission: CardPaydown.Submission, evaluation: CardPaydown.Evaluation, outcome: CardPaydown.Outcome)? {
        if case .cardPaydown(let s, let e, let o) = detail { (s, e, o) } else { nil }
    }
}

enum CardPlanText {
    static let plans = ["minimum": "Minimum due", "fixed": "Fixed amount", "statement": "Statement balance in full"]
    static let timing = ["after_statement": "Soon after the statement arrives", "due_date": "On the due date"]
    static let everyday = ["card": "On the credit card", "debit": "From checking (debit)"]
    static func summary(_ s: CardPaydown.Submission) -> String {
        s.plan == "fixed" ? "\(MoneyFormat.string(s.fixedAmount)) a month (at least the minimum)" : plans[s.plan] ?? s.plan
    }
    static func statementLabel(_ s: CardStatements.Statement) -> String { s.carriedIn ? "Opening balance" : s.month.formatted() }
    static func status(_ s: CardStatements.Status) -> String {
        switch s {
        case .noBalance: "Nothing owed"
        case .open: "Payment due"
        case .paidInFull: "Paid in full"
        case .minimumMet: "Minimum met, balance carried"
        case .missed: "Missed"
        }
    }
}

/// A labelled choice with a description under each option.
struct ChoiceList: View {
    struct Option: Identifiable {
        let value: String
        let label: String
        let description: String
        var id: String { value }
        init(_ value: String, _ label: String, _ description: String) { self.value = value; self.label = label; self.description = description }
    }

    let legend: String
    let options: [Option]
    let selection: String
    let select: (String) -> Void

    var body: some View {
        Section(legend) {
            ForEach(options) { option in
                Button { select(option.value) } label: {
                    HStack(alignment: .top) {
                        Image(systemName: selection == option.value ? "largecircle.fill.circle" : "circle")
                        VStack(alignment: .leading) {
                            Text(option.label).fontWeight(.medium)
                            Text(option.description).font(.subheadline).foregroundStyle(Palette.textSecondary)
                        }
                    }
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(selection == option.value ? .isSelected : [])
            }
        }
    }
}

private struct CardPaydownScreen: View {
    static let steps = ["Brief", "Read the statement", "Payment plan", "Spending & cushion", "Reasoning", "Review & run"]
    @Environment(AppModel.self) private var model
    @Bindable var work: ExerciseWork<CardPaydown.Submission>
    @State private var submitError: String?
    private let def = CardPaydown.definition

    private var attempts: [ExerciseAttempt] { model.learning.attempts(for: CardPaydown.exerciseId) }
    private var monthlyLeft: Cents { def.monthlyTakeHome - def.monthlyEssentials - def.monthlyEveryday }
    /// The opening statement and the plan's first payment, on a scratch ledger (nothing is recorded).
    private var preview: CardPaydown.Preview? {
        var s = CardPaydown.emptySubmission()
        s.plan = work.plan.plan; s.fixedAmount = work.plan.fixedAmount; s.timing = work.plan.timing; s.everyday = work.plan.everyday; s.buffer = work.plan.buffer
        return CardPaydown.preview(s)
    }

    var body: some View {
        Form { Group {
            if let viewing = work.viewing, let a = viewing.cardPaydown {
                CardPaydownResults(number: viewing.number, evaluation: a.evaluation, outcome: a.outcome)
            } else {
                planSections
            }
            AttemptHistorySection(attempts: attempts, description: "Every attempt is saved with its plan, its three simulated statements and its feedback.",
                                  view: { work.view($0) }, revise: { a in if let s = a.cardPaydown?.submission { work.revise(a, plan: s) } }, rows: compareRows)
        }.listRowBackground(Palette.surface) }.themedList()
        .modifier(ExerciseChrome(work: work, revisePlan: { $0.cardPaydown?.submission }))
    }

    @ViewBuilder private var planSections: some View {
        Section {
            Text("A controlled hypothetical scenario. Your plan runs through three simulated statement cycles in isolated challenge accounts.").foregroundStyle(Palette.textSecondary)
            if let restored = work.restored {
                RestoredDraftBanner(draft: restored, stepName: Self.steps[min(max(restored.step, 0), Self.steps.count - 1)], onContinue: { work.restored = nil }, onStartOver: { work.startOver() })
            }
            StepPicker(steps: Self.steps, current: work.step, maxReachable: work.maxStep, select: work.go)
            DraftStatusView(error: work.draftError, stored: work.storedDraft, unsaved: work.unsaved)
        }
        switch work.step {
        case 0: brief
        case 1: statement
        case 2: paymentPlan
        case 3: spending
        case 4:
            ReasoningQuestionsView(questions: def.reasoning, answers: work.plan.answers) { q, a in work.update { $0.answers[q] = a } }
            RationaleField(label: "In your own words: why this plan?", minimum: def.rationaleMinLength, text: work.plan.rationale) { t in work.update { $0.rationale = t } }
        default: review
        }
        Section { StepNavigation(steps: Self.steps, step: work.step, go: work.go) }
    }

    @ViewBuilder private var brief: some View {
        Section(Self.steps[0]) {
            Text(def.persona.description)
            ForEach(def.objectives, id: \.self) { Label($0, systemImage: "target") }
        }
        Section("Alex’s situation") {
            LabeledContent("Credit card", value: "\(MoneyFormat.string(def.card.balance)) owed on a \(MoneyFormat.string(def.card.limit)) limit, \(MoneyMath.formatRate(def.card.aprBps)) APR")
            LabeledContent("Take-home pay", value: "\(MoneyFormat.string(def.monthlyTakeHome)) a month")
            LabeledContent("Essential bills", value: "\(MoneyFormat.string(def.monthlyEssentials)) a month")
            LabeledContent("Groceries and fuel", value: "\(MoneyFormat.string(def.monthlyEveryday)) a month")
            LabeledContent("Checking today") { MoneyText(amount: def.startingChecking) }
        }
        Section {
            DisclosureGroup("Scenario assumptions") { ForEach(def.assumptions, id: \.self) { Text($0).font(.subheadline).foregroundStyle(Palette.textSecondary) } }
            Label("There is more than one good plan. You are evaluated on avoiding fees, keeping interest low, bringing utilization down and keeping a cash cushion, and on explaining your choices.", systemImage: "info.circle")
        }
    }

    @ViewBuilder private var statement: some View {
        Section {
            Text("Alex’s statement just closed. Read it before choosing a plan.")
            if let opening = preview?.opening {
                LabeledContent("Statement closed", value: opening.close.formatted())
                LabeledContent("Statement balance") { MoneyText(amount: opening.closingBalance) }
                LabeledContent("Minimum payment due") { MoneyText(amount: opening.minimumDue) }
                LabeledContent("Payment due date", value: opening.due.formatted())
                LabeledContent("Credit limit") { MoneyText(amount: def.card.limit) }
                LabeledContent("Utilization", value: MoneyMath.formatRate(opening.utilizationBps))
            }
        } header: { Text(Self.steps[1]) }
        Section("Alex’s month") {
            LabeledContent("Take-home pay") { MoneyText(amount: def.monthlyTakeHome) }
            LabeledContent("Essential bills") { Text("−\(MoneyFormat.string(def.monthlyEssentials))").monospacedDigit().foregroundStyle(Palette.negative) }
            LabeledContent("Groceries and fuel") { Text("−\(MoneyFormat.string(def.monthlyEveryday))").monospacedDigit().foregroundStyle(Palette.negative) }
            LabeledContent("Left each month") { MoneyText(amount: monthlyLeft).fontWeight(.semibold) }
        }
        Section {
            Text("How long would this balance take to clear? The projection assumes no new purchases and the card’s APR, compounded monthly.")
            PayoffDemoView(balance: def.card.balance, aprBps: def.card.aprBps, minimumFloor: def.card.minimumFloor, fixedPayment: monthlyLeft)
        }
        ExplainSection(conceptId: "statement-balance")
        ExplainSection(conceptId: "minimum-payment")
    }

    @ViewBuilder private var paymentPlan: some View {
        let planPreview = preview
        let opening = planPreview?.opening
        ChoiceList(legend: "How much will Alex pay each month?", options: [
            .init("minimum", "The minimum due", "Avoids late fees. The rest of the statement carries over and is charged interest."),
            .init("fixed", "A fixed amount", "The same amount each month, or the minimum if that is higher."),
            .init("statement", "The full statement balance", "Ends interest once a statement is paid in full. Can take a large share of checking."),
        ], selection: work.plan.plan) { v in work.update { $0.plan = v } }
        if work.plan.plan == "fixed" {
            Section {
                CentsField(label: "Monthly payment", hint: "Up to \(MoneyFormat.string(Cents(CardPaydown.maxAmount))).", max: CardPaydown.maxAmount, value: work.plan.fixedAmount) { v in work.update { $0.fixedAmount = v } }
                if let opening, work.plan.fixedAmount < opening.minimumDue {
                    Label("Below the first minimum of \(MoneyFormat.string(opening.minimumDue)): the minimum will be paid instead.", systemImage: "exclamationmark.triangle").foregroundStyle(Palette.warning)
                }
            }
        }
        ChoiceList(legend: "When will Alex pay?", options: [
            .init("after_statement", CardPlanText.timing["after_statement"]!, "\(CardPaydown.payAfterStatementDays) days after each statement closes, after rent and bills are paid."),
            .init("due_date", CardPlanText.timing["due_date"]!, "On the last day the payment counts as on time."),
        ], selection: work.plan.timing) { v in work.update { $0.timing = v } }
        if let first = planPreview?.firstPayment {
            Section {
                Text("First payment with this plan: \(MoneyFormat.string(first.amount)) on \(first.date.formatted())\(opening.map { first.amount < $0.closingBalance && work.plan.plan == "statement" } == true ? ", less than the statement balance, to keep your cushion (set in the next step)." : ".")")
            }
        }
        ExplainSection(conceptId: "grace-period")
        Section { HintsView(hints: def.hints, used: work.plan.hintsUsed) { work.update { $0.hintsUsed += 1 } } }
    }

    @ViewBuilder private var spending: some View {
        ChoiceList(legend: "How will Alex pay for groceries and fuel?", options: [
            .init("card", CardPlanText.everyday["card"]!, "Keeps cash in checking longer, but adds to the card balance and to the utilization on the next statement."),
            .init("debit", CardPlanText.everyday["debit"]!, "Nothing new goes on the card, but checking drops after each purchase."),
        ], selection: work.plan.everyday) { v in work.update { $0.everyday = v } }
        Section {
            CentsField(label: "Cash cushion to keep in checking", hint: "Payments above the minimum only use money above this amount. The minimum is always paid if checking can cover it.",
                       max: CardPaydown.maxAmount, value: work.plan.buffer) { v in work.update { $0.buffer = v } }
        }
        Section {
            Label { VStack(alignment: .leading) { Text("Spending continues after the payment").font(.headline); Text("Groceries and fuel come out on the 7th, 14th and 21st. If they are paid from checking, the cushion you keep at payment time is what they are paid from.") } } icon: { Image(systemName: "info.circle") }
        }
        ExplainSection(conceptId: "credit-utilization")
    }

    @ViewBuilder private var review: some View {
        let s = work.plan
        let unanswered = def.reasoning.filter { (s.answers[$0.id] ?? "").isEmpty }
        let rationaleShort = s.rationale.trimmingCharacters(in: .whitespacesAndNewlines).count < def.rationaleMinLength
        let first = preview?.firstPayment
        Section(Self.steps[5]) {
            LabeledContent("Payment plan", value: CardPlanText.summary(s))
            LabeledContent("Payment day", value: CardPlanText.timing[s.timing] ?? s.timing)
            LabeledContent("Groceries and fuel", value: CardPlanText.everyday[s.everyday] ?? s.everyday)
            LabeledContent("Cash cushion") { MoneyText(amount: s.buffer) }
            LabeledContent("First payment", value: first.map { "\(MoneyFormat.string($0.amount)) on \($0.date.formatted(.short))" } ?? "None")
            LabeledContent("Reasoning questions answered", value: "\(def.reasoning.count - unanswered.count) of \(def.reasoning.count)")
        }
        Section {
            if !unanswered.isEmpty || rationaleShort {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Before you run the three months").font(.headline)
                    if !unanswered.isEmpty { Text("• \(unanswered.count) reasoning question\(unanswered.count == 1 ? "" : "s") unanswered.") }
                    if rationaleShort { Text("• Your explanation is shorter than \(def.rationaleMinLength) characters.") }
                    Text("You can still run it. The feedback will show the consequences.").foregroundStyle(Palette.textSecondary)
                }
            } else {
                Label("Your plan is complete. Run three statement cycles to see what happens.", systemImage: "checkmark.circle").foregroundStyle(Palette.positive)
            }
            if let submitError { Label("The statements could not be simulated: \(submitError)", systemImage: "xmark.octagon").foregroundStyle(Palette.negative) }
            Button("Run three statement cycles", systemImage: "play.fill") {
                switch work.submit({ model.submitCardPaydown($0, startedAt: $1) }) {
                case .success: submitError = nil
                case .failure(let error): submitError = error.message
                }
            }
            .buttonStyle(.borderedProminent)
        }
    }

    private var compareRows: [(String, (ExerciseAttempt) -> String)] {
        func c(_ a: ExerciseAttempt) -> (submission: CardPaydown.Submission, evaluation: CardPaydown.Evaluation, outcome: CardPaydown.Outcome)? { a.cardPaydown }
        return [
            ("Score", { "\($0.evaluation.score)/\($0.evaluation.maxScore) (\($0.evaluation.level.title))" }),
            ("Payment plan", { c($0).map { CardPlanText.summary($0.submission) } ?? "—" }),
            ("Payment day", { c($0).map { CardPlanText.timing[$0.submission.timing] ?? "" } ?? "—" }),
            ("Groceries and fuel", { c($0).map { CardPlanText.everyday[$0.submission.everyday] ?? "" } ?? "—" }),
            ("Cushion kept at payment time", { c($0).map { MoneyFormat.string($0.submission.buffer) } ?? "—" }),
            ("Interest paid", { c($0).map { MoneyFormat.string($0.outcome.totals.interest) } ?? "—" }),
            ("Late fees", { c($0).map { MoneyFormat.string($0.outcome.totals.fees) } ?? "—" }),
            ("Card balance at the end", { c($0).map { MoneyFormat.string($0.outcome.ending.card) } ?? "—" }),
            ("Final utilization", { c($0).map { MoneyMath.formatRate($0.outcome.finalUtilizationBps) } ?? "—" }),
            ("Lowest checking balance", { c($0).map { MoneyFormat.string($0.outcome.lowestChecking.amount) } ?? "—" }),
        ]
    }
}

struct CardPaydownResults: View {
    let number: Int
    let evaluation: CardPaydown.Evaluation
    let outcome: CardPaydown.Outcome

    static let outcomeLabels = ["received": "Received", "paid": "Paid", "charged_to_card": "Charged to card", "card_payment": "Card payment",
                                "partial_payment": "Below minimum", "missed": "Missed", "interest": "Interest", "late_fee": "Late fee"]

    var body: some View {
        Section {
            ResultSummaryView(number: number, headline: evaluation.headline, level: evaluation.level, score: evaluation.score, maxScore: evaluation.maxScore, passed: evaluation.passed,
                              rule: "Proficiency starts at 80 points; missing a minimum payment caps the level at Developing.")
        }
        CriteriaSection(criteria: evaluation.criteria)
        Section {
            ForEach(outcome.statements, id: \.month) { s in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(CardPlanText.statementLabel(s)).font(.headline)
                        Spacer()
                        Text(s.status == .open ? "Final statement" : CardPlanText.status(s.status)).font(.caption.weight(.semibold))
                    }
                    Text("Due \(s.due.formatted(.short))").font(.caption).foregroundStyle(Palette.textSecondary)
                    LabeledContent("Balance") { MoneyText(amount: s.closingBalance) }
                    LabeledContent("Interest") { MoneyText(amount: s.interest) }
                    LabeledContent("Fees") { MoneyText(amount: s.fees) }
                    LabeledContent("Minimum") { MoneyText(amount: s.minimumDue) }
                    LabeledContent("Paid by due date", value: s.status == .open ? "Due after the challenge" : MoneyFormat.string(s.paidByDue))
                    LabeledContent("Utilization", value: MoneyMath.formatRate(s.utilizationBps))
                }
                .font(.subheadline)
            }
        } header: {
            Text("Statements")
        } footer: {
            Text("Each statement is derived from this attempt’s challenge ledger, using the same rules as your own simulated card.")
        }
        Section {
            ForEach(Array(outcome.timeline.enumerated()), id: \.offset) { _, e in
                HStack(alignment: .top) {
                    Text(e.date.formatted(.short)).font(.subheadline).foregroundStyle(Palette.textSecondary).frame(width: 64, alignment: .leading)
                    VStack(alignment: .leading) {
                        Text(e.label).fontWeight(.medium)
                        Text(e.explanation).font(.subheadline).foregroundStyle(Palette.textSecondary)
                    }
                    Spacer()
                    VStack(alignment: .trailing) {
                        MoneyText(amount: e.amount)
                        Text(Self.outcomeLabels[e.outcome] ?? e.outcome).font(.caption)
                    }
                }
                .accessibilityElement(children: .combine)
            }
        } header: {
            Text("What happened, day by day")
        } footer: {
            Text("Every row with an amount is a real posting in this attempt’s isolated challenge ledger (\(outcome.period.from.formatted()) to \(outcome.period.to.formatted())).")
        }
        OutcomeSections(consequences: evaluation.consequences, nextSteps: evaluation.nextSteps)
        ReasoningResultsSection(reasoning: evaluation.reasoning, questions: CardPaydown.definition.reasoning)
    }
}
