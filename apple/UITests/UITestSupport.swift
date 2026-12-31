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
    /// Short, slow swipes so a row near the top isn't scrolled past; tries upwards too if needed.
    @discardableResult
    func reveal(_ app: XCUIApplication, _ element: XCUIElement) -> XCUIElement {
        if element.waitForExistence(timeout: 1), element.isHittable { return element }
        for _ in 0..<10 where !(element.exists && element.isHittable) { app.swipeUp(velocity: .slow) }
        for _ in 0..<12 where !(element.exists && element.isHittable) { app.swipeDown(velocity: .slow) }
        clearBottomBar(app, element)
        return element
    }

    /// On iOS 26 the iPad's bottom toolbar (the save status) floats over the list, so a row can be
    /// on screen, and reported hittable, while a tap on it lands on the toolbar. Drag such a row up
    /// into the clear part of the screen. A press-and-drag has no momentum, so the list is still
    /// when the next tap comes.
    func clearBottomBar(_ app: XCUIApplication, _ element: XCUIElement) {
        guard element.exists else { return }
        let window = app.windows.firstMatch.frame
        guard !window.isEmpty, element.frame.maxY > window.maxY - 140 else { return }
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.6))
        start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -260)))
    }

    /// The navigation back button (on iPad the first bar button can be the sidebar toggle).
    func goBack(_ app: XCUIApplication) {
        let back = app.navigationBars.buttons.matching(identifier: "BackButton").firstMatch
        if back.waitForExistence(timeout: 3) { back.tap(); return }
        app.navigationBars.buttons.element(boundBy: 0).tap()
    }

    /// Taps a control that opens a sheet or screen, and taps again once if the first tap landed
    /// while a list was still scrolling.
    func tap(_ element: XCUIElement, until opened: XCUIElement, timeout: TimeInterval = 4) {
        element.tap()
        if !opened.waitForExistence(timeout: timeout), element.exists, element.isHittable { element.tap() }
        XCTAssertTrue(opened.waitForExistence(timeout: timeout), "Tapping \(element) did not open \(opened)")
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
    /// Replaces a field's text. Taps at the field's trailing end first so the cursor is after the
    /// existing text (right-aligned form fields otherwise put it at the start). Where that tap still
    /// leaves the cursor at the start (seen with Xcode 27.3), the deletes remove nothing, so it
    /// selects all the text from the edit menu and types over it.
    @MainActor func clearAndType(_ text: String) {
        if hasText {
            coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.5)).tap()
            typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: currentText.count + 2))
            // The field's value can lag the deletes (seen on iPad), so give it a moment to read empty.
            if !becomesEmpty(within: 2) { selectAllText() }
        }
        typeText(text)
        XCTAssertEqual(value as? String, text, "The field doesn't hold only the typed text")
    }

    private var currentText: String { value as? String ?? "" }

    private var hasText: Bool {
        !currentText.isEmpty && currentText != placeholderValue
    }

    @MainActor private func becomesEmpty(within seconds: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(seconds)
        while hasText {
            if Date() > deadline { return false }
            Thread.sleep(forTimeInterval: 0.2)
        }
        return true
    }

    /// Selects the field's whole text from the edit menu, so the next typing replaces it. An empty
    /// field offers no Select All, so if the field reads empty by then there's nothing to select.
    @MainActor private func selectAllText() {
        let selectAll = XCUIApplication().menuItems["Select All"]
        press(forDuration: 0.8)
        if !selectAll.waitForExistence(timeout: 2) { tap() }
        if selectAll.waitForExistence(timeout: 3) {
            selectAll.tap()
        } else {
            XCTAssertFalse(hasText, "The old text is still there and the edit menu has no Select All")
        }
    }
}
