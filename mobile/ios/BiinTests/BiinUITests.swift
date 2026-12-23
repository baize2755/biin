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

    #if targetEnvironment(simulator)
    @MainActor
    func testNativeTabsOpenAProjectAndCreateALead() {
        let app = XCUIApplication()
        app.launchArguments = ["--native-sample", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
        app.launch()
        XCTAssertTrue(app.buttons["native-leads"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.webViews.firstMatch.exists)
        for label in ["总览", "项目", "日历", "流水", "我的"] {
            XCTAssertTrue(app.tabBars.buttons[label].exists)
        }
        app.tabBars.buttons["项目"].tap()
        let project = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "春日短片")).firstMatch
        XCTAssertTrue(project.waitForExistence(timeout: 5))
        project.tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "分镜讨论"))
            .firstMatch.waitForExistence(timeout: 5))
        app.tabBars.buttons["总览"].tap()
        app.buttons["native-leads"].tap()
        let create = app.buttons["native-create-leads"]
        XCTAssertTrue(create.waitForExistence(timeout: 5))
        create.tap()
        let title = app.descendants(matching: .any).matching(identifier: "native-editor-title").firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        let save = app.buttons["native-save"]
        XCTAssertFalse(save.isEnabled)
        title.tap()
        title.typeText("BIIN030")
        XCTAssertTrue(save.isEnabled)
        if !save.isHittable { app.swipeUp() }
        save.tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "BIIN030"))
            .firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(app.webViews.firstMatch.exists)
    }
    #endif
}
