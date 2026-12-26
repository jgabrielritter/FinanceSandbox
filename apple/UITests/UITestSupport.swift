import XCTest

/// Helpers shared by the UI test classes.
@MainActor
extension XCTestCase {
    func launch(library: String, reset: Bool = true, extra: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["--ui-testing-library", library] + (reset ? ["--ui-testing-reset"] : []) + extra
        app.launch()
        return app
    }

    func startNewGame(_ app: XCUIApplication, name: String = "UI Test Profile") {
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
    func open(_ app: XCUIApplication, section: String) {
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
    func find(_ app: XCUIApplication, _ text: String, timeout: TimeInterval = 5) -> Bool {
        let element = app.staticTexts.matching(NSPredicate(format: "label ==[c] %@", text)).firstMatch
        if element.waitForExistence(timeout: timeout) { return true }
        for _ in 0..<8 {
            app.swipeUp()
            if element.exists { return true }
        }
        return false
    }

    /// Any element whose accessibility label contains the text (rows that combine several texts).
    func element(_ app: XCUIApplication, containing text: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    /// A menu picker reports its choice in its label or its value, depending on the OS version.
    func shows(_ element: XCUIElement, _ text: String) -> Bool {
        element.label.contains(text) || ((element.value as? String)?.contains(text) ?? false)
    }

    /// Scrolls until a control is on screen and can be tapped (below the fold or under the keyboard).
    @discardableResult
    func reveal(_ app: XCUIApplication, _ element: XCUIElement) -> XCUIElement {
        for _ in 0..<8 where !(element.exists && element.isHittable) { app.swipeUp() }
        return element
    }

    func snapshot(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    /// Waits until an element whose label contains `text` exists (a combined row, a notice).
    @discardableResult
    func waitFor(_ app: XCUIApplication, containing text: String, timeout: TimeInterval = 8) -> Bool {
        element(app, containing: text).waitForExistence(timeout: timeout)
    }

    /// Picks an option from a menu-style picker in a form.
    func choose(_ app: XCUIApplication, picker identifier: String, option: String) {
        let picker = reveal(app, app.buttons[identifier].firstMatch)
        XCTAssertTrue(picker.waitForExistence(timeout: 5), "No picker \(identifier)")
        picker.tap()
        let item = app.buttons[option].firstMatch
        XCTAssertTrue(item.waitForExistence(timeout: 5), "No option \(option) in \(identifier)")
        item.tap()
    }

    /// Opens the app on Home with a fresh profile.
    func launchWithNewGame(_ library: String, name: String = "UI Test Profile", extra: [String] = []) -> XCUIApplication {
        let app = launch(library: library, extra: extra)
        startNewGame(app, name: name)
        XCTAssertTrue(app.staticTexts["Net worth"].waitForExistence(timeout: 10))
        return app
    }

    /// Relaunches on the same save library and continues the last profile.
    func relaunchAndContinue(_ app: XCUIApplication, library: String) -> XCUIApplication {
        app.terminate()
        let again = launch(library: library, reset: false)
        let continueButton = again.buttons["start.continue"]
        XCTAssertTrue(continueButton.waitForExistence(timeout: 10))
        continueButton.tap()
        XCTAssertTrue(again.staticTexts["Net worth"].waitForExistence(timeout: 10))
        return again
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
