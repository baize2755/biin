#if DEBUG && targetEnvironment(simulator)
import SwiftUI

/// Explicit simulator fixtures only. No WebKit, credentials, persisted preferences or network.
@MainActor
struct NativeTestWorkspace: View {
    @State private var lead = ""
    @State private var marked = false
    @State private var connected = !ProcessInfo.processInfo.arguments.contains("--unjoined")

    @State private var revealed: String?
    @State private var projectPath = NativeTestWorkspace.scene == "project" || NativeTestWorkspace.scene == "guide"
        ? ["sample"] : [String]()

    @State private var previewPath = [NativeTestWorkspace.scene]

    static var scene: String {
        let args = ProcessInfo.processInfo.arguments
        guard args.contains("--native-sample") else { return "" }
        return ["guide", "project", "projects", "privacy", "entries", "calendar", "network", "billing", "join"].first { args.contains("--" + $0 + "-sample") } ?? "overview"
    }

    static func signal(_ screen: String) async {
        guard screen == scene else { return }
        do {
            try await Task.sleep(for: .milliseconds(650))
            let url = URL.documentsDirectory.appending(path: "biin-ready")
            try screen.write(to: url, atomically: true, encoding: .utf8)
        } catch { return }
    }

    private var client: NativeClient {
        NativeClient(request: reply, open: { revealed = $0.rawValue }, reveal: { revealed = $0.rawValue },
                     session: 1, available: true, revealReport: { revealed = "report-draft" })
    }

    var body: some View {
        Group {
            if ["entries", "calendar", "network", "billing", "join"].contains(Self.scene) {
                previewTabs
            } else if ["project", "projects", "guide"].contains(Self.scene) {
                TabView(selection: .constant(WorkspaceTab.projects)) {
                    ForEach(WorkspaceTab.allCases) { tab in
                        Group {
                            if tab == .projects {
                                NavigationStack(path: $projectPath) {
                                    NativeScreen(section: .projects, client: client)
                                        .navigationDestination(for: String.self) { id in
                                            NativeScreen(section: .project, client: client, projectID: id)
                                        }
                                }
                            } else {
                                Text(tab.title)
                            }
                        }
                        .tabItem { Label(tab.title, systemImage: tab.symbol) }
                        .tag(tab)
                    }
                }
            } else {
                NativeTabs(client: client) {
                    NavigationStack {
                        List {
                            NavigationLink("协作网络") { CollaborationScreen(client: client) }
                                .accessibilityIdentifier("workspace-shortcut-opc-network")
                            NavigationLink("往来") { NativeScreen(section: .contacts, client: client) }
                                .accessibilityIdentifier("workspace-shortcut-contacts")
                        }.navigationTitle("我的")
                    }
                }
            }
        }
        .alert("模拟目标", isPresented: Binding(get: { revealed != nil }, set: { if !$0 { revealed = nil } })) {
            Button("返回") { revealed = nil }
        } message: {
            Text(revealed ?? "")
        }
    }

    private var previewTabs: some View {
        let selection = WorkspaceTab(rawValue: Self.scene) ?? .more
        return TabView(selection: .constant(selection)) {
            ForEach(WorkspaceTab.allCases) { tab in
                Group {
                    if tab == .more {
                        NavigationStack(path: $previewPath) {
                            Text("我的").navigationTitle("我的").navigationDestination(for: String.self) { route in
                                if route == "billing" { ServiceBillingView(client: client) }
                                else { CollaborationScreen(client: client) }
                            }
                        }
                    } else if let section = NativeSection(rawValue: tab.rawValue) {
                        NavigationStack { NativeScreen(section: section, client: client) }
                    }
                }
                .tabItem { Label(tab.title, systemImage: tab.symbol) }
                .tag(tab)
            }
        }
    }

    private func reply(_ action: String, payload: [String: Any]) async throws -> WorkspaceReply {
        func item(_ title: String, id: String = "sample", subtitle: String = "", kind: String = "",
                  date: String = "", start: String = "", end: String = "", done: Bool = false,
                  detail: String = "", status: String = "", amount: String = "", note: String = "") -> WorkspaceItem {
            WorkspaceItem(id: id, title: title, subtitle: subtitle, detail: detail, status: status, amount: amount,
                          date: date, end: "", kind: kind, ref: "", fromTime: start, toTime: end,
                          note: note, done: done, fields: [])
        }
        let day = WorkspaceDates.day(Date())
        let schedule = [
            item("外景勘察与机位确认", id: "a1", subtitle: "项目排期 · 春日短片", kind: "task",
                 date: day, start: "09:30", end: "11:00"),
            item("客户提案沟通", id: "a2", subtitle: "个人日程", kind: "personal",
                 date: day, start: "14:00", end: "15:30")
        ]
        let projects = [
            item("春日短片", subtitle: "P-026 · 云岚文化", kind: "project", status: "前期", amount: "¥98,000.00"),
            item("山海之间 · 春季品牌片", id: "spring", subtitle: "P-027 · 山海创意", kind: "project", status: "拍摄", amount: "¥140,000.00"),
            item("麦田计划 · 新品发布会", id: "field", subtitle: "P-028 · 远方影像", kind: "project", status: "筹备", amount: "¥76,000.00"),
            item("野岸咖啡 · 城市系列", id: "coffee", subtitle: "P-029 · 松间制作", kind: "project", status: "后期", amount: "¥32,000.00")
        ]
        let entries = [item("外景交通费", subtitle: "春日短片", kind: "entry", date: day, status: "支出", amount: "−¥128.00"),
                       item("品牌片预付款", id: "income", subtitle: "山海之间 · 春季品牌片", kind: "entry", date: day, status: "收入", amount: "+¥28,000.00"),
                       item("摄影器材租赁", id: "rental", subtitle: "春日短片", kind: "entry", date: day, status: "支出", amount: "−¥2,400.00"),
                       item("场地定金", id: "venue", subtitle: "麦田计划 · 新品发布会", kind: "entry", date: day, status: "支出", amount: "−¥3,500.00"),
                       item("调色服务尾款", id: "grading", subtitle: "野岸咖啡 · 城市系列", kind: "entry", date: day, status: "收入", amount: "+¥8,000.00")]
        let writable = !ProcessInfo.processInfo.arguments.contains("--sales-only")
        var page = WorkspaceReply(ok: true, status: 200, error: "", title: "春日短片", subtitle: "",
                                  revision: 1, canWrite: true, metrics: [], items: [])
        switch action {
        case "overview":
            let test = ProcessInfo.processInfo.arguments
            let restricted = test.contains("--sales-only")
            let large = test.contains("--large-money")
            let metrics = [
                WorkspaceField(label: "本月客户实收", value: large ? "¥78,912,345,678,901.01" : "¥261,890.00"),
                WorkspaceField(label: "本月供应商实付", value: "¥151,745.29"),
                WorkspaceField(label: "期末应收", value: "¥42,000.00"),
                WorkspaceField(label: "本月确认收入", value: "¥168,000.00"),
                WorkspaceField(label: "本月项目毛利", value: large ? "¥-98,765,432.08" : "¥68,460.00"),
                WorkspaceField(label: "期末银行账面", value: "¥281,630.00")
            ]
            page = WorkspaceReply(ok: true, status: 200, error: "", title: "总览",
                                  subtitle: restricted ? "待跟进线索" : WorkspaceDates.month(Date()),
                                  revision: 1, canWrite: !restricted, metrics: restricted ? [] : metrics,
                                  items: restricted ? [] : [item("外景交通费待补凭证", subtitle: "月结核对")])
            page.agenda = schedule
            page.projects = restricted ? nil : Array(projects.prefix(1))
            page.canRecord = writable
            page.recentEntries = writable ? entries : nil
            page.greeting = "早上好"
            page.summary = "今天有 2 项日程，上午勘景，下午和客户沟通提案。"
            page.canAsk = !restricted
            page.city = "杭州"
            page.date = day
        case "brief":
            page.date = day
            page.summary = "上午勘景后，别忘了给下午的提案留出准备时间。"
            page.ai = true
        case "weather":
            let cities = ["杭州", "上海", "广州"]
            if let city = payload["city"] as? String {
                page.city = city
                page.condition = city == "广州" ? "rain" : city == "上海" ? "cloudy" : "sun"
                page.label = city == "广州" ? "小雨" : city == "上海" ? "多云" : "晴"
                page.temperature = 18
                page.asOf = ISO8601DateFormatter().string(from: Date())
            } else {
                page.cities = cities
                page.places = [
                    WeatherPlace(city: "杭州", lat: 30.27, lon: 120.16),
                    WeatherPlace(city: "上海", lat: 31.23, lon: 121.47),
                    WeatherPlace(city: "广州", lat: 23.13, lon: 113.26)
                ]
            }
        case "billing":
            guard payload["action"] as? String == "status" else {
                throw WorkspaceLoadError(message: "演示账单只支持查看。")
            }
            let fixture = """
            {
              "code":"123456", "enabled":true, "free":false, "paidAccess":true,
              "accepted":true, "hasMore":false, "balance":1880, "held":0, "revision":1,
              "channels":[], "plans":[], "pending":null,
              "rates":[
                {"label":"豆包助手","value":"免费"},
                {"label":"企查查 · 企业信息核验","value":"120 点 / 次"}
              ],
              "orders":[{
                "id":"046ba80796e34f28863145f6eb19c128",
                "channel":"wechat", "platform":"web", "planId":"credits2000",
                "productId":"", "appAccountToken":"", "points":2000, "amountCents":2000,
                "sandbox":true, "kind":"credits", "title":"2,000 服务点",
                "status":"paid", "date":"\(day)", "amount":"¥20.00",
                "invoiceStatus":"requested"
              }],
              "ledger":[
                {"id":"risk-01","date":"\(day)","description":"企查查 · 企业信息核验","delta":-120},
                {"id":"credits-01","date":"\(day)","description":"购买服务点","delta":2000}
              ]
            }
            """
            page.billing = try JSONDecoder().decode(CreditWallet.self, from: Data(fixture.utf8))

        case "enroll":
            let support = ContactChannels(email: "support@example.org", feishu: "")
            page.enrollment = EnrollmentCatalog(revision: 1, mode: "invite", ocr: false,
                                                plans: [], channels: [], support: support, application: nil)
            page.support = support
        case "network", "joinNetwork":
            if action == "joinNetwork" {
                guard payload["confirmed"] as? Bool == true, !connected, writable else {
                    throw WorkspaceLoadError(message: "需要确认加入")
                }
                connected = true
            }
            if connected {
                page = rows([item("样片交付", subtitle: "山海创意", kind: "received", date: day,
                                  detail: "准备交付成果", status: "待交付", note: "pending"),
                             item("外景勘察", id: "second", subtitle: "春日影像", kind: "sent", date: day,
                                  detail: "等伙伴回复邀请", status: "待接单")])
                page.myCode = "123456"
                page.myName = "云岚文化"
                page.myCity = "杭州"
                page.myHeadline = "商业影像 · 创意策划与执行"
                page.members = [item("山海创意", id: "234567", subtitle: "上海", status: "可接洽")]
            }
            page.connected = connected
            page.canJoin = writable && !connected
            page.canOrder = writable
            page.canPublish = writable
        case "contacts":
            page = rows([item("云岚文化")])
            page.canReport = writable
        case "contactReport":
            guard writable && payload["id"] as? String == "sample" && payload.count == 1
            else { throw WorkspaceLoadError(message: "无权限") }
        case "entries":
            page = WorkspaceReply(ok: true, status: 200, error: "", title: "流水", subtitle: "",
                                  revision: 1, canWrite: writable, metrics: [], items: entries)
        case "projects":
            page = rows(projects)
            page.canCreate = writable
            page.canFinance = writable
        case "calendar": page = rows(schedule)
        case "project":
            guard let selected = projects.first(where: { $0.id == payload["id"] as? String }) else {
                throw WorkspaceLoadError(message: "未指定项目")
            }
            let metrics = [
                WorkspaceField(label: "含税报价及合同", value: "¥98,000.00"),
                WorkspaceField(label: "项目预算", value: "¥62,000.00"),
                WorkspaceField(label: "实际成本", value: "¥42,350.00"),
                WorkspaceField(label: "预计成本", value: "¥58,700.00")
            ]
            let tasks = [item("分镜讨论", subtitle: "前期筹备", kind: "task", date: day),
                         item("外景勘察与机位确认", id: "a1", subtitle: "拍摄", kind: "task", date: day),
                         item("后期剪辑初稿", id: "a2", subtitle: "剪辑", kind: "task")]
            page = WorkspaceReply(ok: true, status: 200, error: "", title: selected.title, subtitle: selected.subtitle,
                                  revision: 1, canWrite: false, metrics: metrics, items: tasks)
            page.canEdit = writable
            page.canFinance = writable
            page.canRecord = writable
            page.canContracts = writable
            page.canLifecycle = writable
        case "projectAction":
            guard writable, let raw = payload["operation"] as? String,
                  let operation = ProjectOperation(rawValue: raw),
                  operation == .create ? payload.count == 1 : (payload.count == 2 && payload["id"] as? String == "sample")
            else { throw WorkspaceLoadError(message: "操作参数未匹配当前样例") }
        case "guide":
            guard payload.count == 2, let topic = payload["topic"] as? String,
                  let guide = GuideTopic(rawValue: topic), let generate = payload["generate"] as? Bool else {
                throw WorkspaceLoadError(message: "未知主题")
            }
            page.canAsk = writable
            page.ai = writable && generate
            page.summary = generate ? "可以先核对本周的交付节点，再和负责人确认时间。" : guide.guidance.steps
        case "leads": page = rows(lead.isEmpty ? [] : [item(lead)])
        case "createLead": lead = payload["title"] as? String ?? ""
        case "tax": page = rows([item("增值税核对", done: marked)])
        case "markTax": marked = payload["done"] as? Bool ?? false
        default: break
        }
        return page
    }

    private func rows(_ values: [WorkspaceItem]) -> WorkspaceReply {
        WorkspaceReply(ok: true, status: 200, error: "", title: "春日短片", subtitle: "",
                       revision: 1, canWrite: true, metrics: [], items: values)
    }
}
#endif
