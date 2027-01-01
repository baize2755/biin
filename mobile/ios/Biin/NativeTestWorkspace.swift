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

    static var scene: String {
        let args = ProcessInfo.processInfo.arguments
        guard args.contains("--native-sample") else { return "" }
        return ["guide", "project", "projects", "privacy"].first { args.contains("--" + $0 + "-sample") } ?? "overview"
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
            if ["project", "projects", "guide"].contains(Self.scene) {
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
                            ProductInformationLinks()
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
            item("春日短片", subtitle: "P-026 · 云岚文化", kind: "project"),
            item("山海之间 · 春季品牌片", id: "spring", subtitle: "P-027 · 山海创意", kind: "project"),
            item("麦田计划 · 新品发布会", id: "field", subtitle: "P-028 · 远方影像", kind: "project"),
            item("野岸咖啡 · 城市系列", id: "coffee", subtitle: "P-029 · 松间制作", kind: "project")
        ]
        let entries = [item("外景交通费", subtitle: "春日短片", kind: "entry", date: day, amount: "¥128.00")]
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
                if ProcessInfo.processInfo.arguments.contains("--empty-network") { page = rows([]) }
                page.myCode = "123456"
                page.myName = "云岚文化"
                page.members = [item("山海创意", id: "234567", subtitle: "上海", status: "可接洽")]
            }
            page.connected = connected
            page.canJoin = writable && !connected
            page.canOrder = writable
            page.canPublish = writable
        case "contacts":
            page = rows([item("云岚文化")])
            page.canReport = writable
        case "companyDossier":
            guard writable, payload["id"] as? String == "sample", payload["kind"] as? String == "open",
                  payload["confirmed"] == nil else { throw WorkspaceLoadError(message: "样例只允许查看历史") }
            page.raw = .object(["name":.string("云岚文化"), "history":.list([]), "allow":.flag(false)])
        case "projectForm":
            page.projectForm = .object(["name":.string(""), "contacts":.list([]), "rate":.string("6")])
        case "projectContracts":
            page = rows([])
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
        case "insight":
            let action = payload["action"] as? String
            var response = InsightResult()
            page.accountKey = String(repeating: "a", count: 64)
            if action == "ask" {
                let incoming = (payload["context"] as? [String: String])?["projectId"]
                guard incoming == "sample", let question = payload["text"] as? String else {
                    throw WorkspaceLoadError(message: "样例需要当前项目")
                }
                response.id = payload["id"] as? String
                response.scope = "春日短片"
                response.period = "截至 2026-12-02"
                response.used = "工作台核对 · 未调用外部模型"
                if question.contains("整体") {
                    response.topic = "projects"
                    response.summary = "春日短片正在制作，已完成三个节点，暂无超期任务。下一步是和客户核对分镜。"
                    response.cards = []
                } else {
                    response.topic = "money"
                    response.summary = "按已签合同分摊，尚待收款 ¥40,000.00。是否现在开票，还要核对开票约定和实际履约。"
                    response.cards = [
                        .init(kind: "amount", label: "已签合同待收", value: "¥40,000.00", detail: "按合同分别核对，已扣退款", tone: "ink"),
                        .init(kind: "amount", label: "合同开票差额", value: "¥70,000.00", detail: "合同金额减有效发票净额", tone: "ink")]
                    response.lines = ["已签销售合同 1 份，合计 ¥120,000.00，已开票 ¥50,000.00。"]
                    response.used = "工作台核对 · 正在请求火山方舟"
                    response.running = true
                }
                response.sources = [.init(page: "projects", label: "项目详情", id: "sample", month: nil, pitch: nil, timeline: nil)]
            } else if action == "read" {
                response.done = true
                response.chunk = "先核对回款节点与验收记录，再对照合同中的开票条款。"
                response.offset = response.chunk?.utf16.count
                response.used = "工作台核对 · 火山方舟 已回复（模拟）"
            } else if action == "resume" { response.valid = true }
            page.insight = response
        case "guide":
            guard payload.count == 2, let topic = payload["topic"] as? String,
                  let guide = GuideTopic(rawValue: topic), let generate = payload["generate"] as? Bool else {
                throw WorkspaceLoadError(message: "未知主题")
            }
            page.canAsk = writable
            page.ai = writable && generate
            page.summary = generate ? "可以先核对本周的交付节点，再和负责人确认时间。" : guide.guidance.steps
        case "leads":
            page = rows(lead.isEmpty ? [] : [item(lead)])
            page.canIntake = writable
        case "leadIntake":
            let status = #"{"intakeVersion":2,"aiReady":false}"#
            let recognized = #"{"intakeVersion":2,"revision":1,"source":"本地","draft":{"company":"澄野设计","title":"春季品牌提案","person":"顾老师","contact":"sample_studio","expectedCents":2400000},"follow":{"note":"提交春季提案","next":"确认样张","phase":"submitted","followUpDate":"2027-03-16"},"matches":[{"id":"lead-sample","type":"lead","title":"春季品牌提案","company":"澄野设计","phase":"proposal","reason":"客户名称相同 · 需求相似"}]}"#
            let json = payload["action"] as? String == "status" ? status : recognized
            page.intake = try JSONDecoder().decode(LeadRecognition.self, from: Data(json.utf8))
        case "leadChange":
            if payload["kind"] as? String == "touch_lead", payload["id"] as? String == "lead-sample",
               payload["note"] as? String == "提交春季提案" { lead = "已跟进春季品牌提案" }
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
