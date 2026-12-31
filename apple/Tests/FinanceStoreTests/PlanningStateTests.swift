import Foundation
import Testing
@testable import FinanceDomain
@testable import FinancePersistence
@testable import FinanceStore

/// Planning data in the save: models, scenario runs, Home layout and achievements survive saving,
/// reopening and backups, never touch the ledger, and keep keys a newer version adds.
@Suite("Planning state in the save")
struct PlanningStateTests {
    let start: AppDocument
    let now = "2026-12-14T10:00:00.000Z"

    init() throws {
        let url = try #require(Bundle.module.url(forResource: "InitialState", withExtension: "json", subdirectory: "Fixtures"))
        start = try AppDocument(json: Data(contentsOf: url))
    }

    @Test func aSaveWithoutPlanningReadsAsEmpty() {
        #expect(start.raw["planning"] == nil)
        #expect(start.planning == .empty)
        #expect(start.planning.dashboard.visible == DashboardLayout.Card.allCases)
    }

    @Test func modelsCreateRenameDuplicateDelete() throws {
        var doc = start
        let model = try doc.saveWhatIfModel(id: nil, name: "  Save more ", assumptions: WhatIf.Assumptions(), now: now).get()
        #expect(model.name == "Save more" && model.id == "model-1")
        #expect(doc.audit.last?.type == "planning.model.created")
        try doc.renameWhatIfModel(model.id, to: "Save a lot", now: now).get()
        #expect(doc.planning.whatIfModels.first?.name == "Save a lot")
        let copy = try doc.duplicateWhatIfModel(model.id, now: now).get()
        #expect(copy.name == "Copy of Save a lot" && copy.id == "model-2")
        try doc.deleteWhatIfModel(model.id, now: now).get()
        #expect(doc.planning.whatIfModels.map(\.id) == ["model-2"])
        #expect(doc.saveWhatIfModel(id: nil, name: " ", assumptions: WhatIf.Assumptions(), now: now).failureValue?.field == "name")
        #expect(doc.saveWhatIfModel(id: nil, name: "Bad", assumptions: WhatIf.Assumptions(currentAge: 5), now: now).failureValue?.field == "currentAge")
        #expect(doc.ledger == start.ledger, "models never touch the ledger")
    }

    @Test func scenariosAreIsolatedFromTheSandbox() throws {
        var doc = start
        let ledger = doc.ledger
        let goals = doc.goals
        let run = try doc.startScenario("paying-off-debt", now: now).get()
        _ = try doc.chooseInScenario(run.id, optionId: "avalanche", now: now).get()
        let done = try doc.chooseInScenario(run.id, optionId: "debt", now: now).get()
        #expect(done.status == .completed)
        #expect(doc.ledger == ledger && doc.goals == goals && doc.today == start.today, "a scenario changes nothing in the sandbox")
        #expect(doc.audit.last?.type == "scenario.completed")

        // Restarting keeps the finished run for comparison and starts a fresh one.
        let again = try doc.restartScenario(run.id, now: now).get()
        #expect(again.id != run.id && again.choices.isEmpty)
        #expect(doc.planning.scenarioRuns.count == 2)
        // Leaving an unfinished run and deleting it changes nothing else.
        try doc.deleteScenarioRun(again.id, now: now).get()
        #expect(doc.planning.scenarioRuns.map(\.id) == [run.id])
        #expect(doc.ledger == ledger)
        #expect(doc.startScenario("nope", now: now).failureValue?.code == .notFound)
    }

    @Test func achievementsNeedRealActivity() throws {
        var doc = start
        doc.awardPlanningAchievements(now: now)
        #expect(doc.planning.achievements["compound-interest-expert"] == nil)
        doc.recordToolUse("compound", now: now)
        #expect(doc.planning.achievements["compound-interest-expert"] == nil, "one of the two tools isn't enough")
        doc.recordToolUse("inflation", now: now)
        #expect(doc.planning.achievements["compound-interest-expert"] == now)
        let recordedAgain = doc.recordToolUse("inflation", now: "later")
        #expect(!recordedAgain, "a second use isn't recorded again")

        let run = try doc.startScenario("market-downturn", now: now).get()
        _ = try doc.chooseInScenario(run.id, optionId: "hold", now: now).get()
        _ = try doc.chooseInScenario(run.id, optionId: "plan", now: now).get()
        #expect(doc.planning.achievements["market-survivor"] != nil)

        var seller = start
        let sold = try seller.startScenario("market-downturn", now: now).get()
        _ = try seller.chooseInScenario(sold.id, optionId: "sell", now: now).get()
        _ = try seller.chooseInScenario(sold.id, optionId: "plan", now: now).get()
        #expect(seller.planning.achievements["market-survivor"] == nil)
        // A run edited to claim completion without its choices doesn't count.
        var forged = start
        var p = forged.planning
        var fake = ScenarioEngine.start(ScenarioLibrary.definition("first-job")!, id: "run-9", today: forged.today)
        fake.status = .completed
        p.scenarioRuns = [fake, fake, fake].enumerated().map { var r = $1; r.id = "run-\($0)"; r.scenarioId = ["first-job", "buying-car", "buying-home"][$0]; return r }
        forged.planning = p
        forged.awardPlanningAchievements(now: now)
        #expect(forged.planning.achievements["scenario-explorer"] == nil)
    }

    @Test func pathLessonsCompleteOnlyOnACorrectAnswer() throws {
        var doc = start
        let base = Progression.summary(doc)
        #expect(try doc.answerPathLesson("tax-brackets", answer: 0, now: now).get() == false)
        #expect(doc.planning.pathLessons.isEmpty, "a wrong answer records nothing")
        #expect(doc.answerPathLesson("tax-brackets", answer: 9, now: now).failureValue?.code == .validation)
        #expect(doc.answerPathLesson("nope", answer: 0, now: now).failureValue?.code == .notFound)
        #expect(try doc.answerPathLesson("tax-brackets", answer: 1, now: now).get())
        #expect(doc.planning.pathLessons["tax-brackets"] == now)
        #expect(doc.audit.last?.type == "learning.pathLesson.completed")
        let audits = doc.audit.count
        #expect(try doc.answerPathLesson("tax-brackets", answer: 1, now: "2026-12-15T10:00:00.000Z").get())
        #expect(doc.planning.pathLessons["tax-brackets"] == now && doc.audit.count == audits, "counted once")
        #expect(Progression.summary(doc).points == base.points + 20)
        #expect(doc.planningPathRecord.lessonsPassed == ["tax-brackets"])
        #expect(doc.ledger == start.ledger && doc.learningState == start.learningState, "the catalogue progress is untouched")
        let reread = try AppDocument(json: doc.encoded())
        #expect(reread.planning.pathLessons == doc.planning.pathLessons)
    }

    @Test func dashboardLayoutKeepsNetWorthAndToleratesUnknownCards() throws {
        var doc = start
        try doc.setDashboardLayout(DashboardLayout(order: [.health, .overview, .money], hidden: [.overview, .discovery]), now: now).get()
        let layout = doc.planning.dashboard
        #expect(!layout.hidden.contains(.overview))
        #expect(layout.visible.first == .health && layout.visible.contains(.overview) && !layout.visible.contains(.discovery))
        // Cards from a newer version are skipped; cards missing from an older save appear at the end.
        let json = Data(#"{"order":["money","future-card"],"hidden":["future-card","health"]}"#.utf8)
        let decoded = try JSONDecoder().decode(DashboardLayout.self, from: json)
        #expect(decoded.visible.first == .money && !decoded.visible.contains(.health) && decoded.visible.contains(.overview))
    }

    @Test func unknownPlanningKeysAndUnreadablePartsSurvive() throws {
        var doc = start
        doc.raw["planning"] = .object(["version": .int(7), "futureFeature": .string("kept"), "whatIfModels": .string("not a list")])
        #expect(doc.planning.whatIfModels.isEmpty, "an unreadable part falls back instead of failing the save")
        _ = try doc.saveWhatIfModel(id: nil, name: "A", assumptions: WhatIf.Assumptions(), now: now).get()
        guard case .object(let stored)? = doc.raw["planning"] else { Issue.record("planning missing"); return }
        #expect(stored["futureFeature"] == .string("kept"))
        let reread = try AppDocument(json: doc.encoded())
        #expect(reread.planning.whatIfModels.count == 1)
        #expect(reread.raw["planning"]?.objectValue?["futureFeature"] == .string("kept"))
    }

    @Test func planningSurvivesARelaunchAndABackup() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("planning-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let library = try ProfileLibrary(root: root)
        let slot = try library.createProfile(name: "Planner", document: start)
        var session = try library.open(slot.id)
        var doc = session.document
        _ = try doc.saveWhatIfModel(id: nil, name: "Baseline", assumptions: WhatIf.Assumptions(), now: now).get()
        let run = try doc.startScenario("first-job", now: now).get()
        _ = try doc.chooseInScenario(run.id, optionId: "match", now: now).get()
        try doc.setDashboardLayout(DashboardLayout(order: [.plan, .overview], hidden: [.discovery]), now: now).get()
        try session.save(doc)
        library.close(slot.id)

        session = try library.open(slot.id)
        let reopened = session.document
        #expect(reopened.planning == doc.planning)
        #expect(reopened.planning.scenarioRuns.first?.choices.map(\.optionId) == ["match"])
        library.close(slot.id)

        let data = try library.exportProfile(slot.id, includeCheckpoints: false, password: nil)
        let read = try Backup.read(data, password: nil, now: now)
        let entry = try #require(read.profiles.first)
        let restored = try library.restore(entry, mode: .asNewProfile(name: "Restored"))
        let restoredDoc = try library.open(restored.id).document
        #expect(restoredDoc.planning == doc.planning)
    }
}

@Suite("Progression")
struct ProgressionTests {
    @Test func pointsComeOnlyFromRecordedActivity() throws {
        let url = try #require(Bundle.module.url(forResource: "InitialState", withExtension: "json", subdirectory: "Fixtures"))
        var doc = try AppDocument(json: Data(contentsOf: url))
        let now = "2026-12-14T10:00:00.000Z"
        let base = Progression.summary(doc)
        doc.recordToolUse("loan", now: now)
        let afterTool = Progression.summary(doc)
        #expect(afterTool.points == base.points + 10 && afterTool.toolsUsed == base.toolsUsed + 1)
        let run = try doc.startScenario("unexpected-expense", now: now).get()
        _ = try doc.chooseInScenario(run.id, optionId: "savings", now: now).get()
        let unfinished = Progression.summary(doc)
        #expect(unfinished.scenariosCompleted == 0, "an unfinished scenario earns nothing")
        _ = try doc.chooseInScenario(run.id, optionId: "300", now: now).get()
        let done = Progression.summary(doc)
        let met = ScenarioEngine.evaluate(doc.scenarioRun(run.id)!, in: ScenarioLibrary.definition("unexpected-expense")!).met
        #expect(done.scenariosCompleted == 1)
        #expect(done.points >= unfinished.points + 40 + met * 10)
        #expect(done.level == 1 + done.points / Progression.pointsPerLevel)
    }
}
