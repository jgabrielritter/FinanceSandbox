import XCTest

/// The main things a learner does, end to end on a simulator, each checked against what the screen
/// shows afterwards and, where it matters, after the app is relaunched.
///
/// Starting figures come from the fictional starting scenario: Everyday Checking $2,079.79,
/// Sandbox Rewards Card $180.82 owed, take-home pay $2,011.87 every two weeks.
@MainActor
final class WorkflowUITests: XCTestCase {
    nonisolated override func setUp() {
        super.setUp()
        continueAfterFailure = false
    }

    nonisolated override func tearDown() {
        if (testRun?.totalFailureCount ?? 0) > 0 {
            let png = MainActor.assumeIsolated { XCUIScreen.main.screenshot().pngRepresentation }
            let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
            attachment.name = "failure-" + name.filter { $0.isLetter || $0.isNumber }
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        super.tearDown()
    }

    /// Plan a budget line, see it on the budget, and find it again after a relaunch.
    func testBudgetLineEditPersists() {
        let library = #function
        var app = launchWithNewGame(library)
        open(app, section: "Money")
        reveal(app, app.buttons["money.budget"].firstMatch).tap()
        let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Groceries")).firstMatch
        let groceries = reveal(app, row.waitForExistence(timeout: 3) ? row : app.staticTexts["Groceries"].firstMatch)
        XCTAssertTrue(groceries.waitForExistence(timeout: 5))
        let field = app.textFields["budget.planned"]
        tap(groceries, until: field)
        field.tap()
        field.clearAndType("432.10")
        XCTAssertTrue(app.buttons["keyboard.done"].firstMatch.exists, "Done button above the number pad")
        app.navigationBars.buttons["Save"].tap()
        XCTAssertTrue(waitFor(app, containing: "of $432.10"))

        app = relaunchAndContinue(app, library: library)
        open(app, section: "Money")
        reveal(app, app.buttons["money.budget"].firstMatch).tap()
        XCTAssertTrue(reveal(app, element(app, containing: "of $432.10")).waitForExistence(timeout: 5))
    }

    /// Pay $50 toward the card from checking: the card owes $50 less.
    func testCardPaymentLowersTheCardBalance() {
        let app = launchWithNewGame(#function)
        open(app, section: "Money")
        let card = reveal(app, app.buttons["account.pf:card"].firstMatch)
        XCTAssertTrue(card.waitForExistence(timeout: 5))
        XCTAssertTrue(card.label.contains("180.82"), card.label)
        app.buttons["Record"].firstMatch.tap()
        choose(app, picker: "transaction.kind", option: "Pay a card")
        let amount = app.textFields["transaction.amount"]
        XCTAssertTrue(amount.waitForExistence(timeout: 5))
        amount.tap()
        amount.typeText("50")
        app.buttons["keyboard.done"].firstMatch.tap()
        choose(app, picker: "transaction.from", option: "Everyday Checking")
        choose(app, picker: "transaction.to", option: "Sandbox Rewards Card")
        app.navigationBars.buttons["Review"].tap()
        let post = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Post $50.00")).firstMatch
        XCTAssertTrue(post.waitForExistence(timeout: 5))
        post.tap()
        let after = reveal(app, app.buttons["account.pf:card"].firstMatch)
        XCTAssertTrue(after.waitForExistence(timeout: 5))
        let predicate = NSPredicate(format: "label CONTAINS %@", "130.82")
        expectation(for: predicate, evaluatedWith: after)
        waitForExpectations(timeout: 8)
        XCTAssertTrue(reveal(app, app.buttons["account.pf:checking"].firstMatch).label.contains("2,029.79"))
    }

    /// Buy a hundredth of a share in the retirement plan, then sell it: the share count goes up and
    /// comes back to where it started.
    func testBuyThenSellReturnsToTheStartingShares() {
        let app = launchWithNewGame(#function)
        open(app, section: "Investing")
        let plan = app.buttons["Retirement plan"].firstMatch
        XCTAssertTrue(plan.waitForExistence(timeout: 5))
        plan.tap()
        let holding = element(app, containing: " shares")
        XCTAssertTrue(reveal(app, holding).waitForExistence(timeout: 5), "A holding row")
        let start = shares(in: holding.label)
        XCTAssertNotNil(start, holding.label)

        trade(app, holding: holding, side: "Buy", quantity: "0.01")
        let bought = element(app, containing: " shares")
        XCTAssertTrue(reveal(app, bought).waitForExistence(timeout: 5))
        XCTAssertEqual(shares(in: bought.label).map { ($0 - (start ?? 0)) * 10_000 }.map { $0.rounded() }, 100, bought.label)

        trade(app, holding: bought, side: "Sell", quantity: "0.01")
        let sold = element(app, containing: " shares")
        XCTAssertTrue(reveal(app, sold).waitForExistence(timeout: 5))
        XCTAssertEqual(shares(in: sold.label), start, sold.label)
    }

    /// Finish a lesson, see it marked complete, and still see it complete after a relaunch.
    func testLessonCompletionSurvivesRelaunch() {
        let library = #function
        var app = launchWithNewGame(library)
        open(app, section: "Learn")
        let lesson = reveal(app, app.buttons["lesson.pf-gross-vs-net"].firstMatch)
        XCTAssertTrue(lesson.waitForExistence(timeout: 5))
        XCTAssertTrue(shows(lesson, "Not started"), "\(lesson.label) \(String(describing: lesson.value))")
        lesson.tap()
        let completed = element(app, containing: "completed this lesson")
        tap(reveal(app, app.buttons["lesson.complete"].firstMatch), until: completed)

        app = relaunchAndContinue(app, library: library)
        open(app, section: "Learn")
        let again = reveal(app, app.buttons["lesson.pf-gross-vs-net"].firstMatch)
        XCTAssertTrue(again.waitForExistence(timeout: 5))
        XCTAssertTrue(shows(again, "Completed"), "\(again.label) \(String(describing: again.value))")
        again.tap()
        XCTAssertTrue(reveal(app, element(app, containing: "completed this lesson")).waitForExistence(timeout: 5))
    }

    /// Back up the profile with a password, then restore it as a second profile. The system Files
    /// picker is replaced by a scratch folder in Debug builds (`--ui-testing-backup-folder`); the
    /// export and restore screens, the encryption and the restore itself all run for real.
    func testEncryptedBackupExportsAndRestores() {
        let app = launchWithNewGame(#function, name: "Backup Source", extra: ["--ui-testing-backup-folder", "workflow"])
        open(app, section: "Profile")
        let password = app.secureTextFields["Password"]
        tap(reveal(app, app.buttons["Back up this profile…"].firstMatch), until: password)
        password.tap()
        password.typeText("practice-1234")
        let confirm = app.secureTextFields["Confirm password"]
        confirm.tap()
        confirm.typeText("practice-1234")
        app.navigationBars.buttons["Create file"].tap()
        XCTAssertTrue(app.navigationBars["Back up"].waitForNonExistence(timeout: 15), "Export sheet closes once the file is written")

        let backupPassword = app.secureTextFields["Backup password"]
        tap(reveal(app, app.buttons["Restore from a backup file…"].firstMatch), until: backupPassword)
        backupPassword.tap()
        backupPassword.typeText("practice-1234")
        app.navigationBars.buttons["Open"].tap()
        XCTAssertTrue(find(app, "Backup Source", timeout: 15))
        app.navigationBars.buttons["Restore"].tap()
        XCTAssertTrue(app.navigationBars["Restore backup"].waitForNonExistence(timeout: 10))
        // Home shows what was restored.
        open(app, section: "Home")
        XCTAssertTrue(waitFor(app, containing: "Restored Backup Source", timeout: 10))
    }

    /// Save a checkpoint, spend money, restore the checkpoint: net worth is back where it was.
    func testCheckpointRestoreUndoesLaterChanges() {
        let app = launchWithNewGame(#function)
        let netWorth = app.staticTexts["home.netWorth"]
        XCTAssertTrue(netWorth.waitForExistence(timeout: 5))
        let original = netWorth.label

        open(app, section: "Profile")
        tap(reveal(app, app.buttons["Checkpoints"].firstMatch), until: app.buttons["checkpoints.create"])
        app.buttons["checkpoints.create"].tap()
        let name = app.alerts.textFields.firstMatch
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.clearAndType("Before shopping")
        app.alerts.buttons["Save"].tap()
        XCTAssertTrue(waitFor(app, containing: "Before shopping"))

        open(app, section: "Home")
        app.buttons["New transaction"].firstMatch.tap()
        let amount = app.textFields["transaction.amount"]
        XCTAssertTrue(amount.waitForExistence(timeout: 5))
        amount.tap()
        amount.typeText("25")
        app.buttons["keyboard.done"].firstMatch.tap()
        choose(app, picker: "transaction.from", option: "Everyday Checking")
        let payee = app.textFields["Paid to"]
        reveal(app, payee).tap()
        payee.typeText("Corner store")
        app.navigationBars.buttons["Review"].tap()
        let post = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Post $25.00")).firstMatch
        XCTAssertTrue(post.waitForExistence(timeout: 5))
        post.tap()
        XCTAssertTrue(netWorth.waitForExistence(timeout: 5))
        expectation(for: NSPredicate(format: "label != %@", original), evaluatedWith: netWorth)
        waitForExpectations(timeout: 8)

        open(app, section: "Profile")
        // The Profile tab keeps the Checkpoints page it showed last time.
        if !app.buttons["checkpoints.create"].waitForExistence(timeout: 2) {
            tap(reveal(app, app.buttons["Checkpoints"].firstMatch), until: app.buttons["checkpoints.create"])
        }
        let row = element(app, containing: "Before shopping")
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.swipeLeft()
        app.buttons["Restore"].firstMatch.tap()
        let restore = app.navigationBars["Restore checkpoint?"].buttons["Restore"]
        XCTAssertTrue(restore.waitForExistence(timeout: 5))
        restore.tap()
        XCTAssertTrue(waitFor(app, containing: "balances reconcile", timeout: 10))

        open(app, section: "Home")
        XCTAssertTrue(netWorth.waitForExistence(timeout: 5))
        XCTAssertEqual(netWorth.label, original)
    }

    /// Add a savings goal, edit its target, then delete it.
    func testSavingsGoalCanBeAddedEditedAndDeleted() {
        let app = launchWithNewGame(#function)
        open(app, section: "Money")
        reveal(app, app.buttons["goal.add"].firstMatch).tap()
        let name = app.textFields["goal.name"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.tap()
        name.typeText("Summer trip")
        let target = app.textFields["goal.target"]
        target.tap()
        target.typeText("1500")
        app.navigationBars.buttons["goal.save"].firstMatch.tap()
        let row = app.buttons["goal.goal-custom-1"].firstMatch
        XCTAssertTrue(reveal(app, row).waitForExistence(timeout: 5))
        XCTAssertTrue(row.label.contains("Summer trip") && row.label.contains("1,500.00"), row.label)

        row.tap()
        let edit = app.textFields["goal.target"]
        XCTAssertTrue(edit.waitForExistence(timeout: 5))
        edit.tap()
        edit.clearAndType("2000")
        app.navigationBars.buttons["goal.save"].firstMatch.tap()
        expectation(for: NSPredicate(format: "label CONTAINS %@", "2,000.00"), evaluatedWith: row)
        waitForExpectations(timeout: 8)

        row.tap()
        reveal(app, app.buttons["goal.delete"].firstMatch).tap()
        let confirm = app.buttons["goal.delete.confirm"].firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 5))
        confirm.tap()
        XCTAssertTrue(row.waitForNonExistence(timeout: 8))
    }

    /// Change take-home pay; Money shows the new amount for the next paycheck.
    func testPaycheckChangeShowsOnMoney() {
        let app = launchWithNewGame(#function)
        open(app, section: "Money")
        let paycheck = reveal(app, app.buttons["money.paycheck"].firstMatch)
        XCTAssertTrue(paycheck.waitForExistence(timeout: 5))
        XCTAssertTrue(paycheck.label.contains("2,011.87"), paycheck.label)
        let amount = app.textFields["job.amount"]
        // Money now has one more row above, which can leave this one where a first tap lands while
        // the list is still settling; tap again once if the editor didn't open.
        tap(paycheck, until: amount, timeout: 5)
        amount.tap()
        amount.clearAndType("2400")
        app.navigationBars.buttons["job.save"].firstMatch.tap()
        XCTAssertTrue(waitFor(app, containing: "Your next paycheck on"))
        goBack(app)
        let after = reveal(app, app.buttons["money.paycheck"].firstMatch)
        expectation(for: NSPredicate(format: "label CONTAINS %@", "2,400.00"), evaluatedWith: after)
        waitForExpectations(timeout: 8)
    }

    // MARK: - Helpers

    private func trade(_ app: XCUIApplication, holding: XCUIElement, side: String, quantity: String) {
        holding.tap()
        let trade = app.buttons["security.trade"]
        XCTAssertTrue(trade.waitForExistence(timeout: 5))
        trade.tap()
        let sideButton = app.buttons[side].firstMatch
        XCTAssertTrue(sideButton.waitForExistence(timeout: 5))
        sideButton.tap()
        let field = app.textFields["ticket.quantity"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText(quantity)
        reveal(app, app.buttons["ticket.continue"]).tap()
        let confirm = app.buttons["confirm.button"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 5))
        reveal(app, confirm).tap()
        let portfolio = app.buttons["View portfolio"]
        XCTAssertTrue(portfolio.waitForExistence(timeout: 10))
        portfolio.tap()
        // Back from the asset's page to the plan's holdings.
        if app.buttons["security.trade"].waitForExistence(timeout: 3) { goBack(app) }
        XCTAssertTrue(app.buttons["Retirement plan"].firstMatch.waitForExistence(timeout: 5))
    }

    /// The share count in a holding row, for example "12.3456 shares".
    private func shares(in label: String) -> Double? {
        guard let range = label.range(of: #"[0-9][0-9,]*(\.[0-9]+)? shares"#, options: .regularExpression) else { return nil }
        return Double(label[range].replacingOccurrences(of: " shares", with: "").replacingOccurrences(of: ",", with: ""))
    }
}
