#if DEBUG && targetEnvironment(simulator)
import SwiftUI

/// Explicit simulator fixtures only. No WebKit, credentials, persisted preferences or network.
@MainActor
struct NativeTestWorkspace: View {
    @State private var lead = ""
    @State private var marked = false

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
        NativeClient(request: reply, open: { _ in }, reveal: { revealed = $0.rawValue }, session: 1, available: true)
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
                NativeTabs(client: client) { Text("我的") }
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
                  date: String = "", start: String = "", end: String = "", done: Bool = false) -> WorkspaceItem {
            WorkspaceItem(id: id, title: title, subtitle: subtitle, detail: "", status: "", amount: "",
                          date: date, end: "", kind: kind, ref: "", fromTime: start, toTime: end,
                          note: "", done: done, fields: [])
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
        case "projects":
            page = rows(projects)
            page.canCreate = writable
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
