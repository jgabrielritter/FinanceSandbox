import SwiftUI
import FinancePresentation
import FinanceDomain
import FinancePersistence

/// Divisions, modules, lessons and module challenges, ported from `src/features/learn/LearnPage.tsx`
/// and `ModuleList.tsx`. Content comes from the shared learning catalogue.
struct LearnView: View {
    @Environment(AppModel.self) private var model
    private let catalog = LearningCatalog.standard

    var body: some View {
        List { Group {
            Section {
                LearnHeaderCard()
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                NavigationLink { LearningProgressView() } label: { Label("My progress", systemImage: "chart.bar") }
            }
            if let next = model.recommendations.first {
                Section("Up next") {
                    RecommendationRow(recommendation: next)
                }
            }
            ForEach(catalog.divisions.filter { $0.status == "available" }) { division in
                let progress = model.divisionProgress.first { $0.divisionId == division.id }
                Section {
                    if let progress {
                        ProgressView(value: Double(progress.lessonsCompleted), total: Double(max(progress.lessonsTotal, 1))) {
                            Text("\(progress.lessonsCompleted) of \(progress.lessonsTotal) lessons").font(.footnote)
                        }
                        .accessibilityLabel("\(division.title) lessons completed")
                        .accessibilityValue("\(progress.lessonsCompleted) of \(progress.lessonsTotal)")
                    }
                    ForEach(division.modules.filter { showsPlannedContent || $0.isAvailable }) { module in ModuleRows(module: module) }
                } header: {
                    Text(division.title)
                } footer: {
                    Text(division.description)
                }
            }
            PlanningPathsSection()
            if showsPlannedContent { Section {
                ForEach(catalog.divisions.filter { $0.status == "planned" }) { division in
                    NavigationLink { PlannedDivisionView(division: division) } label: {
                        VStack(alignment: .leading) {
                            Text(division.title)
                            Text("Planned for phase \(division.plannedPhase)").font(.caption).foregroundStyle(Palette.textSecondary)
                        }
                    }
                }
            } header: {
                Text("Coming in later phases")
            } footer: {
                Text("These divisions share the same simulation engine and progress system. Their curricula are defined in the product documents but not yet built.")
            } }
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle("Learn")
    }
}

/// The top of Learn: overall progress as a ring, lessons and challenges done, and what Learn is for.
private struct LearnHeaderCard: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let divisions = model.divisionProgress
        let done = divisions.reduce(0) { $0 + $1.lessonsCompleted }
        let total = max(divisions.reduce(0) { $0 + $1.lessonsTotal }, 1)
        let attempts = model.learning.attempts.count
        let fraction = Double(done) / Double(total)
        FinancialCard {
            HStack(spacing: Spacing.l) {
                ZStack {
                    Circle().stroke(Palette.separator, lineWidth: 8)
                    Circle().trim(from: 0, to: fraction)
                        .stroke(Palette.accent, style: StrokeStyle(lineWidth: 8, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                        .motion(Motion.value, value: fraction)
                    Text("\(Int((fraction * 100).rounded()))%").font(AppFont.smallNumber)
                }
                .frame(width: 72, height: 72)
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: Spacing.xxs) {
                    Text("Your learning").font(AppFont.sectionTitle)
                    Text("\(done) of \(total) lessons · \(attempts) challenge attempt\(attempts == 1 ? "" : "s")").font(AppFont.detail).foregroundStyle(Palette.textSecondary)
                    Text("Short lessons that connect directly to practice in the simulators.").font(AppFont.caption).foregroundStyle(Palette.textSecondary)
                }
            }
            .accessibilityElement(children: .combine)
            .accessibilityLabel("Your learning: \(done) of \(total) lessons complete, \(attempts) challenge attempts")
        }
    }
}

/// Planned divisions and modules (not built yet) are listed only in debug builds. Release builds,
/// which App Review and players see, show only what works. The catalogue keeps them either way;
/// set this to `true` to list them in release builds again. UI tests that take App Store screenshots
/// pass `--ui-testing-release-content` to see what a release build shows.
#if DEBUG
let showsPlannedContent = !ProcessInfo.processInfo.arguments.contains("--ui-testing-release-content")
#else
let showsPlannedContent = false
#endif

private let levelLabels = ["beginner": "Beginner", "intermediate": "Intermediate", "advanced": "Advanced", "expert": "Expert"]

/// A module's lessons with their status, and its challenge. Planned modules are listed but not linkable.
struct ModuleRows: View {
    @Environment(AppModel.self) private var model
    let module: LearningModule

    var body: some View {
        let lessons = LearningCatalog.standard.lessons(inModule: module.id)
        let learning = model.learning
        let done = lessons.filter { learning.isCompleted($0.id) }.count
        VStack(alignment: .leading, spacing: 4) {
            Text(module.title).font(.headline)
            Text(module.isAvailable ? "\(levelLabels[module.level] ?? module.level) · \(done) of \(lessons.count) lessons done" : "\(levelLabels[module.level] ?? module.level) · Planned for phase \(module.plannedPhase ?? 0)")
                .font(.caption).foregroundStyle(Palette.textSecondary)
            Text(module.summary).font(.subheadline).foregroundStyle(Palette.textSecondary)
            if !module.isAvailable, let topics = module.topics, !topics.isEmpty {
                Text("Topics: \(topics.joined(separator: "; ")).").font(.caption).foregroundStyle(Palette.textSecondary)
            }
        }
        if module.isAvailable {
            ForEach(Array(lessons.enumerated()), id: \.element.id) { index, lesson in
                let status = learning.lessons[lesson.id]?.status
                NavigationLink { LessonView(lessonId: lesson.id) } label: {
                    HStack(spacing: 12) {
                        Image(systemName: status == .completed ? "checkmark.circle.fill" : "\(index + 1).circle")
                            .foregroundStyle(status == .completed ? Palette.primary : Palette.textSecondary)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading) {
                            Text(lesson.title)
                            Text(lesson.summary).font(.caption).foregroundStyle(Palette.textSecondary)
                        }
                        Spacer()
                        Text("\(lesson.estimatedMinutes) min").font(.caption).foregroundStyle(Palette.textSecondary)
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityValue(status == .completed ? "Completed" : status == .inProgress ? "In progress" : "Not started")
                }
                .accessibilityIdentifier("lesson.\(lesson.id)")
            }
            if let exerciseId = module.exerciseId, let blurb = LearningRoute.challengeBlurb(exerciseId) {
                let attempts = learning.attempts(for: exerciseId)
                let best = attempts.map(\.evaluation.score).max() ?? 0
                NavigationLink { LearningDestination(route: .challenge(exerciseId)) } label: {
                    Label {
                        VStack(alignment: .leading) {
                            Text(attempts.isEmpty ? "Start challenge" : "Open challenge").fontWeight(.medium)
                            Text("Module challenge: \(blurb)\(attempts.isEmpty ? "" : " Best score so far: \(best)/100.")").font(.caption).foregroundStyle(Palette.textSecondary)
                        }
                    } icon: { Image(systemName: "star").foregroundStyle(Palette.stamp) }
                }
                .accessibilityLabel("\(attempts.isEmpty ? "Start challenge" : "Open challenge"): \(module.title)")
            }
        }
    }
}

struct PlannedDivisionView: View {
    let division: Division

    var body: some View {
        List { Group {
            Section {
                Text(division.description)
                Label("Not built yet. This division is part of the roadmap. Its simulated environment will be: \(division.environment.lowercased()). It will reuse the same ledger, accounts and progress tracking as Personal Finance.", systemImage: "info.circle")
            }
            Section("Modules") {
                ForEach(division.modules) { ModuleRows(module: $0) }
            }
        }.listRowBackground(Palette.surface) }
        .themedList()
        .navigationTitle(division.title)
    }
}

/// Opens a catalogue or recommendation link on the native screen it names.
struct LearningDestination: View {
    let route: LearningRoute

    var body: some View {
        switch route {
        case .learn: LearnView()
        case .lesson(let id): LessonView(lessonId: id)
        case .challenge(let id):
            switch id {
            case FirstPaycheck.exerciseId: FirstPaycheckView()
            case CardPaydown.exerciseId: CardPaydownView()
            default: PortfolioView()
            }
        case .progress: LearningProgressView()
        case .banking(let accountId):
            if let accountId { AccountDetailView(accountId: accountId) } else { AccountsView() }
        case .budget: BudgetView()
        case .dashboard: DashboardView()
        case .investing: InvestingView()
        }
    }
}

/// A link to a route string from the catalogue or a recommendation; plain text if the route is unknown.
struct RouteLink<Content: View>: View {
    let to: String
    @ViewBuilder let label: () -> Content

    var body: some View {
        if let route = LearningRoute.parse(to) {
            NavigationLink { LearningDestination(route: route) } label: { label() }
        } else {
            label()
        }
    }
}

/// "Explain: term": the what, why, how and risks of a concept, opened in place.
struct ExplainSection: View {
    let conceptId: String

    var body: some View {
        if let e = LearningCatalog.standard.explanations[conceptId] {
            Section { ExplainDisclosure(explanation: e) }
        }
    }
}

struct ExplainDisclosure: View {
    let explanation: Explanation
    @State private var open = false
    @Environment(\.reducedMotion) private var reducedMotion

    var body: some View {
        DisclosureGroup(isExpanded: $open.motion(Motion.card, reduced: reducedMotion)) {
            VStack(alignment: .leading, spacing: 8) {
                part("What is it?", explanation.what)
                part("Why it matters", explanation.why)
                part("How it works", explanation.how)
                part("What can go wrong", explanation.risks)
                if let tryIt = explanation.tryIt {
                    RouteLink(to: tryIt.to) { Label(tryIt.label, systemImage: "play.circle") }
                }
            }
            .font(.subheadline)
        } label: {
            Label(open ? "Hide explanation" : "Explain: \(explanation.term)", systemImage: "lightbulb")
        }
    }

    private func part(_ title: String, _ body: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).fontWeight(.medium)
            Text(body).foregroundStyle(Palette.textSecondary)
        }
    }
}
