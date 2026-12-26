import XCTest

/// Full-resolution screenshots for the App Store product page, taken from the real app on the
/// simulator CI picks for each required display size (6.9-inch iPhone, 13-inch iPad). CI keeps the
/// PNGs exactly as captured (no resizing) in the `app-store-screenshots` artifact, with the status
/// bar set to 9:41 and full battery. Names start with `appstore-` so they are kept apart from the
/// review screenshots of the other tests.
///
/// `--ui-testing-release-content` hides content that only debug builds list, so the screens match
/// what a release build shows.
@MainActor
final class AppStoreScreenshotTests: XCTestCase {
    nonisolated override func setUp() {
        super.setUp()
        continueAfterFailure = false
    }

    func testAppStoreScreenshotsLight() {
        capture(prefix: "light", extra: [])
    }

    func testAppStoreScreenshotsDark() {
        capture(prefix: "dark", extra: ["--ui-testing-appearance", "dark"])
    }

    private func capture(prefix: String, extra: [String]) {
        let app = launchWithNewGame(#function + prefix, name: "Alex", extra: ["--ui-testing-release-content"] + extra)
        sleep(1)
        keep(app, "appstore-\(prefix)-01-home")

        open(app, section: "Money")
        XCTAssertTrue(find(app, "Accounts"))
        app.swipeDown()
        sleep(1)
        keep(app, "appstore-\(prefix)-02-money")

        reveal(app, app.buttons["money.budget"].firstMatch).tap()
        XCTAssertTrue(app.buttons["budget.groceries"].firstMatch.waitForExistence(timeout: 5))
        sleep(1)
        keep(app, "appstore-\(prefix)-03-budget")

        open(app, section: "Investing")
        XCTAssertTrue(find(app, "Synthetic market data"))
        app.swipeDown()
        let plan = app.buttons["Retirement plan"].firstMatch
        if plan.waitForExistence(timeout: 5) { plan.tap() }
        sleep(1)
        keep(app, "appstore-\(prefix)-04-investing")

        let holding = element(app, containing: " shares")
        XCTAssertTrue(reveal(app, holding).waitForExistence(timeout: 5))
        holding.tap()
        let trade = app.buttons["security.trade"]
        XCTAssertTrue(trade.waitForExistence(timeout: 5))
        sleep(1)
        keep(app, "appstore-\(prefix)-05-asset")
        app.navigationBars.buttons.element(boundBy: 0).tap()

        open(app, section: "Learn")
        XCTAssertTrue(app.navigationBars["Learn"].waitForExistence(timeout: 5))
        sleep(1)
        keep(app, "appstore-\(prefix)-06-learn")

        let lesson = reveal(app, app.buttons["lesson.pf-gross-vs-net"].firstMatch)
        XCTAssertTrue(lesson.waitForExistence(timeout: 5))
        lesson.tap()
        sleep(1)
        keep(app, "appstore-\(prefix)-07-lesson")
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
