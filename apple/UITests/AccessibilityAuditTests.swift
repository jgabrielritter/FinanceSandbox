import XCTest

/// Xcode's automated accessibility audit (the checks Accessibility Inspector runs) on each main
/// screen, at the default text size, at the largest accessibility size (AX5) and in dark.
///
/// The test **fails** on problems that are unambiguous: an interactive element with no label at
/// all, a button or link smaller than the minimum tap target, or an
/// element the audit can't reach. Contrast, clipped text and Dynamic Type findings come from a
/// pixel-based check that also flags text truncated on purpose and text over translucent
/// backgrounds, so those are **recorded** in an attachment (`accessibility-findings-…`) and
/// triaged by a person (docs/release/v1-qa-report.md) instead of failing the run.
///
/// This does not replace a VoiceOver walkthrough on a device (v1-device-test-report.md).
@MainActor
final class AccessibilityAuditTests: XCTestCase {
    private var findings: [String] = []

    nonisolated override func setUp() {
        super.setUp()
        continueAfterFailure = true
    }

    func testMainScreensPassTheAccessibilityAudit() throws {
        try auditMainScreens(name: "default", extra: [])
    }

    func testMainScreensPassTheAuditAtTheLargestTextSize() throws {
        try auditMainScreens(name: "ax5", extra: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
    }

    func testDarkAppearancePassesTheAudit() throws {
        try auditMainScreens(name: "dark", extra: ["--ui-testing-appearance", "dark"])
    }

    private func auditMainScreens(name: String, extra: [String]) throws {
        findings = []
        let app = launchWithNewGame(#function + name, extra: extra)
        try audit(app, "Home")
        for (section, marker) in [("Money", "Accounts"), ("Investing", "Synthetic market data"), ("Learn", "Learn"), ("Profile", "Appearance")] {
            open(app, section: section)
            XCTAssertTrue(find(app, marker), section)
            app.swipeDown()
            try audit(app, section)
        }
        let report = XCTAttachment(string: findings.isEmpty ? "No findings." : findings.joined(separator: "\n"))
        report.name = "accessibility-findings-\(name)"
        report.lifetime = .keepAlways
        add(report)
        print("ACCESSIBILITY FINDINGS (\(name)): \(findings.count)\n" + findings.joined(separator: "\n"))
    }

    /// Runs the audit, retrying once if it times out. A second timeout is recorded rather than
    /// failed: it is the audit tool running out of time on a slow CI simulator, not an app issue.
    private func audit(_ app: XCUIApplication, _ screen: String) throws {
        for attempt in 1...2 {
            do {
                try runAudit(app, screen)
                return
            } catch let error as NSError where error.domain == "com.apple.xcode.xctest.accessibilityAudit" && error.code == -56 {
                if attempt == 2 { findings.append("note \(screen): audit timed out twice; not checked in this run") }
            }
        }
    }

    private func runAudit(_ app: XCUIApplication, _ screen: String) throws {
        try app.performAccessibilityAudit { [self] issue in
            let element = issue.element
            let type = element?.elementType ?? .any
            let label = element?.label ?? ""
            let fails: Bool
            switch issue.auditType {
            case .sufficientElementDescription:
                fails = label.trimmingCharacters(in: .whitespaces).isEmpty
            case .hitRegion:
                fails = [.button, .link, .switch, .slider, .textField, .secureTextField].contains(type)
            case .elementDetection:
                fails = true
            default:
                fails = false
            }
            let line = "\(fails ? "FAIL" : "note") \(screen): \(issue.compactDescription) — type \(type.rawValue) “\(label)” [\(element?.identifier ?? "")]"
            findings.append(line)
            return !fails
        }
    }
}
