import SwiftUI

extension NativeClient {
    func pitch(_ body: [String: Any]) async throws -> PitchResult {
        guard available else { throw CancellationError() }
        let reply = try await request("pitches", body)
        try Task.checkCancellation()
        guard reply.ok, let result = reply.pitch else {
            throw WorkspaceLoadError(message: reply.error.isEmpty ? "请刷新后核对线索和协作权限。" : reply.error)
        }
        return result
    }
}

@MainActor
struct PitchBoard: View {
    let client: NativeClient
    @State private var choosing = false
    @State private var stage = ""
    @State private var view = ""
    @State private var through = ""
    @State private var search = ""
    @State private var offset = 0
    @State private var issue = ""
    @State private var result: PitchResult?
    @State private var reload = UUID()
    @State private var route: LeadRoute?
    @State private var session: Int?
    @State private var names = [String: String]()
    private var size: Int { choosing ? 30 : 40 }
    private var key: String {
        "\(client.session)-\(client.available)-\(reload)-\(choosing)-\(stage)-\(view)-\(through)-\(offset)-\(choosing ? search : "")"
    }
    private var visible: [PitchResult.Item] {
        let q = search.trimmingCharacters(in: .whitespacesAndNewlines)
        let items = result?.items ?? []
        if choosing || q.isEmpty { return items }
        return items.filter {
            let fields = [$0.title, $0.owner, names[$0.owner] ?? "", $0.next ?? "", $0.assignee ?? "", names[$0.assignee ?? ""] ?? ""]
            return fields.joined(separator: " ").localizedStandardContains(q)
        }
    }

    var body: some View {
        List {
            Section {
                Button { choosing.toggle(); reset() } label: {
                    Label(choosing ? "返回协作线索" : "邀请协作", systemImage: choosing ? "arrow.backward" : "plus")
                        .frame(maxWidth: .infinity, minHeight: 28)
                }.modifier(PrimarySaveStyle())
                Text(choosing ? "仅本人可见。核对共享内容并提交后才发出邀请。" : "点标题看投入和任务，点阶段看推进时间线。")
                    .font(.footnote).foregroundStyle(.secondary)
                if !choosing { filters }
            }
            if !issue.isEmpty {
                Text(issue)
                Button("重试") { reload = UUID() }
            } else if result == nil || session != client.session || !client.available {
                ProgressView("正在读取…")
            } else {
                if visible.isEmpty {
                    Text(choosing ? "暂无符合条件的工作室线索。" : "暂无符合条件的协作线索。").foregroundStyle(.secondary)
                }
                ForEach(visible) { item in card(item) }
                if offset > 0 || result?.more == true {
                    HStack {
                        Button("上一页") { offset = max(0, offset - size) }.disabled(offset == 0)
                        Spacer()
                        Text("第 \(offset / size + 1) 页").font(.footnote)
                        Spacer()
                        Button("下一页") { offset += size }.disabled(result?.more != true)
                    }.buttonStyle(.borderless).frame(minHeight: 44)
                }
            }
        }
        .privacySensitive().scrollContentBackground(.hidden).background(MobileCanvas())
        .navigationTitle(choosing ? "选择工作室线索" : "协作线索").navigationBarTitleDisplayMode(.inline)
        .searchable(text: $search, prompt: choosing ? "查找本地线索" : "在本页搜索标题或柏应号")
        .onChange(of: search) { _, _ in if choosing { offset = 0 } }
        .onChange(of: [stage, through, view]) { _, _ in offset = 0 }
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                WorkspaceGuide(topic: .network, client: client)
                Button { reload = UUID() } label: { Label("刷新协作线索", systemImage: "arrow.clockwise") }
            }
        }
        .navigationDestination(item: $route) { link in
            link.screen(client: client) {
                if choosing { choosing = false; reset() }
                reload = UUID()
            }
        }
        .task(id: key) { await load() }
        .task(id: "\(client.session)-\(client.available)") {
            names = [:]
            guard client.available, let reply = try? await client.request("pitchMembers", [:]),
                  !Task.isCancelled, reply.ok else { return }
            for person in reply.pitchMembers ?? [] { names[person.code] = person.name }
        }
    }

    private var filters: some View {
        DisclosureGroup(stage.isEmpty && through.isEmpty && view.isEmpty ? "筛选" : "筛选已生效") {
            Picker("阶段", selection: $stage) {
                Text("全部阶段").tag("")
                ForEach(Array(LeadPhase.allCases.prefix(8)), id: \.rawValue) { Text($0.title).tag($0.rawValue) }
            }
            Picker("参与方式", selection: $view) {
                Text("全部协作").tag("")
                Text("待我处理").tag("todo")
                Text("我方负责").tag("mine")
                Text("我发起的").tag("owner")
            }
            LeadDay(title: "截止日期及以前", value: $through)
            Button("清除筛选", action: reset)
        }
    }

    private func card(_ p: PitchResult.Item) -> some View {
        let responsible = (p.assignee ?? "").isEmpty ? p.owner : p.assignee ?? p.owner
        let name = p.code == responsible ? "我方" : names[responsible] ?? responsible
        let task = [p.todo, p.next].compactMap { $0 }.first { !$0.isEmpty } ?? "查看详情"
        return HStack(alignment: .top, spacing: 10) {
            Button {
                route = choosing ? .source(p.id, network: true) : .pitch(p.id, network: true, timeline: false)
            } label: {
                VStack(alignment: .leading, spacing: 6) {
                    Text(p.title).font(.headline).lineLimit(2)
                    Text(choosing ? p.owner : task).font(.subheadline)
                        .foregroundStyle((p.todo ?? "").isEmpty ? Color.secondary : .accentColor)
                    if !choosing {
                        Text([p.due ?? "", name].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }.frame(maxWidth: .infinity, minHeight: 56, alignment: .leading).contentShape(Rectangle())
            }.buttonStyle(.plain)
            if !choosing {
                Button { route = .pitch(p.id, network: true, timeline: true) } label: {
                    LeadBadge(stage: p.stage ?? "", label: p.stageText ?? "")
                }.buttonStyle(.plain).accessibilityHint("查看推进时间线")
            }
        }.padding(.vertical, 4)
    }

    private func reset() { stage = ""; view = ""; through = ""; search = ""; offset = 0 }
    private func load() async {
        result = nil
        issue = ""
        guard client.available else { return }
        var input: [String: Any] = ["kind": choosing ? "sources" : "list", "audience": "network", "offset": offset]
        do {
            if choosing {
                try await Task.sleep(for: .milliseconds(200))
                input["search"] = String(search.prefix(80))
            } else { input["board"] = ["stage": stage, "view": view, "through": through] }
            let next = try await client.pitch(input)
            try Task.checkCancellation()
            result = next
            session = client.session
        } catch { if !Task.isCancelled { issue = error.localizedDescription } }
    }
}

@MainActor
struct PitchDesk: View {
    let client: NativeClient
    let leadID, projectID, pitchID: String
    let changed: () -> Void
    @State private var network: Bool
    @State private var tab: Tab
    @State private var reload = UUID()
    @State private var session: Int?
    @State private var result: PitchResult?
    @State private var action: PitchAction?
    @State private var issue = ""

    private enum Tab: String, CaseIterable {
        case overview = "投入概况", tasks = "服务任务", agreement = "共担约定", payments = "收付核对", timeline = "推进时间线"
    }

    init(client: NativeClient, leadID: String = "", projectID: String = "", pitchID: String = "",
         network: Bool = false, timeline: Bool = false, changed: @escaping () -> Void = {}) {
        self.client = client
        self.leadID = leadID
        self.projectID = projectID
        self.pitchID = pitchID
        self.changed = changed
        _network = State(initialValue: network)
        _tab = State(initialValue: timeline ? .timeline : .overview)
    }
    private var audience: String { network ? "network" : "local" }

    var body: some View {
        List {
            if pitchID.isEmpty {
                Picker("投入范围", selection: $network) {
                    Text("工作室内部").tag(false)
                    Text("协作网络").tag(true)
                }.pickerStyle(.segmented).listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
            }
            if !issue.isEmpty {
                Text(issue)
                Button("重新读取") { reload = UUID() }
            } else if let result, session == client.session, client.available {
                if let p = result.item, let display = p.display {
                    summary(p)
                    content(p, display: display)
                } else {
                    Section {
                        Text(result.lead?.title ?? "前期投入").font(.title2.bold())
                        Text(result.lead == nil ? "此项目没有关联已立项的原线索。" :
                             network ? "全部伙伴接受后共担约定生效，确认前请核对共享范围。" : "登记外部采购、内部酬劳或工时估值，仅本工作室可见。")
                            .font(.subheadline).foregroundStyle(.secondary)
                        ForEach(result.forms ?? []) { form in
                            Button { action = form } label: {
                                Label(form.label, systemImage: "plus").frame(maxWidth: .infinity, minHeight: 28)
                            }.modifier(PrimarySaveStyle())
                        }
                    }
                }
            } else { ProgressView("正在核对投入…") }
        }
        .privacySensitive().scrollContentBackground(.hidden).background(MobileCanvas())
        .navigationTitle("线索协作").navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                WorkspaceGuide(topic: network ? .network : .leads, client: client)
                Button { reload = UUID() } label: { Label("刷新线索", systemImage: "arrow.clockwise") }
            }
        }
        .onChange(of: network) { _, _ in result = nil; tab = .overview }
        .onChange(of: client.session) { _, _ in action = nil }
        .task(id: "\(client.session)-\(client.available)-\(audience)-\(reload)") { await load() }
        .sheet(item: $action) { form in
            if let current = result, session == client.session {
                PitchEditor(client: client, result: current, action: form, audience: audience, origin: leadID) { next in
                    result = next
                    action = nil
                    if form.kind == "create" { tab = .agreement }
                    changed()
                }
            }
        }
    }

    private func load() async {
        result = nil
        issue = ""
        guard client.available else { return }
        do {
            var key = pitchID
            var next: PitchResult?
            if key.isEmpty {
                var input: [String: Any] = ["audience": audience, "kind": "list"]
                if !leadID.isEmpty { input["leadId"] = leadID }
                if !projectID.isEmpty { input["projectId"] = projectID }
                let page = try await client.pitch(input)
                key = page.items?.first?.id ?? ""
                next = page
            }
            if !key.isEmpty {
                next = try await client.pitch(["audience": audience, "kind": "detail", "id": key])
                guard next?.item?.id == key, next?.item?.display != nil else {
                    throw WorkspaceLoadError(message: "线索详情已变化，请刷新。")
                }
            }
            try Task.checkCancellation()
            session = client.session
            result = next
        } catch { if !Task.isCancelled { issue = error.localizedDescription } }
    }

    @ViewBuilder private func summary(_ p: PitchResult.Item) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 9) {
                Button { tab = .timeline } label: {
                    LeadBadge(stage: p.stage ?? "", label: p.stageText ?? "")
                }.buttonStyle(.plain).accessibilityHint("查看推进时间线")
                Text(p.title).font(.title2.bold())
                if let next = p.next, !next.isEmpty { Text(next) }
                if let due = p.due, !due.isEmpty { Label(due, systemImage: "calendar") }
                if let who = p.assignee, !who.isEmpty, who != "local" { Text("负责人  " + person(who, p)) }
                if let note = p.issue?.note { Label("异议核对中 · " + note, systemImage: "exclamationmark.circle") }
                if let todo = p.todo, !todo.isEmpty {
                    Button {
                        if todo == "确认收付" { tab = .payments }
                        else if todo.contains("约定") || p.issue != nil { tab = .agreement }
                        else { tab = .tasks }
                    } label: { Label(todo, systemImage: "arrow.right.circle").frame(minHeight: 44) }.buttonStyle(.borderless)
                }
            }.padding(.vertical, 5)
            .listRowBackground(LinearGradient(colors: [Color.indigo.opacity(0.09), Color.mint.opacity(0.08)],
                                              startPoint: .topLeading, endPoint: .bottomTrailing))
            Picker("查看", selection: $tab) {
                ForEach(Tab.allCases, id: \.self) { choice in
                    if choice != .agreement || p.rounds?.isEmpty == false { Text(choice.rawValue).tag(choice) }
                }
            }.pickerStyle(.menu)
        }
    }

    @ViewBuilder private func content(_ p: PitchResult.Item, display: PitchResult.Display) -> some View {
        switch tab {
        case .overview:
            if p.partner == true {
                Section("投入概况") {
                    metric("已确认投入", p.spent, primary: true)
                    metric("我方承担", p.mine?.share, primary: true)
                    metric("已承诺", p.reserved)
                    metric("本轮可用", p.remaining)
                    metric("已付（含预付）", p.paid)
                    metric("验收后待付", p.outstanding)
                    metric("预付", p.prepaid)
                    metric("工时估值（不计入共担）", p.estimated)
                }
            }
            if let mine = p.mine, mine.service > 0 {
                Section("服务收入 · 与合伙份额分开") {
                    metric("应收", mine.service)
                    metric("已收", mine.collected)
                }
            }
            actions("overview", p)
            if let project = p.linkedProject, !project.isEmpty {
                NavigationLink("查看关联项目") { NativeScreen(section: .project, client: client, projectID: project) }
            } else if p.owner == p.code && p.stage == "won" {
                Text("在原线索转商机、批准报价并赢单立项后，可关联项目。").font(.footnote)
            }
            if !display.events.isEmpty { Section("最近进展") { rows(Array(display.events.prefix(2)), p) } }
        case .tasks:
            Section("服务任务") {
                actions("tasks", p)
                if display.tasks.isEmpty { Text("尚无任务，可登记提案、初稿、打样等投入。") }
                rows(display.tasks, p, section: "task")
            }
        case .agreement:
            rounds(p, display: display)
            Section {
                Text("接受前请核对比例和上限。补充约定只适用于后续支出。").font(.footnote)
                actions("agreement", p)
            }
        case .payments:
            Section("收付核对") {
                Text("仅用于对账。垫付款、补款和服务费分开核对，登记不会自动付款或入账。").font(.footnote)
                rows(display.statement, p)
                actions("payments", p)
            }
            Section("收付记录") {
                if display.entries.isEmpty { Text("暂无记录") }
                rows(display.entries, p, section: "payment")
            }
        case .timeline:
            Section("推进时间线") {
                actions("timeline", p)
                ForEach(display.events.indices, id: \.self) { i in
                    LeadEvent(title: display.events[i].title, text: display.events[i].text)
                }
            }
        }
    }

    @ViewBuilder private func metric(_ title: String, _ amount: Int?, primary: Bool = false) -> some View {
        if let amount {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.subheadline).foregroundStyle(.secondary)
                Text(PitchAllocation.money(amount)).monospacedDigit().font(primary ? .title2.bold() : .headline)
                    .foregroundStyle(primary ? Color.accentColor : .primary).lineLimit(1).minimumScaleFactor(0.6)
            }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func person(_ code: String, _ p: PitchResult.Item) -> String { p.code == code ? "我方" : code }

    private func rounds(_ p: PitchResult.Item, display: PitchResult.Display) -> some View {
        let states = ["active": "已生效", "pending": "待确认", "accepted": "已接受", "declined": "已拒绝", "cancelled": "已取消"]
        let rounds = p.rounds ?? []
        return ForEach(rounds.indices, id: \.self) { index in
            let round = rounds[index]
            Section(display.headings.indices.contains(index) ? display.headings[index].title : "共担约定") {
                Text((states[round.state] ?? "待核对") + " · " + (round.loss == "owner" ? "未中选或取消由发起方承担" : "未中选或取消仍按约定比例共担"))
                    .font(.subheadline)
                ForEach(round.shares.indices, id: \.self) { i in
                    let share = round.shares[i]
                    let values = round.state == "active" ? round.amounts : round.caps
                    VStack(alignment: .leading, spacing: 5) {
                        Text(person(share.code, p) + " · " + (states[share.state] ?? "待核对")).font(.headline)
                        Text((round.solo ? "原比例 " : "比例 ") + PitchAllocation.percent(share.bps)).font(.subheadline)
                        if values.indices.contains(i) {
                            metric(round.state == "active" ? "本轮承担" : "承担上限", values[i])
                        }
                    }
                }
                ForEach(round.lines) { line in
                    DisclosureGroup((display.tasks.first { $0.id == line.id }?.title ?? "任务") + " · 分担明细") {
                        ForEach(round.shares.indices, id: \.self) { i in
                            if line.cents.indices.contains(i) {
                                metric(person(round.shares[i].code, p), line.cents[i])
                            }
                        }
                    }
                }
            }
        }
    }

    private func rows(_ list: [PitchResult.Row], _ p: PitchResult.Item, section: String = "") -> some View {
        ForEach(list.indices, id: \.self) { i in
            let item = list[i]
            VStack(alignment: .leading, spacing: 6) {
                Text(item.title).font(.headline)
                Text(item.text).font(.subheadline).lineSpacing(3)
            }.padding(.vertical, 6)
            if !section.isEmpty, let key = item.id { actions(section, p, subject: key) }
        }
    }

    private func actions(_ section: String, _ p: PitchResult.Item, subject: String = "") -> some View {
        let actions = (p.forms ?? []).filter { $0.section == section && $0.subject == subject }
        return ForEach(actions) { form in
            Button { action = form } label: {
                Label(form.label, systemImage: "arrow.up.right.circle").frame(minHeight: 44)
            }.accessibilityIdentifier("native-pitch-" + form.kind)
        }
    }
}
