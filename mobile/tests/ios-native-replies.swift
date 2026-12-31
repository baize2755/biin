import Foundation

/// Decode the same responses the Android view tests render, including dates over New Year.
@main
enum NativeReplyTests {
    // This fake is process-local; each cold start gets a new NativeSnapshots.
    // No fixture data is written to disk and no Apple framework is substituted in the app.
    private final class Shelf: RecentViewStore {
        var owner: String?
        var pages = LastPages()
        var onRead: (() -> Void)?
        var writes: [String] = []
        func containsViews() async -> Bool { !pages.isEmpty }
        func read(_ key: String, scope: String) async -> LastPage? {
            guard scope == owner else { erase(); return nil }
            let page = pages.read(key, at: Date())
            onRead?()
            return page
        }
        func replace(_ key: String, with page: LastPage?, scope: String) {
            if owner != scope { erase() }
            owner = scope
            pages.replace(key, with: page, at: Date())
            writes.append(key)
        }
        func erase() {
            owner = nil
            pages = LastPages()
        }
    }

    @MainActor private static func checkColdStart(_ home: WorkspaceReply) async throws {
        let scope = String(repeating: "a", count: 64)
        var owner = home
        owner.cacheScope = scope
        owner.base64 = "never-store-original-image"
        owner.text = "never-store-excerpt"
        owner.summary = "never-store-ai-text"
        let shelf = Shelf()
        let original = NativeSnapshots(vault: shelf)
        let live = NativeSnapshots(vault: shelf)
        let absent = await live.restore("calendar") { preconditionFailure("no disk entry") }
        precondition(absent == nil)
        for route in ["createEvent", "createLead", "tax", "network", "brief", "thumbnail", "drive"] {
            original.save(owner, route: route, month: "", id: "", bytes: 80)
        }
        precondition(shelf.writes.isEmpty)
        for route in ["overview", "calendar", "project", "projects", "entries", "contracts"] {
            original.save(owner, route: route, month: "2026-12", id: "project-A", bytes: 80)
        }
        precondition(shelf.writes.count == 6)
        original.clear(forget: false)
        precondition(original.read("calendar") == nil && !shelf.pages.isEmpty)
        let bytes = try JSONEncoder().encode(shelf.pages)
        let encoded = String(decoding: bytes, as: UTF8.self)
        for marker in ["never-store", "previewId", "revision", "canWrite", "cacheScope", "password", "cookie"] {
            precondition(!encoded.contains(marker), marker)
        }
        shelf.pages = try JSONDecoder().decode(LastPages.self, from: bytes)
        let cold = NativeSnapshots(vault: shelf)
        var checks = 0
        let restored = await cold.restore("overview:2026-12") { checks += 1; return owner }
        precondition(checks == 1 && restored?.reply.title == home.title)
        precondition(restored?.reply.canWrite == false && restored?.reply.revision == 0)
        precondition(restored?.reply.amountPreference == home.amountPreference)
        precondition(restored?.reply.canAsk == nil && restored?.reply.canRecord == nil)
        precondition(restored?.reply.items.first?.previewId == nil)
        for key in ["overview:2027-01", "project:project-B", "thumbnail:abc", "tax"] {
            let result = await cold.restore(key) { preconditionFailure("unexpected account lookup") }
            precondition(result == nil)
        }
        let openProject = await cold.restore("project:project-A") { preconditionFailure("duplicate account lookup") }
        precondition(openProject != nil)
        let today = Date()
        let last = LastPage(owner, at: today)
        let tomorrow = last.display(at: today.addingTimeInterval(86_400))
        precondition(tomorrow?.agenda?.count == home.agenda?.count && tomorrow != nil)
        precondition(tomorrow?.summary == nil && tomorrow?.greeting == nil)
        precondition(last.display(at: today.addingTimeInterval(3 * 86_400)) == nil)
        precondition(last.display(at: today.addingTimeInterval(-10)) == nil)
        var capacity = LastPages()
        for count in 0...8 {
            capacity.replace(String(count), with: LastPage(owner, at: today.addingTimeInterval(Double(count) - 10)), at: today)
        }
        precondition(capacity.read("0", at: today) == nil && capacity.read("8", at: today) != nil)
        capacity.prune(at: today.addingTimeInterval(3 * 86_400))
        precondition(capacity.isEmpty)

        for invalid in ["", "short", String(repeating: "f", count: 64), String(repeating: "A", count: 64)] {
            original.save(owner, route: "calendar", month: "", id: "", bytes: 80)
            var changed = owner
            changed.cacheScope = invalid
            let result = await NativeSnapshots(vault: shelf).restore("calendar") { changed }
            precondition(result == nil && shelf.pages.isEmpty)
        }
        original.save(owner, route: "calendar", month: "", id: "", bytes: 80)
        let noIdentity = await NativeSnapshots(vault: shelf).restore("calendar") { throw URLError(.timedOut) }
        precondition(noIdentity == nil && shelf.pages.isEmpty)
        original.save(owner, route: "calendar", month: "", id: "", bytes: 80)
        let signedOut = NativeSnapshots(vault: shelf)
        shelf.onRead = { signedOut.clear() }
        let revoked = await signedOut.restore("calendar") { owner }
        precondition(revoked == nil && shelf.pages.isEmpty)
        original.save(owner, route: "calendar", month: "", id: "", bytes: 80)
        shelf.onRead = { signedOut.save(owner, route: "calendar", month: "", id: "", bytes: 80) }
        let late = await signedOut.restore("calendar") { owner }
        precondition(late == nil && signedOut.read("calendar")?.title == home.title)
        shelf.onRead = nil
        signedOut.save(owner, route: "calendar", month: "", id: "", bytes: 900_000)
        precondition(signedOut.read("calendar") == nil && shelf.pages.isEmpty)
        print("PASS 72h cold views, narrow projection, account isolation, lock/logout, timeout, expiry and late replies")
    }

    @MainActor static func main() async throws {
        let data = FileHandle.standardInput.readDataToEndOfFile()
        let pages = try JSONDecoder().decode([String: WorkspaceReply].self, from: data)
        let question = try JSONDecoder().decode(InsightResult.self, from: Data(
            #"{"id":"turn","summary":"今天有 2 项安排。","choices":[{"label":"山野","text":"这个项目","projectId":"p1"}],"sources":[{"page":"network","label":"线索","id":"pitch-1","pitch":true},{"page":"tax","label":"催票清单","id":"evidence","month":"2026-12"},{"page":"calendar","label":"工作日历","id":"2026-12-02"}],"cards":[{"kind":"count","label":"已确认","detail":"今天","value":"2 项","tone":"ink"}],"running":true}"#.utf8))
        precondition(question.sources?.first?.destination == .networkPitches && question.choices?.first?.projectId == "p1")
        precondition(question.cards?.first?.value == "2 项")
        precondition(question.sources?.first?.target?.operation == "sharedPitch")
        precondition(question.sources?[1].target?.key == "2026-12")
        precondition(question.sources?.last?.target?.topic == .calendar)
        let origin = try JSONDecoder().decode(InsightResult.self, from: Data(
            #"{"sources":[{"page":"crm","id":"ld1","label":"线索","timeline":true},{"page":"projects","id":"p1","label":"项目详情"},{"page":"reports","label":"财务报表","month":"2026-11"},{"page":"entries","label":"流水","month":"2026-12","id":"p1"},{"page":"tax","label":"税务","month":"2026-12","id":"event"}]}"#.utf8))
        precondition(origin.sources?.compactMap { $0.target?.operation } == ["timeline","sourceProject","sourceReports","sourceEntries","sourceTax"])
        precondition(NativeSnapshots.key("insight", month: "", id: "turn") == nil)
        let snapshots = NativeSnapshots()
        let visibilityKey = "BIIN-insights-tests-" + UUID().uuidString
        defer { UserDefaults.standard.removeObject(forKey: visibilityKey) }
        var day = InsightTurn(id: "turn", query: "今天安排", result: question, amountPreference: visibilityKey)
        let next = InsightTurn(id: "money", query: "收入", result: question, amountPreference: visibilityKey)
        day.plain.toggle()
        snapshots.insights.keep([day,next])
        precondition(snapshots.insights.retrieve().map(\.plain) == [true,false])
        precondition(snapshots.insights.retrieve().count == 2)
        precondition(!next.hidden)
        UserDefaults.standard.set(true,forKey: visibilityKey)
        precondition(snapshots.insights.retrieve().allSatisfy(\.hidden))
        snapshots.clear()
        precondition(snapshots.insights.retrieve().isEmpty)
        let expected: Set<String> = [
            "overview", "network", "projects", "project", "calendar", "entries", "contacts", "leads",
            "tax", "contracts", "drive", "reimbursements", "createLead", "markTax", "taxCalendar",
            "billing", "createEvent", "readOnlyCalendar", "weather", "brief", "cities", "cacheIdentity"
        ]
        precondition(Set(pages.keys) == expected)
        guard let wallet = pages["billing"]?.billing else { preconditionFailure("missing service wallet") }
        precondition(wallet.paidAccess && wallet.rates.first?.value == "免费")
        precondition(wallet.balance == 1256 && wallet.ledger.first?.delta == -10)
        precondition(wallet.orders.first?.invoiceDescription == "请在原渠道申请开票。")
        precondition(wallet.choices.isEmpty && !NativeSnapshots.supportsDisk("billing"))
        guard let scope = pages["cacheIdentity"]?.cacheScope, scope.count == 64 else {
            preconditionFailure("missing owner scope")
        }
        for key in expected where NativeSnapshots.supportsDisk(key) {
            precondition(pages[key]?.cacheScope == scope, key)
        }
        precondition((pages["readOnlyCalendar"]?.cacheScope ?? "").isEmpty)
        for (name, page) in pages {
            precondition(page.ok && page.status == 200, name)
            precondition(page.items.allSatisfy { !$0.id.isEmpty && !$0.title.isEmpty }, name)
            precondition(Set(page.items.map(\.id)).count == page.items.count, name)
        }

        precondition(WorkspaceTab.allCases.map(\.title) == ["总览", "项目", "日历", "流水", "我的"])
        guard let selection = pages["tax"]?.taxCalendar else { preconditionFailure("missing calendar choices") }
        precondition(selection.enabled && selection.configured && selection.options.count == 9)
        precondition(selection.payload(enabled: true, selected: [], month: "2026-12", revision: 41) == nil)
        precondition(selection.payload(enabled: true, selected: ["wrong"], month: "2026-12", revision: 41) == nil)
        let disabled = selection.payload(enabled: false, selected: Set(selection.kinds), month: "2026-12", revision: 41)
        precondition(disabled?["kinds"] as? [String] == selection.kinds && disabled?["enabled"] as? Bool == false)
        precondition(disabled?["revision"] as? Int == 41)
        guard let home = pages["overview"] else { preconditionFailure("missing overview") }
        try await checkColdStart(home)
        var clock = 10.0
        let cache = NativeSnapshots { clock }
        cache.save(home, route: "overview", month: "2026-12", id: "", bytes: 128)
        precondition(cache.read("overview:2026-12")?.title == home.title)
        precondition(cache.read("overview:2027-01") == nil)
        precondition(NativeSnapshots.key("createEvent", month: "", id: "") == nil)
        clock += 181
        precondition(cache.read("overview:2026-12") == nil)
        cache.save(home, route: "calendar", month: "", id: "", bytes: 128)
        precondition(cache.read("calendar")?.ok == true)
        precondition(NativeSnapshots().read("calendar") == nil)
        cache.clear()
        precondition(cache.read("calendar") == nil)
        cache.save(home, route: "project", month: "", id: "test", bytes: 900_000)
        precondition(cache.read("project:test") == nil)
        precondition(home.dashboardAmounts.map(\.label) == [
            "本月客户实收", "本月供应商实付", "期末应收", "本月确认收入", "本月项目毛利", "期末银行账面"
        ])
        precondition(home.dashboardAmounts.map(\.value) == [
            "¥261,890.00", "¥151,745.29", "¥42,000.00", "¥168,000.00", "¥68,460.00", "¥281,630.00"
        ])
        precondition(home.canRecord == true && home.recentEntries?.first?.amount == "¥28.00")
        precondition(pages["entries"]?.canWrite == true && pages["contacts"]?.canReport == true)
        precondition(pages["project"]?.canFinance == true && pages["projects"]?.canFinance == true)
        guard let collaboration = pages["network"] else { preconditionFailure("network missing") }
        precondition(collaboration.connected == true && !collaboration.mayJoinNetwork)
        precondition(collaboration.collaborationOrders.count == 2 && collaboration.pendingOrders.count == 1)
        precondition(collaboration.pendingOrders.first?.kind == "received")
        precondition(collaboration.collaborationOrders.last?.kind == "sent")
        precondition(collaboration.members?.first?.id == collaboration.pendingOrders.first?.ref)
        precondition(home.canWrite && home.revision == pages["leads"]?.revision)
        precondition(home.canAsk == true && home.ai == false && home.summary?.isEmpty == false)
        precondition(home.agenda?.count == 3 && home.projects?.count == 3)
        precondition(home.agenda?.first?.fromTime == "09:30" && home.projects?.first?.kind == "project")
        precondition(pages["brief"]?.ai == true && pages["brief"]?.date == home.date)
        precondition(pages["weather"]?.city == "杭州" && pages["weather"]?.temperature == 18)
        precondition(pages["weather"]?.condition == "cloudy")
        let places = pages["cities"]?.places ?? []
        precondition(places.map(\.city) == ["杭州", "上海"])
        precondition(places.first?.lat == 30.27 && places.first?.lon == 120.16)
        precondition(WeatherPlace.closest(in: places) { _ in 65000.1 } == nil)
        precondition(WeatherPlace.closest(in: places) { $0.city == "杭州" ? 65_000 : 65_001 } == "杭州")
        precondition(WeatherPlace.closest(in: places) { $0.city == "杭州" ? 15_000 : 14_000 } == "上海")
        precondition(WeatherPlace.closest(in: places) { _ in Double.nan } == nil)
        let invalid = WeatherPlace(city: "无效", lat: 91, lon: 32)
        precondition(WeatherPlace.closest(in: [invalid]) { _ in 0 } == nil)
        precondition(home.weatherPreference != nil)
        precondition(home.amountPreference != nil && home.amountPreference != home.weatherPreference)
        let note = "P027 · 应收余额 ¥42,000.00，差额 -56.29 元，预算 ￥32000。"
        precondition(OverviewPrivacy.text(note, hidden: true) == "P027 · 应收余额 ••••，差额 ••••，预算 ••••。")
        precondition(OverviewPrivacy.text(note, hidden: false) == note)
        var alternate = home
        alternate.accountKey = String(repeating: "0", count: 64)
        precondition(alternate.weatherPreference != home.weatherPreference)
        precondition(alternate.amountPreference != home.amountPreference)
        alternate.accountKey = "invalid"
        precondition(alternate.weatherPreference == nil)

        // Old hosts may lack both cash metrics. Never substitute revenue or a synthetic zero.
        let legacy = WorkspaceReply(ok: true, status: 200, error: "", title: "", subtitle: "",
                                    revision: 0, canWrite: false,
                                    metrics: [WorkspaceField(label: "营业收入", value: "¥0.00"),
                                              WorkspaceField(label: "毛利润", value: "¥-12,345,678,901.07")],
                                    items: [])
        precondition(legacy.dashboardAmounts.map(\.value) == ["待核对", "待核对", "待核对", "¥0.00", "¥-12,345,678,901.07", "待核对"])
        precondition(pages["leads"]?.dashboardAmounts.isEmpty == true)
        precondition(pages["entries"]?.items.first?.amount == "¥28.00")
        precondition(pages["contracts"]?.items.first?.amount == "¥98,000.00")
        precondition(pages["reimbursements"]?.items.first?.amount == "¥860.00")
        precondition(pages["leads"]?.items.first?.matches("新品") == true)
        precondition(pages["leads"]?.canWrite == true && pages["tax"]?.canWrite == true)
        precondition(pages["calendar"]?.canWrite == true && pages["readOnlyCalendar"]?.canWrite == false)
        precondition(pages["calendar"]?.items.first?.period.contains("09:30") == true)
        precondition(pages["project"]?.items.first?.subtitle == "前期筹备")
        precondition(pages["project"]?.items.last?.period == "2026-12-31 至 2027-01-01")

        guard let list = pages["projects"], let detail = pages["project"] else {
            preconditionFailure("missing project permissions")
        }
        precondition(ProjectOperation.create.payload(for: .projects, id: "ignored", permissions: list)
                     == ["operation": "create"])
        precondition(ProjectOperation.create.payload(for: .project, id: "p1", permissions: detail) == nil)
        for operation in ProjectOperation.allCases {
            let section: NativeSection = operation == .create ? .projects : .project
            precondition(operation.payload(for: section, id: "p1", permissions: legacy) == nil)
            precondition(operation.payload(for: .overview, id: "p1", permissions: detail) == nil)
            if operation == .create { continue }
            precondition(operation.payload(for: .project, id: " ", permissions: detail) == nil)
            precondition(operation.payload(for: .project, id: "p1", permissions: detail)
                         == ["operation": operation.rawValue, "id": "p1"])
            precondition(operation.payload(for: .projects, id: "p1", permissions: list) == nil)
        }
        var limited = detail
        limited.canRecord = false
        precondition(ProjectOperation.entry.payload(for: .project, id: "p1", permissions: limited) == nil)
        precondition(ProjectOperation.contracts.payload(for: .project, id: "p1", permissions: limited) != nil)
        precondition(ProjectOperation.entry.topic == .entry && ProjectOperation.edit.topic == .projectForm)
        precondition(GuideTopic.allCases.count == 21)
        precondition(GuideTopic.allCases.allSatisfy {
            !$0.guidance.title.isEmpty && !$0.guidance.attention.isEmpty && !$0.guidance.steps.isEmpty
        })
        precondition(GuideTopic(rawValue: "user-text") == nil)

        func order(_ id: String, _ direction: String, _ done: Bool = false) -> WorkspaceItem {
            WorkspaceItem(id: id, title: "委托", subtitle: "伙伴", detail: "核对", status: "", amount: "",
                          date: "", end: "", kind: direction, ref: "", fromTime: "", toTime: "",
                          note: "pending", done: done, fields: [])
        }
        var network = WorkspaceReply(ok: true, status: 200, error: "", title: "", subtitle: "",
                                     revision: 0, canWrite: false, metrics: [],
                                     items: [order("a", "sent"), order("b", "received"),
                                             order("c", "sent", true), order("d", "unknown"), order("", "sent")])
        precondition(network.collaborationOrders.isEmpty && !network.mayJoinNetwork)
        network.connected = true
        network.canJoin = true
        precondition(network.pendingOrders.map(\.id) == ["a", "b"])
        precondition(network.collaborationOrders.count == 3 && !network.mayJoinNetwork)
        network.revoked = true
        precondition(network.pendingOrders.isEmpty && !network.mayJoinNetwork)
        network.canJoin = false
        precondition(!network.mayJoinNetwork)
        network.connected = false
        network.canJoin = true
        precondition(network.recoveryRequired && !network.mayJoinNetwork)
        network.revoked = false
        network.needsRecovery = true
        precondition(network.recoveryRequired && !network.mayJoinNetwork)
        network.needsRecovery = false
        precondition(network.mayJoinNetwork && network.collaborationOrders.isEmpty)

        let instant = ISO8601DateFormatter().date(from: "2026-12-31T16:10:00Z")!
        precondition(WorkspaceDates.day(instant) == "2027-01-01")
        precondition(WorkspaceDates.time(instant) == "00:10")
        print("PASS \(pages.count) shared responses, 5 scoped project operations, network states, 21 local guides, dashboard cash and unknowns, AI, weather scoping, permissions, five tabs and Beijing year boundary")
    }
}
