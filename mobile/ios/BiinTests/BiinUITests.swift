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
        XCTAssertTrue(app.buttons["native-quick-lead"].waitForExistence(timeout: 10))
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
        let create = app.buttons["native-quick-lead"]
        XCTAssertTrue(create.waitForExistence(timeout: 5))
        if !create.isHittable { app.swipeUp() }
        create.tap()
        let title = app.descendants(matching: .any).matching(identifier: "native-editor-title").firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        let save = app.buttons["native-save"]
        XCTAssertFalse(save.isEnabled)
        title.tap()
        title.typeText("BIIN035")
        XCTAssertTrue(save.isEnabled)
        if !save.isHittable { app.swipeUp() }
        save.tap()
        let saved = app.buttons["native-view-saved-lead"]
        XCTAssertTrue(saved.waitForExistence(timeout: 8))
        if !saved.isHittable { app.swipeUp() }
        saved.tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "BIIN035"))
            .firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(app.webViews.firstMatch.exists)
    }
    @MainActor
    func testOverviewWeatherBriefAndPermissions() {
        let app = XCUIApplication()
        app.launchArguments = ["--native-sample", "--large-money", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
        app.launch()
        let ask = app.buttons["native-ask-today"]
        XCTAssertTrue(ask.waitForExistence(timeout: 10))
        let amount = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "78,912,345,678,901.01")).firstMatch
        let eye = app.buttons["native-overview-privacy"]
        XCTAssertTrue(amount.exists)
        XCTAssertTrue(eye.waitForExistence(timeout: 5))
        eye.tap()
        XCTAssertTrue(amount.waitForNonExistence(timeout: 5))
        eye.tap()
        XCTAssertTrue(amount.waitForExistence(timeout: 5))
        ask.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "准备时间")).firstMatch.waitForExistence(timeout: 5))
        app.buttons["native-weather"].tap()
        let city = app.buttons["广州"]
        XCTAssertTrue(city.waitForExistence(timeout: 5))
        city.tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "小雨")).firstMatch.waitForExistence(timeout: 5))
        app.terminate()
        app.launchArguments.append("--sales-only")
        app.launch()
        XCTAssertTrue(app.buttons["native-weather"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["native-quick-lead"].exists)
        XCTAssertFalse(app.buttons["native-ask-today"].exists)
        XCTAssertFalse(app.staticTexts["经营情况"].exists)
    }

    @MainActor
    func testProjectActionsAndOptInGuidance() {
        let app = XCUIApplication()
        app.launchArguments = ["--native-sample", "--projects-sample", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
        app.launch()
        let add = app.buttons["native-project-create"]
        XCTAssertTrue(add.waitForExistence(timeout: 10))
        add.tap()
        XCTAssertTrue(app.alerts.firstMatch.staticTexts["create"].waitForExistence(timeout: 5))
        app.alerts.firstMatch.buttons["返回"].tap()

        let project = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "春日短片")).firstMatch
        XCTAssertTrue(project.waitForExistence(timeout: 5))
        project.tap()
        let guide = app.buttons["native-guide-project"]
        XCTAssertTrue(guide.waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["native-project-lifecycle"].exists)
        XCTAssertTrue(app.buttons["native-project-contracts"].exists)
        XCTAssertTrue(app.buttons["native-project-more"].exists)
        guide.tap()
        let generate = app.buttons["native-guide-generate"]
        XCTAssertTrue(generate.waitForExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "本周的交付节点")).firstMatch.exists)
        if !generate.isHittable { app.swipeUp() }
        generate.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "本周的交付节点"))
            .firstMatch.waitForExistence(timeout: 5))
        app.buttons["native-guide-close"].tap()
        let entry = app.buttons["native-project-entry"]
        XCTAssertTrue(entry.waitForExistence(timeout: 5))
        entry.tap()
        XCTAssertTrue(app.alerts.firstMatch.staticTexts["entry"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.webViews.firstMatch.exists)
    }
    #endif
}
