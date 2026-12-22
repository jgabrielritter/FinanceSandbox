import XCTest

/// End-to-end checks on a simulator or Mac. Run from Xcode or:
///   xcodebuild test -scheme FinanceSandbox -destination 'platform=iOS Simulator,name=iPhone 16'
final class FinanceSandboxUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testOverviewShowsSimulatedNetWorth() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Simulated"].exists || app.otherElements["Simulated money"].exists)
    }

    func testEverySectionOpens() {
        let app = XCUIApplication()
        app.launch()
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
        let app = XCUIApplication()
        app.launch()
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
