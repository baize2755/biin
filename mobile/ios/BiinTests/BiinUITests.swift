import XCTest

final class BiinUITests: XCTestCase {
    @MainActor
    func testOfflineAboutAndPolicyBeforeConnection() {
        let app = XCUIApplication()
        app.launchArguments = ["-biin.workspace-origin", "", "-biin.device-lock", "NO",
                               "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
        app.launch()
        let about = app.descendants(matching: .any).matching(identifier: "biin-about-link").firstMatch
        XCTAssertTrue(about.waitForExistence(timeout: 10))
        if !about.isHittable { app.swipeUp() }
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "biin-privacy-link").firstMatch.exists)
        about.tap()
        let developer = app.staticTexts["杭州推拉摇移文化传媒有限公司"]
        XCTAssertTrue(developer.waitForExistence(timeout: 5))
        let email = app.buttons["biin-copy-email"]
        XCTAssertTrue(email.label.contains("liutong@foomym.com"))
        email.tap()
        XCTAssertTrue(app.staticTexts["隐私联系邮箱 · 已复制"].waitForExistence(timeout: 3))
        let policy = app.descendants(matching: .any).matching(identifier: "biin-about-privacy").firstMatch
        if !policy.isHittable { app.swipeUp() }
        policy.tap()
        XCTAssertTrue(app.navigationBars["柏应隐私政策"].waitForExistence(timeout: 5))
        XCTAssertTrue(developer.exists)
        XCTAssertTrue(app.staticTexts["工作室与柏应分别处理什么"].exists)
        app.buttons["native-guide-settings"].tap()
        XCTAssertTrue(app.buttons["native-guide-close"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["native-guide-generate"].exists)
        app.buttons["native-guide-close"].tap()
        XCTAssertFalse(app.webViews.firstMatch.exists)
    }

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
    func testProfileOpensLocalPolicy() {
        let app = XCUIApplication()
        app.launchArguments = ["--native-sample", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
        app.launch()
        let profile = app.tabBars.buttons["我的"]
        XCTAssertTrue(profile.waitForExistence(timeout: 10))
        profile.tap()
        let info = app.descendants(matching: .any)
        XCTAssertTrue(info.matching(identifier: "biin-about-link").firstMatch.waitForExistence(timeout: 5))
        info.matching(identifier: "biin-privacy-link").firstMatch.tap()
        XCTAssertTrue(app.navigationBars["柏应隐私政策"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["杭州推拉摇移文化传媒有限公司"].exists)
        XCTAssertFalse(app.webViews.firstMatch.exists)
    }

    @MainActor
    func testLeadMaterialMatchAndFollowUp() {
        let app = XCUIApplication()
        app.launchArguments = ["--native-sample", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
        app.launch()
        func show(_ element: XCUIElement) {
            for _ in 0..<5 {
                if element.waitForExistence(timeout: 1), element.isHittable { return }
                app.swipeUp()
            }
            XCTAssertTrue(element.isHittable, "元素未能滚动至可操作位置")
        }
        func capture(_ name: String) {
            let image = XCTAttachment(screenshot: app.screenshot())
            image.name = name
            image.lifetime = .keepAlways
            add(image)
        }
        let create = app.buttons["native-quick-lead"]
        XCTAssertTrue(create.waitForExistence(timeout: 12))
        show(create)
        create.tap()
        let input = app.buttons["lead-material-type"]
        XCTAssertTrue(input.waitForExistence(timeout: 6))
        XCTAssertFalse(app.webViews.firstMatch.exists)
        capture("01-LeadCapture")
        input.tap()
        let text = app.descendants(matching: .any).matching(identifier: "lead-material-text").firstMatch
        XCTAssertTrue(text.waitForExistence(timeout: 4))
        text.tap()
        text.typeText("Brief 24000")
        let read = app.buttons["lead-material-recognize"]
        show(read)
        XCTAssertTrue(read.isEnabled)
        read.tap()
        capture("02-Review")
        let match = app.buttons["lead-append-match"]
        show(match)
        capture("02-Match")
        match.tap()
        XCTAssertTrue(app.navigationBars["追加跟进"].waitForExistence(timeout: 6))
        let fill = app.buttons["lead-fill-empty"]
        show(fill)
        fill.tap()
        let save = app.buttons["lead-save-confirm"]
        show(save)
        capture("03-FollowUp")
        XCTAssertTrue(save.isEnabled)
        save.tap()
        let confirm = app.alerts.buttons["确认"].firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 5))
        confirm.tap()
        let saved = app.buttons["native-view-saved-lead"]
        XCTAssertTrue(saved.waitForExistence(timeout: 8))
        show(saved)
        saved.tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "已跟进春季品牌提案"))
            .firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(app.webViews.firstMatch.exists)
    }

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
        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(app.tabBars.buttons["总览"].waitForExistence(timeout: 5))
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
    func testCollaborationInboxAndEntryButton() {
        let app = XCUIApplication()
        app.launchArguments = ["--native-sample", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["流水"].waitForExistence(timeout: 10))
        app.tabBars.buttons["流水"].tap()
        let add = app.buttons["native-entry-create"]
        XCTAssertTrue(add.waitForExistence(timeout: 5))
        XCTAssertTrue(add.isHittable)
        app.tabBars.buttons["我的"].tap()
        app.buttons["workspace-shortcut-opc-network"].tap()
        XCTAssertTrue(app.buttons["处理协作单"].waitForExistence(timeout: 5))
        app.segmentedControls.buttons["找伙伴"].tap()
        XCTAssertTrue(app.staticTexts["山海创意"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.webViews.firstMatch.exists)
        app.terminate()
        app.launchArguments.append("--sales-only")
        app.launch()
        app.tabBars.buttons["流水"].tap()
        let business = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "外景交通费")).firstMatch
        XCTAssertTrue(business.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["native-entry-create"].exists)
    }

    @MainActor
    func testNetworkRequiresInvitationAndContactDetailOpensHistory() {
        let app = XCUIApplication()
        app.launchArguments = ["--native-sample", "--unjoined", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["我的"].waitForExistence(timeout: 10))
        app.tabBars.buttons["我的"].tap()
        app.buttons["workspace-shortcut-opc-network"].tap()
        let invitation = app.buttons["已有邀请链接"]
        XCTAssertTrue(invitation.waitForExistence(timeout: 5))
        if !invitation.isHittable { app.swipeUp() }
        invitation.tap()
        let next = app.buttons["network-next"]
        XCTAssertTrue(next.waitForExistence(timeout: 5))
        XCTAssertFalse(next.isEnabled)
        XCTAssertFalse(app.buttons["network-confirm"].exists)
        app.navigationBars.buttons.firstMatch.tap()
        app.buttons["workspace-shortcut-contacts"].tap()
        let contact = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "云岚文化")).firstMatch
        XCTAssertTrue(contact.waitForExistence(timeout: 5))
        contact.tap()
        let report = app.buttons["native-contact-report"]
        XCTAssertTrue(report.waitForExistence(timeout: 5))
        report.tap()
        XCTAssertTrue(app.staticTexts["暂无已存报告"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["查询综合调查报告"].isEnabled)
        XCTAssertFalse(app.webViews.firstMatch.exists)
    }

    @MainActor
    func testContactReportShortcutOpensHistoryAndRespectsPermissions() {
        let app = XCUIApplication()
        app.launchArguments = ["--native-sample", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
        app.launch()
        let profile = app.tabBars.buttons["我的"]
        XCTAssertTrue(profile.waitForExistence(timeout: 10))
        profile.tap()
        app.buttons["workspace-shortcut-contacts"].tap()
        let detail = app.buttons["native-contact-open"]
        let shortcut = app.buttons["native-contact-report-shortcut"]
        XCTAssertTrue(detail.waitForExistence(timeout: 5))
        XCTAssertTrue(shortcut.isHittable)
        XCTAssertLessThanOrEqual(detail.frame.maxX, shortcut.frame.minX)
        shortcut.tap()
        XCTAssertTrue(app.staticTexts["暂无已存报告"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["查询综合调查报告"].isEnabled)
        XCTAssertFalse(app.buttons["native-contact-report"].exists)
        XCTAssertFalse(app.webViews.firstMatch.exists)
        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(detail.waitForExistence(timeout: 5))

        app.terminate()
        app.launchArguments.append("--sales-only")
        app.launch()
        XCTAssertTrue(profile.waitForExistence(timeout: 10))
        profile.tap()
        app.buttons["workspace-shortcut-contacts"].tap()
        XCTAssertTrue(detail.waitForExistence(timeout: 5))
        XCTAssertFalse(shortcut.exists)
        detail.tap()
        XCTAssertTrue(app.staticTexts["云岚文化"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["native-contact-report"].exists)
        XCTAssertFalse(app.webViews.firstMatch.exists)
    }

    @MainActor
    func testConversationAndShortNetwork() {
        let app = XCUIApplication()
        app.launchArguments = ["--native-sample", "--guide-sample", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
        app.launch()
        func capture(_ name: String) {
            let shot = XCTAttachment(screenshot: app.screenshot())
            shot.name = name
            shot.lifetime = .keepAlways
            add(shot)
        }
        let send = app.buttons["insight-send"]
        let input = app.descendants(matching: .any).matching(identifier: "insight-query").firstMatch
        XCTAssertTrue(send.waitForExistence(timeout: 14))
        XCTAssertTrue(input.waitForExistence(timeout: 4))
        let question = app.buttons["这个项目整体情况怎么样？"]
        XCTAssertTrue(question.waitForExistence(timeout: 5))
        XCTAssertTrue(question.isHittable)
        XCTAssertFalse(app.webViews.firstMatch.exists)
        capture("04-Ask")
        let home = send.frame.midY
        XCTAssertGreaterThan(home, app.frame.height * 0.55)
        question.tap()
        let narrative = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "三个节点")).firstMatch
        XCTAssertTrue(narrative.waitForExistence(timeout: 8))
        XCTAssertFalse(app.buttons["insight-toggle-facts"].exists)
        XCTAssertEqual(home, send.frame.midY, accuracy: 4)
        capture("05-Paragraph")
        input.tap()
        input.typeText("Payment")
        if app.keyboards.firstMatch.exists {
            XCTAssertLessThanOrEqual(send.frame.maxY, app.keyboards.firstMatch.frame.minY + 4)
        }
        XCTAssertTrue(send.isHittable)
        capture("06-Keyboard")
        send.tap()
        let toggle = app.buttons["insight-toggle-facts"]
        XCTAssertTrue(toggle.waitForExistence(timeout: 6))
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "已回复")).firstMatch.waitForExistence(timeout: 6))
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 6))
        capture("07-Highlights")
        if !toggle.isHittable { app.scrollViews["insight-feed"].firstMatch.swipeUp() }
        toggle.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "已签销售合同")).firstMatch.waitForExistence(timeout: 6))
        XCTAssertTrue(send.isHittable)
        app.terminate()
        app.launchArguments = ["--native-sample", "--empty-network", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
        app.launch()
        // The iPad floating tab strip exposes cells, whereas the iPhone tab bar exposes buttons.
        let profile = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "我的")).firstMatch
        XCTAssertTrue(profile.waitForExistence(timeout: 12))
        profile.tap()
        let network = app.descendants(matching: .any).matching(identifier: "workspace-shortcut-opc-network").firstMatch
        XCTAssertTrue(network.waitForExistence(timeout: 6))
        network.tap()
        let empty = app.staticTexts["还没有协作单"]
        XCTAssertTrue(empty.waitForExistence(timeout: 8))
        XCTAssertLessThan(empty.frame.midY, app.frame.height * 0.46)
        capture("08-ShortNetwork")
        XCTAssertTrue(app.buttons["找合作伙伴"].isHittable)
        app.buttons["找合作伙伴"].tap()
        XCTAssertTrue(app.staticTexts["山海创意"].waitForExistence(timeout: 5))
    }

    @MainActor
    func testProjectActionsAndOptInGuidance() {
        let app = XCUIApplication()
        app.launchArguments = ["--native-sample", "--projects-sample", "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"]
        app.launch()
        let add = app.buttons["native-project-create"]
        XCTAssertTrue(add.waitForExistence(timeout: 10))
        add.tap()
        XCTAssertTrue(app.textFields["项目名称"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.webViews.firstMatch.exists)
        app.buttons["取消"].tap()

        let project = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "春日短片")).firstMatch
        XCTAssertTrue(project.waitForExistence(timeout: 5))
        project.tap()
        let guide = app.buttons["native-guide-project"]
        XCTAssertTrue(guide.waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["native-project-lifecycle"].exists)
        XCTAssertTrue(app.buttons["native-project-contracts"].exists)
        XCTAssertTrue(app.buttons["native-project-more"].exists)
        guide.tap()
        XCTAssertTrue(app.buttons["insight-guide"].waitForExistence(timeout: 6))
        XCTAssertFalse(app.buttons["native-guide-generate"].exists)
        app.buttons["insight-guide"].tap()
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
