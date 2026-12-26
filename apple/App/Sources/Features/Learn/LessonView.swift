import SwiftUI
import FinancePresentation
import FinanceDomain
import FinancePersistence

/// A lesson: objectives, content blocks, the knowledge check, practice and completion.
/// Ported from `src/features/learn/LessonPage.tsx`, `TakeHomeDemo.tsx` and `PayoffDemo.tsx`.
struct LessonView: View {
    @Environment(AppModel.self) private var model
    let lessonId: String
    @State private var completedNotice: String?
    @State private var error: String?
    @Environment(\.reducedMotion) private var reducedMotion
    private let catalog = LearningCatalog.standard

    var body: some View {
        if let lesson = catalog.lesson(lessonId), let content = catalog.content[lessonId] {
            let siblings = catalog.lessons(inModule: lesson.moduleId)
            let index = siblings.firstIndex { $0.id == lesson.id } ?? 0
            let next = index + 1 < siblings.count ? siblings[index + 1] : nil
            let module = catalog.module(lesson.moduleId)
            let completed = model.learning.isCompleted(lesson.id)
            List { Group {
                Section {
                    if let module { Text(module.title).font(.subheadline).foregroundStyle(Palette.textSecondary) }
                    Text(lesson.summary).font(.title3)
                    Text("Lesson \(index + 1) of \(siblings.count) · \(lesson.estimatedMinutes) min\(completed ? " · Completed" : "")").font(.caption).foregroundStyle(Palette.textSecondary)
                }
                Section("You will be able to") {
                    ForEach(lesson.objectives, id: \.self) { Text("• \($0)") }
                    let prereqs = lesson.prerequisites.compactMap { catalog.lesson($0) }
                    if !prereqs.isEmpty {
                        ForEach(prereqs) { p in
                            NavigationLink { LessonView(lessonId: p.id) } label: { Text("Builds on: \(p.title)").font(.subheadline) }
                        }
                    }
                }
                ForEach(Array(content.blocks.enumerated()), id: \.offset) { _, block in LessonBlockView(block: block) }
                if let check = content.check { KnowledgeCheckSection(lessonId: lesson.id, check: check) }
                if let practice = lesson.practice {
                    Section("Practice it") {
                        Text(practice.description)
                        RouteLink(to: practice.to) { Label(practice.label, systemImage: "play.circle") }
                    }
                }
                Section {
                    if completed {
                        Label {
                            Text("You’ve completed this lesson.")
                        } icon: {
                            Image(systemName: "checkmark.circle.fill")
                                .symbolEffect(.bounce, value: completedNotice != nil && !reducedMotion)
                        }
                        .foregroundStyle(Palette.positive)
                        .motionTransition(.feedback)
                    } else {
                        Button("Mark lesson complete", systemImage: "checkmark") {
                            let result = withMotion(Motion.card, reduced: reducedMotion) { model.completeLesson(lesson.id) }
                            switch result {
                            case .success: completedNotice = next.map { "Lesson completed. Up next: \($0.title)" } ?? "Lesson completed. You finished this module’s lessons."
                            case .failure(let e): error = e.message
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .accessibilityIdentifier("lesson.complete")
                    }
                    if let completedNotice { Text(completedNotice).foregroundStyle(Palette.textSecondary).motionTransition(.feedback) }
                    if let error { Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.negative) }
                    if let next {
                        NavigationLink { LessonView(lessonId: next.id) } label: { Text("Next lesson: \(next.title)") }
                    } else if let exerciseId = module?.exerciseId {
                        NavigationLink { LearningDestination(route: .challenge(exerciseId)) } label: { Text("Go to the module challenge") }
                    }
                }
            }.listRowBackground(Palette.surface) }
            .themedList()
            .navigationTitle(lesson.title)
            .keyboardDoneButton()
            .haptic(.exerciseCompletion, trigger: completedNotice) { _, new in new != nil }
            .announce(completedNotice)
            .onAppear { _ = model.startLesson(lesson.id) }
        } else {
            ContentUnavailableView("Lesson not found", systemImage: "book.closed")
        }
    }
}

struct LessonBlockView: View {
    let block: LessonBlock

    var body: some View {
        switch block {
        case .text(let body):
            Section { Text(body).font(.system(.body, design: .serif)).lineSpacing(4) }
        case .definition(let term, let body):
            Section {
                VStack(alignment: .leading, spacing: 4) {
                    Text(term).fontWeight(.semibold)
                    Text(body)
                }
            }
        case .example(let title, let rows, let note):
            Section {
                ForEach(Array(rows.enumerated()), id: \.offset) { i, row in
                    LabeledContent(row.first ?? "", value: row.count > 1 ? row[1] : "")
                        .fontWeight(i == rows.count - 1 ? .semibold : .regular)
                        .monospacedDigit()
                }
            } header: {
                Text(title)
            } footer: {
                if let note { Text(note) }
            }
        case .callout(let tone, let title, let body):
            Section {
                Label {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(title).font(.headline)
                        Text(body)
                    }
                } icon: {
                    Image(systemName: tone == "caution" ? "exclamationmark.triangle" : "info.circle").foregroundStyle(tone == "caution" ? Palette.warning : Palette.primary)
                }
            }
        case .takeHomeDemo(let gross):
            TakeHomeDemoSection(grossAnnual: gross)
        case .payoffDemo(let balance, let apr, let floor, let fixed):
            Section { PayoffDemoView(balance: balance, aprBps: apr, minimumFloor: floor, fixedPayment: fixed) }
        case .explain(let conceptId):
            ExplainSection(conceptId: conceptId)
        case .takeaways(let items):
            Section("Key takeaways") {
                ForEach(items, id: \.self) { item in
                    Label { Text(item) } icon: { Image(systemName: "checkmark").foregroundStyle(Palette.positive) }
                }
            }
        }
    }
}

struct KnowledgeCheckSection: View {
    @Environment(AppModel.self) private var model
    let lessonId: String
    let check: KnowledgeCheck
    @State private var choice: String?
    @State private var result: (correct: Bool, feedback: String)?
    @State private var error: String?
    /// Each checked answer, for the haptic: success when right, a gentle warning when not.
    @State private var checked: Checked?
    @Environment(\.reducedMotion) private var reducedMotion

    private struct Checked: Equatable {
        var count: Int
        var correct: Bool
    }

    var body: some View {
        Section {
            Picker(check.question, selection: Binding(get: { choice ?? "" }, set: { choice = $0; result = nil; error = nil })) {
                if choice == nil { Text("Choose an answer").tag("") }
                ForEach(check.options) { Text($0.label).tag($0.id) }
            }
            #if os(iOS)
            .pickerStyle(.inline)
            #else
            .pickerStyle(.radioGroup)
            #endif
            .labelsHidden()
            if let error { Label(error, systemImage: "exclamationmark.circle").foregroundStyle(Palette.negative) }
            // Feedback appears only after "Check answer": nothing in the options hints at the right one.
            if let result {
                Label {
                    VStack(alignment: .leading) {
                        Text(result.correct ? "Correct" : "Not quite").font(.headline)
                        Text(result.feedback)
                    }
                } icon: {
                    Image(systemName: result.correct ? "checkmark.circle.fill" : "exclamationmark.triangle.fill").foregroundStyle(result.correct ? Palette.positive : Palette.warning)
                        .symbolEffect(.bounce, value: reducedMotion ? 0 : (checked?.count ?? 0))
                }
                .motionTransition(.feedback)
            }
            Button("Check answer") {
                guard let choice, !choice.isEmpty else { error = "Choose an answer first"; return }
                switch model.answerLessonCheck(lessonId, optionId: choice) {
                case .success(let r):
                    withMotion(Motion.card, reduced: reducedMotion) { result = r }
                    checked = Checked(count: (checked?.count ?? 0) + 1, correct: r.correct)
                case .failure(let e): error = e.message
                }
            }
        } header: {
            Text("Check your understanding")
        } footer: {
            Text(check.question)
        }
        .onAppear { if choice == nil { choice = model.learning.lessons[lessonId]?.checkAnswer } }
        .haptic(trigger: checked) { _, new in new.map { $0.correct ? HapticEvent.answerCorrect : HapticEvent.answerIncorrect } }
        .announce(result.map { "\($0.correct ? "Correct" : "Not quite"). \($0.feedback)" })
    }
}

/// Interactive take-home calculator. All arithmetic is `TakeHome.estimate`; this only collects the salary.
struct TakeHomeDemoSection: View {
    let grossAnnual: Cents
    @State private var text = ""

    var body: some View {
        let parsed = MoneyMath.parse(text)
        let valid = parsed.map { $0 > .zero && $0.rawValue <= 1_000_000_00 } ?? false
        let estimate = TakeHome.estimate(grossAnnual: valid ? parsed! : grossAnnual)
        Section {
            TextField("Annual gross salary", text: $text, prompt: Text("65000"))
                #if os(iOS)
                .keyboardType(.decimalPad)
                #endif
            if !valid && !text.isEmpty { Text("Enter a salary between $1 and $1,000,000").font(.footnote).foregroundStyle(Palette.negative) }
            LabeledContent("Gross pay", value: "\(MoneyFormat.string(estimate.grossAnnual)) a year · \(MoneyFormat.string(estimate.grossMonthly)) a month")
            ForEach(estimate.deductions, id: \.id) { line in
                VStack(alignment: .leading, spacing: 2) {
                    LabeledContent(line.label) {
                        Text("−\(MoneyFormat.string(line.annual)) · −\(MoneyFormat.string(Cents(JS.round(Double(line.annual.rawValue) / 12))))/mo").monospacedDigit().foregroundStyle(Palette.negative)
                    }
                    Text(line.explanation).font(.caption).foregroundStyle(Palette.textSecondary)
                }
            }
            LabeledContent("Take-home pay") {
                Text("\(MoneyFormat.string(estimate.netAnnual)) · \(MoneyFormat.string(estimate.netMonthly))/mo").monospacedDigit().fontWeight(.semibold)
            }
        } header: {
            HStack { Text("Take-home pay estimate"); Spacer(); SimulatedTag() }
        } footer: {
            Text("Deductions total \(MoneyMath.formatRate(estimate.effectiveRateBps, digits: 1)) of gross pay. Each of 26 biweekly paychecks would be about \(MoneyFormat.string(estimate.netPerPaycheck)). \(estimate.assumptions.label): \(estimate.assumptions.provenance)")
        }
        .onAppear { if text.isEmpty { text = MoneyMath.toDecimalString(grossAnnual) } }
    }
}

/// Minimum payments against a fixed payment. The projection is `CardStatements.projectPayoff`.
struct PayoffDemoView: View {
    let balance: Cents
    let aprBps: Int
    let minimumFloor: Cents
    let fixedPayment: Cents
    @State private var balanceText = ""
    @State private var paymentText = ""

    var body: some View {
        let b = MoneyMath.parse(balanceText), p = MoneyMath.parse(paymentText)
        let balanceOk = b.map { $0 > .zero && $0.rawValue <= 100_000_00 } ?? false
        let paymentOk = p.map { $0 > .zero && $0.rawValue <= 100_000_00 } ?? false
        let used = balanceOk ? b! : balance
        let payment = paymentOk ? p! : fixedPayment
        let minimum = CardStatements.projectPayoff(balance: used, aprBps: aprBps, payment: .minimum(floor: minimumFloor, percentBps: CardStatements.defaultMinimumPaymentBps))
        let fixed = CardStatements.projectPayoff(balance: used, aprBps: aprBps, payment: .fixed(payment))
        VStack(alignment: .leading, spacing: 10) {
            HStack { Text("Payoff comparison at \(MoneyMath.formatRate(aprBps)) APR").font(.headline); Spacer(); SimulatedTag() }
            LabeledContent("Card balance") {
                TextField("Card balance", text: $balanceText).multilineTextAlignment(.trailing).monospacedDigit().frame(maxWidth: 140)
            }
            if !balanceOk && !balanceText.isEmpty { Text("Enter a balance between $1 and $100,000").font(.footnote).foregroundStyle(Palette.negative) }
            LabeledContent("Fixed monthly payment") {
                TextField("Fixed monthly payment", text: $paymentText).multilineTextAlignment(.trailing).monospacedDigit().frame(maxWidth: 140)
            }
            if !paymentOk && !paymentText.isEmpty { Text("Enter a payment between $1 and $100,000").font(.footnote).foregroundStyle(Palette.negative) }
            row("Minimum payments only", minimum)
            row("Fixed \(MoneyFormat.string(payment)) a month", fixed)
            Text("Assumes no new purchases and interest at APR ÷ 12 each month (a simplification of daily interest). The minimum is the larger of \(MoneyFormat.string(minimumFloor)) or 1% of the balance plus that month’s interest.")
                .font(.caption).foregroundStyle(Palette.textSecondary)
        }
        .onAppear {
            if balanceText.isEmpty { balanceText = MoneyMath.toDecimalString(balance) }
            if paymentText.isEmpty { paymentText = MoneyMath.toDecimalString(fixedPayment) }
        }
    }

    private func row(_ label: String, _ p: CardStatements.PayoffProjection) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).fontWeight(.medium)
            Text("First payment \(MoneyFormat.string(p.firstPayment)) · \(Self.duration(p)) · \(p.months == nil ? "Keeps growing" : "\(MoneyFormat.string(p.totalInterest)) interest")")
                .font(.subheadline).foregroundStyle(Palette.textSecondary).monospacedDigit()
        }
        .accessibilityElement(children: .combine)
    }

    static func duration(_ p: CardStatements.PayoffProjection) -> String {
        guard let months = p.months else { return "Never: the payment doesn’t cover the interest" }
        let years = months / 12, rest = months % 12
        let parts = [years > 0 ? "\(years) year\(years == 1 ? "" : "s")" : "", rest > 0 ? "\(rest) month\(rest == 1 ? "" : "s")" : ""].filter { !$0.isEmpty }
        return parts.isEmpty ? "0 months" : parts.joined(separator: ", ")
    }
}
