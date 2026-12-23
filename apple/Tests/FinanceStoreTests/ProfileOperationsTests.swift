import Foundation
import Testing
@testable import FinanceDomain
@testable import FinancePersistence
@testable import FinanceStore

/// Settings, profile, first-run setup and custom categories on the real starting document. Mirrors
/// `completeOnboarding`, `skipOnboarding`, `createBudgetCategory` and `updateProfile` in the web app.
@Suite("Profile and setup operations")
struct ProfileOperationsTests {
    let start: AppDocument
    init() throws {
        let url = try #require(Bundle.module.url(forResource: "InitialState", withExtension: "json", subdirectory: "Fixtures"))
        start = try AppDocument(json: Data(contentsOf: url))
    }

    @Test func slugMatchesTheWebApp() {
        // Expected values printed by the TS `slugify` (`src/domain/budget/budget.ts`).
        let cases: [(String, String)] = [
            ("Pet care", "pet-care"), ("  Coffee & Snacks!! ", "coffee-snacks"), ("---", ""),
            ("Café Ünïcode", "caf-n-code"), (String(repeating: "a", count: 39) + " b c", String(repeating: "a", count: 39) + "-"),
            ("Gym/Fitness 2026", "gym-fitness-2026"), ("ÉCOLE", "cole"),
        ]
        for (name, slug) in cases { #expect(Budgeting.slugify(name) == slug, "\(name)") }
    }

    @Test func customCategoryOpensItsOwnExpenseAccount() throws {
        var doc = start
        let category = try doc.createBudgetCategory(name: "  Pet care ", group: .wants, now: "2026-12-14T10:00:00.000Z").get()
        #expect(category.id == "custom-pet-care")
        #expect(category.name == "Pet care")
        #expect(category.target == BudgetTarget(.spending, "cat:custom-pet-care"))
        #expect(!category.builtIn)
        let account = try #require(doc.ledger.accounts["cat:custom-pet-care"])
        #expect(account.kind == .expense && account.accountClass == .expense && account.scope == .system)
        #expect(account.category == "custom-pet-care")
        #expect(SystemAccounts.isSpendingCategory(account.id))
        #expect(doc.budget.categories.last == category)
        #expect(doc.audit.last?.type == "budget.category.created")
        #expect(doc.audit.last?.summary == "Category “Pet care” created")
        #expect(Ledger.reconcile(doc.ledger).ok)

        // Same name in another case is refused; a different name with the same slug gets a suffix.
        #expect(throws: DomainError.self) { var d = doc; _ = try d.createBudgetCategory(name: "PET CARE", group: .needs, now: "t").get() }
        let second = try doc.createBudgetCategory(name: "Pet-care", group: .needs, now: "t").get()
        #expect(second.id == "custom-pet-care-2")
        let symbols = try doc.createBudgetCategory(name: "!!", group: .needs, now: "t").get()
        #expect(symbols.id == "custom-category")
    }

    @Test func customCategoryValidation() {
        var doc = start
        let tooShort = doc.createBudgetCategory(name: " a ", group: .wants, now: "t")
        let tooLong = doc.createBudgetCategory(name: String(repeating: "x", count: 41), group: .wants, now: "t")
        let wrongGroup = doc.createBudgetCategory(name: "Emergency", group: .savings, now: "t")
        for result in [tooShort, tooLong, wrongGroup] {
            if case .success = result { Issue.record("expected a validation error") }
        }
        let builtIn = doc.budget.categories[0].name
        if case .success = doc.createBudgetCategory(name: builtIn.uppercased(), group: .needs, now: "t") { Issue.record("duplicate accepted") }
        #expect(doc == start)
    }

    @Test func onboardingAppliesEveryChoiceTogether() throws {
        var doc = start
        #expect(doc.needsOnboarding)
        let focus = try #require(LearningCatalog.standard.focusOptions.first).id
        try doc.completeOnboarding(.init(displayName: "  Sam ", experienceLevel: .intermediate, focus: focus, mode: .independent, emergencyFundTarget: 2_500_00), now: "2026-12-14T10:00:00.000Z").get()
        #expect(!doc.needsOnboarding)
        #expect(doc.profile.displayName == "Sam")
        #expect(doc.profile.experienceLevel == .intermediate)
        #expect(doc.profile.focus == focus)
        #expect(doc.profile.onboarding == Profile.Onboarding(status: .completed, at: "2026-12-14T10:00:00.000Z"))
        #expect(doc.settings.mode == .independent)
        #expect(doc.goals.first { $0.id == AppDocument.emergencyGoalId }?.target == 2_500_00)
        #expect(doc.audit.last?.summary == "Setup completed: focus \(focus), independent mode, emergency-fund target 250000 cents")
        // Skipping afterwards changes nothing.
        let skippedAgain = doc.skipOnboarding(now: "later")
        #expect(skippedAgain == false)
    }

    @Test func onboardingValidationAndSkip() throws {
        let focus = try #require(LearningCatalog.standard.focusOptions.first).id
        var doc = start
        let base = AppDocument.OnboardingInput(displayName: "", experienceLevel: .beginner, focus: focus, mode: .guided, emergencyFundTarget: 1_000_00)
        var badFocus = base; badFocus.focus = "nope"
        var low = base; low.emergencyFundTarget = 499_99
        var high = base; high.emergencyFundTarget = 100_000_01
        var longName = base; longName.displayName = String(repeating: "n", count: 41)
        for input in [badFocus, low, high, longName] {
            if case .success = doc.completeOnboarding(input, now: "t") { Issue.record("accepted \(input)") }
        }
        #expect(doc == start)
        // A blank name keeps the current one; bounds are inclusive.
        var edge = base; edge.emergencyFundTarget = AppDocument.emergencyTargetMax
        try doc.completeOnboarding(edge, now: "t").get()
        #expect(doc.profile.displayName == start.profile.displayName)

        var skipped = start
        let first = skipped.skipOnboarding(now: "2026-12-14T10:00:00.000Z")
        #expect(first)
        #expect(skipped.profile.onboarding?.status == .skipped)
        #expect(skipped.audit.last?.type == "onboarding.skipped")
        let second = skipped.skipOnboarding(now: "later")
        #expect(!second)
    }

    @Test func profileAndSettingsSurviveASaveAndReopen() throws {
        var doc = start
        try doc.updateProfile(displayName: "  Alex  ", experienceLevel: .advanced).get()
        doc.updateSettings { $0.theme = .dark; $0.motion = .reduce; $0.textSize = .larger; $0.confirmTransactions = false }
        _ = try doc.createBudgetCategory(name: "Pet care", group: .wants, now: "t").get()
        #expect(throws: DomainError.self) { var d = doc; try d.updateProfile(displayName: "   ").get() }
        #expect(throws: DomainError.self) { var d = doc; try d.updateProfile(displayName: String(repeating: "z", count: 41)).get() }

        let reread = try AppDocument(json: doc.encoded())
        #expect(reread.profile.displayName == "Alex")
        #expect(reread.profile.experienceLevel == .advanced)
        #expect(reread.settings == Settings(mode: .guided, motion: .reduce, theme: .dark, textSize: .larger, confirmTransactions: false))
        #expect(reread.budget.categories.contains { $0.id == "custom-pet-care" })
        #expect(reread.ledger.accounts["cat:custom-pet-care"] != nil)
    }

    @Test func aCategoryAddedAfterCreationIsSavedToTheProfileDatabase() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("profile-ops-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let library = try ProfileLibrary(root: root)
        let slot = try library.createProfile(name: "Learner", document: start)
        let session = try library.open(slot.id)
        var doc = session.document
        _ = try doc.createBudgetCategory(name: "Pet care", group: .wants, now: "2026-12-14T10:00:00.000Z").get()
        doc.updateSettings { $0.textSize = .large }
        doc.skipOnboarding(now: "2026-12-14T10:00:00.000Z")
        try session.save(doc)
        library.close(slot.id)
        let reopened = try library.open(slot.id).document
        #expect(reopened.ledger.accounts["cat:custom-pet-care"] == doc.ledger.accounts["cat:custom-pet-care"])
        #expect(reopened.budget.categories == doc.budget.categories)
        #expect(reopened.settings.textSize == .large)
        #expect(reopened.profile.onboarding?.status == .skipped)
    }
}
