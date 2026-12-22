import XCTest

final class BiinUITests: XCTestCase {
    @MainActor
    func testLaunchRejectsUntrustedOriginBeforeLoadingTheWorkspace() {
        let app = XCUIApplication()
        app.launchArguments = ["-biin.workspace-origin", "", "-biin.device-lock", "NO"]
        app.launch()

        let address = app.textFields["workspace-address"]
        let connect = app.buttons["workspace-connect"]
        XCTAssertTrue(address.waitForExistence(timeout: 8))
        XCTAssertFalse(connect.isEnabled)
        address.tap()
        address.typeText("http://127.0.0.1/ledger/")
        connect.tap()

        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 5))
        XCTAssertTrue(app.alerts.firstMatch.staticTexts.containing(
            NSPredicate(format: "label CONTAINS %@", "HTTPS 域名")).firstMatch.exists)
        XCTAssertFalse(app.webViews.firstMatch.exists)
    }
}
