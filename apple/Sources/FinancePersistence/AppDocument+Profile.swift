import Foundation
import FinanceDomain

/// Profile, settings, first-run setup and custom budget categories on the save document, ported from
/// `completeOnboarding`, `skipOnboarding` and `createBudgetCategory` in `src/services/operations.ts`
/// and `updateSettings` / `updateProfile` in `src/services/simulationApi.ts`. The caller saves.
extension AppDocument {
    // MARK: Settings and profile

    /// Display preferences and learning options. Nothing is validated beyond the types, as on the web.
    public mutating func updateSettings(_ change: (inout Settings) -> Void) {
        change(&settings)
    }

    /// Name and experience level. Names are trimmed and must be 1–40 characters (UTF-16, as in JS).
    public mutating func updateProfile(displayName: String? = nil, experienceLevel: Profile.Experience? = nil) -> DomainResult<Void> {
        var next = profile
        if let displayName {
            let name = displayName.trimmingCharacters(in: .whitespacesAndNewlines)
            if name.utf16.count < 1 || name.utf16.count > 40 { return .failure(DomainError(.validation, "Display name must be 1–40 characters", field: "displayName")) }
            next.displayName = name
        }
        if let experienceLevel { next.experienceLevel = experienceLevel }
        profile = next
        return .success(())
    }

    // MARK: First-run setup

    public struct OnboardingInput: Hashable, Sendable {
        public var displayName: String
        public var experienceLevel: Profile.Experience
        public var focus: String
        public var mode: Settings.Mode
        public var emergencyFundTarget: Cents

        public init(displayName: String, experienceLevel: Profile.Experience, focus: String, mode: Settings.Mode, emergencyFundTarget: Cents) {
            self.displayName = displayName
            self.experienceLevel = experienceLevel
            self.focus = focus
            self.mode = mode
            self.emergencyFundTarget = emergencyFundTarget
        }
    }

    public static let emergencyGoalId = "goal-emergency"
    public static let emergencyTargetMin: Cents = 500_00
    public static let emergencyTargetMax: Cents = 100_000_00

    /// Whether first-run setup should be offered: it has been neither completed nor skipped.
    public var needsOnboarding: Bool { profile.onboarding == nil }

    /// Applies first-run choices in one step: profile, focus, learning mode and the emergency-fund goal.
    public mutating func completeOnboarding(_ input: OnboardingInput, now: String, catalog: LearningCatalog = .standard) -> DomainResult<Void> {
        let trimmed = input.displayName.trimmingCharacters(in: .whitespacesAndNewlines)
        let name = trimmed.isEmpty ? profile.displayName : trimmed
        if name.utf16.count > 40 { return .failure(DomainError(.validation, "Keep your name to 40 characters or fewer", field: "displayName")) }
        if catalog.focus(input.focus) == nil { return .failure(DomainError(.validation, "Choose what you want to focus on", field: "focus")) }
        let target = input.emergencyFundTarget
        if !target.isSafe || target < Self.emergencyTargetMin || target > Self.emergencyTargetMax {
            return .failure(DomainError(.invalidAmount, "Enter a target between $500 and $100,000", field: "emergencyFundTarget"))
        }
        goals = goals.map { g in
            var g = g
            if g.id == Self.emergencyGoalId { g.target = target }
            return g
        }
        profile.displayName = name
        profile.experienceLevel = input.experienceLevel
        profile.focus = input.focus
        profile.onboarding = Profile.Onboarding(status: .completed, at: now)
        settings.mode = input.mode
        appendAudit(at: now, type: "onboarding.completed", summary: "Setup completed: focus \(input.focus), \(input.mode.rawValue) mode, emergency-fund target \(target.rawValue) cents")
        return .success(())
    }

    /// Marks setup as skipped so it is not offered again; defaults are kept. Returns whether anything changed.
    @discardableResult
    public mutating func skipOnboarding(now: String) -> Bool {
        if profile.onboarding != nil { return false }
        profile.onboarding = Profile.Onboarding(status: .skipped, at: now)
        appendAudit(at: now, type: "onboarding.skipped", summary: "Setup skipped; defaults kept")
        return true
    }

    // MARK: Custom budget categories

    /// Creates a custom spending category backed by its own ledger expense account.
    public mutating func createBudgetCategory(name rawName: String, group: BudgetGroup, now: String) -> DomainResult<BudgetCategory> {
        guard group == .needs || group == .wants else { return .failure(DomainError(.validation, "Custom categories belong to needs or wants", field: "group")) }
        let name = rawName.trimmingCharacters(in: .whitespacesAndNewlines)
        if name.utf16.count < 2 { return .failure(DomainError(.validation, "Enter a category name of at least 2 characters", field: "name")) }
        if name.utf16.count > 40 { return .failure(DomainError(.validation, "Keep category names under 40 characters", field: "name")) }
        if budget.categories.contains(where: { $0.name.lowercased() == name.lowercased() }) {
            return .failure(DomainError(.validation, "A category with this name already exists", field: "name"))
        }
        let slug = Budgeting.slugify(name).isEmpty ? "category" : Budgeting.slugify(name)
        var id = "custom-\(slug)"
        var suffix = 2
        while budget.categories.contains(where: { $0.id == id }) { id = "custom-\(slug)-\(suffix)"; suffix += 1 }
        let accountId = "cat:\(id)"
        let account = Account(id: accountId, name: name, kind: .expense, scope: .system, openedOn: SimDate("2026-01-01"), category: id)
        switch Ledger.openAccount(ledger, account) {
        case .failure(let error): return .failure(error)
        case .success(let next):
            let category = BudgetCategory(id: id, name: name, group: group, target: BudgetTarget(.spending, accountId), builtIn: false)
            ledger = next
            budget.categories.append(category)
            appendAudit(at: now, type: "budget.category.created", summary: "Category “\(name)” created")
            return .success(category)
        }
    }
}
