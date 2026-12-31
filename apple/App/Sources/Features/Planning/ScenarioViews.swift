import SwiftUI
import FinanceDomain
import FinancePersistence
import FinancePresentation

/// The scenario library: guided situations with decisions and consequences. A scenario runs on its
/// own numbers, so playing one never changes the simulation.
struct ScenariosView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let runs = model.planning.scenarioRuns
        List {
            Section {
                Text("Each scenario starts you in a situation, asks for a few decisions and shows the result. Scenarios use their own numbers; your simulation isn’t changed.")
                    .font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
            ForEach(ScenarioEngine.Difficulty.allCases, id: \.self) { level in
                Section(level.rawValue.capitalized) {
                    ForEach(ScenarioLibrary.all.filter { $0.difficulty == level }) { definition in
                        NavigationLink { ScenarioDetailView(scenarioId: definition.id) } label: {
                            ScenarioRow(definition: definition, runs: runs.filter { $0.scenarioId == definition.id })
                        }
                        .accessibilityIdentifier("scenario.\(definition.id)")
                    }
                }
            }
        }
        .themedList()
        .navigationTitle("Scenarios")
    }
}

struct ScenarioRow: View {
    let definition: ScenarioEngine.Definition
    let runs: [ScenarioEngine.Run]

    var body: some View {
        let completed = runs.filter { $0.status == .completed }
        let best = completed.map { ScenarioEngine.evaluate($0, in: definition).scorePercent }.max()
        HStack(spacing: Spacing.m) {
            IconBadge(symbol: definition.symbol)
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                Text(definition.title).font(AppFont.headline)
                Text(definition.teaches.prefix(3).joined(separator: " · ")).font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
            Spacer(minLength: Spacing.s)
            if runs.contains(where: { $0.status == .inProgress }) {
                StatusPill(text: "In progress", symbol: "pause.circle", tone: .accent)
            } else if let best {
                StatusPill(text: "Best \(best)%", symbol: "checkmark", tone: .neutral)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// A scenario's brief, its current run, and finished runs to compare.
struct ScenarioDetailView: View {
    @Environment(AppModel.self) private var model
    let scenarioId: String
    @State private var error: DomainError?
    @State private var lastExplanation: (title: String, text: String)?
    @State private var confirmRestart = false

    var body: some View {
        if let definition = ScenarioLibrary.definition(scenarioId) {
            let runs = model.planning.scenarioRuns.filter { $0.scenarioId == scenarioId }
            let active = runs.last { $0.status == .inProgress }
            CardPage {
                FinancialCard(title: definition.title, subtitle: "\(definition.difficulty.rawValue.capitalized) · Illustrative numbers, not market data") {
                    Text(definition.summary).font(AppFont.body)
                    VStack(alignment: .leading, spacing: Spacing.xs) {
                        Text("Objectives").font(AppFont.label)
                        ForEach(definition.objectives, id: \.self) { Label($0, systemImage: "target").font(AppFont.detail) }
                    }
                    Text("You’ll learn: \(definition.teaches.joined(separator: ", ")).").font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                }
                if let error { FinancialCard { PlanningErrorView(error: error) } }
                if let lastExplanation {
                    Banner(kind: .info, message: "\(lastExplanation.title): \(lastExplanation.text)") { self.lastExplanation = nil }
                }
                if let active {
                    ScenarioStateCard(state: active.state, title: "Your situation")
                    if active.stepIndex < definition.steps.count {
                        decisionCard(definition.steps[active.stepIndex], run: active, definition: definition)
                    }
                    Button("Leave and start over", role: .destructive) { confirmRestart = true }
                        .confirmationDialog("Start this scenario over?", isPresented: $confirmRestart, titleVisibility: .visible) {
                            Button("Start over", role: .destructive) { act(model.restartScenario(active.id)) }
                        } message: { Text("Your current choices in this scenario are discarded. Nothing else changes.") }
                } else {
                    Button { act(model.startScenario(scenarioId)) } label: {
                        Text(runs.isEmpty ? "Start scenario" : "Play again").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .accessibilityIdentifier("scenario.start")
                }
                let finished = runs.filter { $0.status == .completed }.reversed()
                if !finished.isEmpty {
                    SectionHeader("Results")
                    ForEach(Array(finished)) { run in ScenarioResultCard(run: run, definition: definition) }
                }
                if !definition.relatedTools.isEmpty {
                    FinancialCard(title: "The maths behind it") {
                        ForEach(definition.relatedTools, id: \.self) { id in
                            if let tool = ToolCatalog.tool(id) {
                                NavigationLink { ToolDestination(toolId: id) } label: { Label(tool.title, systemImage: tool.symbol) }
                                    .font(AppFont.label)
                            }
                        }
                    }
                }
            }
            .navigationTitle(definition.title)
            .motion(Motion.modal, value: lastExplanation?.text)
            .announce(lastExplanation.map { "\($0.title). \($0.text)" })
        } else {
            ContentUnavailableView("Scenario not found", systemImage: "questionmark.circle")
        }
    }

    private func act(_ result: DomainResult<ScenarioEngine.Run>) {
        switch result {
        case .success: error = nil
        case .failure(let e): error = e
        }
    }

    private func decisionCard(_ step: ScenarioEngine.Step, run: ScenarioEngine.Run, definition: ScenarioEngine.Definition) -> some View {
        FinancialCard(title: "Step \(run.stepIndex + 1) of \(definition.steps.count): \(step.title)") {
            if let event = step.event { Text(event).font(AppFont.body) }
            Text(step.prompt).font(AppFont.headline)
            ForEach(step.options) { option in
                Button {
                    let result = model.chooseInScenario(run.id, optionId: option.id)
                    act(result)
                    if case .success = result { lastExplanation = (option.label, option.explanation) }
                } label: {
                    VStack(alignment: .leading, spacing: Spacing.xxs) {
                        Text(option.label).font(AppFont.body.weight(.semibold)).multilineTextAlignment(.leading)
                        if !option.detail.isEmpty { Text(option.detail).font(AppFont.caption).foregroundStyle(Palette.textSecondary).multilineTextAlignment(.leading) }
                    }
                    .frame(maxWidth: .infinity, minHeight: Layout.minTouch, alignment: .leading)
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("scenario.option.\(option.id)")
            }
        }
    }
}

/// The scenario's numbers right now.
struct ScenarioStateCard: View {
    let state: ScenarioEngine.ScenarioState
    let title: String

    var body: some View {
        FinancialCard(title: title, subtitle: state.month == 0 ? "Start" : "After \(PlanningInput.duration(months: state.month))") {
            MetricGrid {
                MetricTile(label: "Net worth") { MoneyText(amount: state.netWorth, style: .signed, sensitive: false) }
                MetricTile(label: "Cash and savings", detail: "\(JS.toFixed(state.emergencyMonths, 1)) months of spending") {
                    MoneyText(amount: state.cash + state.savings, sensitive: false)
                }
                MetricTile(label: "Monthly cash flow", detail: "After bills, debts and saving") { MoneyText(amount: state.monthlyCashFlow, style: .signed, sensitive: false) }
                MetricTile(label: "Debt", detail: state.interestPaid > .zero ? "Interest paid \(MoneyFormat.string(state.interestPaid))" : nil) { MoneyText(amount: state.totalDebt, sensitive: false) }
                if state.investments > .zero || state.retirement > .zero {
                    MetricTile(label: "Investments") { MoneyText(amount: state.investments, sensitive: false) }
                    MetricTile(label: "Retirement") { MoneyText(amount: state.retirement, sensitive: false) }
                }
            }
            if state.shortfallMonths > 0 {
                Label("\(state.shortfallMonths) month\(state.shortfallMonths == 1 ? "" : "s") when bills couldn’t be covered", systemImage: "exclamationmark.triangle.fill")
                    .font(AppFont.detail).foregroundStyle(Palette.warning)
            }
        }
    }
}

/// One finished run: objectives met and the final position.
struct ScenarioResultCard: View {
    let run: ScenarioEngine.Run
    let definition: ScenarioEngine.Definition

    var body: some View {
        let evaluation = ScenarioEngine.evaluate(run, in: definition)
        FinancialCard(title: "\(evaluation.met) of \(evaluation.total) objectives", subtitle: run.completedOn.map { "Finished \($0.formatted(.short)) in the simulation" }) {
            Text(evaluation.summary).font(AppFont.body)
            ForEach(evaluation.results) { result in
                Label {
                    VStack(alignment: .leading, spacing: Spacing.xxs) {
                        Text(result.criterion.label).font(AppFont.label)
                        Text(result.actual).font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                        if !result.criterion.explanation.isEmpty { Text(result.criterion.explanation).font(AppFont.caption).foregroundStyle(Palette.textSecondary) }
                    }
                } icon: {
                    Image(systemName: result.met ? "checkmark.circle.fill" : "xmark.circle")
                        .foregroundStyle(result.met ? Palette.positive : Palette.negative)
                }
                .accessibilityElement(children: .combine)
                .accessibilityLabel("\(result.criterion.label), \(result.met ? "met" : "not met"). \(result.actual)")
            }
            DisclosureGroup("Your choices") {
                ForEach(run.choices, id: \.stepId) { choice in
                    if let step = definition.steps.first(where: { $0.id == choice.stepId }), let option = step.options.first(where: { $0.id == choice.optionId }) {
                        VStack(alignment: .leading, spacing: Spacing.xxs) {
                            Text("\(step.title): \(option.label)").font(AppFont.label)
                            Text(option.explanation).font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                        }
                    }
                }
            }
            ValueRow(label: "Final net worth") { MoneyText(amount: run.state.netWorth, style: .signed, sensitive: false) }
        }
    }
}
