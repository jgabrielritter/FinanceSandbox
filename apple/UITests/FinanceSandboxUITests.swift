import XCTest

/// End-to-end checks on a simulator or Mac. Run from Xcode or:
///   xcodebuild test -scheme FinanceSandbox -destination 'platform=iOS Simulator,name=iPhone 16'
///
/// Each test uses a scratch save library in the temporary folder (`--ui-testing-library`), so real
/// saves on the machine are never read or changed.
@MainActor
final class FinanceSandboxUITests: XCTestCase {
    nonisolated override func setUp() {
        super.setUp()
        continueAfterFailure = false
    }

    private func launch(library: String, reset: Bool = true) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["--ui-testing-library", library] + (reset ? ["--ui-testing-reset"] : [])
        app.launch()
        return app
    }

    private func startNewGame(_ app: XCUIApplication, name: String = "UI Test Profile") {
        app.buttons["start.newGame"].tap()
        let field = app.textFields["newGame.name"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.clearAndType(name)
        app.buttons["newGame.start"].tap()
        // First-run setup opens over a new game; these tests keep the defaults.
        let skip = app.buttons["Skip setup"]
        if skip.waitForExistence(timeout: 5) { skip.tap() }
    }

    /// Opens a section from the tab bar (or its More list on iPhone) or the sidebar.
    private func open(_ app: XCUIApplication, section: String) {
        let tab = app.tabBars.buttons[section]
        if tab.exists { tab.tap(); return }
        let more = app.tabBars.buttons["More"]
        if more.exists {
            more.tap()
            app.staticTexts[section].firstMatch.tap()
            return
        }
        app.buttons[section].firstMatch.tap()
    }

    func testFirstLaunchShowsOnlyNewGameAndSettings() {
        let app = launch(library: #function)
        XCTAssertTrue(app.buttons["start.newGame"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["start.settings"].exists)
        XCTAssertFalse(app.buttons["start.continue"].exists)
        XCTAssertFalse(app.buttons["start.loadGame"].exists)
    }

    func testNewGameOpensTheSimulation() {
        let app = launch(library: #function)
        startNewGame(app)
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Simulated"].exists || app.otherElements["Simulated money"].exists)
    }

    func testProfileIsStillThereAfterRelaunch() {
        let library = #function
        var app = launch(library: library)
        startNewGame(app, name: "Relaunch Check")
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        app.terminate()
        app = launch(library: library, reset: false)
        let continueButton = app.buttons["start.continue"]
        XCTAssertTrue(continueButton.waitForExistence(timeout: 10))
        XCTAssertTrue(continueButton.label.contains("Relaunch Check"))
        continueButton.tap()
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
    }

    func testCheckpointCanBeSaved() {
        let app = launch(library: #function)
        startNewGame(app)
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        open(app, section: "Settings")
        app.buttons["Checkpoints"].firstMatch.tap()
        app.buttons["checkpoints.create"].tap()
        let name = app.alerts.textFields.firstMatch
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.clearAndType("Before payday")
        app.alerts.buttons["Save"].tap()
        XCTAssertTrue(app.staticTexts["Before payday"].waitForExistence(timeout: 5))
    }

    func testEverySectionOpens() {
        let app = launch(library: #function)
        startNewGame(app)
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        for (section, marker) in [("Learn", "Learn"), ("Accounts", "Accounts"), ("Budget", "Add a spending category"), ("Investing", "Synthetic market data"), ("Settings", "Display & accessibility"), ("Overview", "Net worth")] {
            open(app, section: section)
            XCTAssertTrue(app.staticTexts[marker].firstMatch.waitForExistence(timeout: 5), section)
        }
    }

    func testFirstRunSetupCanBeCompletedAndRunAgain() {
        let app = launch(library: #function)
        app.buttons["start.newGame"].tap()
        let field = app.textFields["newGame.name"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.clearAndType("Setup Test")
        app.buttons["newGame.start"].tap()
        XCTAssertTrue(app.buttons["Get started"].waitForExistence(timeout: 5))
        app.buttons["Get started"].tap()
        app.buttons["Continue"].tap()
        // Focus is required before continuing.
        app.buttons["Continue"].tap()
        XCTAssertTrue(app.staticTexts["Choose one to continue. You can change it later."].waitForExistence(timeout: 5))
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Build")).firstMatch.tap()
        app.buttons["Continue"].tap()
        app.buttons["Continue"].tap()
        app.buttons["Finish setup"].tap()
        XCTAssertTrue(app.staticTexts["Recommended first step"].waitForExistence(timeout: 5))
        app.buttons["Done"].tap()
        open(app, section: "Settings")
        XCTAssertTrue(app.buttons["Run setup again"].waitForExistence(timeout: 5))
    }

    func testRecordingAPurchaseNeedsAValidAmount() {
        let app = launch(library: #function)
        startNewGame(app)
        app.buttons["New transaction"].firstMatch.tap()
        let amount = app.textFields["Amount"]
        XCTAssertTrue(amount.waitForExistence(timeout: 5))
        amount.tap()
        amount.typeText("12.345")
        app.buttons["Review"].tap()
        XCTAssertTrue(app.staticTexts["Enter an amount greater than $0.00, with at most two decimal places"].waitForExistence(timeout: 5))
    }

    /// Saves a screenshot of each main screen to the test results, so the app can be looked at
    /// without building it. CI exports these from the result bundle.
    func testCaptureMainScreens() {
        let app = launch(library: #function)
        XCTAssertTrue(app.buttons["start.newGame"].waitForExistence(timeout: 10))
        snapshot(app, "01-start")
        startNewGame(app, name: "Screenshot Profile")
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        snapshot(app, "02-overview")
        for (index, (section, marker)) in [("Learn", "Learn"), ("Accounts", "Accounts"), ("Budget", "Add a spending category"), ("Investing", "Synthetic market data"), ("Settings", "Display & accessibility")].enumerated() {
            open(app, section: section)
            XCTAssertTrue(app.staticTexts[marker].firstMatch.waitForExistence(timeout: 5), section)
            snapshot(app, String(format: "%02d-%@", index + 3, section.lowercased()))
        }
    }

    private func snapshot(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func testLaunchPerformance() {
        measure(metrics: [XCTApplicationLaunchMetric()]) { MainActor.assumeIsolated { XCUIApplication().launch() } }
    }
}

extension XCUIElement {
    @MainActor func clearAndType(_ text: String) {
        if let current = value as? String, !current.isEmpty {
            tap()
            typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count))
        }
        typeText(text)
    }
}
