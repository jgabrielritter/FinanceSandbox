import SwiftUI
import FinanceDomain
import FinancePersistence
import FinancePresentation

/// The educational financial health score with every factor, its rule and how to improve it.
struct HealthScoreView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let result = model.healthScore
        CardPage {
            HealthScoreCard(result: result, showsLink: false)
            ForEach(result.factors) { factor in
                FinancialCard(title: factor.title, subtitle: factor.score.map { "\($0) of 100 · weight \(factor.weight)%" } ?? "Not scored yet") {
                    if let score = factor.score {
                        ProgressBar(fraction: Double(score) / 100, tint: Palette.accent)
                            .accessibilityLabel("\(factor.title) score")
                            .accessibilityValue("\(score) of 100")
                    }
                    Text(factor.measurement).font(AppFont.body)
                    Text("Rule: \(factor.rule)").font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                    Label(factor.howToImprove, systemImage: "arrow.up.right.circle").font(AppFont.detail)
                }
            }
            FinancialCard {
                Text(HealthScore.Result.disclaimer).font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
        }
        .navigationTitle("Financial health")
    }
}

struct HealthScoreCard: View {
    let result: HealthScore.Result
    var showsLink = true

    private var tone: StatusPill.Tone {
        guard let score = result.score else { return .neutral }
        if score >= 60 { return .positive }
        return score >= 40 ? .neutral : .warning
    }

    var body: some View {
        FinancialCard(title: "Financial health", subtitle: "Educational score for your simulation, from the last three months") {
            HStack(alignment: .firstTextBaseline, spacing: Spacing.s) {
                Text(result.score.map(String.init) ?? "—").font(AppFont.hero)
                Text(result.score == nil ? "" : "of 100").font(AppFont.detail).foregroundStyle(Palette.textSecondary)
                Spacer()
                StatusPill(text: result.band, symbol: result.score == nil ? "hourglass" : "heart.text.square", tone: tone)
            }
            .accessibilityElement(children: .combine)
            .accessibilityLabel(result.score.map { "Financial health score \($0) of 100, \(result.band)" } ?? result.band)
            if let weakest = result.factors.filter({ $0.score != nil }).min(by: { $0.score! < $1.score! }), (weakest.score ?? 100) < 80 {
                Text("To improve: \(weakest.howToImprove)").font(AppFont.detail).foregroundStyle(Palette.textSecondary)
            }
            if showsLink {
                NavigationLink { HealthScoreView() } label: { Label("See how it’s calculated", systemImage: "chevron.right").labelStyle(TrailingIconLabelStyle()) }
                    .font(AppFont.label)
                    .accessibilityIdentifier("home.healthScore")
            }
        }
    }
}

/// Learning and planning progress: level, achievements and activity. Levels can be turned off.
struct ProgressHubView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let planning = model.planning
        CardPage {
            if planning.gamificationEnabled, let summary = model.progression {
                FinancialCard(title: "Level \(summary.level)", subtitle: "\(summary.points) points from learning and practice") {
                    ProgressBar(fraction: Double(summary.pointsIntoLevel) / Double(Progression.pointsPerLevel), tint: Palette.accent)
                        .accessibilityLabel("Progress to level \(summary.level + 1)")
                        .accessibilityValue("\(summary.pointsIntoLevel) of \(Progression.pointsPerLevel) points")
                    Text("Points come from lessons, exercises, scenarios and tools, never from simulated profits.").font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                }
            }
            if let summary = model.progression {
                FinancialCard(title: "Activity") {
                    MetricGrid {
                        MetricTile(label: "Lessons completed") { Text("\(summary.lessonsCompleted)") }
                        MetricTile(label: "Exercises passed") { Text("\(summary.exercisesPassed)") }
                        MetricTile(label: "Scenarios completed", detail: "of \(ScenarioLibrary.all.count)") { Text("\(summary.scenariosCompleted)") }
                        MetricTile(label: "Tools used", detail: "of \(ToolCatalog.all.count)") { Text("\(summary.toolsUsed)") }
                    }
                }
            }
            FinancialCard(title: "Achievements") {
                let learning = model.achievements
                ForEach(PlanningAchievements.all) { a in AchievementRow(title: a.title, description: a.description, earned: planning.achievements[a.id] != nil) }
                ForEach(learning) { a in AchievementRow(title: a.title, description: a.description, earned: a.earnedAt != nil) }
            }
            FinancialCard {
                NavigationLink { LearningProgressView() } label: { Label("Skills and learning progress", systemImage: "chevron.right").labelStyle(TrailingIconLabelStyle()) }
                    .font(AppFont.label)
                Toggle("Show levels and points", isOn: Binding(get: { planning.gamificationEnabled }, set: { _ = model.setGamification($0) }))
                    .accessibilityHint("Achievements and your records are kept either way")
            }
        }
        .navigationTitle("Progress")
    }
}

struct AchievementRow: View {
    let title: String
    let description: String
    let earned: Bool

    var body: some View {
        Label {
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                Text(title).font(AppFont.label)
                Text(description).font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
        } icon: {
            Image(systemName: earned ? "rosette" : "circle.dashed").foregroundStyle(earned ? Palette.accent : Palette.textSecondary)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(title), \(earned ? "earned" : "not earned yet"). \(description)")
    }
}

/// Plan and practice: the way into tools, what-if models, scenarios and progress from Home on iPhone.
struct PlanHubCard: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let active = model.planning.scenarioRuns.filter { $0.status == .inProgress }
        FinancialCard(title: "Plan and practice", subtitle: "Calculators, what-if models and guided scenarios. None of them change your simulation.") {
            NavigationLink { ToolsView() } label: { HubRow(title: "Financial tools", detail: "\(ToolCatalog.all.count) calculators and what-if models", symbol: "function") }
                .accessibilityIdentifier("home.tools")
            NavigationLink { ScenariosView() } label: {
                HubRow(title: "Scenarios", detail: active.isEmpty ? "\(ScenarioLibrary.all.count) life situations to work through" : "\(active.count) in progress", symbol: "signpost.right.and.left")
            }
            .accessibilityIdentifier("home.scenarios")
            NavigationLink { ProgressHubView() } label: { HubRow(title: "Progress", detail: "Achievements and activity", symbol: "rosette") }
                .accessibilityIdentifier("home.progress")
        }
    }
}

private struct HubRow: View {
    let title: String
    let detail: String
    let symbol: String

    var body: some View {
        HStack(spacing: Spacing.m) {
            IconBadge(symbol: symbol)
            VStack(alignment: .leading, spacing: Spacing.xxs) {
                Text(title).font(AppFont.headline).foregroundStyle(Palette.textPrimary)
                Text(detail).font(AppFont.caption).foregroundStyle(Palette.textSecondary)
            }
            Spacer()
            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.textSecondary).accessibilityHidden(true)
        }
        .frame(minHeight: Layout.minTouch)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// A compact progress card for Home.
struct ProgressCard: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let planning = model.planning
        if let summary = model.progression {
            FinancialCard(title: planning.gamificationEnabled ? "Level \(summary.level)" : "Progress", subtitle: "\(summary.achievementsEarned) of \(summary.achievementsTotal) achievements") {
                if planning.gamificationEnabled {
                    ProgressBar(fraction: Double(summary.pointsIntoLevel) / Double(Progression.pointsPerLevel), tint: Palette.accent)
                        .accessibilityLabel("Progress to the next level")
                        .accessibilityValue("\(summary.pointsIntoLevel) of \(Progression.pointsPerLevel) points")
                }
                Text("\(summary.lessonsCompleted) lessons · \(summary.scenariosCompleted) scenarios · \(summary.toolsUsed) tools").font(AppFont.detail).foregroundStyle(Palette.textSecondary)
                NavigationLink { ProgressHubView() } label: { Label("Open progress", systemImage: "chevron.right").labelStyle(TrailingIconLabelStyle()) }
                    .font(AppFont.label)
            }
        }
    }
}

/// Choose which Home cards show and their order. Saved with the profile.
struct CustomizeHomeView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var order: [DashboardLayout.Card] = []
    @State private var hidden: Set<DashboardLayout.Card> = []
    @State private var error: DomainError?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(order) { card in
                        Toggle(isOn: Binding(get: { !hidden.contains(card) }, set: { if $0 { hidden.remove(card) } else { hidden.insert(card) } })) {
                            Text(card.title)
                        }
                        .disabled(!card.canHide)
                    }
                    .onMove { order.move(fromOffsets: $0, toOffset: $1) }
                } footer: {
                    Text("Drag to reorder. Net worth always shows.")
                }
                if let error { Section { PlanningErrorView(error: error) } }
                Section {
                    Button("Restore the standard layout") { order = DashboardLayout.standard.order; hidden = [] }
                }
            }
            #if os(iOS)
            .environment(\.editMode, .constant(.active))
            #endif
            .navigationTitle("Customize Home")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        switch model.setDashboardLayout(DashboardLayout(order: order, hidden: hidden)) {
                        case .success: dismiss()
                        case .failure(let e): error = e
                        }
                    }
                }
            }
            .onAppear {
                let layout = model.planning.dashboard
                var seen = Set<DashboardLayout.Card>()
                order = (layout.order + DashboardLayout.Card.allCases).filter { seen.insert($0).inserted }
                hidden = layout.hidden
            }
        }
    }
}
