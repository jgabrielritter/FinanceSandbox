import XCTest

/// End-to-end checks on a simulator or Mac. Run from Xcode or:
///   xcodebuild test -scheme FinanceSandbox -destination 'platform=iOS Simulator,name=iPhone 16'
///
/// Each test uses a scratch save library in the temporary folder (`--ui-testing-library`), so real
/// saves on the machine are never read or changed.
final class FinanceSandboxUITests: XCTestCase {
    override func setUp() {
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
    }

    private func open(_ app: XCUIApplication, section: String) {
        let tab = app.tabBars.buttons[section]
        if tab.exists { tab.tap() } else { app.buttons[section].firstMatch.tap() }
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
        for section in ["Accounts", "Budget", "Settings", "Overview"] {
            let tab = app.tabBars.buttons[section]
            if tab.exists {
                tab.tap()
                XCTAssertTrue(tab.isSelected, section)
            } else {
                // Regular width (iPad landscape, Mac) uses the sidebar instead of a tab bar.
                let row = app.buttons[section].firstMatch
                XCTAssertTrue(row.waitForExistence(timeout: 5), section)
                row.tap()
            }
        }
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

    func testLaunchPerformance() {
        measure(metrics: [XCTApplicationLaunchMetric()]) { XCUIApplication().launch() }
    }
}

extension XCUIElement {
    func clearAndType(_ text: String) {
        if let current = value as? String, !current.isEmpty {
            tap()
            typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count))
        }
        typeText(text)
    }
}
