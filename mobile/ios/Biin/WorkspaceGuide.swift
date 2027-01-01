import SwiftUI

@MainActor
struct WorkspaceGuide: View {
    let topic: GuideTopic
    let client: NativeClient?
    var ready = false
    var projectID = ""
    var offline: (title: String, attention: String, steps: String)? = nil
    @State private var presented = false
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Button { presented = true } label: {
            Image(systemName: "sparkles")
                .font(.system(size: 19, weight: .medium))
                .foregroundStyle(LinearGradient(colors: [.cyan, .indigo, .purple],
                                                startPoint: .topLeading, endPoint: .bottomTrailing))
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel("\((offline ?? topic.guidance).title)使用提示")
        .accessibilityIdentifier("native-guide-\(topic.rawValue)")
        .sheet(isPresented: $presented) {
            GuideSheet(topic: topic, client: offline == nil ? client : nil, projectID: projectID, info: offline ?? topic.guidance)
                .presentationDetents(offline == nil && client?.available == true ? [.large] : [.medium, .large])
                .presentationDragIndicator(.visible)
                .opacity(phase == .active ? 1 : 0)
                .accessibilityHidden(phase != .active)
        }
        .onChange(of: client?.session) { _, _ in presented = false }
        .onChange(of: client?.available) { _, active in if active == false { presented = false } }
        #if DEBUG && targetEnvironment(simulator)
        .task(id: ready) {
            if ready && topic == .project && NativeTestWorkspace.scene == "guide" { presented = true }
        }
        #endif
    }
}

private struct GuideSheet: View {
    let topic: GuideTopic
    let client: NativeClient?
    let projectID: String
    let info: (title: String, attention: String, steps: String)
    @Environment(\.dismiss) private var dismiss
    @State private var canAsk = false
    @State private var asking = false
    @State private var advice = ""
    @State private var failed = false

    private var instructions: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                paragraph("注意事项", icon: "lightbulb", text: info.attention)
                paragraph("操作指引", icon: "list.bullet", text: info.steps)
                if !advice.isEmpty {
                    paragraph("AI 建议", icon: "sparkles", text: advice)
                }
                if failed {
                    Text("暂时无法生成建议，可继续查看上面的本机提示。")
                        .foregroundStyle(.secondary)
                }
                if canAsk {
                    VStack(spacing: 10) {
                        Button { asking = true } label: {
                            HStack {
                                if asking { ProgressView() }
                                Text(asking ? "整理中…" : "请 AI 补充建议")
                            }
                            .frame(maxWidth: .infinity, minHeight: 28)
                        }
                        .modifier(PrimarySaveStyle())
                        .accessibilityIdentifier("native-guide-generate")
                        .disabled(asking)
                        Text("只发送页面类型，不发送表单内容或项目资料。生成建议可能消耗 AI 额度。")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }
            .padding(20)
            .frame(maxWidth: 620, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .navigationTitle(info.title + "提示")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { done }
    }

    private var done: some ToolbarContent {
        ToolbarItem(placement: .confirmationAction) {
            Button("完成") { dismiss() }.accessibilityIdentifier("native-guide-close")
        }
    }

    var body: some View {
        NavigationStack {
            if let client, client.available {
                InsightConversation(topic: topic, projectID: projectID, client: client)
                    .id(client.session)
                    .navigationTitle("经营问答")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .topBarLeading) {
                            NavigationLink("指引") { instructions }
                                .accessibilityIdentifier("insight-guide")
                        }
                        done
                    }
            } else {
                instructions
            }
        }
        #if DEBUG && targetEnvironment(simulator)
        .task { await NativeTestWorkspace.signal("guide") }
        #endif
        .task {
            // The initial read only asks whether this account can opt into AI.
            guard let client, client.available else { return }
            let access = try? await client.request("guide", ["topic": topic.rawValue, "generate": false])
            if !Task.isCancelled { canAsk = access?.ok == true && access?.canAsk == true }
        }
        .task(id: asking) {
            guard asking, canAsk, let client else { return }
            defer { asking = false }
            failed = false
            do {
                let reply = try await client.request("guide", ["topic": topic.rawValue, "generate": true])
                try Task.checkCancellation()
                guard reply.ok, reply.ai == true, let text = reply.summary, !text.isEmpty else {
                    failed = true
                    return
                }
                advice = text
            } catch is CancellationError {
                return
            } catch {
                failed = true
            }
        }
    }

    private func paragraph(_ title: String, icon: String, text: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(title, systemImage: icon).font(.headline).foregroundStyle(Color.accentColor)
            Text(text).lineSpacing(5).fixedSize(horizontal: false, vertical: true)
        }
    }
}

// The same sheet is used from every native page, including editors. Nothing
// from an editor is included in the context of a question.
@MainActor
private struct InsightConversation: View {
    let topic: GuideTopic
    let projectID: String
    let client: NativeClient
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var withContext = true
    @State private var turns: [InsightTurn] = []
    @State private var pending = ""
    @State private var issue = ""
    @State private var loading = false
    @State private var leadRoute: LeadRoute?
    @State private var calendarSource: String?
    @State private var projectSource: String?
    @State private var editing = false
    @State private var policy: InsightResult?
    @FocusState private var writing: Bool
    @State private var sentDraft = ""
    @State private var work: Task<Void, Never>?
    @State private var shown = Set<String>()
    private var busy: Bool { !pending.isEmpty || loading }
    private var history: InsightHistory? { client.snapshots?.insights }
    private var starters: [String] {
        projectID.isEmpty || !withContext ? ["明天我有活吗？", "本周要跟进哪些线索？", "上个月的税务情况怎么样？"] :
            ["这个项目整体情况怎么样？", "这单还有多少没收？", "回款还差多少，需要开票吗？帮我评估一下"]
    }

    private var welcome: some View {
        VStack(alignment: .leading, spacing: 12) {
            Image(systemName: "sparkles")
                .font(.title).foregroundStyle(LinearGradient(colors: [.cyan, .indigo, .purple],
                                                             startPoint: .topLeading, endPoint: .bottomTrailing))
                .accessibilityHidden(true)
            Text("想先了解什么？").font(.title2.bold())
            Text("按你的权限核对已保存的记录，对话临时保留。")
                .font(.subheadline).foregroundStyle(.secondary).padding(.bottom, 8)
            ForEach(starters, id: \.self) { item in
                Button { ask(item) } label: {
                    HStack(spacing: 12) {
                        Text(item).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                        Image(systemName: "arrow.up.right").font(.footnote.bold()).accessibilityHidden(true)
                    }
                    .padding(.horizontal, 16).padding(.vertical, 14)
                    .frame(maxWidth: .infinity, minHeight: 54, alignment: .leading)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18))
                }.buttonStyle(.plain).foregroundStyle(Color.accentColor).disabled(busy)
            }
        }
        .padding(.top, 8).frame(maxWidth: .infinity, alignment: .leading)
    }

    private var composer: some View {
        VStack(spacing: 4) {
            if !issue.isEmpty || text.utf16.count > 600 {
                Text(text.utf16.count > 600 ? "请将问题缩短到 600 字以内。" : issue)
                    .font(.footnote).foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if !projectID.isEmpty || !turns.isEmpty {
                HStack(spacing: 12) {
                    Toggle(projectID.isEmpty ? "沿用上次提问范围" : "关联当前项目", isOn: $withContext)
                        .tint(Color.accentColor).font(.subheadline).disabled(busy)
                    if !turns.isEmpty {
                        Button { clear() } label: {
                            Label("清空对话", systemImage: "trash").labelStyle(.iconOnly)
                                .frame(minWidth: 44, minHeight: 44)
                        }.disabled(busy).accessibilityIdentifier("insight-clear")
                    }
                }.frame(minHeight: 44)
            }
            HStack(alignment: .bottom, spacing: 8) {
                TextField("问问工作台", text: $text, axis: .vertical)
                    .textFieldStyle(.plain).lineLimit(1...4).tint(Color.accentColor)
                    .padding(.leading, 12).padding(.vertical, 12)
                    .privacySensitive().autocorrectionDisabled().focused($writing)
                    .accessibilityIdentifier("insight-query")
                Button {
                    if pending.isEmpty { ask(text) } else { stop() }
                } label: {
                    Image(systemName: pending.isEmpty ? "arrow.up" : "stop.fill")
                        .font(.body.weight(.semibold)).foregroundStyle(.white)
                        .frame(width: 44, height: 44)
                        .background(LinearGradient(colors: [.blue, .indigo], startPoint: .topLeading,
                                                   endPoint: .bottomTrailing), in: Circle())
                }
                .buttonStyle(.plain)
                .opacity(!pending.isEmpty || !clean(text).isEmpty ? 1 : 0.42)
                .disabled(loading || (pending.isEmpty && (clean(text).isEmpty || text.utf16.count > 600)))
                .accessibilityLabel(pending.isEmpty ? "发送" : "停止")
                .accessibilityIdentifier("insight-send")
            }
            .padding(6)
            .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 28))
            .overlay(RoundedRectangle(cornerRadius: 28).stroke(Color.indigo.opacity(0.14)))
        }
        .padding(.horizontal, 16).padding(.vertical, 8)
        .frame(maxWidth: 700).frame(maxWidth: .infinity)
        .background(.regularMaterial)
    }

    var body: some View {
        ScrollViewReader { reader in
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if turns.isEmpty && !busy { welcome }
                    ForEach(turns) { turn in
                        answer(turn, current: turn.id == turns.last?.id).id(turn.id)
                    }
                    if loading || (!pending.isEmpty && turns.last?.id != pending) {
                        ProgressView(loading ? "正在核对设置与会话…" : "正在核对工作台…")
                            .frame(maxWidth: .infinity, alignment: .leading).id("working")
                    }
                }
                .padding(18).frame(maxWidth: 700, alignment: .leading).frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .accessibilityIdentifier("insight-feed")
            .onChange(of: turns.last?.id) { _, id in
                if let id { reader.scrollTo(id, anchor: .top) }
            }
            .onChange(of: pending) { _, id in
                if !id.isEmpty { reader.scrollTo("working", anchor: .bottom) }
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { composer }
        .background(MobileCanvas())
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { writing = false; loadSettings() } label: {
                    Label("问答设置", systemImage: "slider.horizontal.3")
                }.disabled(busy).accessibilityIdentifier("insight-settings")
            }
        }
        .privacySensitive()
        .navigationDestination(item: $calendarSource) { day in
            NativeScreen(section: .calendar, client: client, initialDay: day)
        }
        .navigationDestination(item: $projectSource) { key in
            NativeScreen(section: .project, client: client, projectID: key)
        }
        .navigationDestination(item: $leadRoute) { link in link.screen(client: client) }
        .sheet(isPresented: $editing) {
            if let policy {
                InsightSettings(client: client, policy: policy) {
                    history?.clear()
                    turns.removeAll()
                    issue = "设置已更新。"
                    editing = false
                }
            }
        }
        .task {
            let values = history?.retrieve() ?? []
            guard !values.isEmpty else { return }
            loading = true
            defer { loading = false }
            if let result = try? await get(["action": "resume", "ids": values.map(\.id)]),
               !Task.isCancelled, result.insight?.valid == true {
                turns = values
            } else { history?.clear() }
        }
        .task(id: turns.first?.id) {
            guard let first = turns.first else { return }
            do {
                try await Task.sleep(for: .seconds(max(0.1, min(595, 595 + first.opened.timeIntervalSinceNow))))
                turns.removeAll { !(0..<595).contains(-$0.opened.timeIntervalSinceNow) }
                shown.formIntersection(turns.map(\.id))
            } catch {}
        }
        .onDisappear { shown.removeAll(); stop() }
    }

    private func suggestions(_ questions: [String]) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack {
                ForEach(questions, id: \.self) { label in
                    Button(label) { ask(label) }.buttonStyle(.bordered).font(.subheadline)
                }
            }
        }.disabled(busy)
    }

    private func answer(_ turn: InsightTurn, current: Bool) -> some View {
        let result = turn.result
        let masked = turn.hidden && !shown.contains(turn.id)
        let hide: (String) -> String = { OverviewPrivacy.text($0, hidden: masked) }
        return VStack(alignment: .leading, spacing: 11) {
            Text(hide(turn.query)).font(.body)
                .padding(.horizontal, 16).padding(.vertical, 12)
                .background(Color.indigo.opacity(0.12), in: RoundedRectangle(cornerRadius: 20))
                .padding(.leading, 30).frame(maxWidth: .infinity, alignment: .trailing)
            HStack {
                Text(hide([result.scope, result.period].compactMap { $0 }.joined(separator: " · ")))
                    .font(.footnote).foregroundStyle(.secondary)
                if turn.hidden {
                    Button(masked ? "显示金额" : "隐藏金额") {
                        if masked { shown.insert(turn.id) } else { shown.remove(turn.id) }
                    }.font(.footnote)
                }
            }
            if let used = result.used, !used.isEmpty {
                Text(used).font(.footnote).foregroundStyle(.secondary)
                    .accessibilityIdentifier("insight-provenance")
            }
            facts(turn, masked: masked)
            if let notice = result.notice, !notice.isEmpty {
                Text(hide(notice)).font(.footnote).foregroundStyle(.secondary)
            }
            if current {
                ForEach(result.choices ?? [], id: \.label) { choice in
                    Button(hide(choice.label)) { ask(choice.text, project: choice.projectId) }.disabled(busy)
                }
            }
            if !turn.analysis.isEmpty || (pending == turn.id && result.running == true) {
                Divider()
                Label("智能分析 · 供参考", systemImage: "sparkles").font(.subheadline.weight(.medium))
                Text(masked ? "显示金额后查看建议" : turn.analysis).textSelection(.enabled)
            }
            if !turn.warning.isEmpty { Text(turn.warning).font(.footnote).foregroundStyle(.secondary) }
            DisclosureGroup("核对来源") {
                VStack(alignment: .leading, spacing: 8) {
                    if let stamp = result.asOf, let at = parse(stamp) { Text("核对于 \(at.formatted())") }
                    if let shared = result.shared, !masked { Text(shared.joined(separator: "\n")) }
                    ForEach(result.sources ?? [], id: \.label) { item in
                        if let destination = item.destination, !topic.rawValue.hasSuffix("Form") {
                            Button(hide(item.label)) { openSource(item, destination: destination) }
                                .frame(minHeight: 44).disabled(busy)
                        } else { Text(hide(item.label)) }
                    }
                }.frame(maxWidth: .infinity, alignment: .leading)
            }.font(.footnote)
            if current && !busy {
                if result.canAnalyze == true && result.shared == nil {
                    Button("请豆包分析汇总") { ask(turn.query, analyze: true) }.buttonStyle(.bordered)
                }
                if !masked { suggestions(result.prompts ?? []) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    @ViewBuilder
    private func facts(_ turn: InsightTurn, masked: Bool) -> some View {
        let r = turn.result
        let cards = r.cards ?? []
        let useCards = !cards.isEmpty && !turn.plain
        Text(OverviewPrivacy.text(r.summary ?? "", hidden: masked))
            .lineSpacing(4).textSelection(.enabled)
        if useCards {
            ForEach(cards.indices, id: \.self) { i in
                let cell = cards[i]
                let ink = cell.tone == "attention" ? Color.orange : Color.accentColor
                VStack(alignment: .leading, spacing: 5) {
                    Label(cell.label, systemImage: cell.kind == "date" ? "calendar" : cell.kind == "amount" ? "creditcard" : "checklist")
                        .font(.footnote.weight(.medium)).foregroundStyle(ink)
                    Text(masked && cell.kind == "amount" ? OverviewPrivacy.mask : OverviewPrivacy.text(cell.value, hidden: masked))
                        .font(i == 0 ? .title.bold() : .title3.weight(.semibold))
                        .monospacedDigit().foregroundStyle(i == 0 ? ink : Color.primary)
                        .minimumScaleFactor(0.8).fixedSize(horizontal: false, vertical: true)
                    if !cell.detail.isEmpty {
                        Text(OverviewPrivacy.text(cell.detail, hidden: masked)).font(.footnote).foregroundStyle(.secondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(i == 0 ? 16 : 12)
                .background(LinearGradient(colors: [ink.opacity(i == 0 ? 0.11 : 0.025), Color(uiColor: .systemBackground)],
                                           startPoint: .topLeading, endPoint: .bottomTrailing),
                            in: RoundedRectangle(cornerRadius: 16))
                .accessibilityElement(children: .combine)
            }
        }
        let rows = r.lines ?? []
        let count = !useCards ? rows.count : ["pitch", "money"].contains(r.topic ?? "") ? 0 : min(rows.count, 3)
        ForEach(0..<count, id: \.self) { i in
            Text(OverviewPrivacy.text(rows[i], hidden: masked)).font(.subheadline)
        }
        if !cards.isEmpty {
            Button(useCards ? "查看原文" : "查看卡片") {
                if let index = turns.firstIndex(where: { $0.id == turn.id }) {
                    turns[index].plain.toggle()
                    history?.keep(turns)
                }
            }.font(.footnote).frame(minHeight: 44).accessibilityIdentifier("insight-toggle-facts")
        }
    }

    private func openSource(_ source: InsightResult.Source, destination: WorkspaceModule) {
        guard !busy, client.available else { return }
        if let target = source.target {
            switch target.operation {
            case "day": calendarSource = target.key; return
            case "sourceProject": projectSource = target.key; return
            case "timeline": leadRoute = .lead(target.key, timeline: true); return
            case "localPitch", "sharedPitch":
                leadRoute = .pitch(target.key, network: target.operation == "sharedPitch", timeline: false)
                return
            default: break
            }
        } else if destination == .networkPitches { leadRoute = .board; return }
        else if destination == .leads { leadRoute = .index; return }
        guard let target = source.target else {
            dismiss()
            client.open(destination)
            return
        }
        loading = true
        issue = ""
        work = Task {
            defer { loading = false }
            do {
                var params: [String: Any] = ["operation": target.operation, "id": target.key]
                if ["sourceEntries", "sourceTax", "sourceReports"].contains(target.operation) {
                    params["month"] = source.month ?? ""
                }
                let reply = try await client.request("studioAction", params)
                try Task.checkCancellation()
                guard reply.ok else {
                    issue = reply.error.isEmpty ? "请刷新工作台后重试。" : reply.error
                    return
                }
                dismiss()
                client.revealStudio(target.topic)
            } catch {
                if !Task.isCancelled { issue = error.localizedDescription }
            }
        }
    }

    private func parse(_ stamp: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.date(from: stamp)
    }
    private func clean(_ value: String) -> String {
        value.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func get(_ data: [String: Any]) async throws -> WorkspaceReply {
        let reply = try await client.request("insight", data)
        try Task.checkCancellation()
        if !reply.ok || reply.insight == nil {
            if [401, 403, 409].contains(reply.status) {
                turns.removeAll()
                history?.clear()
            }
            throw WorkspaceLoadError(message: reply.error.isEmpty ? "请核对工作台版本和当前权限。" : reply.error)
        }
        return reply
    }

    private func loadSettings() {
        loading = true
        issue = ""
        work = Task {
            defer { loading = false }
            do {
                policy = try await get(["action": "settings"]).insight
                editing = policy != nil
            } catch {
                if !Task.isCancelled { issue = error.localizedDescription }
            }
        }
    }

    private func ask(_ raw: String, analyze: Bool = false, project: String? = nil) {
        let query = clean(raw)
        guard !busy, !query.isEmpty, query.utf16.count <= 600, client.available else { return }
        writing = false
        sentDraft = clean(text) == query ? text : ""
        if !sentDraft.isEmpty { text = "" }
        let id = UUID().uuidString
        pending = id
        issue = ""
        var context = ["page": topic.rawValue]
        if let project { context["projectId"] = project }
        else if withContext && !projectID.isEmpty { context["projectId"] = projectID }
        var payload: [String: Any] = ["action": "ask", "text": query, "id": id, "context": context]
        if analyze { payload["analyze"] = true }
        if withContext, let prior = turns.last { payload["previous"] = prior.id }
        work = Task {
            defer { if pending == id { pending = "" } }
            do {
                let reply = try await get(payload)
                guard let result = reply.insight, pending == id else { return }
                turns.append(InsightTurn(id: id, query: query, result: result, amountPreference: reply.amountPreference, analysis: result.analysis ?? ""))
                turns = Array(turns.suffix(10))
                sentDraft = ""
                history?.keep(turns)
                guard result.running == true else { return }
                var offset = result.analysis?.utf16.count ?? 0
                while !Task.isCancelled && pending == id {
                    let packet = try await get(["action": "read", "id": id, "offset": offset])
                    guard pending == id, let index = turns.firstIndex(where: { $0.id == id }) else { return }
                    guard let r = packet.insight, let end = r.offset, end <= 16000,
                          end == offset + (r.chunk?.utf16.count ?? 0) else {
                        throw WorkspaceLoadError(message: "分析片段不连续，请重新核对。")
                    }
                    if let used = r.used { turns[index].result.used = used }
                    turns[index].analysis += r.chunk ?? ""
                    turns[index].warning = r.warning ?? ""
                    history?.keep(turns)
                    if r.done == true { return }
                    offset = end
                }
            } catch {
                if pending == id && !Task.isCancelled {
                    if text.isEmpty { text = sentDraft }
                    sentDraft = ""
                    issue = error.localizedDescription
                    interrupted(id)
                }
            }
        }
    }

    private func interrupted(_ id: String) {
        if let index = turns.firstIndex(where: { $0.id == id }) {
            turns[index].result.used = "工作台核对 · 分析未完成"
            history?.keep(turns)
        }
    }

    private func stop() {
        let id = pending
        pending = ""
        work?.cancel()
        guard !id.isEmpty else { return }
        if text.isEmpty { text = sentDraft }
        sentDraft = ""
        interrupted(id)
        issue = "已停止。"
        Task { _ = try? await client.request("insight", ["action": "stop", "id": id]) }
    }

    private func clear() {
        turns.removeAll()
        shown.removeAll()
        history?.clear()
        loading = true
        issue = ""
        work = Task {
            defer { loading = false }
            do { _ = try await get(["action": "forget"]) }
            catch { if !Task.isCancelled { issue = "本机已清空，工作台上的临时查询将自动过期。" } }
        }
    }
}

@MainActor
private struct InsightSettings: View {
    let client: NativeClient
    let policy: InsightResult
    let saved: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var enabled = false
    @State private var financial = false
    @State private var modules = Set<String>()
    @State private var saving = false
    @State private var issue = ""
    private var choices: [String] {
        ["calendar", "projects", "leads"] + (financial ? ["pitch", "tax", "money"] : [])
    }
    private let labels = ["calendar": "日程", "projects": "项目进度", "leads": "线索",
                          "pitch": "前期投入", "tax": "税务", "money": "收支"]
    var body: some View {
        NavigationStack {
            Form {
                if policy.canManage == true {
                    Section {
                        Toggle("启用智能分析", isOn: $enabled).disabled(policy.ready != true && !enabled)
                        if policy.changed == true { Text("服务来源已变更，请重新核对。") }
                        if policy.ready != true { Text("请先在公司与设置中连接豆包。") }
                    } footer: {
                        Text("查数在工作台完成。开启后，询问整体情况、评估或建议会向方舟发送获准模块的统计摘要，不发送原问题、姓名或单据。跨回款与开票需要同时允许收支和税务。")
                    }
                    Section("服务与额度") {
                        Text(policy.source ?? "")
                        Text(policy.model ?? "")
                        Text(policy.charge ?? "")
                    }
                    if enabled {
                        Section("可分析范围") {
                            Toggle("允许财税及投入摘要", isOn: $financial)
                            ForEach(choices, id: \.self) { key in
                                Toggle(labels[key] ?? key, isOn: Binding(get: { modules.contains(key) }, set: { on in
                                    if on { modules.insert(key) } else { modules.remove(key) }
                                }))
                            }
                        }
                    }
                    if !issue.isEmpty { Text(issue).foregroundStyle(.secondary) }
                    Button("保存设置") { save() }
                        .disabled(saving || (enabled && (policy.ready != true || modules.isDisjoint(with: choices))))
                } else {
                    Text("可按你的查看权限核对工作台记录。智能分析由工作室主账号管理。")
                }
            }
            .disabled(saving)
            .navigationTitle("问答设置").navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("返回") { dismiss() }.disabled(saving) }
            .interactiveDismissDisabled(saving)
            .onAppear {
                enabled = policy.enabled == true
                financial = policy.financial == true
                modules = Set(policy.modules ?? [])
            }
        }
    }
    private func save() {
        guard !saving else { return }
        saving = true
        Task {
            defer { saving = false }
            do {
                let reply = try await client.request("insight", ["action": "configure", "enabled": enabled,
                    "financial": financial, "modules": choices.filter { modules.contains($0) },
                    "revision": policy.revision ?? -1, "origin": policy.origin ?? ""])
                guard reply.ok, reply.insight?.canManage == true else {
                    issue = reply.error.isEmpty ? "请重新核对工作台状态。" : reply.error
                    return
                }
                saved()
            } catch { issue = "请返回设置确认保存结果。" }
        }
    }
}
