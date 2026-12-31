import Foundation
import FinanceDomain

/// Planning data kept in the save: Home layout, saved what-if models, scenario runs, tool use and
/// planning achievements.
///
/// It lives under the document's own `planning` key, with its own `version`, instead of raising the
/// document schema. Older builds of the app keep the key unchanged when they save (unknown keys are
/// carried through `AppDocument.raw`), and the TypeScript engine's schema version stays the same, so
/// existing saves, backups and the conformance vectors are unaffected. Keys this version doesn't
/// know are kept when the state is written back.
public struct PlanningState: Codable, Hashable, Sendable {
    public static let currentVersion = 1
    public static let maxModels = 20
    public static let maxRuns = 50

    public var version: Int
    public var dashboard: DashboardLayout
    public var whatIfModels: [WhatIf.Model]
    public var scenarioRuns: [ScenarioEngine.Run]
    /// Planning tools the learner has calculated with at least once, and when (ISO 8601).
    public var toolsUsed: [String: String]
    /// Planning achievements earned, and when. Each is checked against the records before it is awarded.
    public var achievements: [String: String]
    /// Optional progress features (levels, achievements on Home). Off hides them; nothing is lost.
    public var gamificationEnabled: Bool
    /// Planning-path lessons whose knowledge check was answered correctly, and when (ISO 8601).
    public var pathLessons: [String: String]

    public init(version: Int = currentVersion, dashboard: DashboardLayout = .standard, whatIfModels: [WhatIf.Model] = [],
                scenarioRuns: [ScenarioEngine.Run] = [], toolsUsed: [String: String] = [:], achievements: [String: String] = [:],
                gamificationEnabled: Bool = true, pathLessons: [String: String] = [:]) {
        self.version = version
        self.dashboard = dashboard
        self.whatIfModels = whatIfModels
        self.scenarioRuns = scenarioRuns
        self.toolsUsed = toolsUsed
        self.achievements = achievements
        self.gamificationEnabled = gamificationEnabled
        self.pathLessons = pathLessons
    }

    public static let empty = PlanningState()

    enum CodingKeys: String, CodingKey { case version, dashboard, whatIfModels, scenarioRuns, toolsUsed, achievements, gamificationEnabled, pathLessons }

    /// Tolerant: a part that can't be read falls back to its default instead of failing the whole save.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        version = (try? c.decode(Int.self, forKey: .version)) ?? PlanningState.currentVersion
        dashboard = (try? c.decode(DashboardLayout.self, forKey: .dashboard)) ?? .standard
        whatIfModels = (try? c.decode([WhatIf.Model].self, forKey: .whatIfModels)) ?? []
        scenarioRuns = (try? c.decode([ScenarioEngine.Run].self, forKey: .scenarioRuns)) ?? []
        toolsUsed = (try? c.decode([String: String].self, forKey: .toolsUsed)) ?? [:]
        achievements = (try? c.decode([String: String].self, forKey: .achievements)) ?? [:]
        gamificationEnabled = (try? c.decode(Bool.self, forKey: .gamificationEnabled)) ?? true
        pathLessons = (try? c.decode([String: String].self, forKey: .pathLessons)) ?? [:]
    }
}

/// Which Home cards show, in what order.
public struct DashboardLayout: Codable, Hashable, Sendable {
    public enum Card: String, Codable, Sendable, CaseIterable, Identifiable {
        // The first six are the cards Home always had, in their original order.
        case overview, investmentsChart, quickActions, highlights, money, learning, health, plan, progress, discovery
        public var id: String { rawValue }
        public var title: String {
            switch self {
            case .overview: return "Net worth and balances"
            case .investmentsChart: return "Investments chart"
            case .quickActions: return "Shortcuts"
            case .highlights: return "Highlights and recent activity"
            case .money: return "Cash flow, budget and goals"
            case .learning: return "Learning path"
            case .health: return "Financial health score"
            case .plan: return "Plan and practice"
            case .progress: return "Progress and achievements"
            case .discovery: return "Discover"
            }
        }
        /// Net worth always shows: Home without it has no anchor.
        public var canHide: Bool { self != .overview }
    }

    public var order: [Card]
    public var hidden: Set<Card>

    public init(order: [Card], hidden: Set<Card>) {
        self.order = order
        self.hidden = hidden
    }

    public static let standard = DashboardLayout(order: Card.allCases, hidden: [])

    /// Visible cards in order. Cards added in a later version appear at the end; unknown ones are skipped.
    public var visible: [Card] {
        var seen = Set<Card>()
        let ordered = (order + Card.allCases).filter { seen.insert($0).inserted }
        return ordered.filter { !hidden.contains($0) || !$0.canHide }
    }

    enum CodingKeys: String, CodingKey { case order, hidden }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let names = (try? c.decode([String].self, forKey: .order)) ?? []
        let hiddenNames = (try? c.decode([String].self, forKey: .hidden)) ?? []
        order = names.compactMap(Card.init(rawValue:))
        hidden = Set(hiddenNames.compactMap(Card.init(rawValue:)))
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(order.map(\.rawValue), forKey: .order)
        try c.encode(hidden.map(\.rawValue).sorted(), forKey: .hidden)
    }
}

extension AppDocument {
    /// The planning state; written back merged over the stored object so unknown keys survive.
    public var planning: PlanningState {
        get { (try? raw["planning"]?.decode(as: PlanningState.self)) ?? .empty }
        set {
            guard case .object(let typed)? = try? JSONValue.from(newValue) else { return }
            var merged: [String: JSONValue] = [:]
            if case .object(let existing)? = raw["planning"] { merged = existing }
            for (key, value) in typed { merged[key] = value }
            raw["planning"] = .object(merged)
        }
    }

    // MARK: - Home layout

    public mutating func setDashboardLayout(_ layout: DashboardLayout, now: String) -> DomainResult<Void> {
        var p = planning
        var clean = layout
        clean.hidden.remove(.overview)
        p.dashboard = clean
        planning = p
        appendAudit(at: now, type: "planning.dashboard", summary: "Home layout changed")
        return .success(())
    }

    public mutating func setGamification(_ enabled: Bool, now: String) -> DomainResult<Void> {
        var p = planning
        p.gamificationEnabled = enabled
        planning = p
        appendAudit(at: now, type: "planning.gamification", summary: enabled ? "Progress features on" : "Progress features off")
        return .success(())
    }

    // MARK: - What-if models

    private func cleanModelName(_ raw: String) -> DomainResult<String> {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if name.isEmpty { return .failure(DomainError(.validation, "Enter a name for the model", field: "name")) }
        if name.utf16.count > 40 { return .failure(DomainError(.validation, "Keep model names to 40 characters or fewer", field: "name")) }
        return .success(name)
    }

    @discardableResult
    public mutating func saveWhatIfModel(id: String?, name: String, assumptions: WhatIf.Assumptions, now: String) -> DomainResult<WhatIf.Model> {
        if let error = WhatIf.validate(assumptions) { return .failure(error) }
        let clean: String
        switch cleanModelName(name) { case .failure(let e): return .failure(e); case .success(let n): clean = n }
        var p = planning
        if let id, let index = p.whatIfModels.firstIndex(where: { $0.id == id }) {
            p.whatIfModels[index].name = clean
            p.whatIfModels[index].assumptions = assumptions
            let model = p.whatIfModels[index]
            planning = p
            appendAudit(at: now, type: "planning.model.updated", summary: "What-if model “\(clean)” updated")
            return .success(model)
        }
        if p.whatIfModels.count >= PlanningState.maxModels { return .failure(DomainError(.validation, "You can save up to \(PlanningState.maxModels) models")) }
        var n = p.whatIfModels.count + 1
        while p.whatIfModels.contains(where: { $0.id == "model-\(n)" }) { n += 1 }
        let model = WhatIf.Model(id: "model-\(n)", name: clean, assumptions: assumptions, createdOn: today)
        p.whatIfModels.append(model)
        planning = p
        appendAudit(at: now, type: "planning.model.created", summary: "What-if model “\(clean)” saved")
        return .success(model)
    }

    public mutating func renameWhatIfModel(_ id: String, to name: String, now: String) -> DomainResult<Void> {
        guard let model = planning.whatIfModels.first(where: { $0.id == id }) else { return .failure(DomainError(.notFound, "That model no longer exists")) }
        return saveWhatIfModel(id: id, name: name, assumptions: model.assumptions, now: now).map { _ in () }
    }

    public mutating func duplicateWhatIfModel(_ id: String, now: String) -> DomainResult<WhatIf.Model> {
        guard let model = planning.whatIfModels.first(where: { $0.id == id }) else { return .failure(DomainError(.notFound, "That model no longer exists")) }
        let base = "Copy of \(model.name)"
        return saveWhatIfModel(id: nil, name: String(base.prefix(40)), assumptions: model.assumptions, now: now)
    }

    public mutating func deleteWhatIfModel(_ id: String, now: String) -> DomainResult<Void> {
        var p = planning
        guard let index = p.whatIfModels.firstIndex(where: { $0.id == id }) else { return .failure(DomainError(.notFound, "That model no longer exists")) }
        let name = p.whatIfModels.remove(at: index).name
        planning = p
        appendAudit(at: now, type: "planning.model.deleted", summary: "What-if model “\(name)” deleted")
        return .success(())
    }

    // MARK: - Scenarios

    public func scenarioRun(_ id: String) -> ScenarioEngine.Run? { planning.scenarioRuns.first { $0.id == id } }

    /// The newest unfinished run of a scenario, if any.
    public func activeRun(for scenarioId: String) -> ScenarioEngine.Run? {
        planning.scenarioRuns.last { $0.scenarioId == scenarioId && $0.status == .inProgress }
    }

    public mutating func startScenario(_ scenarioId: String, now: String) -> DomainResult<ScenarioEngine.Run> {
        guard let definition = ScenarioLibrary.definition(scenarioId) else { return .failure(DomainError(.notFound, "That scenario isn’t available")) }
        var p = planning
        if p.scenarioRuns.count >= PlanningState.maxRuns {
            // Make room by dropping the oldest finished run; never an unfinished one.
            if let oldest = p.scenarioRuns.firstIndex(where: { $0.status == .completed }) { p.scenarioRuns.remove(at: oldest) } else {
                return .failure(DomainError(.validation, "Finish or delete a scenario before starting another"))
            }
        }
        var n = p.scenarioRuns.count + 1
        while p.scenarioRuns.contains(where: { $0.id == "run-\(n)" }) { n += 1 }
        let run = ScenarioEngine.start(definition, id: "run-\(n)", today: today)
        p.scenarioRuns.append(run)
        planning = p
        appendAudit(at: now, type: "scenario.started", summary: "Scenario “\(definition.title)” started")
        return .success(run)
    }

    public mutating func chooseInScenario(_ runId: String, optionId: String, now: String) -> DomainResult<ScenarioEngine.Run> {
        var p = planning
        guard let index = p.scenarioRuns.firstIndex(where: { $0.id == runId }) else { return .failure(DomainError(.notFound, "That scenario run no longer exists")) }
        guard let definition = ScenarioLibrary.definition(p.scenarioRuns[index].scenarioId) else { return .failure(DomainError(.notFound, "That scenario isn’t available")) }
        switch ScenarioEngine.choose(p.scenarioRuns[index], optionId: optionId, in: definition, today: today) {
        case .failure(let error): return .failure(error)
        case .success(let run):
            p.scenarioRuns[index] = run
            planning = p
            if run.status == .completed {
                let evaluation = ScenarioEngine.evaluate(run, in: definition)
                appendAudit(at: now, type: "scenario.completed", summary: "Scenario “\(definition.title)” completed: \(evaluation.met) of \(evaluation.total) objectives")
                awardPlanningAchievements(now: now)
            }
            return .success(run)
        }
    }

    /// Starts the scenario again from the beginning. The finished or abandoned run is kept for comparison.
    public mutating func restartScenario(_ runId: String, now: String) -> DomainResult<ScenarioEngine.Run> {
        guard let run = scenarioRun(runId) else { return .failure(DomainError(.notFound, "That scenario run no longer exists")) }
        if run.status == .inProgress { _ = deleteScenarioRun(runId, now: now) }
        return startScenario(run.scenarioId, now: now)
    }

    public mutating func deleteScenarioRun(_ runId: String, now: String) -> DomainResult<Void> {
        var p = planning
        guard let index = p.scenarioRuns.firstIndex(where: { $0.id == runId }) else { return .failure(DomainError(.notFound, "That scenario run no longer exists")) }
        p.scenarioRuns.remove(at: index)
        planning = p
        appendAudit(at: now, type: "scenario.deleted", summary: "Scenario run deleted")
        return .success(())
    }

    // MARK: - Learning paths

    /// What the planning paths count as done, from the records.
    public var planningPathRecord: PlanningPaths.Record {
        PlanningPaths.Record(lessonsPassed: Set(planning.pathLessons.keys),
                             toolsUsed: Set(planning.toolsUsed.keys),
                             scenariosCompleted: Set(PlanningAchievements.completedRuns(self).map(\.0.scenarioId)))
    }

    /// Answers a path lesson's knowledge check. A correct answer completes the lesson (once); a
    /// wrong one changes nothing and returns false, so the learner can read the explanation and retry.
    public mutating func answerPathLesson(_ lessonId: String, answer: Int, now: String) -> DomainResult<Bool> {
        guard let lesson = PlanningPaths.lesson(lessonId) else { return .failure(DomainError(.notFound, "That lesson isn’t available")) }
        guard lesson.check.options.indices.contains(answer) else { return .failure(DomainError(.validation, "Choose one of the answers")) }
        guard PlanningPaths.isCorrect(lessonId: lessonId, answer: answer) else { return .success(false) }
        var p = planning
        if p.pathLessons[lessonId] == nil {
            p.pathLessons[lessonId] = now
            planning = p
            appendAudit(at: now, type: "learning.pathLesson.completed", summary: "Lesson “\(lesson.title)” completed")
            awardPlanningAchievements(now: now)
        }
        return .success(true)
    }

    // MARK: - Tools and achievements

    /// Records that a tool produced a result. Returns true the first time.
    @discardableResult
    public mutating func recordToolUse(_ toolId: String, now: String) -> Bool {
        var p = planning
        guard p.toolsUsed[toolId] == nil, toolId.utf16.count <= 40 else { return false }
        p.toolsUsed[toolId] = now
        planning = p
        awardPlanningAchievements(now: now)
        return true
    }

    /// Awards every planning achievement whose condition holds in the records now. Never removes one.
    public mutating func awardPlanningAchievements(now: String) {
        var p = planning
        var changed = false
        for achievement in PlanningAchievements.all where p.achievements[achievement.id] == nil {
            if PlanningAchievements.isEarned(achievement.id, document: self) {
                p.achievements[achievement.id] = now
                changed = true
            }
        }
        if changed { planning = p }
    }
}

/// Planning achievements. Each condition is checked against saved records (scenario runs replayed
/// from their choices, tools used, ledger history), never against a self-reported flag.
public enum PlanningAchievements {
    public struct Definition: Hashable, Sendable, Identifiable {
        public var id: String
        public var title: String
        public var description: String
    }

    public static let all: [Definition] = [
        Definition(id: "scenario-explorer", title: "Scenario explorer", description: "Completed three different scenarios."),
        Definition(id: "debt-destroyer", title: "Debt destroyer", description: "Met every objective in “Paying Off Debt”, or paid a simulated card or loan down to zero."),
        Definition(id: "market-survivor", title: "Market survivor", description: "Finished “Market Downturn” without selling during the decline."),
        Definition(id: "compound-interest-expert", title: "Compound interest expert", description: "Used the compound interest and inflation calculators."),
        Definition(id: "retirement-planner", title: "Retirement planner", description: "Used the retirement calculator and completed “Retirement Planning”."),
        Definition(id: "financial-strategist", title: "Financial strategist", description: "Saved two what-if models to compare."),
        Definition(id: "savings-milestone", title: "Savings milestone", description: "Reached the target of one of your savings goals."),
    ]

    static func completedRuns(_ doc: AppDocument) -> [(ScenarioEngine.Run, ScenarioEngine.Definition)] {
        doc.planning.scenarioRuns.compactMap { run in
            guard run.status == .completed, let definition = ScenarioLibrary.definition(run.scenarioId),
                  let replayed = try? ScenarioEngine.replay(run, in: definition).get(), replayed.status == .completed else { return nil }
            return (replayed, definition)
        }
    }

    public static func isEarned(_ id: String, document doc: AppDocument) -> Bool {
        let runs = completedRuns(doc)
        let tools = doc.planning.toolsUsed
        switch id {
        case "scenario-explorer":
            return Set(runs.map(\.0.scenarioId)).count >= 3
        case "debt-destroyer":
            let scenario = runs.contains { $0.0.scenarioId == "paying-off-debt" && ScenarioEngine.evaluate($0.0, in: $0.1).met == $0.1.criteria.count }
            return scenario || paidOffDebt(doc.ledger)
        case "market-survivor":
            return runs.contains { $0.0.scenarioId == "market-downturn" && $0.0.choices.first?.optionId != "sell" }
        case "compound-interest-expert":
            return tools["compound"] != nil && tools["inflation"] != nil
        case "retirement-planner":
            return tools["retirement"] != nil && runs.contains { $0.0.scenarioId == "retirement-planning" }
        case "financial-strategist":
            return doc.planning.whatIfModels.count >= 2
        case "savings-milestone":
            return doc.goals.contains { FinancialSummary.goalProgress(doc.ledger, $0).progressBps >= 10_000 }
        default:
            return false
        }
    }

    /// A learner card or loan that had a balance and now has none.
    static func paidOffDebt(_ ledger: LedgerState) -> Bool {
        let balances = Ledger.balances(ledger)
        return ledger.accounts.values.contains { account in
            guard account.scope == .profile, account.kind == .creditCard || account.kind == .loan,
                  balances[account.id]?.posted == .zero else { return false }
            return ledger.transactions.contains { t in
                t.status == .posted && (t.type == .loanPayment || t.type == .creditCardPayment) && t.entries.contains { $0.accountId == account.id }
            }
        }
    }
}
