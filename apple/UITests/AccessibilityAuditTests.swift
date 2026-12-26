import XCTest

/// Xcode's automated accessibility audit (the checks Accessibility Inspector runs) on each main
/// screen, at the default text size, at the largest accessibility size (AX5) and in dark.
///
/// The test **fails** on problems that are unambiguous: an interactive element with no label at
/// all, a button or link smaller than the minimum tap target, a missing trait or action, or an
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

    private func audit(_ app: XCUIApplication, _ screen: String) throws {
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
            case .trait, .action, .elementDetection, .parentChild:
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
