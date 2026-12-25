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

    /// Keeps a screenshot of the screen a failed test ended on, so a CI failure can be looked at.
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

    private func launch(library: String, reset: Bool = true, extra: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["--ui-testing-library", library] + (reset ? ["--ui-testing-reset"] : []) + extra
        app.launch()
        return app
    }

    private func startNewGame(_ app: XCUIApplication, name: String = "UI Test Profile") {
        let newGame = app.buttons["start.newGame"]
        XCTAssertTrue(newGame.waitForExistence(timeout: 15))
        newGame.tap()
        let field = app.textFields["newGame.name"]
        // A cold simulator can drop the first tap while the app is still settling after launch.
        if !field.waitForExistence(timeout: 10), newGame.exists { newGame.tap() }
        XCTAssertTrue(field.waitForExistence(timeout: 10))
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
        // iPad in portrait keeps the sidebar hidden until it is shown.
        let row = app.descendants(matching: .any)["sidebar.\(section)"].firstMatch
        if !(row.waitForExistence(timeout: 2) && row.isHittable) {
            let toggle = app.buttons["ToggleSidebar"].exists ? app.buttons["ToggleSidebar"] : app.buttons["Show Sidebar"].firstMatch
            if toggle.exists { toggle.tap(); sleep(1) }
        }
        XCTAssertTrue(row.waitForExistence(timeout: 5), "No tab or sidebar row for \(section)")
        if row.isHittable { row.tap() } else { row.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
    }

    /// Waits for a text, scrolling down when it is further down a long screen. Case is ignored,
    /// because list section headers are read back in capitals.
    @discardableResult
    private func find(_ app: XCUIApplication, _ text: String, timeout: TimeInterval = 5) -> Bool {
        let element = app.staticTexts.matching(NSPredicate(format: "label ==[c] %@", text)).firstMatch
        if element.waitForExistence(timeout: timeout) { return true }
        for _ in 0..<8 {
            app.swipeUp()
            if element.exists { return true }
        }
        return false
    }

    /// Any element whose accessibility label contains the text (rows that combine several texts).
    private func element(_ app: XCUIApplication, containing text: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    /// A menu picker reports its choice in its label or its value, depending on the OS version.
    private func shows(_ element: XCUIElement, _ text: String) -> Bool {
        element.label.contains(text) || ((element.value as? String)?.contains(text) ?? false)
    }

    /// Scrolls until a control is on screen and can be tapped (below the fold or under the keyboard).
    @discardableResult
    private func reveal(_ app: XCUIApplication, _ element: XCUIElement) -> XCUIElement {
        for _ in 0..<8 where !(element.exists && element.isHittable) { app.swipeUp() }
        return element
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
        XCTAssertTrue(app.staticTexts["Simulated money"].firstMatch.waitForExistence(timeout: 5))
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
        open(app, section: "Profile")
        reveal(app, app.buttons["Checkpoints"].firstMatch).tap()
        app.buttons["checkpoints.create"].tap()
        let name = app.alerts.textFields.firstMatch
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.clearAndType("Before payday")
        app.alerts.buttons["Save"].tap()
        XCTAssertTrue(element(app, containing: "Before payday").waitForExistence(timeout: 5))
    }

    func testEverySectionOpens() {
        let app = launch(library: #function)
        startNewGame(app)
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        for (section, marker) in [("Investing", "Synthetic market data"), ("Money", "Accounts"), ("Learn", "Learn"), ("Profile", "Appearance"), ("Home", "Net worth")] {
            open(app, section: section)
            XCTAssertTrue(find(app, marker), section)
        }
    }

    /// Hide balances masks money on Home, survives a relaunch, and can be turned off again.
    func testHideBalancesMasksNetWorthAndPersists() {
        var app = launch(library: #function)
        startNewGame(app)
        let netWorth = app.staticTexts["home.netWorth"]
        XCTAssertTrue(netWorth.waitForExistence(timeout: 10))
        XCTAssertNotEqual(netWorth.label, "Hidden")

        app.buttons["Hide balances"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Show balances"].firstMatch.waitForExistence(timeout: 5))
        XCTAssertEqual(netWorth.label, "Hidden")

        app.terminate()
        app = launch(library: #function, reset: false)
        let again = app.staticTexts["home.netWorth"]
        if !again.waitForExistence(timeout: 10) { startNewGame(app) }
        XCTAssertTrue(again.waitForExistence(timeout: 10))
        XCTAssertEqual(again.label, "Hidden")

        app.buttons["Show balances"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Hide balances"].firstMatch.waitForExistence(timeout: 5))
        XCTAssertNotEqual(again.label, "Hidden")
    }

    /// Always Dark chosen in Profile is still chosen after the app restarts.
    func testAlwaysDarkPersistsAfterRelaunch() {
        let library = #function
        var app = launch(library: library)
        startNewGame(app, name: "Dark Check")
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        open(app, section: "Profile")
        let picker = reveal(app, app.buttons["settings.appearance"].firstMatch)
        XCTAssertTrue(picker.waitForExistence(timeout: 5))
        picker.tap()
        let dark = app.buttons["Always Dark"].firstMatch
        XCTAssertTrue(dark.waitForExistence(timeout: 5))
        dark.tap()
        XCTAssertTrue(shows(app.buttons["settings.appearance"].firstMatch, "Always Dark"))

        app.terminate()
        app = launch(library: library, reset: false)
        let continueButton = app.buttons["start.continue"]
        XCTAssertTrue(continueButton.waitForExistence(timeout: 10))
        continueButton.tap()
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        open(app, section: "Profile")
        let again = reveal(app, app.buttons["settings.appearance"].firstMatch)
        XCTAssertTrue(again.waitForExistence(timeout: 5))
        XCTAssertTrue(shows(again, "Always Dark"), "\(again.label) \(String(describing: again.value))")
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
        reveal(app, app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Build a budget")).firstMatch).tap()
        app.buttons["Continue"].tap()
        app.buttons["Continue"].tap()
        app.buttons["Finish setup"].tap()
        XCTAssertTrue(find(app, "Recommended first step"))
        app.buttons["Done"].tap()
        open(app, section: "Profile")
        let rerun = app.buttons["Run setup again"]
        XCTAssertTrue(rerun.waitForExistence(timeout: 5) || reveal(app, rerun).exists)
    }

    func testRecordingAPurchaseNeedsAValidAmount() {
        let app = launch(library: #function)
        startNewGame(app)
        app.buttons["New transaction"].firstMatch.tap()
        let amount = app.textFields["transaction.amount"]
        XCTAssertTrue(amount.waitForExistence(timeout: 5))
        amount.tap()
        amount.typeText("12.345")
        app.buttons["Review"].tap()
        XCTAssertTrue(element(app, containing: "with at most two decimal places").waitForExistence(timeout: 5))
    }

    /// Saves a screenshot of each main screen to the test results, so the app can be looked at
    /// without building it. CI exports these from the result bundle.
    func testCaptureMainScreens() {
        captureMainScreens(prefix: "")
    }

    /// The same screens in the premium dark appearance with the default green accent.
    func testCaptureMainScreensDark() {
        captureMainScreens(prefix: "dark-", extra: ["--ui-testing-appearance", "dark"])
    }

    /// Dark with another accent, to check accents on the black canvas.
    func testCaptureDarkWithPurpleAccent() {
        let app = launch(library: #function, extra: ["--ui-testing-appearance", "dark", "--ui-testing-accent", "electricPurple"])
        startNewGame(app, name: "Accent Profile")
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        sleep(1)
        snapshot(app, "12-dark-purple-home")
        open(app, section: "Profile")
        XCTAssertTrue(find(app, "Appearance"))
        sleep(1)
        snapshot(app, "13-dark-purple-profile")
    }

    private func captureMainScreens(prefix: String, extra: [String] = []) {
        let app = launch(library: #function + prefix, extra: extra)
        XCTAssertTrue(app.buttons["start.newGame"].waitForExistence(timeout: 10))
        snapshot(app, "01-\(prefix)start")
        startNewGame(app, name: "Screenshot Profile")
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        sleep(1)
        snapshot(app, "02-\(prefix)home")
        for (index, (section, marker)) in [("Investing", "Synthetic market data"), ("Money", "Accounts"), ("Learn", "Learn"), ("Profile", "Appearance")].enumerated() {
            open(app, section: section)
            XCTAssertTrue(app.navigationBars.firstMatch.waitForExistence(timeout: 5), section)
            sleep(1)
            snapshot(app, String(format: "%02d-%@%@", index + 3, prefix, section.lowercased()))
            XCTAssertTrue(find(app, marker), section)
        }
    }

    /// Investing flow: retirement plan holdings, an asset's detail page, the order ticket, the
    /// review with the swipe confirmation, and the result. Screenshots of each step.
    func testCaptureInvestingFlow() {
        captureInvestingFlow(prefix: "")
    }

    /// The investing flow in dark: asset detail, ticket, review and result on the black canvas.
    func testCaptureInvestingFlowDark() {
        captureInvestingFlow(prefix: "dark-", extra: ["--ui-testing-appearance", "dark"])
    }

    private func captureInvestingFlow(prefix: String, extra: [String] = []) {
        let app = launch(library: #function + prefix, extra: extra)
        startNewGame(app, name: "Trading Profile")
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        open(app, section: "Investing")
        let plan = app.buttons["Retirement plan"].firstMatch
        XCTAssertTrue(plan.waitForExistence(timeout: 5))
        plan.tap()
        sleep(1)
        snapshot(app, "07-\(prefix)investing-plan")
        let holding = element(app, containing: " shares")
        XCTAssertTrue(reveal(app, holding).waitForExistence(timeout: 5), "A holding row")
        holding.tap()
        let trade = app.buttons["security.trade"]
        XCTAssertTrue(trade.waitForExistence(timeout: 5))
        sleep(1)
        snapshot(app, "08-\(prefix)asset-detail")
        trade.tap()
        let sell = app.buttons["Sell"].firstMatch
        XCTAssertTrue(sell.waitForExistence(timeout: 5))
        sell.tap()
        let quantity = app.textFields["ticket.quantity"]
        XCTAssertTrue(quantity.waitForExistence(timeout: 5))
        quantity.tap()
        quantity.typeText("0.1")
        snapshot(app, "09-\(prefix)order-ticket")
        reveal(app, app.buttons["ticket.continue"]).tap()
        let confirm = app.buttons["confirm.button"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 5))
        snapshot(app, "10-\(prefix)order-review")
        reveal(app, confirm).tap()
        XCTAssertTrue(app.buttons["View portfolio"].waitForExistence(timeout: 10))
        sleep(1)
        snapshot(app, "11-\(prefix)order-result")
    }

    /// The order ticket explains a quantity it can't use and keeps the entry.
    func testOrderTicketValidatesQuantity() {
        let app = launch(library: #function)
        startNewGame(app)
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        let buy = app.buttons["Buy"].firstMatch
        XCTAssertTrue(buy.waitForExistence(timeout: 5))
        buy.tap()
        let quantity = app.textFields["ticket.quantity"]
        XCTAssertTrue(quantity.waitForExistence(timeout: 5))
        quantity.tap()
        quantity.typeText("abc")
        reveal(app, app.buttons["ticket.continue"]).tap()
        XCTAssertTrue(element(app, containing: "Enter a valid quantity to continue.").waitForExistence(timeout: 5))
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
