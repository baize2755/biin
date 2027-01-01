import Foundation

/// The adapter only returns server-authorized display values. Amounts preserve
/// both the server's financial basis and the difference between zero and unknown.
struct WorkspaceField: Codable, Sendable {
    let label: String
    let value: String
}

struct TaxCalendarSelection: Decodable {
    let enabled, configured: Bool
    let kinds: [String]
    let options: [WorkspaceField]

    func payload(enabled: Bool, selected: Set<String>, month: String, revision: Int) -> [String: Any]? {
        let ordered = options.map(\.value).filter { selected.contains($0) }
        guard configured, !enabled || !ordered.isEmpty, ordered.count == selected.count else { return nil }
        return ["month": month, "revision": revision, "enabled": enabled, "kinds": ordered]
    }
}

struct WorkspaceItem: Codable, Identifiable, Sendable {
    let id, title, subtitle, detail, status, amount: String
    let date, end, kind, ref, fromTime, toTime, note: String
    let done: Bool
    let fields: [WorkspaceField]

    var busy, reserve, editable: Bool?
    var phase, assigneeId, location: String?
    var tentative: Bool?
    var previewId: String?
    var previewIds: [String]?

    var period: String {
        if !end.isEmpty && end != date { return "\(date) 至 \(end)" }
        if !fromTime.isEmpty { return "\(date)  \(fromTime) – \(toTime)" }
        return date
    }

    func matches(_ keyword: String) -> Bool {
        keyword.isEmpty || [title, subtitle, detail, status, date, amount, note]
            .contains { $0.localizedStandardContains(keyword) }
    }
}

/// Sanitize the actual text before SwiftUI and VoiceOver receive it. Calendar dates and
/// project numbers remain readable. Financial fields are masked independently of format.
enum OverviewPrivacy {
    static let mask = "••••"

    static func text(_ value: String, hidden: Bool) -> String {
        guard hidden else { return value }
        let amount = #"[-−]?(?:[¥￥$]|人民币)\s*[-−]?[0-9][0-9,，]*(?:\.[0-9]+)?(?:\s*[万亿]?元)?|[-−]?[0-9][0-9,，]*(?:\.[0-9]+)?\s*[万亿]?元|[-−]?[0-9][0-9,，]*\.[0-9]{2}(?![0-9])"#
        return value.replacingOccurrences(of: amount, with: mask, options: .regularExpression)
    }
}

struct WeatherPlace: Decodable {
    let city: String
    let lat, lon: Double

    static func closest(in places: [WeatherPlace], distance: (WeatherPlace) -> Double) -> String? {
        var limit = 65_000.0
        var city: String?
        for place in places where !place.city.isEmpty && abs(place.lat) <= 90 && abs(place.lon) <= 180 {
            let metres = distance(place)
            if metres >= 0 && metres <= limit {
                limit = metres
                city = place.city
            }
        }
        return city
    }
}

struct ContactChannels: Decodable {
    let email, feishu: String
    var mailURL: URL? {
        guard email.range(of: #"^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$"#, options: .regularExpression) != nil else { return nil }
        return URL(string: "mailto:" + email)
    }
    var feishuURL: URL? {
        guard let url = URL(string: feishu), url.scheme == "https", let host = url.host,
              host == "feishu.cn" || host.hasSuffix(".feishu.cn"),
              url.user == nil, url.password == nil, url.port == nil else { return nil }
        return url
    }
}

struct EnrollmentPlan: Identifiable, Decodable {
    let id, title, productId: String
    let months, priceCents, amountCents: Int
}

struct EnrollmentOrder: Decodable {
    let id, channel, productId, planId, platform, appAccountToken: String
    let amountCents: Int
    let wechatH5: Bool?
    let payload: [String:String]?
    let sandbox: Bool?

    var account: UUID? {
        guard channel == "apple", platform == "ios", !id.isEmpty, amountCents > 0, !productId.isEmpty else { return nil }
        return UUID(uuidString: appAccountToken)
    }

    func matches(_ plan: EnrollmentPlan) -> Bool {
        account != nil && planId == plan.id && amountCents == plan.amountCents &&
        productId == plan.productId && productId == payload?["productId"] &&
        appAccountToken == payload?["appAccountToken"]
    }
}

struct EnrollmentCatalog: Decodable {
    struct Application: Decodable {
        let status, identityType, name, city, reason: String
        let order: EnrollmentOrder?
    }
    let revision: Int
    let mode: String
    let ocr: Bool
    let plans: [EnrollmentPlan]
    let channels: [String]
    let support: ContactChannels
    let application: Application?
    var purchaseBlock: String?
}

struct CreditPlan: Decodable, Identifiable {
    let id, title, productId: String
    let amountCents, points: Int
}

struct CreditOrder: Decodable, Identifiable {
    let id, channel, platform, planId, productId, appAccountToken: String
    let points, amountCents: Int
    let sandbox: Bool
    let wechatH5: Bool?
    let payload: [String:String]?
    let revision: Int?
    let kind, title, status, date, amount, invoiceStatus, invoiceNumber: String?

    var account: UUID? {
        guard channel == "apple", platform == "ios", points > 0, amountCents > 0,
              !productId.isEmpty, id.range(of: "^[a-f0-9]{32}$", options: .regularExpression) != nil else { return nil }
        return UUID(uuidString: appAccountToken)
    }

    func matches(_ plan: CreditPlan) -> Bool {
        account != nil && planId == plan.id && productId == plan.productId &&
        points == plan.points && amountCents == plan.amountCents
    }

    func permitsPurchase(_ plan: CreditPlan, prior: CreditOrder?) -> Bool {
        matches(plan) && payload?["appAccountToken"] == appAccountToken && payload?["productId"] == productId &&
        (prior == nil || (prior?.id == id && prior?.account == account && prior?.sandbox == sandbox))
    }

    var statusLabel: String {
        switch status {
        case "paid": "已支付"
        case "ordered": "待确认"
        case "closed": "已关闭"
        case "refunded": "已退款"
        default: "待核对"
        }
    }

    var invoiceDescription: String? {
        guard status == "paid" else { return nil }
        if channel == "apple" { return "请在 Apple 账户的购买记录中核对订单。开票可咨询 Apple 支持。" }
        if channel == "huawei" { return "请在原华为账号的付款与账单中核对开票方式。" }
        switch invoiceStatus {
        case "issued": return "已开票  " + (invoiceNumber ?? "")
        case "requested": return "开票申请处理中"
        case "returned": return "申请已退回。请在原渠道核对。"
        default: return "请在原渠道申请开票。"
        }
    }
}

struct CreditWallet: Decodable {
    struct Movement: Decodable, Identifiable {
        let id, date, description: String
        let delta: Int
    }
    let code: String
    let enabled, free, paidAccess, accepted, hasMore: Bool
    let balance, held, revision: Int
    let channels: [String]
    let rates: [WorkspaceField]
    let plans: [CreditPlan]
    let pending: CreditOrder?
    let orders: [CreditOrder]
    let ledger: [Movement]
    var purchaseBlock: String?

    var purchaseHint: String {
        if let pending {
            if pending.account != nil { return "有待确认的 App Store 订单，请先刷新核对交易状态。" }
            return "请在原购买渠道核对订单，避免重复支付。"
        }
        if !enabled || purchaseBlock == "billing_off" { return "当前未开放按量计费与充值。" }
        if free || purchaseBlock == "free" { return "当前工作室已获免费授权，无需购买服务点。" }
        if purchaseBlock == "no_access" { return "当前工作室尚未开通收费服务，请联系运营方。" }
        if purchaseBlock == "fee_unset" { return "暂无已定价的收费项目。" }
        if !paidAccess { return "当前工作室暂无需要充值的服务。" }
        if !channels.contains("apple") || purchaseBlock == "no_channel" { return "运营方尚未启用 App Store 内购。" }
        if choices.isEmpty || purchaseBlock == "no_plan" { return "暂无可用的 App Store 充值方案。" }
        return "未能匹配 App Store 商品或价格，请刷新或联系运营方核对。"
    }

    var choices: [CreditPlan] {
        guard paidAccess, enabled, !free, channels.contains("apple") else { return [] }
        return plans.filter { !$0.productId.isEmpty && $0.points > 0 && $0.amountCents > 0 &&
            (pending == nil || pending?.matches($0) == true) }
    }

    var recoverable: [CreditOrder] {
        [pending].compactMap { $0 } + orders.filter { $0.kind == "credits" && $0.status == "paid" && $0.account != nil }
    }
}

// Scoped to this authenticated browser. None of these types is part of LastPage.
struct InsightResult: Decodable, Sendable {
    struct Card: Decodable, Sendable {
        let kind, label, value, detail, tone: String
    }
    var cards: [Card]?
    struct Source: Decodable, Sendable {
        let page, label: String
        let id, month: String?
        let pitch, timeline: Bool?
        var target: (operation: String, key: String, topic: GuideTopic)? {
            if let id, !id.isEmpty {
                if page == "calendar" { return ("day", id, .calendar) }
                if page == "projects" { return ("sourceProject", id, .project) }
                if page == "crm", timeline == true { return ("timeline", id, .leads) }
                if page == "crm", id == "opportunities", pitch != true { return ("opportunities", id, .leads) }
                if pitch == true && (page == "crm" || page == "network") {
                    return (page == "crm" ? "localPitch" : "sharedPitch", id, page == "crm" ? .leads : .network)
                }
                if page == "tax", id == "evidence", let month, !month.isEmpty {
                    return ("proof", month, .tax)
                }
            }
            if let month, !month.isEmpty {
                if page == "entries" { return ("sourceEntries", id ?? "", .entries) }
                if page == "reports" { return ("sourceReports", "", .general) }
                if page == "tax" { return ("sourceTax", id ?? "", .tax) }
            }
            return nil
        }
        var destination: WorkspaceModule? {
            switch page {
            case "network": .networkPitches
            case "crm": .leads
            case "calendar", "projects", "entries", "tax", "reports", "contracts": WorkspaceModule(rawValue: page)
            default: nil
            }
        }
    }
    struct Choice: Decodable, Sendable {
        let label, text: String
        let projectId: String?
    }
    var revision, offset: Int?
    var done, stopped, running, canManage, canAnalyze, valid, ready, changed, enabled, financial: Bool?
    var id, topic, scope, period, summary, notice, asOf, used, analysis, chunk, warning: String?
    var origin, source, model, charge: String?
    var lines, prompts, modules, shared: [String]?
    var choices: [Choice]?
    var sources: [Source]?
}

struct InsightTurn: Identifiable, Sendable {
    let id, query: String
    var result: InsightResult
    let amountPreference: String?
    var hidden: Bool { amountPreference.map { UserDefaults.standard.bool(forKey: $0) } ?? true }
    var plain = false
    var analysis = ""
    var warning = ""
    let opened = Date()
}

@MainActor
final class InsightHistory {
    private var items = [InsightTurn]()
    private var expiry: Task<Void, Never>?
    func retrieve() -> [InsightTurn] {
        items.filter { (0..<595).contains(-$0.opened.timeIntervalSinceNow) }
    }
    func keep(_ values: [InsightTurn]) {
        expiry?.cancel()
        items = Array(values.suffix(10))
        expiry = Task { [weak self] in
            while let first = self?.items.first {
                let delay = max(0.1, min(595, 595 + first.opened.timeIntervalSinceNow))
                do { try await Task.sleep(for: .seconds(delay)) } catch { return }
                if Task.isCancelled { return }
                self?.items.removeAll { !(0..<595).contains(-$0.opened.timeIntervalSinceNow) }
            }
        }
    }
    func clear() { items = []; expiry?.cancel(); expiry = nil }
}

struct WorkspaceReply: Decodable {
    let ok: Bool
    let status: Int
    let error, title, subtitle: String
    let revision: Int
    let canWrite: Bool
    let metrics: [WorkspaceField]
    let items: [WorkspaceItem]

    // Optional additions keep older servers and all non-overview replies readable.
    var cacheScope: String?
    var previewKind, mime, base64, text: String?
    var taxCalendar: TaxCalendarSelection?
    var accountKey, date, greeting, summary: String?
    var canAsk, ai: Bool?
    var canReview, canPitch, studioActions: Bool?
    var insight: InsightResult?
    var agenda, projects, recentEntries: [WorkspaceItem]?
    var connected, revoked, needsRecovery, canJoin, canInvite, canFinance, canOrder, canReceive, canPublish, canReport: Bool?
    var myCode, myName, myCity, myHeadline, myContact, myIdentity: String?
    var billing: CreditWallet?
    var billingOrder: CreditOrder?
    var enrollment: EnrollmentCatalog?
    var support: ContactChannels?
    var recognizedName: String?
    var enrollmentOrder: EnrollmentOrder?
    var paid, closed: Bool?
    var raw, projectForm: NetworkData?
    var projectId: String?
    var taskRevision: Int?
    var participants: [SalesLead.Option]?
    var pitch: PitchResult?
    var pitchMembers: [PitchResult.Member]?
    var lead: SalesLead?
    var canIntake: Bool?
    var intake: LeadRecognition?
    var clients, team, categories: [SalesLead.Option]?
    var canMaintain: Bool?
    var opportunityId: String?
    var members: [WorkspaceItem]?

    var collaborationOrders: [WorkspaceItem] {
        guard ok, connected == true, revoked != true else { return [] }
        return items.filter { !$0.id.isEmpty && ($0.kind == "received" || $0.kind == "sent") }
    }

    var pendingOrders: [WorkspaceItem] {
        collaborationOrders.filter { !$0.done && $0.note == "pending" }
    }

    var recoveryRequired: Bool { revoked == true || needsRecovery == true }
    var mayJoinNetwork: Bool { ok && canJoin == true && connected == false && !recoveryRequired }
    var cities: [String]?
    var places: [WeatherPlace]?
    var city, condition, label, asOf: String?
    var temperature: Int?
    var canCreate, canEdit, canRecord, canContracts, canLifecycle: Bool?

    var dashboardAmounts: [WorkspaceField] {
        guard !metrics.isEmpty else { return [] }
        let pairs = [("本月客户实收", ""), ("本月供应商实付", ""),
                     ("期末应收", "应收账款"), ("本月确认收入", "营业收入"),
                     ("本月项目毛利", "毛利润"), ("期末银行账面", "银行存款")]
        return pairs.map { name, legacy in
            let metric = metrics.first { $0.label == name || (!legacy.isEmpty && $0.label == legacy) }
            let value = metric?.value ?? ""
            return WorkspaceField(label: name, value: value.isEmpty ? "待核对" : value)
        }
    }

    private var validAccount: String? {
        guard let key = accountKey, key.utf8.count == 64, key.allSatisfy({ $0.isHexDigit }) else { return nil }
        return key
    }

    var weatherPreference: String? { validAccount.map { "biin.weather.city." + $0 } }
    var amountPreference: String? { validAccount.map { "biin.overview.hideAmounts." + $0 } }
}

enum NativeSection: String, Identifiable {
    case overview, projects, project, calendar, entries, contacts, leads, tax, drive, reimbursements, contracts

    var id: String { rawValue }

    var module: WorkspaceModule {
        switch self {
        case .overview: .overview
        case .projects, .project: .projects
        case .calendar: .calendar
        case .entries: .entries
        case .contacts: .contacts
        case .leads: .leads
        case .tax: .tax
        case .drive: .drive
        case .reimbursements: .reimbursements
        case .contracts: .contracts
        }
    }

    var title: String {
        switch self {
        case .calendar: "工作日历"
        case .tax: "税务提醒"
        case .project: "项目详情"
        default: module.title
        }
    }

    var hasMonth: Bool { self == .overview || self == .entries || self == .tax }
    var hasSearch: Bool { self != .overview && self != .calendar && self != .project }

    var emptyTitle: String {
        switch self {
        case .overview: "暂无待处理事项"
        case .project: "暂无排期任务"
        case .calendar: "当天没有日程"
        case .entries: "当月没有流水"
        case .tax: "暂无税务提醒"
        default: "暂无\(title)"
        }
    }
}

struct WorkspaceLoadError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

@MainActor
struct NativeClient {
    let request: (String, [String: Any]) async throws -> WorkspaceReply
    let open: (WorkspaceModule) -> Void
    // projectAction already opened a project-bound destination in WebKit.
    let reveal: (ProjectOperation) -> Void
    let session: Int
    let available: Bool
    // contactReport only prepares the report form. No further navigation or query.
    var revealReport: () -> Void = {}
    var revealStudio: (GuideTopic) -> Void = { _ in }
    var snapshots: NativeSnapshots?
    var recentView: (String) async -> RecentView? = { _ in nil }
}

/// Disk receives only the fields needed to draw read-only lists. Replies from
/// forms, AI, collaboration, attachments, login and weather never enter it.
struct LastPage: Codable, Sendable {
    static let maxAge: TimeInterval = 72 * 60 * 60
    let savedAt: Date
    private let title, subtitle: String
    private let metrics: [WorkspaceField]
    private let items: [WorkspaceItem]
    private let accountKey, date: String?
    private let agenda, projects, recentEntries: [WorkspaceItem]?

    init(_ page: WorkspaceReply, at now: Date) {
        savedAt = now
        title = page.title
        subtitle = page.subtitle
        metrics = page.metrics
        items = page.items.map(Self.displayItem)
        accountKey = page.accountKey
        date = page.date
        agenda = page.agenda?.map(Self.displayItem)
        projects = page.projects?.map(Self.displayItem)
        recentEntries = page.recentEntries?.map(Self.displayItem)
    }

    private static func displayItem(_ row: WorkspaceItem) -> WorkspaceItem {
        WorkspaceItem(id: row.id, title: row.title, subtitle: row.subtitle, detail: "", status: row.status,
                      amount: row.amount, date: row.date, end: row.end, kind: row.kind, ref: "",
                      fromTime: row.fromTime, toTime: row.toTime, note: "", done: row.done, fields: [])
    }

    func valid(at now: Date) -> Bool {
        let elapsed = now.timeIntervalSince(savedAt)
        return elapsed >= 0 && elapsed < Self.maxAge
    }

    func display(at now: Date) -> WorkspaceReply? {
        guard valid(at: now) else { return nil }
        var result = WorkspaceReply(ok: true, status: 200, error: "", title: title, subtitle: subtitle,
                                    revision: 0, canWrite: false, metrics: metrics, items: items)
        result.accountKey = accountKey
        result.date = date
        // Overview labels this as the previous schedule. Never reuse the old greeting.
        result.agenda = agenda
        result.projects = projects
        result.recentEntries = recentEntries
        return result
    }
}

struct LastPages: Codable {
    private var pages = [String: LastPage]()

    mutating func prune(at now: Date) {
        pages = pages.filter { $0.value.valid(at: now) }
    }

    var isEmpty: Bool { pages.isEmpty }
    func read(_ key: String, at now: Date) -> LastPage? {
        guard let page = pages[key], page.valid(at: now) else { return nil }
        return page
    }

    mutating func replace(_ key: String, with page: LastPage?, at now: Date) {
        prune(at: now)
        pages[key] = nil
        guard let page, page.valid(at: now) else { return }
        if pages.count >= 8, let oldest = pages.min(by: { $0.value.savedAt < $1.value.savedAt }) {
            pages[oldest.key] = nil
        }
        pages[key] = page
    }
}

/// Implementations enqueue mutations synchronously, in call order. Never use
/// UserDefaults, URL caches or an unencrypted file as a fallback.
protocol RecentViewStore: AnyObject {
    func containsViews() async -> Bool
    func read(_ key: String, scope: String) async -> LastPage?
    func replace(_ key: String, with page: LastPage?, scope: String)
    func erase()
}

struct RecentView {
    let reply: WorkspaceReply
    let savedAt: Date
}

/// In-memory projections are scoped to the current document. An encrypted
/// projection may outlive the process, but is inaccessible before a new owner check.
@MainActor
final class NativeSnapshots {
    let insights = InsightHistory()
    private struct Entry {
        let reply: WorkspaceReply
        let time: TimeInterval
        let savedAt: Date
    }
    private var pages = [String: Entry]()
    private var covers = [String: Entry]()
    private(set) var generation = 0
    private let now: () -> TimeInterval

    private let vault: RecentViewStore?
    private var confirmedScope: String?
    private var confirmedAt: TimeInterval?

    init(vault: RecentViewStore? = nil, now: @escaping () -> TimeInterval = { ProcessInfo.processInfo.systemUptime }) {
        self.vault = vault
        self.now = now
    }

    static func supportsDisk(_ route: String) -> Bool {
        ["overview", "entries", "project", "projects", "calendar", "contracts"].contains(route)
    }

    private static func allowed(_ scope: String?) -> String? {
        guard let scope, scope.utf8.count == 64,
              scope.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else { return nil }
        return scope
    }

    /// Call only from a current authenticated response. An empty scope never
    /// authorizes a restore, even if the previous owner used the same server.
    private func confirm(_ value: String?) {
        let scope = Self.allowed(value) ?? ""
        if let previous = confirmedScope, previous != scope {
            clear()
        } else if scope.isEmpty && confirmedScope == nil {
            vault?.erase()
        }
        confirmedScope = scope
        confirmedAt = now()
    }

    func restore(_ key: String, identity: () async throws -> WorkspaceReply) async -> RecentView? {
        guard let vault, Self.supportsDisk(String(key.prefix { $0 != ":" })) else { return nil }
        let ticket = generation
        guard await vault.containsViews(), generation == ticket, !Task.isCancelled else { return nil }
        if confirmedScope == nil || now() - (confirmedAt ?? 0) >= 180 {
            do {
                let result = try await identity()
                guard generation == ticket, !Task.isCancelled else { return nil }
                guard result.ok else { clear(); return nil }
                confirm(result.cacheScope)
            } catch {
                // Normal reads run independently. Never show disk data if identity is unknown.
                if generation == ticket && !Task.isCancelled { clear() }
                return nil
            }
        }
        guard let scope = Self.allowed(confirmedScope), generation == ticket,
              let stored = await vault.read(key, scope: scope), !Task.isCancelled,
              generation == ticket, scope == confirmedScope, read(key) == nil,
              let view = stored.display(at: Date()) else { return nil }
        return RecentView(reply: view, savedAt: stored.savedAt)
    }

    static func key(_ route: String, month: String, id: String) -> String? {
        switch route {
        case "overview", "entries": route + ":" + month
        case "project", "thumbnail": route + ":" + id
        case "calendar", "projects", "contracts": route
        default: nil
        }
    }

    func read(_ key: String?) -> WorkspaceReply? {
        guard let key, let entry = pages[key] ?? covers[key], now() - entry.time < 180 else { return nil }
        return entry.reply
    }

    func recent(_ key: String?) -> RecentView? {
        guard let key, let reply = read(key), let savedAt = pages[key]?.savedAt else { return nil }
        return RecentView(reply: reply, savedAt: savedAt)
    }

    func save(_ reply: WorkspaceReply, route: String, month: String, id: String, bytes: Int) {
        guard let key = Self.key(route, month: month, id: id) else { return }
        let preview = route == "thumbnail"
        let date = Date()
        let cacheable = reply.ok && bytes <= 530_000
        if Self.supportsDisk(route), let vault {
            if reply.ok {
                confirm(reply.cacheScope)
            } else if reply.status == 404 && confirmedScope == nil {
                // The live read can report deletion before the identity probe.
                vault.erase()
            }
            if let scope = Self.allowed(confirmedScope) {
                let page = cacheable ? LastPage(reply, at: date) : nil
                vault.replace(key, with: page, scope: scope)
            }
        }
        if preview { covers[key] = nil } else { pages[key] = nil }
        guard cacheable else { return }
        let entry = Entry(reply: reply, time: now(), savedAt: date)
        if preview {
            if covers.count >= 14, let first = covers.min(by: { $0.value.time < $1.value.time }) {
                covers[first.key] = nil
            }
            covers[key] = entry
        } else {
            if pages.count >= 8, let first = pages.min(by: { $0.value.time < $1.value.time }) {
                pages[first.key] = nil
            }
            pages[key] = entry
        }
    }

    func clear(forget: Bool = true) {
        insights.clear()
        if forget { vault?.erase() }
        confirmedScope = nil
        confirmedAt = nil
        generation += 1
        pages.removeAll()
        covers.removeAll()
    }
}

enum WorkspaceDates {
    static func parse(_ raw: String) -> Date? {
        let pieces = raw.split(separator: "-").compactMap { Int($0) }
        guard pieces.count == 3,
              let date = calendar.date(from: DateComponents(year: pieces[0], month: pieces[1], day: pieces[2])),
              day(date) == raw else { return nil }
        return date
    }

    static var calendar: Calendar {
        var result = Calendar(identifier: .gregorian)
        result.firstWeekday = 2
        result.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .gmt
        return result
    }

    static var interval: ClosedRange<Date> {
        let first = calendar.date(from: DateComponents(year: 2000, month: 1, day: 1))!
        let last = calendar.date(from: DateComponents(year: 2099, month: 12, day: 31, hour: 23, minute: 59))!
        return first...last
    }

    static func month(_ date: Date) -> String {
        String(format: "%04d-%02d", calendar.component(.year, from: date), calendar.component(.month, from: date))
    }

    static func day(_ date: Date) -> String {
        String(format: "%@-%02d", month(date), calendar.component(.day, from: date))
    }

    static func time(_ date: Date) -> String {
        String(format: "%02d:%02d", calendar.component(.hour, from: date), calendar.component(.minute, from: date))
    }
}

enum ProjectOperation: String, CaseIterable {
    case create, edit, entry, contracts, lifecycle

    func payload(for section: NativeSection, id: String, permissions page: WorkspaceReply) -> [String: String]? {
        guard page.ok else { return nil }
        if self == .create {
            return section == .projects && page.canCreate == true ? ["operation": rawValue] : nil
        }
        guard section == .project, !id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        let allowed: Bool?
        switch self {
        case .edit: allowed = page.canEdit
        case .entry: allowed = page.canRecord
        case .contracts: allowed = page.canContracts
        case .lifecycle: allowed = page.canLifecycle
        case .create: return nil
        }
        return allowed == true ? ["operation": rawValue, "id": id] : nil
    }

    var topic: GuideTopic {
        switch self {
        case .create, .edit: .projectForm
        case .entry: .entry
        case .contracts: .contracts
        case .lifecycle: .lifecycle
        }
    }
}

/// This closed vocabulary is the only page context sent to the guide endpoint.
enum GuideTopic: String, CaseIterable {
    case overview, projects, project, projectForm, entry, contracts, lifecycle, calendar
    case eventForm, leads, leadForm, entries, contacts, reimbursements, drive, tax, network, profile, settings, billing, general

    var guidance: (title: String, attention: String, steps: String) {
        switch self {
        case .overview:
            ("总览", "先确认核算月份。实收和实付按资金流水统计，退款会相应扣减。", "点月份两侧的箭头切换，点月份回到本月。点小眼睛隐藏首页金额。")
        case .projects:
            ("项目", "先搜索项目名或编号，避免为同一工作重复建项。", "点项目看执行排期。获授权后，点右下角加号录入新项目。")
        case .project:
            ("项目详情", "先核对项目编号和客户，再查看合同与制作预算。", "点「全周期管理」安排节点。记业务前核对收付方向、日期和往来方。")
        case .projectForm:
            ("项目资料", "分清对客报价和内部制作预算。更改客户前先核对已有合同。", "填写易于辨认的项目名称，选择客户，按约定核对日期和金额，确认后再保存。")
        case .entry:
            ("记业务", "开票、确认收入和实际到账可能发生在不同日期。", "选业务类型，核对项目与往来方，再按原始凭证填写日期、金额和备注。")
        case .contracts:
            ("合同", "同一项目可能有多份合同。先核对签约双方与补充协议。", "查找合同编号，逐项核对签署日期、含税金额和收付节点。")
        case .lifecycle:
            ("全周期管理", "排期代表计划，交付完成后再登记实际完成情况。", "依次核对制作阶段、任务负责人和起止日期。遇到时间重叠，先确认资源安排。")
        case .calendar:
            ("工作日历", "跨天事项会出现在覆盖的每一天。排期按北京时间显示。", "点日期查看当天事项，点事项查看详情。获授权后可添加个人日程。")
        case .eventForm:
            ("个人日程", "占用档期的事项可能和现有安排冲突。", "填写标题和日期。同一天的事项可指定起止时间，结束时间须晚于开始时间。")
        case .leads:
            ("销售线索", "同一客户可以有多条需求。点卡片看详情，点状态看推进时间线。", "从记线索或记录跟进添加客户材料。可从系统分享选柏应，在本机暂存后回到这里导入。")
        case .leadForm:
            ("线索与跟进", "手工记录，或添加截图、拍照、Word、PDF 和聊天文字。文件仅在你确认后上传到内部云盘。", "工作室内提取不调用豆包。授权识别后核对联系人、金额和跟进日期，可逐项采用。相似线索点追加跟进，否则继续新建，保存后才生效。")
        case .entries:
            ("流水", "核对核算月份和业务日期，避免将同笔交易重复登记。", "搜索业务单号或往来方，点开记录核对凭证与项目。有记账权限时点右下角加号录入。")
        case .contacts:
            ("往来", "名称相似的公司可能是不同的收付款主体。", "按名称搜索并核对联系人和交易。主账号可点详情右上角放大镜核对企业全称，在线查询前先确认费用。")
        case .reimbursements:
            ("项目报销", "已批准的报销可能仍待还款，先确认办理状态。", "点开报销单，核对项目、垫付人、费用明细和票据，再到完整工作台办理。")
        case .drive:
            ("工作云盘", "分享前先核对文件版本、授权范围及接收人。", "按名称查找资料，查看文件夹和类型。需要上传或下载时打开完整工作台。")
        case .tax:
            ("税务提醒", "登记完成只更新提醒状态。申报和缴款请在正式渠道办理。", "提醒设置可选择要加入全局日历和待办的事项。核对所属期和凭证后再登记。")
        case .network:
            ("协作网络", "先和邀请人核对域名，邀请链接只能交给受邀工作室。发单前检查交付范围和金额。", "尚未接入时先核对邀请，再确认工作室公开资料。接入后在「协作单」查看待我处理，或到「找伙伴」选择工作室。")
        case .profile:
            ("我的", "切换工作台或退出前先保存当前表单。", "按业务分类查找功能。在「本机」核对当前工作台，按需开启设备锁。")
        case .billing:
            ("服务点与订单", "获授权的豆包默认免费。仅付费项目按成功调用扣点，一个任务可能调用多次。", "核对工作室的余额和单价，按需购买。已付款请先核对订单，无需重复购买。")
        case .settings:
            ("工作台设置", "只连接工作室确认的 HTTPS 地址。不要向他人提供密码或密钥。", "核对域名和端口。连接异常时先向管理员确认地址与证书。")
        case .general:
            ("工作台", "打开记录后先核对名称、日期与办理状态。", "按页面提示填写必填项。保存结果不明确时，先刷新核对，再决定是否重试。")
        }
    }
}

// These native projections never enter LastPage. The studio controls which
// fields and commands are visible to a partner, invitee or supplier.
struct PitchResult: Decodable {
    struct Member: Decodable, Identifiable {
        let code, name: String
        var id: String { code }
    }
    struct Origin: Decodable {
        let id, title: String
    }
    struct Row: Decodable {
        let id: String?
        let title, text: String
    }
    struct Display: Decodable {
        let tasks, headings, statement, entries, events: [Row]
    }
    struct Round: Decodable {
        struct Share: Decodable {
            let code, state: String
            let bps: Int
        }
        struct Line: Decodable, Identifiable {
            let id: String
            let cents: [Int]
        }
        let state, loss: String
        let solo: Bool
        let shares: [Share]
        let amounts, caps: [Int]
        let lines: [Line]
    }
    struct Item: Decodable, Identifiable {
        struct Mine: Decodable { let share, service, collected: Int }
        struct Issue: Decodable { let note: String }
        let id, title, owner: String
        let source, code, next, due, stage, stageText, assignee, todo, linkedProject: String?
        let agreement, inviteState: String?
        let version, reserved, spent, paid, outstanding, remaining, estimated, prepaid: Int?
        let partner: Bool?
        let issue: Issue?
        let mine: Mine?
        let rounds: [Round]?
        let forms: [PitchAction]?
        let display: Display?
    }
    let code, available: String?
    let items: [Item]?
    let item: Item?
    let more: Bool?
    let lead: Origin?
    let forms: [PitchAction]?
}

struct PitchAction: Decodable, Identifiable {
    struct Field: Decodable, Identifiable {
        let key, label, kind, value: String
        let required: Bool
        let options: [WorkspaceField]
        var id: String { key }
    }
    struct Extra: Decodable {
        let task, entry, type, to, loss: String?
        let invitees: [String]?
    }
    let kind, label, hint, section, subject: String
    let extra: Extra
    let fields: [Field]
    var id: String { [kind, section, subject, extra.type ?? "", extra.to ?? ""].joined(separator: "/") }
    var defaults: [String: String] { fields.reduce(into: [:]) { $0[$1.key] = $1.value } }
    func command(result: PitchResult, audience: String, origin: String, values: [String: String], requestID: String) throws -> [String: Any] {
        guard let code = result.code, !code.isEmpty, (audience == "local") == (code == "local") else {
            throw WorkspaceLoadError(message: "工作室已变化，请刷新后重新核对。")
        }
        var body: [String: Any] = ["audience": audience, "kind": kind, "expectedCode": code, "requestId": requestID,
                                  "values": values.filter { defaults[$0.key] != nil }]
        if let item = result.item, let version = item.version {
            body["id"] = item.id
            body["version"] = version
        }
        let lead = result.item?.source ?? result.lead?.id ?? origin
        if !lead.isEmpty { body["leadId"] = lead }
        if let task = extra.task { body["task"] = task }
        if let entry = extra.entry { body["entry"] = entry }
        if let type = extra.type { body["type"] = type }
        if let to = extra.to { body["to"] = to }
        if audience == "local", extra.loss == "shared", extra.invitees?.isEmpty == true {
            body["loss"] = "shared"
            body["invitees"] = [String]()
        }
        return body
    }
}

struct PitchAllocation {
    struct Partner: Identifiable, Equatable {
        let id = UUID()
        var code = ""
        var proportion = ""
    }
    let percentages: [Int]
    let limits: [Int]

    // Decimal text -> integer cents or basis points. Never round a floating-point input.
    static func hundredths(_ text: String, lead: Bool = false) -> Int? {
        guard text.range(of: #"^(?:0|[1-9][0-9]{0,10})(?:\.[0-9]{1,2})?$"#, options: .regularExpression) != nil else { return nil }
        let parts = text.split(separator: ".")
        guard let integer = parts.first.flatMap({ Int($0) }) else { return nil }
        let fraction = parts.count == 2 ? String(parts[1]) : ""
        let amount = integer * 100 + (Int((fraction + "00").prefix(2)) ?? 0)
        return amount <= (lead ? 1_000_000_000_000 : 99_999_999_999) ? amount : nil
    }

    static func money(_ cents: Int) -> String {
        let formatter = NumberFormatter()
        formatter.locale = Locale(identifier: "zh_CN")
        formatter.numberStyle = .decimal
        formatter.usesGroupingSeparator = true
        let whole = formatter.string(from: NSNumber(value: cents.magnitude / 100)) ?? String(cents.magnitude / 100)
        return (cents < 0 ? "−¥ " : "¥ ") + whole + String(format: ".%02d", Int(cents.magnitude % 100))
    }
    static func percent(_ bps: Int) -> String {
        if bps % 100 == 0 { return "\(bps / 100)%" }
        return String(format: "%d.%02d%%", bps / 100, bps % 100)
    }

    static func preview(_ rows: [Partner], owner: String, budget: String) throws -> PitchAllocation {
        guard let cents = hundredths(budget), cents > 0 else {
            throw WorkspaceLoadError(message: "请填正数预算，最多九位整数和两位小数。")
        }
        guard rows.count <= 12 else { throw WorkspaceLoadError(message: "最多邀请 12 位伙伴。") }
        var codes: Set<String> = [owner]
        var shares = [Int]()
        for partner in rows {
            guard partner.code.range(of: #"^[1-9][0-9]{5}$"#, options: .regularExpression) != nil else {
                throw WorkspaceLoadError(message: "请填写伙伴的 6 位柏应号。")
            }
            guard codes.insert(partner.code).inserted else {
                throw WorkspaceLoadError(message: partner.code == owner ? "我方份额自动计算，无需添加自己。" : "每位伙伴只需添加一次。")
            }
            guard let part = hundredths(partner.proportion), (1...9999).contains(part) else {
                throw WorkspaceLoadError(message: "伙伴比例应大于 0 且小于 100，最多两位小数。")
            }
            shares.append(part)
        }
        let left = 10_000 - shares.reduce(0, +)
        guard left > 0 else { throw WorkspaceLoadError(message: "请给我方保留份额，伙伴比例合计须低于 100%。") }
        shares.insert(left, at: 0)
        // Match splitCents in the studio. Equal remainders keep invitation order.
        var caps = shares.map { cents * $0 / 10_000 }
        let missing = cents - caps.reduce(0, +)
        let order = shares.indices.sorted { first, second in
            let a = cents * shares[first] % 10_000
            let b = cents * shares[second] % 10_000
            return a == b ? first < second : a > b
        }
        for i in order.prefix(missing) { caps[i] += 1 }
        return PitchAllocation(percentages: shares, limits: caps)
    }
}

struct LeadRecognition: Decodable {
    struct Draft: Decodable {
        let title, company, person, contact, notes, source, categoryId: String?
        let expectedCents: Int?
    }
    struct Follow: Decodable {
        let note, next, followUpDate, phase: String?
    }
    struct Match: Decodable, Identifiable {
        let id, type, title, reason, company: String
        let phase, next, followUpDate: String?
    }
    struct Advice: Decodable {
        let reply: String?
        let nextSteps, execution: [String]?
    }
    let intakeVersion, revision: Int?
    let aiReady: Bool?
    let source: String?
    let warnings: [String]?
    let draft: Draft?
    let follow: Follow?
    let file: SalesLead.Material?
    let matches: [Match]?
    let guide: Advice?
}

struct SalesLead: Decodable, Identifiable {
    struct Entry: Decodable, Identifiable {
        let id: String
        let phase, next, date, actorName, note, followUpDate, createdAt, summary, stamp, title: String?
        var materials: [Material]?
        var company, person, contact: String?
    }
    struct Material: Decodable, Identifiable {
        let id, name: String
        let mime: String?
        let size: Int?
    }
    struct Option: Decodable, Identifiable {
        let id, name: String
        let ledgerMissing: Bool?
        let clientId, phone: String?
    }
    let id, title, status: String
    let owner, company, person, contact, source, categoryId, notes, followUpDate, phase, next, createdAt: String?
    let expectedCents: Int?
    let history, changes, timeline: [Entry]?
    let materials: [Material]?
    var stage: String { status == "open" ? phase ?? "brief" : status }
    var events: [Entry] {
        if let timeline, !timeline.isEmpty { return timeline }
        var events = (history ?? []) + (changes ?? [])
        events.append(Entry(id: id, phase: nil, next: nil, date: nil, actorName: owner, note: title,
                            followUpDate: nil, createdAt: createdAt, summary: "登记线索", stamp: nil, title: nil))
        return events.sorted { ($0.createdAt ?? $0.date ?? "") > ($1.createdAt ?? $1.date ?? "") }
    }
}

// Only the studio can close a pending external merchant order. A StoreKit or
// IAPKit purchase may still be delivered asynchronously, including after exit.
struct PendingMerchantOrder: Identifiable {
    let id, channel, platform: String
    let wechatH5: Bool
    init?(id: String, channel: String, platform: String, wechatH5: Bool?) {
        guard ["web", "android"].contains(platform), ["wechat", "alipay"].contains(channel),
              id.range(of: #"^[a-f0-9]{32}$"#, options: .regularExpression) != nil else { return nil }
        self.id = id
        self.channel = channel
        self.platform = platform
        self.wechatH5 = platform == "web" && channel == "wechat" && wechatH5 == true
    }
    var payload: [String: Any] {
        ["orderId": id, "originalPlatform": platform, "channel": channel, "wechatH5": wechatH5, "confirmed": true]
    }
    var message: String {
        let name = channel == "wechat" ? "微信支付" : "支付宝"
        return name + " · " + id + "\n将先核对支付结果，仅关闭未付款订单。已付款请勿重复支付。"
    }
    func outcome(_ reply: WorkspaceReply) -> String {
        if reply.paid == true { return "原订单已付款，没有取消。请核对到账情况。" }
        if reply.closed == true { return "未付款订单已关闭。" }
        return "暂未确认订单状态，请刷新核对，勿重复付款。"
    }
}

// Transient, scoped JSON for authenticated collaboration replies only.
// No dictionary from a response is passed through wholesale as a write.
enum NetworkData: Decodable, Equatable, Sendable {
    case object([String: NetworkData]), list([NetworkData]), string(String), integer(Int), decimal(Double), flag(Bool), null
    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() { self = .null }
        else if let s = try? container.decode(String.self) { self = .string(s) }
        else if let b = try? container.decode(Bool.self) { self = .flag(b) }
        else if let n = try? container.decode(Int.self) { self = .integer(n) }
        else if let x = try? container.decode(Double.self) { self = .decimal(x) }
        else if let rows = try? container.decode([NetworkData].self) { self = .list(rows) }
        else { self = .object(try container.decode([String: NetworkData].self)) }
    }
    var dictionary: [String: NetworkData] { if case let .object(d) = self { return d }; return [:] }
    subscript(_ key: String) -> NetworkData { dictionary[key] ?? .null }
    var rows: [NetworkData] { if case let .list(a) = self { return a }; return [] }
    var text: String { if case let .string(s) = self { return s }; return "" }
    var field: Any {
        switch self {
        case .string(let s): s
        case .integer(let n): n
        case .flag(let b): b
        case .decimal(let d): d
        case .null: NSNull()
        case .list(let a): a.map(\.field)
        case .object(let o): o.mapValues(\.field)
        }
    }
    var present: Bool { self != .null }
    func str(_ key: String) -> String { self[key].text }
    func int(_ key: String) -> Int { if case let .integer(n) = self[key] { return n }; return 0 }
    func yes(_ key: String) -> Bool { self[key] == .flag(true) }
    func money(_ key: String) -> String {
        if case let .integer(cents) = self[key] { return PitchAllocation.money(cents) }
        return "暂无数据"
    }
    func selected(_ keys: [String]) -> [String: Any] {
        dictionary.filter { keys.contains($0.key) }.mapValues(\.field)
    }
    var code: String { self["me"].str("code") }
    var revision: String { str("revision").isEmpty ? self["previous"].str("revision") : str("revision") }
    var id: String { str("id") }

    func orderActions(for actor: String) -> [String] {
        let received = str("to") == actor
        let sent = str("from") == actor
        guard !actor.isEmpty, received != sent else { return [] }
        let status = str("status")
        let hasCost = self["projectView"].yes("allowCost")
        let working = ["accepted", "revision", "delivered"].contains(status)
        var choices = [String]()
        if status == "invited" {
            if received { choices = self["quote"].present ? ["withdrawQuote"] : ["accept", "quote", "decline"] }
            else { choices = self["quote"].present ? ["acceptQuote", "rejectQuote", "cancel"] : ["cancel"] }
        } else if working {
            if self["change"].present {
                if self["change"].str("by") == str(received ? "from" : "to") { choices = ["acceptChange", "rejectChange"] }
            } else if sent && self["pendingCost"].present && hasCost { choices = ["costApprove", "costReject", "propose"] }
            else if status == "delivered" { choices = received ? ["propose"] : ["approve", "revise", "propose"] }
            else { choices = received ? ["deliver", "propose"] : ["propose"] }
        } else if sent && status == "approved" { choices = ["pay"] }
        else if received && status == "paid" { choices = ["receipt"] }
        guard ["invited","accepted","revision","delivered","approved","paid"].contains(status) else { return choices }
        if received {
            choices.append("bind")
            if working && !self["change"].present && !self["pendingCost"].present && hasCost && !str("projectId").isEmpty {
                choices.append("costSubmit")
            }
        } else if !str("projectId").isEmpty {
            choices.append("share")
            if self["projectView"].present {
                choices.append("unshare")
                if !self["change"].present && (working || status == "invited") { choices.append("costPermission") }
            }
        }
        return choices
    }
}

extension NativeClient {
    func network(_ route: String, state: NetworkData = .null, body: [String: Any] = [:], confirmed: Bool = false) async throws -> NetworkData {
        var input: [String: Any] = ["route": route, "body": body, "confirmed": confirmed]
        if !state.code.isEmpty { input["expectedCode"] = state.code }
        if !state.revision.isEmpty { input["expectedRevision"] = state.revision }
        guard available else { throw CancellationError() }
        let reply = try await request("networkAction", input)
        try Task.checkCancellation()
        guard reply.ok, let output = reply.raw else {
            throw WorkspaceLoadError(message: reply.error.isEmpty ? "协作状态未确认，请刷新核对。" : reply.error)
        }
        return output
    }
}
