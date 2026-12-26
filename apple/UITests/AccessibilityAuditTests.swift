import XCTest

/// Xcode's automated accessibility audit (the same checks as Accessibility Inspector) on each main
/// screen: missing labels, small hit areas, contrast, clipped text, traits and Dynamic Type support.
/// The large-text run starts the app at the largest accessibility text size (AX5).
///
/// This does not replace a VoiceOver walkthrough on a device (docs/release/v1-qa-report.md); it
/// catches regressions on every pull request.
@MainActor
final class AccessibilityAuditTests: XCTestCase {
    nonisolated override func setUp() {
        super.setUp()
        continueAfterFailure = true
    }

    func testMainScreensPassTheAccessibilityAudit() throws {
        try auditMainScreens(extra: [])
    }

    func testMainScreensPassTheAuditAtTheLargestTextSize() throws {
        try auditMainScreens(extra: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
    }

    func testDarkAppearancePassesTheAudit() throws {
        try auditMainScreens(extra: ["--ui-testing-appearance", "dark"])
    }

    private func auditMainScreens(extra: [String]) throws {
        let app = launchWithNewGame(#function + extra.joined(), extra: extra)
        try audit(app, "Home")
        for (section, marker) in [("Money", "Accounts"), ("Investing", "Synthetic market data"), ("Learn", "Learn"), ("Profile", "Appearance")] {
            open(app, section: section)
            XCTAssertTrue(find(app, marker), section)
            app.swipeDown()
            try audit(app, section)
        }
    }

    private func audit(_ app: XCUIApplication, _ screen: String) throws {
        try app.performAccessibilityAudit { issue in
            let element = issue.element.map { "\($0.elementType.rawValue) “\($0.label)” [\($0.identifier)]" } ?? "no element"
            print("AUDIT \(screen): \(issue.auditType) \(issue.compactDescription) — \(element)")
            return Self.isKnownSystemIssue(issue)
        }
    }

    /// Issues that come from system views the app does not draw (the tab bar's More list, the
    /// status bar) are ignored. Everything else fails the test.
    private static func isKnownSystemIssue(_ issue: XCUIAccessibilityAuditIssue) -> Bool {
        guard let element = issue.element else { return false }
        return element.elementType == .statusBar || element.identifier.hasPrefix("UITabBar")
    }
}
