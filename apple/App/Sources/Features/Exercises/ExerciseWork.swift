import Foundation
import Observation
import FinanceDomain
import FinancePersistence

/// The working state of a multi-step exercise: the plan, the learner's place, the attempt being
/// viewed and the draft that is autosaved as they work. Ported from
/// `src/features/challenges/useExerciseDraft.ts`. Drafts go through `AppModel` like every other
/// change; this type only decides when to save.
@MainActor @Observable
final class ExerciseWork<Plan: Hashable & Sendable> {
    /// Wait this long after the last change before saving the draft.
    static var autosaveDelay: Duration { .milliseconds(600) }

    struct ReplaceRequest: Identifiable {
        let id = UUID()
        let title: String
        let confirmLabel: String
        let action: () -> Void
    }

    let exerciseId: String
    let steps: [String]
    let reviseStep: Int
    private let empty: () -> Plan
    private let wrap: (Plan) -> ExerciseDraft.Plan
    private let model: AppModel

    private(set) var plan: Plan
    private(set) var step: Int
    private(set) var maxStep: Int
    private(set) var startedAt: String
    private(set) var basedOnAttempt: Int?
    /// True once there is work worth keeping: a restored draft, or any change to the plan.
    private(set) var editing: Bool
    /// The draft found when the screen opened, shown until the learner continues or starts over.
    var restored: ExerciseDraft?
    var draftError: String?
    var viewing: ExerciseAttempt?
    var replaceRequest: ReplaceRequest?
    private(set) var unsaved = false
    /// Counts successful submissions, for the completion haptic and announcement.
    private(set) var completions = 0
    private var saveTask: Task<Void, Never>?
    private var submitting = false

    var lastStep: Int { steps.count - 1 }
    var storedDraft: ExerciseDraft? { model.learning.drafts[exerciseId] }

    init(model: AppModel, exerciseId: String, steps: [String], reviseStep: Int, empty: @escaping () -> Plan,
         wrap: @escaping (Plan) -> ExerciseDraft.Plan, unwrap: (ExerciseDraft.Plan) -> Plan?) {
        self.model = model
        self.exerciseId = exerciseId
        self.steps = steps
        self.reviseStep = reviseStep
        self.empty = empty
        self.wrap = wrap
        let last = steps.count - 1
        if let draft = model.learning.drafts[exerciseId], let plan = unwrap(draft.submission) {
            self.plan = plan
            step = min(max(draft.step, 0), last)
            maxStep = min(max(max(draft.step, draft.maxStep), 0), last)
            startedAt = draft.startedAt
            basedOnAttempt = draft.basedOnAttempt
            editing = true
            restored = draft
        } else {
            plan = empty()
            step = 0
            maxStep = 0
            startedAt = ISO8601.now()
            basedOnAttempt = nil
            editing = false
        }
    }

    /// Changes the plan and schedules an autosave.
    func update(_ change: (inout Plan) -> Void) {
        var next = plan
        change(&next)
        guard next != plan else { return }
        plan = next
        editing = true
        scheduleSave()
    }

    func go(_ target: Int) {
        step = min(max(target, 0), lastStep)
        maxStep = max(maxStep, step)
        restored = nil
        if editing { scheduleSave() }
    }

    private func scheduleSave() {
        guard editing, viewing == nil, !submitting else { return }
        unsaved = true
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(for: Self.autosaveDelay)
            guard !Task.isCancelled else { return }
            self?.saveNow()
        }
    }

    /// Saves straight away (when the screen closes, or before viewing an attempt).
    func saveNow() {
        saveTask?.cancel()
        saveTask = nil
        guard editing, !submitting, unsaved || storedDraft == nil else { return }
        switch model.saveDraft(wrap(plan), step: step, maxStep: maxStep, startedAt: startedAt, basedOnAttempt: basedOnAttempt) {
        case .success: draftError = nil; unsaved = false
        case .failure(let error): draftError = error.message
        }
    }

    /// Submits the plan. On success the draft is gone (the operation removes it) and the attempt is shown.
    func submit(_ send: (Plan, String) -> DomainResult<ExerciseAttempt>) -> DomainResult<ExerciseAttempt> {
        // Stop autosave first: a save landing after the submission would bring the draft back.
        saveTask?.cancel()
        submitting = true
        let result = send(plan, startedAt)
        switch result {
        case .failure:
            submitting = false
            saveNow()
        case .success(let attempt):
            submitting = false
            editing = false
            unsaved = false
            restored = nil
            basedOnAttempt = nil
            viewing = attempt
            completions += 1
        }
        return result
    }

    /// Runs an action that replaces the current plan, asking first if an unsubmitted draft would be lost.
    private func replacingDraft(_ title: String, _ confirmLabel: String, _ action: @escaping () -> Void) {
        if storedDraft != nil || unsaved { replaceRequest = ReplaceRequest(title: title, confirmLabel: confirmLabel, action: action) } else { action() }
    }

    /// Starts a new attempt from an earlier attempt's plan ("Revise"), or from a blank plan ("Start over").
    private func retry(from attempt: ExerciseAttempt?, plan revised: Plan?) {
        saveTask?.cancel()
        submitting = false
        plan = revised ?? empty()
        startedAt = ISO8601.now()
        basedOnAttempt = attempt?.number
        viewing = nil
        restored = nil
        step = revised == nil ? 0 : reviseStep
        maxStep = revised == nil ? 0 : lastStep
        // A revision is saved straight away; a blank start becomes a draft at the first change.
        editing = revised != nil
        unsaved = revised != nil
        if revised == nil { model.discardDraft(exerciseId) } else { saveNow() }
    }

    func revise(_ attempt: ExerciseAttempt, plan revised: Plan) {
        replacingDraft("Replace your unsubmitted plan with attempt \(attempt.number)?", "Revise attempt \(attempt.number)") { [weak self] in
            self?.retry(from: attempt, plan: revised)
        }
    }

    func startOver() {
        replacingDraft("Discard your unsubmitted plan and start over?", "Discard and start over") { [weak self] in
            self?.retry(from: nil, plan: nil)
        }
    }

    func view(_ attempt: ExerciseAttempt) {
        saveNow()
        viewing = attempt
    }

    func backToDraft() { viewing = nil }
}
