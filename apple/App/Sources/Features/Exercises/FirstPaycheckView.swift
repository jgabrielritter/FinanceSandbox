import SwiftUI
import FinanceDomain
import FinancePersistence

/// "Managing Your First Paycheck", ported from `src/features/challenges/FirstPaycheckPage.tsx`
/// and `AttemptResults.tsx`. All arithmetic, simulation and scoring come from `FirstPaycheck`.
struct FirstPaycheckView: View {
    @Environment(AppModel.self) private var model
    @State private var work: ExerciseWork<FirstPaycheck.Submission>?

    var body: some View {
        Group {
            if let work { FirstPaycheckScreen(work: work) } else { ProgressView() }
        }
        .navigationTitle(FirstPaycheck.title)
        .onAppear {
            if work == nil {
                work = ExerciseWork(model: model, exerciseId: FirstPaycheck.exerciseId, steps: FirstPaycheckScreen.steps, reviseStep: 2,
                                    empty: { FirstPaycheck.emptySubmission() }, wrap: { .firstPaycheck($0) },
                                    unwrap: { if case .firstPaycheck(let s) = $0 { s } else { nil } })
            }
        }
    }
}

extension ExerciseAttempt {
    var firstPaycheck: (submission: FirstPaycheck.Submission, evaluation: FirstPaycheck.Evaluation, outcome: FirstPaycheck.Outcome)? {
        if case .firstPaycheck(let s, let e, let o) = detail { (s, e, o) } else { nil }
    }
}

private struct FirstPaycheckScreen: View {
    static let steps = ["Brief", "Take-home pay", "Build the budget", "Emergency fund", "Reasoning", "Review & run"]
    @Environment(AppModel.self) private var model
    @Bindable var work: ExerciseWork<FirstPaycheck.Submission>
    @State private var submitError: String?
    @State private var newLineName = ""
    @State private var newLineGroup = "wants"
    @State private var newLineError: String?
    private let def = FirstPaycheck.definition

    private var attempts: [ExerciseAttempt] { model.learning.attempts(for: FirstPaycheck.exerciseId) }

    var body: some View {
        Form { Group {
            if let viewing = work.viewing, let a = viewing.firstPaycheck {
                FirstPaycheckResults(number: viewing.number, evaluation: a.evaluation, outcome: a.outcome, month: def.month)
            } else {
                planSections
            }
            AttemptHistorySection(attempts: attempts, description: "Every attempt is saved with its plan, its simulated month and its feedback.",
                                  view: { work.view($0) }, revise: { a in if let s = a.firstPaycheck?.submission { work.revise(a, plan: s) } }, rows: compareRows)
        }.listRowBackground(Palette.surface) }.themedList()
        .modifier(ExerciseChrome(work: work, revisePlan: { $0.firstPaycheck?.submission }))
    }

    @ViewBuilder private var planSections: some View {
        Section {
            Text("A controlled hypothetical scenario. Your plan runs through one simulated month in isolated challenge accounts.").foregroundStyle(Palette.textSecondary)
            if let restored = work.restored {
                RestoredDraftBanner(draft: restored, stepName: Self.steps[min(max(restored.step, 0), Self.steps.count - 1)], onContinue: { work.restored = nil }, onStartOver: { work.startOver() })
            }
            StepPicker(steps: Self.steps, current: work.step, maxReachable: work.maxStep, select: work.go)
            DraftStatusView(error: work.draftError, stored: work.storedDraft, unsaved: work.unsaved)
        }
        switch work.step {
        case 0: brief
        case 1: takeHome
        case 2: budget
        case 3: emergency
        case 4: reasoning
        default: review
        }
        if (2...3).contains(work.step) { PlanTotalsSection(summary: FirstPaycheck.summarize(work.plan)) }
        Section { StepNavigation(steps: Self.steps, step: work.step, go: work.go) }
    }

    @ViewBuilder private var brief: some View {
        Section(Self.steps[0]) {
            Text(def.persona.description)
            ForEach(def.objectives, id: \.self) { Label($0, systemImage: "target") }
        }
        Section("Jordan’s situation") {
            LabeledContent("Salary (gross)", value: "\(MoneyFormat.string(def.grossAnnual)) a year")
            LabeledContent("Starting savings", value: MoneyFormat.string(def.startingSavings))
            LabeledContent("Student loan", value: "\(MoneyFormat.string(def.studentLoan.balance)) at \(MoneyMath.formatRate(def.studentLoan.aprBps)) APR, minimum \(MoneyFormat.string(def.studentLoan.minimumPayment))/mo")
            LabeledContent("Credit card", value: "\(MoneyFormat.string(def.creditCard.limit)) limit at \(MoneyMath.formatRate(def.creditCard.aprBps)) APR, unused")
        }
        Section {
            DisclosureGroup("Scenario assumptions") {
                ForEach(def.assumptions, id: \.self) { Text($0).font(.subheadline).foregroundStyle(Palette.textSecondary) }
            }
            Label("There is no single correct lifestyle. Your plan is evaluated on whether it fits your income, covers obligations, builds savings and explains its trade-offs.", systemImage: "info.circle")
        }
    }

    @ViewBuilder private var takeHome: some View {
        let estimate = def.takeHome
        Section {
            Text("Jordan’s salary is quoted in gross terms. Before building the budget, convert it to monthly take-home pay.")
            LabeledContent("Gross monthly pay") { MoneyText(amount: estimate.grossMonthly) }
            ForEach(estimate.deductions, id: \.id) { line in
                LabeledContent(line.label) { Text("−\(MoneyFormat.string(Cents(JS.round(Double(line.annual.rawValue) / 12))))").monospacedDigit().foregroundStyle(Palette.negative) }
            }
            LabeledContent("Monthly take-home pay") { MoneyText(amount: estimate.netMonthly).fontWeight(.semibold) }
        } header: {
            Text(Self.steps[1])
        } footer: {
            Text("Monthly deduction lines are rounded; the take-home total is computed from annual figures. \(estimate.assumptions.provenance)")
        }
        ExplainSection(conceptId: "gross-vs-net")
    }

    @ViewBuilder private var budget: some View {
        Section {
            Text("Assign Jordan’s \(MoneyFormat.string(def.takeHome.netMonthly)) of monthly take-home pay. Amounts are per month.")
        } header: { Text(Self.steps[2]) }
        ForEach(def.categories) { c in
            Section {
                if let options = c.options {
                    OptionPicker(category: c, options: options, value: work.plan.amount(c.id)) { v in work.update { $0.allocations[c.id] = v } }
                } else {
                    CentsField(label: c.label, hint: c.description, value: work.plan.amount(c.id)) { v in work.update { $0.allocations[c.id] = v } }
                }
                if c.id == "debt" && work.plan.amount("debt") < def.studentLoan.minimumPayment {
                    Label("Below the required minimum of \(MoneyFormat.string(def.studentLoan.minimumPayment)).", systemImage: "exclamationmark.triangle").foregroundStyle(Palette.warning)
                }
            }
        }
        Section("Other budget lines (optional)") {
            ForEach(work.plan.customLines) { line in
                HStack {
                    CentsField(label: "\(line.name) (\(line.group))", value: line.amount) { v in
                        work.update { s in if let i = s.customLines.firstIndex(where: { $0.id == line.id }) { s.customLines[i].amount = v } }
                    }
                    Button(role: .destructive) { work.update { $0.customLines.removeAll { $0.id == line.id } } } label: { Label("Remove \(line.name)", systemImage: "trash") }
                        .labelStyle(.iconOnly)
                }
            }
            TextField("New line name", text: $newLineName, prompt: Text("For example: Gym membership"))
                .onChange(of: newLineName) { newLineError = nil }
            Picker("Group", selection: $newLineGroup) {
                Text("Needs").tag("needs")
                Text("Wants").tag("wants")
            }
            if let newLineError { Label(newLineError, systemImage: "exclamationmark.circle").foregroundStyle(Palette.negative).font(.footnote) }
            Button("Add line", systemImage: "plus", action: addCustomLine)
        }
        Section { HintsView(hints: def.hints, used: work.plan.hintsUsed) { work.update { $0.hintsUsed += 1 } } }
    }

    private func addCustomLine() {
        let name = newLineName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard (2...FirstPaycheck.customLineNameMax).contains(name.count) else { newLineError = "Enter a name of 2–\(FirstPaycheck.customLineNameMax) characters"; return }
        guard work.plan.customLines.count < FirstPaycheck.maxCustomLines else { newLineError = "You can add up to \(FirstPaycheck.maxCustomLines) other lines"; return }
        guard !work.plan.customLines.contains(where: { $0.name.lowercased() == name.lowercased() }) else { newLineError = "You already have a line with this name"; return }
        let slug = name.lowercased().replacingOccurrences(of: "[^a-z0-9]+", with: "-", options: .regularExpression)
        let group = newLineGroup
        work.update { s in s.customLines.append(FirstPaycheck.CustomLine(id: "custom-\(s.customLines.count + 1)-\(slug)", name: name, group: group, amount: .zero)) }
        newLineName = ""
    }

    @ViewBuilder private var emergency: some View {
        let plan = FirstPaycheck.summarize(work.plan)
        Section {
            Text("An emergency fund covers essential expenses — housing, utilities, groceries, transportation and minimum debt payments — if income stops or a surprise bill arrives.")
            Picker("Emergency-fund target", selection: Binding(get: { work.plan.emergencyTargetMonths }, set: { m in work.update { $0.emergencyTargetMonths = m } })) {
                ForEach(Array(FirstPaycheck.emergencyMonths), id: \.self) { m in Text("\(m) month\(m == 1 ? "" : "s") of essentials").tag(m) }
            }
            LabeledContent("Monthly essentials in your plan") { MoneyText(amount: plan.essentials) }
            LabeledContent("Emergency-fund target") { MoneyText(amount: plan.emergencyTarget) }
            LabeledContent("Already saved") { MoneyText(amount: def.startingSavings) }
            LabeledContent("Planned monthly saving") { MoneyText(amount: plan.savings) }
            LabeledContent("Time to reach the target", value: plan.monthsToTarget.map { $0 == 0 ? "Already reached" : "About \($0) month\($0 == 1 ? "" : "s")" } ?? "Never at this rate — add a savings amount")
        } header: {
            Text(Self.steps[3])
        } footer: {
            Text("Many guidelines suggest 3–6 months of essential expenses.")
        }
        Section {
            Label { VStack(alignment: .leading) { Text("A surprise is coming").font(.headline); Text("Something unexpected will happen mid-month. Your emergency savings, if any, will be used first.") } } icon: { Image(systemName: "exclamationmark.triangle") }
        }
        ExplainSection(conceptId: "emergency-fund")
    }

    @ViewBuilder private var reasoning: some View {
        ReasoningQuestionsView(questions: def.reasoning, answers: work.plan.answers) { q, a in work.update { $0.answers[q] = a } }
        RationaleField(label: "In your own words: what trade-off did you make, and why?", minimum: def.rationaleMinLength, text: work.plan.rationale) { t in work.update { $0.rationale = t } }
    }

    @ViewBuilder private var review: some View {
        let s = work.plan
        let plan = FirstPaycheck.summarize(s)
        let unanswered = def.reasoning.filter { (s.answers[$0.id] ?? "").isEmpty }
        let rationaleShort = s.rationale.trimmingCharacters(in: .whitespacesAndNewlines).count < def.rationaleMinLength
        let missingNeeds = def.categories.filter { $0.group == "needs" && s.amount($0.id) == .zero }
        Section(Self.steps[5]) {
            LabeledContent("Total planned", value: "\(MoneyFormat.string(plan.totalPlanned)) of \(MoneyFormat.string(plan.takeHome))")
            LabeledContent(plan.surplus < .zero ? "Deficit" : "Unassigned") { Text(MoneyFormat.string(Cents(abs(plan.surplus.rawValue)))).monospacedDigit().foregroundStyle(plan.surplus < .zero ? Palette.negative : .primary) }
            LabeledContent("Housing") { MoneyText(amount: s.amount("housing")) }
            LabeledContent("Transportation") { MoneyText(amount: s.amount("transportation")) }
            LabeledContent("Student loan payment") { MoneyText(amount: s.amount("debt")) }
            LabeledContent("Emergency savings") { MoneyText(amount: s.amount("emergency")) }
            LabeledContent("Emergency target", value: "\(s.emergencyTargetMonths) months (\(MoneyFormat.string(plan.emergencyTarget)))")
            LabeledContent("Reasoning questions answered", value: "\(def.reasoning.count - unanswered.count) of \(def.reasoning.count)")
        }
        Section {
            if !missingNeeds.isEmpty || !unanswered.isEmpty || rationaleShort || plan.surplus < .zero {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Before you run the month").font(.headline)
                    if !missingNeeds.isEmpty { Text("• No amount planned for: \(missingNeeds.map { $0.label.lowercased() }.joined(separator: ", ")).") }
                    if plan.surplus < .zero { Text("• Your plan spends \(MoneyFormat.string(-plan.surplus)) more than take-home pay.") }
                    if !unanswered.isEmpty { Text("• \(unanswered.count) reasoning question\(unanswered.count == 1 ? "" : "s") unanswered.") }
                    if rationaleShort { Text("• Your trade-off explanation is shorter than \(def.rationaleMinLength) characters.") }
                    Text("You can still run it — the feedback will show the consequences.").foregroundStyle(Palette.textSecondary)
                }
            } else {
                Label("Your plan is complete. Run the month to see what happens.", systemImage: "checkmark.circle").foregroundStyle(Palette.positive)
            }
            if let submitError { Label("The month could not be simulated: \(submitError)", systemImage: "xmark.octagon").foregroundStyle(Palette.negative) }
            Button("Run the simulated month", systemImage: "play.fill") {
                switch work.submit({ model.submitFirstPaycheck($0, startedAt: $1) }) {
                case .success: submitError = nil
                case .failure(let error): submitError = error.message
                }
            }
            .buttonStyle(.borderedProminent)
        }
    }

    private var compareRows: [(String, (ExerciseAttempt) -> String)] {
        func p(_ a: ExerciseAttempt) -> (submission: FirstPaycheck.Submission, evaluation: FirstPaycheck.Evaluation, outcome: FirstPaycheck.Outcome)? { a.firstPaycheck }
        let covered = ["savings": "Savings", "checking": "Checking", "credit_card": "Credit card", "mixed": "Mixed sources", "unpaid": "Unpaid"]
        return [
            ("Score", { "\($0.evaluation.score)/100 (\($0.evaluation.level.title))" }),
            ("Housing", { p($0).map { MoneyFormat.string($0.submission.amount("housing")) } ?? "—" }),
            ("Transportation", { p($0).map { MoneyFormat.string($0.submission.amount("transportation")) } ?? "—" }),
            ("Student loan payment", { p($0).map { MoneyFormat.string($0.submission.amount("debt")) } ?? "—" }),
            ("Emergency savings", { p($0).map { MoneyFormat.string($0.submission.amount("emergency")) } ?? "—" }),
            ("Discretionary", { p($0).map { MoneyFormat.string($0.submission.amount("discretionary")) } ?? "—" }),
            ("Planned surplus or deficit", { p($0).map { $0.evaluation.plan.surplus < .zero ? "−\(MoneyFormat.string(-$0.evaluation.plan.surplus))" : MoneyFormat.string($0.evaluation.plan.surplus) } ?? "—" }),
            ("Emergency target", { p($0).map { "\($0.submission.emergencyTargetMonths) months, \(MoneyFormat.string($0.evaluation.plan.emergencyTarget))" } ?? "—" }),
            ("Surprise expense covered by", { p($0).map { covered[$0.outcome.surpriseCoveredBy] ?? $0.outcome.surpriseCoveredBy } ?? "—" }),
            ("Ending checking", { p($0).map { MoneyFormat.string($0.outcome.ending.checking) } ?? "—" }),
            ("Ending savings", { p($0).map { MoneyFormat.string($0.outcome.ending.savings) } ?? "—" }),
            ("Card balance owed", { p($0).map { MoneyFormat.string($0.outcome.ending.card) } ?? "—" }),
            ("Loan interest paid", { p($0).map { MoneyFormat.string($0.outcome.loanInterestPaid) } ?? "—" }),
        ]
    }
}

private struct PlanTotalsSection: View {
    let summary: FirstPaycheck.PlanSummary

    var body: some View {
        Section("Plan totals") {
            LabeledContent("Take-home pay") { MoneyText(amount: summary.takeHome) }
            row("Needs", summary.needs)
            row("Debt payments", summary.debt)
            row("Savings", summary.savings)
            row("Wants", summary.wants)
            LabeledContent("Total planned") { MoneyText(amount: summary.totalPlanned).fontWeight(.semibold) }
            Label(summary.surplus < .zero ? "Over by \(MoneyFormat.string(-summary.surplus))" : summary.surplus == .zero ? "Every dollar is assigned" : "\(MoneyFormat.string(summary.surplus)) left to assign",
                  systemImage: summary.surplus < .zero ? "exclamationmark.triangle" : "checkmark.circle")
                .foregroundStyle(summary.surplus < .zero ? Palette.negative : summary.surplus == .zero ? Palette.positive : .primary)
        }
    }

    private func row(_ label: String, _ amount: Cents) -> some View {
        LabeledContent(label, value: "\(MoneyFormat.string(amount)) (\(MoneyMath.formatRate(MoneyMath.ratioBps(amount, summary.takeHome))))")
    }
}

/// A category with fixed quotes (housing, transport) offers them as choices plus a custom amount.
private struct OptionPicker: View {
    let category: FirstPaycheck.Definition.Category
    let options: [FirstPaycheck.Definition.AllocationOption]
    let value: Cents
    let onChange: (Cents) -> Void
    @State private var custom = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(category.label).font(.headline)
            Text(category.description).font(.subheadline).foregroundStyle(Palette.textSecondary)
            ForEach(options, id: \.label) { o in
                let checked = !custom && value == o.amount
                Button { custom = false; onChange(o.amount) } label: {
                    HStack(alignment: .top) {
                        Image(systemName: checked ? "largecircle.fill.circle" : "circle")
                        VStack(alignment: .leading) {
                            Text(o.label).fontWeight(.medium)
                            Text("\(MoneyFormat.string(o.amount))/mo").monospacedDigit()
                            Text(o.note).font(.caption).foregroundStyle(Palette.textSecondary)
                        }
                    }
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(checked ? .isSelected : [])
            }
            Button { custom = true } label: {
                HStack { Image(systemName: custom ? "largecircle.fill.circle" : "circle"); Text("Enter a different amount") }
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(custom ? .isSelected : [])
            if custom { CentsField(label: "Custom monthly amount for \(category.label.lowercased())", value: value, onChange: onChange) }
        }
        .onAppear { custom = value > .zero && !options.contains { $0.amount == value } }
    }
}

struct FirstPaycheckResults: View {
    let number: Int
    let evaluation: FirstPaycheck.Evaluation
    let outcome: FirstPaycheck.Outcome
    let month: String

    static let outcomeLabels = ["received": "Received", "paid": "Paid", "transferred": "Saved", "paid_with_card": "Charged to card", "partially_funded": "Partly funded",
                                "missed": "Missed", "covered_by_savings": "Covered by savings", "covered_mixed": "Partly covered"]

    var body: some View {
        Section {
            ResultSummaryView(number: number, headline: evaluation.headline, level: evaluation.level, score: evaluation.score, maxScore: evaluation.maxScore, passed: evaluation.passed,
                              rule: "Proficiency starts at 80 points; a plan that runs a deficit or misses the minimum loan payment cannot score above Developing.")
        }
        CriteriaSection(criteria: evaluation.criteria)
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
            Text("What happened during the month")
        } footer: {
            Text("Every row is a real posting in this attempt’s isolated challenge ledger (\(month)).")
        }
        OutcomeSections(consequences: evaluation.consequences, nextSteps: evaluation.nextSteps)
        ReasoningResultsSection(reasoning: evaluation.reasoning, questions: FirstPaycheck.definition.reasoning)
    }
}
