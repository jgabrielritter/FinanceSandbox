import SwiftUI
import FinancePresentation
import FinanceDomain
import FinancePersistence

/// Pieces every exercise screen shares: amounts, hints, draft status, attempt history and results.
/// Ported from `src/features/challenges/ExerciseParts.tsx` and `PlanFields.tsx`.

extension MasteryLevel {
    var title: String { LearningCatalog.standard.masteryLabels[rawValue] ?? rawValue }
}

extension CriterionResult.Verdict {
    var title: String {
        switch self {
        case .strong: "Strong"
        case .partial: "Partial"
        case .needsWork: "Needs work"
        }
    }

    var color: Color {
        switch self {
        case .strong: Palette.positive
        case .partial: Palette.warning
        case .needsWork: Palette.negative
        }
    }
}

/// "Saved at 11:05 AM": when a draft was last saved, in the learner's time zone.
func savedAtText(_ iso: String) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    guard let date = formatter.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return iso }
    return date.formatted(date: .abbreviated, time: .shortened)
}

/// A money amount bound to cents. Text that is not an amount is reported, never coerced.
struct CentsField: View {
    let label: String
    var hint: String?
    var max: Int = FirstPaycheck.maxPlanLine
    let value: Cents
    let onChange: (Cents) -> Void
    @State private var text = ""
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            LabeledContent {
                TextField(label, text: $text, prompt: Text("0.00"))
                    .multilineTextAlignment(.trailing)
                    .monospacedDigit()
                    #if os(iOS)
                    .keyboardType(.decimalPad)
                    #endif
                    .frame(maxWidth: 160)
                    .accessibilityLabel(label)
            } label: {
                Text(label)
            }
            if let hint { Text(hint).font(.footnote).foregroundStyle(Palette.textSecondary) }
            if let error {
                Label(error, systemImage: "exclamationmark.circle").font(.footnote).foregroundStyle(Palette.negative)
            }
        }
        .onAppear { text = value > .zero ? MoneyMath.toDecimalString(value) : "" }
        .onChange(of: value) { _, newValue in
            // Follow changes made elsewhere (a revised attempt), keeping what the learner typed otherwise.
            if MoneyMath.parse(text.isEmpty ? "0" : text) != newValue { text = newValue > .zero ? MoneyMath.toDecimalString(newValue) : "" }
        }
        .onChange(of: text) { _, newText in
            guard let parsed = MoneyMath.parse(newText.isEmpty ? "0" : newText), parsed >= .zero else { error = "Enter an amount of $0.00 or more"; return }
            guard parsed.rawValue <= max else { error = "Enter an amount up to \(MoneyFormat.string(Cents(max)))"; return }
            error = nil
            if parsed != value { onChange(parsed) }
        }
    }
}

struct HintsView: View {
    let hints: [String]
    let used: Int
    let reveal: () -> Void

    var body: some View {
        ForEach(Array(hints.prefix(used).enumerated()), id: \.offset) { index, hint in
            Label { Text(hint) } icon: { Image(systemName: "lightbulb") }
                .accessibilityLabel("Hint \(index + 1): \(hint)")
        }
        if used < hints.count {
            Button("Show a hint (\(hints.count - used) left)", systemImage: "lightbulb", action: reveal)
        }
    }
}

/// Multiple-choice reasoning questions bound to the plan's answers.
struct ReasoningQuestionsView: View {
    let questions: [ReasoningQuestion]
    let answers: [String: String]
    let answer: (String, String) -> Void

    var body: some View {
        ForEach(questions) { q in
            Section {
                Picker(q.prompt, selection: Binding(get: { answers[q.id] ?? "" }, set: { answer(q.id, $0) })) {
                    if answers[q.id] == nil { Text("Choose an answer").tag("") }
                    ForEach(q.options) { option in Text(option.label).tag(option.id) }
                }
                #if os(iOS)
                .pickerStyle(.inline)
                #else
                .pickerStyle(.radioGroup)
                #endif
                .labelsHidden()
            } header: {
                Text(q.prompt).textCase(nil).font(.headline).foregroundStyle(.primary)
            }
        }
    }
}

struct RationaleField: View {
    let label: String
    let minimum: Int
    let text: String
    let onChange: (String) -> Void

    var body: some View {
        Section {
            TextField(label, text: Binding(get: { text }, set: { onChange(String($0.prefix(FirstPaycheck.rationaleMaxLength))) }), axis: .vertical)
                .lineLimit(4...10)
        } header: {
            Text(label).textCase(nil)
        } footer: {
            Text("At least \(minimum) characters. \(text.trimmingCharacters(in: .whitespacesAndNewlines).count)/\(minimum)")
        }
    }
}

struct DraftStatusView: View {
    let error: String?
    let stored: ExerciseDraft?
    let unsaved: Bool

    var body: some View {
        Group {
            if let error {
                Label("Draft not saved: \(error)", systemImage: "exclamationmark.triangle").foregroundStyle(Palette.negative)
            } else if let stored, !unsaved {
                Label("Draft saved \(savedAtText(stored.savedAt)). You can leave and come back.", systemImage: "checkmark.circle")
            } else if unsaved {
                Label("Saving draft…", systemImage: "arrow.triangle.2.circlepath")
            } else {
                Label("Your plan is saved as a draft on this device as you work.", systemImage: "internaldrive")
            }
        }
        .font(.footnote)
        .foregroundStyle(Palette.textSecondary)
    }
}

struct RestoredDraftBanner: View {
    let draft: ExerciseDraft
    let stepName: String
    let onContinue: () -> Void
    let onStartOver: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label("Your draft is restored", systemImage: "tray.and.arrow.up").font(.headline)
            Text("You left off at “\(stepName)”\(draft.basedOnAttempt.map { ", revising attempt \($0)" } ?? ""). Last saved \(savedAtText(draft.savedAt)).")
            HStack {
                Button("Continue", action: onContinue).buttonStyle(.bordered)
                Button("Discard draft and start over", role: .destructive, action: onStartOver)
            }
        }
    }
}

/// The step list: the learner can return to any step already reached.
struct StepPicker: View {
    let steps: [String]
    let current: Int
    let maxReachable: Int
    let select: (Int) -> Void
    @Namespace private var indicator

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Array(steps.enumerated()), id: \.offset) { index, name in
                    Button { select(index) } label: {
                        Text("\(index + 1). \(name)")
                            .font(.subheadline.weight(index == current ? .semibold : .regular))
                            .padding(.horizontal, 10).padding(.vertical, 6)
                            .background {
                                // The highlight slides to the current step.
                                if index == current {
                                    Capsule().fill(Palette.primary.opacity(0.15)).matchedGeometryEffect(id: "step", in: indicator)
                                }
                            }
                    }
                    .buttonStyle(.plain)
                    .disabled(index > maxReachable)
                    .accessibilityAddTraits(index == current ? .isSelected : [])
                    .accessibilityLabel("Step \(index + 1) of \(steps.count): \(name)\(index > maxReachable ? ", not reached yet" : "")")
                }
            }
        }
    }
}

struct StepNavigation: View {
    let steps: [String]
    let step: Int
    let go: (Int) -> Void

    var body: some View {
        HStack {
            if step > 0 { Button("Back") { go(step - 1) } }
            Spacer()
            if step < steps.count - 1 {
                Button("Continue to \(steps[step + 1].lowercased())") { go(step + 1) }.buttonStyle(.borderedProminent)
            }
        }
    }
}

struct ResultSummaryView: View {
    let number: Int
    let headline: String
    let level: MasteryLevel
    let score: Int
    let maxScore: Int
    let passed: Bool
    let rule: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Challenge").font(.caption.weight(.semibold)).foregroundStyle(Palette.stamp)
                Text("Attempt \(number)").font(.caption).foregroundStyle(Palette.textSecondary)
                Spacer()
                if passed { Label("Proficient", systemImage: "seal.fill").font(.caption.weight(.semibold)).foregroundStyle(Palette.positive) }
            }
            HStack(alignment: .firstTextBaseline) {
                Text("\(score)").font(.system(size: 48, weight: .semibold, design: .serif)).monospacedDigit()
                Text("/\(maxScore)").font(.title3).foregroundStyle(Palette.textSecondary).monospacedDigit()
            }
            .accessibilityElement(children: .combine)
            .accessibilityLabel("Score \(score) out of \(maxScore)")
            Text(headline).font(.title3.weight(.semibold))
            Text("Mastery level: \(level.title). \(rule)").foregroundStyle(Palette.textSecondary)
        }
        .padding(.vertical, 4)
    }
}

struct CriteriaSection: View {
    let criteria: [CriterionResult]

    var body: some View {
        Section {
            ForEach(criteria) { c in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(c.label).font(.headline)
                        Spacer()
                        Text("\(c.score)/\(c.max)").monospacedDigit()
                    }
                    ProgressView(value: Double(c.score), total: Double(max(c.max, 1)))
                        .tint(c.verdict.color)
                        .accessibilityLabel("\(c.label) score")
                        .accessibilityValue("\(c.score) of \(c.max) points")
                    Text(c.verdict.title).font(.caption.weight(.semibold)).foregroundStyle(c.verdict.color)
                    ForEach(c.feedback, id: \.self) { line in
                        Text("• \(line)").font(.subheadline)
                    }
                }
                .padding(.vertical, 4)
            }
        } header: {
            Text("How your plan was evaluated")
        } footer: {
            Text("Each criterion explains why it scored the way it did. Benchmarks are guidelines, not rules about how to live.")
        }
    }
}

struct OutcomeSections: View {
    let consequences: [String]
    let nextSteps: [String]

    var body: some View {
        Section("Consequences") {
            ForEach(consequences, id: \.self) { Label($0, systemImage: "info.circle") }
        }
        Section("Next steps") {
            ForEach(nextSteps, id: \.self) { Label($0, systemImage: "lightbulb") }
        }
    }
}

struct ReasoningResultsSection: View {
    let reasoning: [ReasoningResult]
    let questions: [ReasoningQuestion]

    var body: some View {
        Section("Your reasoning answers") {
            ForEach(reasoning, id: \.questionId) { r in
                let q = questions.first { $0.id == r.questionId }
                VStack(alignment: .leading, spacing: 4) {
                    Label(q?.prompt ?? r.questionId, systemImage: r.correct ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(r.correct ? Palette.positive : Palette.warning)
                        .accessibilityLabel("\(r.correct ? "Correct" : "Incorrect"): \(q?.prompt ?? "")")
                    if let selected = q?.options.first(where: { $0.id == r.selected }) {
                        Text("Your answer: \(selected.label)").font(.subheadline).foregroundStyle(Palette.textSecondary)
                    }
                    Text(r.feedback).font(.subheadline)
                }
            }
        }
    }
}

/// Saved attempts with view, revise and side-by-side comparison.
struct AttemptHistorySection: View {
    let attempts: [ExerciseAttempt]
    let description: String
    let view: (ExerciseAttempt) -> Void
    let revise: (ExerciseAttempt) -> Void
    let rows: [(String, (ExerciseAttempt) -> String)]
    @State private var first: String?
    @State private var second: String?

    var body: some View {
        if !attempts.isEmpty {
            Section {
                ForEach(attempts.reversed()) { a in
                    HStack {
                        VStack(alignment: .leading) {
                            Text("Attempt \(a.number)").font(.headline)
                            Text("\(a.evaluation.score)/\(a.evaluation.maxScore), \(a.evaluation.level.title)").font(.subheadline).foregroundStyle(Palette.textSecondary).monospacedDigit()
                        }
                        Spacer()
                        Menu("Actions") {
                            Button("View results") { view(a) }
                            Button("Revise this plan") { revise(a) }
                        }
                        .accessibilityLabel("Actions for attempt \(a.number)")
                    }
                }
            } header: {
                Text("Your attempts")
            } footer: {
                Text(description)
            }
            if attempts.count >= 2 {
                let aId = first ?? attempts[attempts.count - 2].id
                let bId = second ?? attempts[attempts.count - 1].id
                Section("Compare attempts") {
                    Picker("Compare attempt", selection: Binding(get: { aId }, set: { first = $0 })) {
                        ForEach(attempts) { Text("Attempt \($0.number)").tag($0.id) }
                    }
                    Picker("With attempt", selection: Binding(get: { bId }, set: { second = $0 })) {
                        ForEach(attempts) { Text("Attempt \($0.number)").tag($0.id) }
                    }
                    if let a = attempts.first(where: { $0.id == aId }), let b = attempts.first(where: { $0.id == bId }) {
                        ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                            let va = row.1(a), vb = row.1(b)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(row.0).font(.subheadline).foregroundStyle(Palette.textSecondary)
                                HStack {
                                    Text("Attempt \(a.number): \(va)").monospacedDigit()
                                    Spacer()
                                    Text("Attempt \(b.number): \(vb)").monospacedDigit().fontWeight(va != vb ? .semibold : .regular)
                                }
                                .font(.subheadline)
                            }
                            .accessibilityElement(children: .combine)
                            .accessibilityHint(va != vb ? "Changed" : "")
                        }
                    }
                }
            }
        }
    }
}

/// Toolbar and confirmation shared by the exercise screens.
struct ExerciseChrome<Plan: Hashable & Sendable>: ViewModifier {
    @Bindable var work: ExerciseWork<Plan>
    let revisePlan: (ExerciseAttempt) -> Plan?

    func body(content: Content) -> some View {
        content
            // Moving between steps, and from the plan to its results, animates as one flow.
            .motion(Motion.navigation, value: work.step)
            .motion(Motion.navigation, value: work.viewing?.number)
            // Only a submission the engine accepted earns the success haptic; viewing an old
            // attempt does not.
            .haptic(.exerciseCompletion, trigger: work.completions)
            // Amount fields use the decimal pad; one Done button for the whole exercise screen.
            .keyboardDoneButton()
            .onChange(of: work.completions) { _, _ in
                if let attempt = work.viewing { AccessibilityAnnouncer.announce("Attempt \(attempt.number) submitted. Your results are below.") }
            }
            .toolbar {
                if let viewing = work.viewing {
                    ToolbarItemGroup(placement: .primaryAction) {
                        if work.editing { Button("Back to your draft") { work.backToDraft() } }
                        if let plan = revisePlan(viewing) { Button("Revise this plan") { work.revise(viewing, plan: plan) } }
                        Button("Start over") { work.startOver() }
                    }
                }
            }
            .confirmationDialog(work.replaceRequest?.title ?? "", isPresented: Binding(get: { work.replaceRequest != nil }, set: { if !$0 { work.replaceRequest = nil } }), titleVisibility: .visible) {
                if let request = work.replaceRequest {
                    Button(request.confirmLabel, role: .destructive) {
                        work.replaceRequest = nil
                        request.action()
                    }
                }
                Button("Keep my draft", role: .cancel) { work.replaceRequest = nil }
            } message: {
                Text(work.storedDraft.map { "Your unsubmitted plan was last saved \(savedAtText($0.savedAt)). Once it is discarded or replaced, it can’t be recovered. Submitted attempts are not affected." }
                     ?? "Your unsubmitted plan will be discarded or replaced. It can’t be recovered. Submitted attempts are not affected.")
            }
            .onDisappear { work.saveNow() }
    }
}
