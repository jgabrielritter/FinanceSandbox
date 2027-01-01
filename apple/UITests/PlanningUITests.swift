import XCTest

/// The planning screens end to end: a calculator, a scenario played to the end, a saved what-if
/// model, the health score, and Home customization, with the saved ones checked after a relaunch.
///
/// Expected figures come from the shared engine (`Growth.compound`), not from the screen:
/// $1,000 start, $200 a month, 6% compounded monthly, contributions at the end of each month,
/// is $95,718.37 after 20 years and $34,595.24 after 10.
@MainActor
final class PlanningUITests: XCTestCase {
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

    /// Opens a planning area from the Home card, which both iPhone and iPad have.
    private func openFromHome(_ app: XCUIApplication, _ identifier: String, title: String) {
        open(app, section: "Home")
        let link = reveal(app, app.descendants(matching: .any)[identifier].firstMatch)
        XCTAssertTrue(link.waitForExistence(timeout: 5), "No \(identifier) on Home")
        tap(link, until: app.navigationBars[title].firstMatch, timeout: 6)
    }

    func testCompoundInterestCalculatorUpdatesItsResult() {
        let app = launchWithNewGame(#function)
        openFromHome(app, "home.tools", title: "Financial Tools")
        let compound = reveal(app, app.descendants(matching: .any)["tools.compound"].firstMatch)
        XCTAssertTrue(compound.waitForExistence(timeout: 5))
        compound.tap()
        XCTAssertTrue(reveal(app, element(app, containing: "$95,718.37")).waitForExistence(timeout: 8), "20-year ending balance")

        let years = reveal(app, app.textFields["Years"].firstMatch)
        XCTAssertTrue(years.waitForExistence(timeout: 5))
        years.tap()
        years.clearAndType("10")
        if app.buttons["keyboard.done"].firstMatch.exists { app.buttons["keyboard.done"].firstMatch.tap() }
        XCTAssertTrue(reveal(app, element(app, containing: "$34,595.24")).waitForExistence(timeout: 8), "10-year ending balance")
    }

    func testScenarioPlayedToTheEndIsKeptAfterRelaunch() {
        let library = #function
        var app = launchWithNewGame(library)
        openFromHome(app, "home.scenarios", title: "Scenarios")
        let row = reveal(app, app.descendants(matching: .any)["scenario.first-job"].firstMatch)
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.tap()
        let start = reveal(app, app.buttons["scenario.start"].firstMatch)
        XCTAssertTrue(start.waitForExistence(timeout: 5))
        start.tap()
        for option in ["match", "balanced", "save"] {
            let button = reveal(app, app.buttons["scenario.option.\(option)"].firstMatch)
            XCTAssertTrue(button.waitForExistence(timeout: 5), "No option \(option)")
            button.tap()
        }
        XCTAssertTrue(reveal(app, element(app, containing: "objectives")).waitForExistence(timeout: 8), "Result card after the last decision")

        app = relaunchAndContinue(app, library: library)
        openFromHome(app, "home.scenarios", title: "Scenarios")
        let again = reveal(app, app.descendants(matching: .any)["scenario.first-job"].firstMatch)
        XCTAssertTrue(again.waitForExistence(timeout: 5))
        XCTAssertTrue(again.label.contains("Best"), again.label)
    }

    func testWhatIfModelFromTheSimulationIsSaved() {
        let library = #function
        var app = launchWithNewGame(library)
        openFromHome(app, "home.tools", title: "Financial Tools")
        let whatIf = reveal(app, app.descendants(matching: .any)["tools.whatIf"].firstMatch)
        XCTAssertTrue(whatIf.waitForExistence(timeout: 5))
        tap(whatIf, until: app.buttons["whatIf.newFromSandbox"].firstMatch)
        tap(app.buttons["whatIf.newFromSandbox"].firstMatch, until: app.textFields["whatIf.name"].firstMatch)
        let name = app.textFields["whatIf.name"].firstMatch
        name.tap()
        name.clearAndType("Plan A")
        app.buttons["whatIf.save"].firstMatch.tap()
        XCTAssertTrue(find(app, "Plan A", timeout: 8), "Saved model in the list")

        app = relaunchAndContinue(app, library: library)
        openFromHome(app, "home.tools", title: "Financial Tools")
        tap(reveal(app, app.descendants(matching: .any)["tools.whatIf"].firstMatch), until: app.buttons["whatIf.newFromSandbox"].firstMatch)
        XCTAssertTrue(find(app, "Plan A", timeout: 8), "Model still there after relaunch")
    }

    func testHealthScoreExplainsItsRules() {
        let app = launchWithNewGame(#function)
        open(app, section: "Home")
        let link = reveal(app, app.descendants(matching: .any)["home.healthScore"].firstMatch)
        XCTAssertTrue(link.waitForExistence(timeout: 5))
        link.tap()
        XCTAssertTrue(waitFor(app, containing: "Emergency savings"), "Factor list")
        XCTAssertTrue(waitFor(app, containing: "not a credit score"), "Disclaimer")
    }

    func testHidingAHomeCardIsKeptAfterRelaunch() {
        let library = #function
        var app = launchWithNewGame(library)
        open(app, section: "Home")
        XCTAssertTrue(reveal(app, app.descendants(matching: .any)["home.healthScore"].firstMatch).waitForExistence(timeout: 5))

        open(app, section: "Profile")
        let customize = reveal(app, app.buttons["settings.customizeHome"].firstMatch)
        XCTAssertTrue(customize.waitForExistence(timeout: 5))
        tap(customize, until: app.navigationBars["Customize Home"].firstMatch)
        let toggle = reveal(app, app.switches["Financial health score"].firstMatch)
        XCTAssertTrue(toggle.waitForExistence(timeout: 5))
        // The switch sits at the row's trailing edge; a tap on the label may not flip it.
        // The value can lag the tap, so wait for it before trying the other way to tap.
        let off = NSPredicate(format: "value == '0'")
        toggle.coordinate(withNormalizedOffset: CGVector(dx: 0.92, dy: 0.5)).tap()
        if XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: off, object: toggle)], timeout: 3) != .completed {
            toggle.switches.firstMatch.exists ? toggle.switches.firstMatch.tap() : toggle.tap()
        }
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: off, object: toggle)], timeout: 3), .completed, "The card's switch is off")
        app.navigationBars["Customize Home"].buttons["Save"].tap()

        app = relaunchAndContinue(app, library: library)
        open(app, section: "Home")
        for _ in 0..<6 { app.swipeUp() }
        XCTAssertFalse(app.descendants(matching: .any)["home.healthScore"].firstMatch.exists, "Hidden card is back after relaunch")
    }

    func testPathLessonCompletesOnTheRightAnswer() {
        let library = #function
        var app = launchWithNewGame(library)
        open(app, section: "Learn")
        let path = reveal(app, app.descendants(matching: .any)["path.taxes"].firstMatch)
        XCTAssertTrue(path.waitForExistence(timeout: 5), "Taxes path in Learn")
        tap(path, until: app.navigationBars["Taxes basics"].firstMatch)
        let lesson = app.descendants(matching: .any)["path.step.lesson:tax-brackets"].firstMatch
        tap(reveal(app, lesson), until: app.navigationBars["Brackets, marginal and effective rates"].firstMatch)
        reveal(app, app.buttons["pathLesson.option.0"].firstMatch).tap()
        XCTAssertTrue(waitFor(app, containing: "Not quite"), "Wrong answer feedback")
        reveal(app, app.buttons["pathLesson.option.1"].firstMatch).tap()
        XCTAssertTrue(waitFor(app, containing: "Correct."), "Right answer feedback")

        app = relaunchAndContinue(app, library: library)
        open(app, section: "Learn")
        let again = reveal(app, app.descendants(matching: .any)["path.taxes"].firstMatch)
        XCTAssertTrue(again.waitForExistence(timeout: 5))
        XCTAssertTrue(again.label.contains("1 of 5"), again.label)
    }

    func testLifeEventShowsItsImpact() {
        let app = launchWithNewGame(#function)
        openFromHome(app, "home.tools", title: "Financial Tools")
        tap(reveal(app, app.descendants(matching: .any)["tools.whatIf"].firstMatch), until: app.buttons["whatIf.newFromSandbox"].firstMatch)
        tap(app.buttons["whatIf.newFromSandbox"].firstMatch, until: app.textFields["whatIf.name"].firstMatch)
        let name = app.textFields["whatIf.name"].firstMatch
        name.tap()
        name.clearAndType("With a layoff")
        name.typeText("\n") // put the keyboard away so the menu opens on the first tap
        let add = reveal(app, app.buttons["whatIf.addEvent"].firstMatch)
        XCTAssertTrue(add.waitForExistence(timeout: 5))
        // Menu items show up as buttons or menu items depending on the OS version.
        let template = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Lose your job for 6 months")).firstMatch
        add.tap()
        if !template.waitForExistence(timeout: 4) { reveal(app, add).tap() }
        XCTAssertTrue(template.waitForExistence(timeout: 5), "Life event templates in the menu")
        template.tap()
        XCTAssertTrue(waitFor(app, containing: "No pay for 6 months"), "Event listed in the editor")
        app.buttons["whatIf.save"].firstMatch.tap()
        XCTAssertTrue(find(app, "With a layoff", timeout: 8))
        app.staticTexts["With a layoff"].firstMatch.tap()
        XCTAssertTrue(reveal(app, element(app, containing: "Compared with the same plan")).waitForExistence(timeout: 8), "Impact card")
    }
}
