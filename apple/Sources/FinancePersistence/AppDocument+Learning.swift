import Foundation
import FinanceDomain

/// Learning operations on the save document, ported from the learning section of
/// `src/services/simulationApi.ts` and the draft helpers in `src/services/operations.ts`.
/// Each one changes the document in memory; the caller saves it. Audit text matches the web app.
extension AppDocument {
    /// Learning progress, attempts, milestones and drafts. Keys the Swift type does not model are kept.
    public var learningState: LearningState {
        get { (try? raw["learning"]?.decode(as: LearningState.self)) ?? .empty }
        set { raw["learning"] = (try? JSONValue.from(newValue)) ?? raw["learning"] }
    }

    static func error(_ code: DomainErrorCode, _ message: String) -> DomainError { DomainError(code, message) }

    /// Marks a lesson started. Starting it again changes nothing.
    public mutating func startLesson(_ lessonId: String, now: String, catalog: LearningCatalog = .standard) -> DomainResult<Void> {
        guard catalog.lesson(lessonId) != nil else { return .failure(Self.error(.notFound, "Lesson not found")) }
        var state = learningState
        guard state.lessons[lessonId] == nil else { return .success(()) }
        state.lessons[lessonId] = LessonProgress(status: .inProgress, startedAt: now)
        learningState = state
        return .success(())
    }

    /// Records the learner's answer to a lesson's knowledge check. The first answer is kept as
    /// evidence; later answers are practice and only return feedback.
    public mutating func answerLessonCheck(_ lessonId: String, optionId: String, now: String, catalog: LearningCatalog = .standard) -> DomainResult<(correct: Bool, feedback: String)> {
        guard let option = catalog.content[lessonId]?.check?.options.first(where: { $0.id == optionId }) else { return .failure(Self.error(.notFound, "Question not found")) }
        var state = learningState
        var progress = state.lessons[lessonId] ?? LessonProgress(status: .inProgress, startedAt: now)
        if (progress.checkAnswer ?? "").isEmpty {
            progress.checkAnswer = optionId
            progress.checkCorrect = option.correct
        }
        state.lessons[lessonId] = progress
        learningState = state
        return .success((option.correct, option.feedback))
    }

    public mutating func completeLesson(_ lessonId: String, now: String, catalog: LearningCatalog = .standard) -> DomainResult<Void> {
        guard catalog.lesson(lessonId) != nil else { return .failure(Self.error(.notFound, "Lesson not found")) }
        var state = learningState
        var progress = state.lessons[lessonId] ?? LessonProgress(status: .inProgress, startedAt: now)
        guard progress.status != .completed else { return .success(()) }
        progress.status = .completed
        progress.completedAt = now
        state.lessons[lessonId] = progress
        learningState = state
        appendAudit(at: now, type: "lesson.completed", summary: "Lesson \(lessonId) completed")
        return .success(())
    }

    /// Records a one-time learner event (e.g. "first-banking-transaction"). Returns false when it was already recorded.
    @discardableResult
    public mutating func recordMilestone(_ id: String, now: String) -> Bool {
        var state = learningState
        guard (state.milestones[id] ?? "").isEmpty else { return false }
        state.milestones[id] = now
        learningState = state
        return true
    }

    /// Milestones the web app records as the learner uses the simulators.
    public enum Milestone {
        public static let firstBankingTransaction = "first-banking-transaction"
        public static let firstInvestmentOrder = "first-investment-order"
        public static let budgetPlanned = "budget-planned"
        public static let viewedLedgerEntries = "viewed-ledger-entries"
    }

    /// Numbers the next attempt, runs `run` on the real ledger (challenge accounts only), records
    /// the attempt, removes the exercise's draft in the same change and audits it.
    struct Scored {
        var ledger: LedgerState
        var submission: JSONValue
        var evaluation: JSONValue
        var outcome: JSONValue
        var score: Int
        var maxScore: Int
        var level: MasteryLevel

        init<S: Encodable, E: Encodable, O: Encodable>(_ ledger: LedgerState, _ submission: S, _ evaluation: E, _ outcome: O, score: Int, maxScore: Int, level: MasteryLevel) throws {
            self.ledger = ledger
            self.submission = try JSONValue.from(submission)
            self.evaluation = try JSONValue.from(evaluation)
            self.outcome = try JSONValue.from(outcome)
            self.score = score; self.maxScore = maxScore; self.level = level
        }
    }

    static func scored(_ make: () throws -> Scored) -> DomainResult<Scored> {
        do { return .success(try make()) } catch { return .failure(Self.error(.invalidState, "The attempt could not be recorded")) }
    }

    mutating func submit(exerciseId: String, version: Int, title: String, startedAt: String, now: String, run: (LedgerState, String) -> DomainResult<Scored>) -> DomainResult<ExerciseAttempt> {
        var state = learningState
        let number = state.attempts(for: exerciseId).count + 1
        let challengeId = "ch-\(number)-\(exerciseId)"
        switch run(ledger, challengeId) {
        case .failure(let e): return .failure(e)
        case .success(let r):
            let attempt: ExerciseAttempt
            do {
                attempt = try ExerciseAttempt(id: "attempt-\(exerciseId)-\(number)", exerciseId: exerciseId, exerciseVersion: version, number: number,
                                              challengeId: challengeId, startedAt: startedAt, submittedAt: now, submission: r.submission, evaluation: r.evaluation, outcome: r.outcome)
            } catch {
                return .failure(Self.error(.invalidState, "The attempt could not be recorded"))
            }
            ledger = r.ledger
            state.attempts.append(attempt)
            state.drafts[exerciseId] = nil
            learningState = state
            appendAudit(at: now, type: "exercise.submitted", summary: "\(title) attempt \(number): \(r.score)/\(r.maxScore) (\(r.level.rawValue))")
            return .success(attempt)
        }
    }

    /// Simulates the month in fresh challenge accounts, evaluates it and records the attempt.
    public mutating func submitFirstPaycheck(_ submission: FirstPaycheck.Submission, startedAt: String, now: String) -> DomainResult<ExerciseAttempt> {
        submit(exerciseId: FirstPaycheck.exerciseId, version: FirstPaycheck.version, title: FirstPaycheck.title, startedAt: startedAt, now: now) { ledger, challengeId in
            guard let input = try? JSONValue.from(submission) else { return .failure(Self.error(.validation, "The plan is missing or unreadable")) }
            return FirstPaycheck.validate(input).flatMap { s in
                FirstPaycheck.simulate(ledger, s, challengeId: challengeId, recordedAt: now).flatMap { r in
                    let e = FirstPaycheck.evaluate(s, r.outcome)
                    return Self.scored { try Scored(r.ledger, s, e, r.outcome, score: e.score, maxScore: e.maxScore, level: e.level) }
                }
            }
        }
    }

    /// Runs three statement cycles in fresh challenge accounts, evaluates them and records the attempt.
    public mutating func submitCardPaydown(_ submission: CardPaydown.Submission, startedAt: String, now: String) -> DomainResult<ExerciseAttempt> {
        submit(exerciseId: CardPaydown.exerciseId, version: CardPaydown.version, title: CardPaydown.title, startedAt: startedAt, now: now) { ledger, challengeId in
            guard let input = try? JSONValue.from(submission) else { return .failure(Self.error(.validation, "The plan is missing or unreadable")) }
            return CardPaydown.validate(input).flatMap { s in
                CardPaydown.simulate(ledger, s, challengeId: challengeId, recordedAt: now).flatMap { r in
                    let e = CardPaydown.evaluate(s, r.outcome)
                    return Self.scored { try Scored(r.ledger, s, e, r.outcome, score: e.score, maxScore: e.maxScore, level: e.level) }
                }
            }
        }
    }

    /// Invests the plan in fresh challenge accounts, runs the scenario year, evaluates it and records the attempt.
    public mutating func submitPortfolio(_ submission: PortfolioChallenge.Submission, startedAt: String, now: String) -> DomainResult<ExerciseAttempt> {
        submit(exerciseId: PortfolioChallenge.exerciseId, version: PortfolioChallenge.version, title: PortfolioChallenge.title, startedAt: startedAt, now: now) { ledger, challengeId in
            guard let input = try? JSONValue.from(submission) else { return .failure(Self.error(.validation, "The plan is missing or unreadable")) }
            return PortfolioChallenge.validate(input).flatMap { s in
                PortfolioChallenge.simulate(ledger, s, challengeId: challengeId, recordedAt: now).flatMap { r in
                    let e = PortfolioChallenge.evaluate(s, r.outcome)
                    return Self.scored { try Scored(r.ledger, s, e, r.outcome, score: e.score, maxScore: e.maxScore, level: e.level) }
                }
            }
        }
    }

    /// Saves unsubmitted work. Validated like a submission (a portfolio draft may still add up to
    /// more than the money available); never posts to the ledger and is not audited. Returns
    /// `changed: false` when the content is unchanged, so autosave does not rewrite storage.
    public mutating func saveExerciseDraft(_ plan: ExerciseDraft.Plan, step: Int, maxStep: Int, startedAt: String, basedOnAttempt: Int?, now: String) -> DomainResult<(draft: ExerciseDraft, changed: Bool)> {
        switch Drafts.build(plan, step: step, maxStep: maxStep, startedAt: startedAt, basedOnAttempt: basedOnAttempt, savedAt: now) {
        case .failure(let e): return .failure(e)
        case .success(let built):
            var state = learningState
            if let existing = state.drafts[built.exerciseId], Drafts.sameContent(existing, built) { return .success((existing, false)) }
            state.drafts[built.exerciseId] = built
            learningState = state
            return .success((built, true))
        }
    }

    /// Deletes a saved draft when the learner starts over. Returns false when there was none.
    @discardableResult
    public mutating func discardExerciseDraft(_ exerciseId: String, now: String) -> Bool {
        var state = learningState
        guard state.drafts[exerciseId] != nil else { return false }
        state.drafts[exerciseId] = nil
        learningState = state
        appendAudit(at: now, type: "exercise.draft-discarded", summary: "Unsubmitted plan for \(exerciseId) discarded")
        return true
    }

    /// Re-checks drafts in loaded data and drops (and audits) any that no longer apply.
    /// Returns true when the document changed and should be saved.
    @discardableResult
    public mutating func sanitizeLoadedDrafts(now: String) -> Bool {
        let state = learningState
        guard !state.droppedDrafts.isEmpty else { return false }
        var clean = state
        clean.droppedDrafts = []
        learningState = clean
        appendAudit(at: now, type: "exercise.draft-dropped", summary: "Saved draft for \(state.droppedDrafts.joined(separator: ", ")) no longer matched the exercise and was removed")
        return true
    }
}
