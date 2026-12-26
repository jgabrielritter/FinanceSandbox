import SwiftUI
import FinanceDomain
import FinancePersistence

/// First-run setup, ported from `src/features/onboarding/OnboardingPage.tsx`: name, experience,
/// focus, emergency-fund target and learning mode, applied together. Also used to run setup again.
struct OnboardingView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    /// Decided once, so finishing setup does not flip the wording.
    let rerun: Bool

    private static let steps = ["Welcome", "About you", "Your focus", "Starting point", "How you’ll learn"]
    private static let experience: [(Profile.Experience, String, String)] = [
        (.beginner, "New to this", "Budgets, paychecks and interest are mostly unfamiliar."),
        (.intermediate, "Some experience", "You manage your own accounts and want to get more deliberate."),
        (.advanced, "Confident", "You know the basics and want to practise decisions."),
    ]

    @State private var step = 0
    @State private var name = ""
    @State private var level: Profile.Experience = .beginner
    @State private var focus: String?
    @State private var targetText = ""
    @State private var mode: FinancePersistence.Settings.Mode?
    @State private var error: DomainError?
    @State private var done = false
    @State private var loaded = false

    private var effectiveMode: FinancePersistence.Settings.Mode { mode ?? (level == .advanced ? .independent : .guided) }
    private var catalog: LearningCatalog { .standard }

    var body: some View {
        NavigationStack {
            Form { Group {
                Section {
                    Label("Everything in Finance Sandbox is simulated with fictional data. No real money is involved.", systemImage: "info.circle")
                        .font(.footnote)
                }
                if done { finished } else { current }
            }.listRowBackground(Palette.surface) }.themedList()
            .navigationTitle(done ? (rerun ? "Setup updated" : "You’re set up") : "Set up: \(Self.steps[step])")
            .keyboardDoneButton()
            .toolbar {
                if !done {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(rerun ? "Cancel" : "Skip setup") {
                            if !rerun { model.skipOnboarding() }
                            dismiss()
                        }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(step == 0 ? "Get started" : step == Self.steps.count - 1 ? (rerun ? "Save changes" : "Finish setup") : "Continue") { next() }
                    }
                    if step > 0 {
                        ToolbarItem(placement: .navigation) { Button("Back") { error = nil; step -= 1 } }
                    }
                } else {
                    ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                }
            }
            .interactiveDismissDisabled(!rerun && !done)
            .onAppear(perform: load)
        }
    }

    @ViewBuilder private var current: some View {
        switch step {
        case 0:
            Section {
                SimulatedTag()
                Text("Practise real money decisions with money that isn’t real.").font(.system(.title, design: .serif)).fontWeight(.semibold)
                Text("Finance Sandbox gives you a simulated bank account, budget, credit card and student loan. Every balance is fictional, so a mistake costs nothing and shows you exactly what would have happened.")
            }
            Section {
                LabeledContent("Lessons, then practice", value: "Short lessons link straight to the simulators, where you try the idea yourself.")
                LabeledContent("One consistent ledger", value: "Every action posts balanced entries, so your balances always add up and you can see why.")
                LabeledContent("Scored on reasoning", value: "Challenges reward sound decisions and clear trade-offs, not lucky outcomes.")
            } footer: {
                Text("Setup takes about a minute. No real accounts, payment details or personal financial information are ever requested. Everything stays on this device.")
            }
        case 1:
            Section {
                TextField("What should we call you?", text: $name)
                    #if os(iOS)
                    .textContentType(.nickname)
                    #endif
                    .onChange(of: name) { error = nil }
                FieldError(error: error, field: "displayName")
            } header: {
                Text("About you")
            } footer: {
                Text("Optional. Shown on your dashboard. Stays on this device.")
            }
            Section("How familiar are you with managing money?") {
                choice(Self.experience.map { ($0.0.rawValue, $0.1, $0.2) }, selection: Binding(get: { level.rawValue }, set: { level = Profile.Experience(rawValue: $0) ?? level }))
            }
        case 2:
            Section {
                choice(catalog.focusOptions.map { ($0.id, $0.label, $0.description) }, selection: Binding(get: { focus ?? "" }, set: { focus = $0; error = nil }))
                FieldError(error: error, field: "focus")
            } header: {
                Text("What do you want to work on first?")
            } footer: {
                Text("This decides where your recommendations start. Everything else stays available.")
            }
        case 3:
            Section {
                Text("You don’t enter your own finances here. You take over a fictional financial identity and make its decisions.")
            }
            StartingStatementSection()
            Section {
                CentsTextField(label: "Emergency-fund savings goal", text: $targetText)
                    .onChange(of: targetText) { error = nil }
                FieldError(error: error, field: "emergencyFundTarget")
                if let essentials = model.plannedEssentials {
                    Text("This profile’s \(essentials.month.formatted()) plan has \(MoneyFormat.string(essentials.amount)) a month of essentials (needs and debt payments).")
                        .font(.footnote).foregroundStyle(Palette.textSecondary)
                    ForEach([3, 6], id: \.self) { n in
                        let amount = Self.months(essentials.amount, n)
                        Button("Use \(n) months: \(MoneyFormat.string(amount, wholeDollars: true))") { targetText = MoneyMath.toDecimalString(amount); error = nil }
                    }
                }
            } footer: {
                Text("The amount you’ll work toward in the high-yield savings account. Many guidelines suggest 3–6 months of essential expenses.")
            }
        default:
            Section {
                choice([("guided", "Guided", "Explanations appear next to balances, budgets and transactions as you go."),
                        ("independent", "Independent", "A cleaner interface. Explanations stay available inside lessons.")],
                       selection: Binding(get: { effectiveMode.rawValue }, set: { mode = FinancePersistence.Settings.Mode(rawValue: $0) }))
            } header: {
                Text("Learning mode")
            } footer: {
                Text(mode == nil ? "Suggested for your experience: \(effectiveMode.rawValue). Theme, motion and text size are in Settings whenever you need them." : "Theme, motion and text size are in Settings whenever you need them.")
            }
            if let error, error.field == nil {
                Section { Label("Setup could not be saved: \(error.message)", systemImage: "exclamationmark.triangle").foregroundStyle(Palette.negative) }
            }
        }
    }

    @ViewBuilder private var finished: some View {
        Section {
            LabeledContent("Focus", value: catalog.focus(focus)?.label ?? "—")
            LabeledContent("Experience", value: Self.experience.first { $0.0 == level }?.1 ?? "")
            LabeledContent("Emergency-fund target", value: MoneyFormat.string(MoneyMath.parse(targetText) ?? .zero))
            LabeledContent("Learning mode", value: effectiveMode == .guided ? "Guided (explanations shown)" : "Independent (explanations hidden)")
        } header: {
            Text(rerun ? "Your setup is updated" : "You’re set up\(name.trimmingCharacters(in: .whitespaces).isEmpty ? "" : ", \(name.trimmingCharacters(in: .whitespaces))")")
        } footer: {
            Text("You can change any of this in Settings.")
        }
        if let option = catalog.focus(focus) {
            Section("Recommended first step") {
                VStack(alignment: .leading, spacing: 4) {
                    Text(option.start.title).font(.headline)
                    Text(option.start.description).foregroundStyle(Palette.textSecondary)
                }
                RouteLink(to: option.start.to) { Label("Start this lesson", systemImage: "play.circle") }
            }
        }
    }

    struct Choice: Identifiable {
        var id: String
        var label: String
        var detail: String
    }

    /// A list of choices with a description under each; the chosen one is marked for VoiceOver.
    private func choice(_ options: [(String, String, String)], selection: Binding<String>) -> some View {
        ForEach(options.map { Choice(id: $0.0, label: $0.1, detail: $0.2) }) { option in
            Button { selection.wrappedValue = option.id } label: {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(option.label).foregroundStyle(.primary)
                        Text(option.detail).font(.subheadline).foregroundStyle(Palette.textSecondary)
                    }
                    Spacer()
                    if selection.wrappedValue == option.id { Image(systemName: "checkmark").foregroundStyle(Palette.primary) }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(selection.wrappedValue == option.id ? [.isSelected, .isButton] : .isButton)
        }
    }

    /// Whole hundreds of dollars, as the web app rounds the suggestion.
    static func months(_ essentials: Cents, _ n: Int) -> Cents { Cents(JS.round(Double(essentials.rawValue * n) / 100) * 100) }

    private func load() {
        guard !loaded, let doc = model.document else { return }
        loaded = true
        name = doc.profile.displayName == "Learner" ? "" : doc.profile.displayName
        level = doc.profile.experienceLevel
        focus = doc.profile.focus
        targetText = MoneyMath.toDecimalString(model.emergencyTarget)
        mode = rerun ? doc.settings.mode : nil
    }

    private func validate() -> DomainError? {
        switch step {
        case 1 where name.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count > 40:
            return DomainError(.validation, "Keep your name to 40 characters or fewer", field: "displayName")
        case 2 where focus == nil:
            return DomainError(.validation, "Choose one to continue. You can change it later.", field: "focus")
        case 3:
            guard let cents = MoneyMath.parse(targetText), cents >= AppDocument.emergencyTargetMin, cents <= AppDocument.emergencyTargetMax else {
                return DomainError(.invalidAmount, "Enter a target between $500 and $100,000", field: "emergencyFundTarget")
            }
            return nil
        default:
            return nil
        }
    }

    private func next() {
        if let problem = validate() { error = problem; return }
        error = nil
        if step < Self.steps.count - 1 { step += 1; return }
        guard let focus, let target = MoneyMath.parse(targetText) else { return }
        let input = AppDocument.OnboardingInput(displayName: name, experienceLevel: level, focus: focus, mode: effectiveMode, emergencyFundTarget: target)
        switch model.completeOnboarding(input) {
        case .success: done = true
        case .failure(let e):
            error = e
            switch e.field {
            case "displayName": step = 1
            case "focus": step = 2
            case "emergencyFundTarget": step = 3
            default: break
            }
        }
    }
}

/// The fictional starting accounts and net worth.
struct StartingStatementSection: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let snapshot = model.snapshot
        Section {
            ForEach(snapshot.accounts, id: \.account.id) { view in
                LabeledContent(view.account.name) {
                    Text(view.account.accountClass == .liability ? "−\(MoneyFormat.string(view.totalValue))" : MoneyFormat.string(view.totalValue)).monospacedDigit()
                }
            }
            LabeledContent("Net worth") { MoneyText(amount: snapshot.netWorth, style: .signed) }.fontWeight(.semibold)
        } header: {
            HStack { Text("Fictional accounts"); Spacer(); SimulatedTag() }
        } footer: {
            Text("A recent graduate with a first salary, a little savings, a credit card and a student loan. Net worth starts below zero because the loan is larger than what you own — common early in a career.")
        }
    }
}

/// A labelled money field that accepts decimal input.
struct CentsTextField: View {
    let label: String
    @Binding var text: String

    var body: some View {
        LabeledContent(label) {
            TextField(label, text: $text, prompt: Text("0.00"))
                .multilineTextAlignment(.trailing)
                .monospacedDigit()
                #if os(iOS)
                .keyboardType(.decimalPad)
                #endif
        }
    }
}
