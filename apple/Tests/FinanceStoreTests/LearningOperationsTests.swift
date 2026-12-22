import Foundation
import Testing
@testable import FinanceDomain
@testable import FinancePersistence
@testable import FinanceStore

/// The learning operations on a real starting document, saved and reopened through the
/// profile database. Mirrors the learning cases in `src/services/simulationApi.test.ts`.
@Suite("Learning operations")
struct LearningOperationsTests {
    let start: AppDocument
    init() throws {
        let url = try #require(Bundle.module.url(forResource: "InitialState", withExtension: "json", subdirectory: "Fixtures"))
        start = try AppDocument(json: Data(contentsOf: url))
    }

    @Test func lessonProgressKeepsTheFirstAnswer() throws {
        var doc = start
        try doc.startLesson("pf-gross-vs-net", now: "2026-12-14T10:00:00.000Z").get()
        let content = try #require(LearningCatalog.standard.content["pf-gross-vs-net"]?.check)
        let wrong = try #require(content.options.first { !$0.correct })
        let right = try #require(content.options.first { $0.correct })
        #expect(try doc.answerLessonCheck("pf-gross-vs-net", optionId: wrong.id, now: "t").get().correct == false)
        // A later, correct answer is practice: feedback, but the first answer stays as evidence.
        #expect(try doc.answerLessonCheck("pf-gross-vs-net", optionId: right.id, now: "t").get().correct == true)
        #expect(doc.learningState.lessons["pf-gross-vs-net"]?.checkAnswer == wrong.id)
        #expect(doc.learningState.lessons["pf-gross-vs-net"]?.checkCorrect == false)
        let audits = doc.audit.count
        try doc.completeLesson("pf-gross-vs-net", now: "2026-12-14T10:05:00.000Z").get()
        try doc.completeLesson("pf-gross-vs-net", now: "2026-12-14T10:09:00.000Z").get()
        #expect(doc.audit.count == audits + 1)
        #expect(doc.audit.last?.type == "lesson.completed")
        #expect(doc.learningState.lessons["pf-gross-vs-net"]?.completedAt == "2026-12-14T10:05:00.000Z")
        #expect(doc.learningState.lessons["pf-gross-vs-net"]?.startedAt == "2026-12-14T10:00:00.000Z")
        #expect(throws: DomainError.self) { var d = doc; try d.startLesson("no-such-lesson", now: "t").get() }
        #expect(throws: DomainError.self) { var d = doc; _ = try d.answerLessonCheck("pf-gross-vs-net", optionId: "zz", now: "t").get() }
    }

    @Test func milestonesAreRecordedOnce() {
        var doc = start
        let first = doc.recordMilestone(AppDocument.Milestone.firstBankingTransaction, now: "2026-12-14T10:00:00.000Z")
        let second = doc.recordMilestone(AppDocument.Milestone.firstBankingTransaction, now: "2026-12-14T11:00:00.000Z")
        #expect(first && !second)
        #expect(doc.learningState.milestones["first-banking-transaction"] == "2026-12-14T10:00:00.000Z")
    }

    @Test func submissionsAreNumberedReplaceTheDraftAndTouchOnlyChallengeAccounts() throws {
        var doc = start
        let profileBalances = doc.ledger.accounts.values.filter { $0.scope == .profile }.map { Ledger.balance(doc.ledger, $0.id) }
        let plan = PortfolioChallenge.Submission(allocations: ["SBXT": Cents(10_000_00), "SBXI": Cents(5_000_00), "SBXB": Cents(8_000_00)], dropResponse: "hold", answers: [:], rationale: "", hintsUsed: 0)
        let saved = try doc.saveExerciseDraft(.portfolio(plan), step: 1, maxStep: 2, startedAt: "2026-12-14T11:00:00.000Z", basedOnAttempt: nil, now: "2026-12-14T11:01:00.000Z").get()
        #expect(saved.changed)
        // Autosave with the same content does not rewrite the draft.
        let again = try doc.saveExerciseDraft(.portfolio(plan), step: 1, maxStep: 2, startedAt: "2026-12-14T11:00:00.000Z", basedOnAttempt: nil, now: "2026-12-14T11:02:00.000Z").get()
        #expect(!again.changed)
        #expect(again.draft.savedAt == "2026-12-14T11:01:00.000Z")

        let first = try doc.submitPortfolio(plan, startedAt: "2026-12-14T11:00:00.000Z", now: "2026-12-14T11:05:00.000Z").get()
        #expect(first.id == "attempt-inv-portfolio-exercise-1")
        #expect(first.challengeId == "ch-1-inv-portfolio-exercise")
        #expect(first.number == 1)
        #expect(doc.learningState.drafts.isEmpty)
        #expect(doc.audit.last?.type == "exercise.submitted")
        #expect(doc.audit.last?.summary == "Build a Diversified Portfolio attempt 1: \(first.evaluation.score)/100 (\(first.evaluation.level.rawValue))")
        let second = try doc.submitPortfolio(plan, startedAt: "2026-12-14T11:06:00.000Z", now: "2026-12-14T11:07:00.000Z").get()
        #expect(second.number == 2)
        // The same plan scores the same, and the learner's own accounts are untouched.
        #expect(second.evaluation == first.evaluation)
        #expect(doc.ledger.accounts.values.filter { $0.scope == .profile }.map { Ledger.balance(doc.ledger, $0.id) } == profileBalances)
        #expect(doc.ledger.accounts.keys.contains("ch-2-inv-portfolio-exercise:brokerage"))

        let paycheck = try doc.submitFirstPaycheck(FirstPaycheck.emptySubmission(), startedAt: "2026-12-14T11:10:00.000Z", now: "2026-12-14T11:11:00.000Z").get()
        #expect(paycheck.number == 1)
        let card = try doc.submitCardPaydown(CardPaydown.emptySubmission(), startedAt: "2026-12-14T11:12:00.000Z", now: "2026-12-14T11:13:00.000Z").get()
        #expect(card.number == 1)
        #expect(doc.learningState.attempts.count == 4)
        #expect(doc.learningState.attempts.allSatisfy { $0.detail != nil })
        #expect(Ledger.reconcile(doc.ledger).ok)
    }

    @Test func anInvalidSubmissionRecordsNothing() {
        var doc = start
        var bad = CardPaydown.emptySubmission()
        bad.buffer = Cents(-5)
        guard case .failure(let error) = doc.submitCardPaydown(bad, startedAt: "2026-12-14T11:00:00.000Z", now: "t") else { Issue.record("accepted"); return }
        #expect(error.code == .invalidAmount || error.code == .validation)
        #expect(doc == start)
    }

    @Test func discardAndStaleDraftsAreAudited() throws {
        var doc = start
        _ = try doc.saveExerciseDraft(.cardPaydown(CardPaydown.emptySubmission()), step: 0, maxStep: 0, startedAt: "2026-12-14T11:00:00.000Z", basedOnAttempt: nil, now: "2026-12-14T11:01:00.000Z").get()
        let discarded = doc.discardExerciseDraft(CardPaydown.exerciseId, now: "2026-12-14T11:02:00.000Z")
        let discardedAgain = doc.discardExerciseDraft(CardPaydown.exerciseId, now: "2026-12-14T11:03:00.000Z")
        #expect(discarded && !discardedAgain)
        #expect(doc.audit.last?.type == "exercise.draft-discarded")

        // A draft written for another version of the exercise is dropped on load, with an audit event.
        _ = try doc.saveExerciseDraft(.cardPaydown(CardPaydown.emptySubmission()), step: 0, maxStep: 0, startedAt: "2026-12-14T11:00:00.000Z", basedOnAttempt: nil, now: "2026-12-14T11:04:00.000Z").get()
        guard case .object(var learning)? = doc.raw["learning"], case .object(var drafts)? = learning["drafts"], case .object(var draft)? = drafts[CardPaydown.exerciseId] else {
            Issue.record("draft missing"); return
        }
        draft["exerciseVersion"] = .int(0)
        drafts[CardPaydown.exerciseId] = .object(draft)
        learning["drafts"] = .object(drafts)
        doc.raw["learning"] = .object(learning)
        #expect(doc.learningState.droppedDrafts == [CardPaydown.exerciseId])
        let dropped = doc.sanitizeLoadedDrafts(now: "2026-12-14T12:00:00.000Z")
        let droppedAgain = doc.sanitizeLoadedDrafts(now: "2026-12-14T12:00:00.000Z")
        #expect(dropped && !droppedAgain)
        #expect(doc.learningState.drafts.isEmpty)
        #expect(doc.audit.last?.summary == "Saved draft for pf-card-paydown-exercise no longer matched the exercise and was removed")
    }

    @Test func progressSurvivesSavingAndReopeningAProfile() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("learning-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let library = try ProfileLibrary(root: root)
        var doc = start
        try doc.completeLesson("pf-monthly-budget", now: "2026-12-14T10:00:00.000Z").get()
        _ = try doc.submitFirstPaycheck(FirstPaycheck.emptySubmission(), startedAt: "2026-12-14T11:00:00.000Z", now: "2026-12-14T11:01:00.000Z").get()
        let slot = try library.createProfile(name: "Learner", document: doc)
        library.close(slot.id)
        let reopened = try library.open(slot.id).document
        #expect(reopened.learningState == doc.learningState)
        #expect(LearningProgress.completedLessonCount(reopened.learningState) == 1)
        #expect(reopened.learningState.attempts.first?.detail != nil)
    }
}
