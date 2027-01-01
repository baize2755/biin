import SwiftUI

// Route both list selections and assistant references through the same authenticated
// native screens. A local source, a project and a shared pitch have distinct IDs.
enum LeadRoute: Hashable {
    case index, board
    case lead(String, timeline: Bool)
    case source(String, network: Bool)
    case project(String)
    case pitch(String, network: Bool, timeline: Bool)

    @MainActor @ViewBuilder
    func screen(client: NativeClient, changed: @escaping () -> Void = {}) -> some View {
        switch self {
        case .index: NativeScreen(section: .leads, client: client)
        case .board: PitchBoard(client: client)
        case let .lead(id, timeline): LeadDesk(client: client, id: id, timeline: timeline, changed: changed)
        case let .source(id, network): PitchDesk(client: client, leadID: id, network: network, changed: changed)
        case let .project(id): PitchDesk(client: client, projectID: id, changed: changed)
        case let .pitch(id, network, timeline):
            PitchDesk(client: client, pitchID: id, network: network, timeline: timeline, changed: changed)
        }
    }
}

enum LeadPhase: String, CaseIterable {
    case brief, proposal, submitted, waiting, paused, won, lost, cancelled, converted, archived
    var title: String {
        switch self {
        case .brief: "需求沟通"
        case .proposal: "准备方案"
        case .submitted: "已提交"
        case .waiting: "待反馈"
        case .paused: "暂停"
        case .won: "已中选"
        case .lost: "未中选"
        case .cancelled: "已取消"
        case .converted: "已转商机"
        case .archived: "已归档"
        }
    }
    var color: Color {
        switch self {
        case .won: .blue
        case .submitted, .converted: .purple
        case .waiting: .orange
        case .lost, .cancelled: .pink
        case .paused, .archived: .secondary
        case .proposal: .indigo
        case .brief: .cyan
        }
    }
}

struct LeadBadge: View {
    let stage: String
    var label = ""
    var body: some View {
        let phase = LeadPhase(rawValue: stage)
        let tone = phase?.color ?? .accentColor
        HStack(spacing: 6) {
            Circle().fill(tone).frame(width: 7, height: 7)
            Text(label.isEmpty ? phase?.title ?? "跟进中" : label)
                .font(.footnote.weight(.semibold)).foregroundStyle(.primary)
            Image(systemName: "chevron.right").font(.caption2).foregroundStyle(.secondary)
        }
        .padding(.vertical, 7).padding(.horizontal, 10)
        .background(tone.opacity(0.13), in: Capsule())
        .frame(minHeight: 44).contentShape(Rectangle())
    }
}

struct LeadDay: View {
    let title: String
    @Binding var value: String

    private var selection: Binding<Date> {
        Binding(get: {
            let parts = value.split(separator: "-").compactMap { Int($0) }
            guard parts.count == 3 else { return Date() }
            return WorkspaceDates.calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) ?? Date()
        }, set: { value = WorkspaceDates.day($0) })
    }
    var body: some View {
        Toggle(title, isOn: Binding(get: { !value.isEmpty }, set: { enabled in
            value = enabled ? WorkspaceDates.day(Date()) : ""
        })).tint(Color.accentColor)
        if !value.isEmpty {
            DatePicker(title, selection: selection, in: WorkspaceDates.interval, displayedComponents: .date)
                .environment(\.calendar, WorkspaceDates.calendar)
                .environment(\.timeZone, WorkspaceDates.calendar.timeZone)
        }
    }
}

struct LeadEvent: View {
    let title, text: String
    var stamp = ""
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Circle().fill(Color.accentColor).frame(width: 9, height: 9).padding(.top, 6)
            VStack(alignment: .leading, spacing: 7) {
                if !stamp.isEmpty { Text(stamp).font(.caption).foregroundStyle(.secondary) }
                Text(title).font(.headline)
                if !text.isEmpty { Text(text).font(.subheadline).lineSpacing(3) }
            }.frame(maxWidth: .infinity, alignment: .leading)
        }.padding(.vertical, 6).accessibilityElement(children: .combine)
    }
}

@MainActor
private struct LeadDesk: View {
    let client: NativeClient
    let id: String
    @State var timeline: Bool
    let changed: () -> Void
    @State private var result: WorkspaceReply?
    @State private var issue = ""
    @State private var reload = UUID()
    @State private var editor: LeadEdit?
    @State private var session: Int?

    var body: some View {
        List {
            if !issue.isEmpty {
                Text(issue)
                Button("重新读取") { reload = UUID() }
            } else if let page = result, let lead = page.lead, session == client.session, client.available {
                header(lead, page)
                if timeline { events(lead) } else { profile(lead, page) }
            } else { ProgressView("正在读取线索…") }
        }
        .privacySensitive()
        .scrollContentBackground(.hidden).background(MobileCanvas())
        .navigationTitle(timeline ? "推进时间线" : "线索详情").navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                WorkspaceGuide(topic: .leads, client: client)
                Button { reload = UUID() } label: { Label("刷新线索", systemImage: "arrow.clockwise") }
            }
        }
        .task(id: "\(client.session)-\(client.available)-\(reload)") {
            result = nil
            issue = ""
            guard client.available else { return }
            do {
                let response = try await client.request("leadDetail", ["id": id])
                try Task.checkCancellation()
                guard response.ok, response.lead?.id == id else {
                    issue = response.error.isEmpty ? "线索已变更或没有查看权限。" : response.error
                    return
                }
                session = client.session
                result = response
            } catch { if !Task.isCancelled { issue = error.localizedDescription } }
        }
        .sheet(item: $editor) { action in
            if let page = result, let lead = page.lead, session == client.session {
                NavigationStack {
                    LeadEditor(client: client, page: page, lead: lead, action: action) {
                        editor = nil
                        reload = UUID()
                        changed()
                    }
                }
            }
        }
        .onChange(of: client.session) { _, _ in editor = nil }
    }

    @ViewBuilder private func header(_ lead: SalesLead, _ page: WorkspaceReply) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 10) {
                Button { timeline = true } label: { LeadBadge(stage: lead.stage) }
                    .buttonStyle(.plain).accessibilityHint("查看推进时间线")
                Text(lead.title).font(.title2.bold()).accessibilityAddTraits(.isHeader)
                if let company = lead.company, !company.isEmpty { Text(company).foregroundStyle(.secondary) }
                if let next = lead.next, !next.isEmpty {
                    Label(next, systemImage: "arrow.forward.circle").font(.subheadline)
                }
                if let day = lead.followUpDate, !day.isEmpty {
                    Label("下次跟进  " + day, systemImage: "calendar").font(.subheadline)
                }
                if page.canWrite && lead.status == "open" {
                    Button { editor = .touch } label: {
                        Label("记跟进", systemImage: "plus").frame(maxWidth: .infinity, minHeight: 28)
                    }.modifier(PrimarySaveStyle()).accessibilityIdentifier("native-lead-touch")
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 8)
            .listRowBackground(LinearGradient(colors: [Color.indigo.opacity(0.09), Color.mint.opacity(0.08)],
                                              startPoint: .topLeading, endPoint: .bottomTrailing))
            if page.canPitch == true {
                NavigationLink {
                    PitchDesk(client: client, leadID: lead.id)
                } label: { Label("前期投入与协作", systemImage: "person.2").frame(minHeight: 44) }
            }
        }
        Picker("查看线索", selection: $timeline) {
            Text("线索详情").tag(false)
            Text("推进时间线").tag(true)
        }.pickerStyle(.segmented).listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
    }

    @ViewBuilder private func profile(_ lead: SalesLead, _ page: WorkspaceReply) -> some View {
        if page.canWrite && lead.status != "converted" {
            Section {
                if lead.status == "open" {
                    Button { editor = .convert } label: { Label("转为商机", systemImage: "arrow.up.right.circle") }
                    Button { editor = .edit } label: { Label("编辑线索", systemImage: "pencil") }
                }
                Button { editor = .archive } label: {
                    Label(lead.status == "archived" ? "恢复线索" : "归档线索", systemImage: "archivebox")
                }
            }
        }
        Section("需求与联系") {
            if let amount = lead.expectedCents {
                LabeledContent("预估金额", value: PitchAllocation.money(amount)).monospacedDigit()
            }
            field("业务类型", page.categories?.first(where: { $0.id == lead.categoryId })?.name)
            field("联系人", lead.person)
            field("联系方式", lead.contact)
            field("负责人", lead.owner)
            field("来源", lead.source)
            if let notes = lead.notes, !notes.isEmpty { Text(notes) }
        }.textSelection(.enabled)
        if let materials = lead.materials, !materials.isEmpty {
            Section("内部材料") {
                ForEach(materials) { material in LeadFileLink(client: client, file: material) }
            }
        }
        if let last = lead.history?.first {
            Section("最近沟通") {
                event(last)
                Button("查看完整进展") { timeline = true }
            }
        }
    }

    @ViewBuilder private func field(_ name: String, _ value: String?) -> some View {
        if let value, !value.isEmpty { LabeledContent(name, value: value) }
    }

    private func events(_ lead: SalesLead) -> some View {
        Section("最近进展") { ForEach(lead.events) { item in event(item) } }
    }

    private func event(_ entry: SalesLead.Entry) -> some View {
        let phase = LeadPhase(rawValue: entry.phase ?? "")?.title ?? "沟通"
        let title = entry.title ?? [entry.summary ?? phase, entry.actorName ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")
        let stamp = entry.stamp ?? entry.createdAt ?? entry.date ?? ""
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = formatter.date(from: stamp) ?? ISO8601DateFormatter().date(from: stamp)
        let contact = [entry.company, entry.person, entry.contact].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
        let details = [entry.note, contact, entry.next, entry.followUpDate].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "\n")
        return VStack(alignment: .leading) {
            LeadEvent(title: title, text: details, stamp: date.map { WorkspaceDates.day($0) + "  " + WorkspaceDates.time($0) } ?? stamp)
            ForEach(entry.materials ?? []) { file in LeadFileLink(client: client, file: file) }
        }
    }
}

@MainActor
struct NewLeadScreen: View {
    let client: NativeClient
    let saved: () -> Void
    @State private var page: WorkspaceReply?
    @State private var failure = ""
    @State private var reload = UUID()

    private let blank = SalesLead(id: "", title: "", status: "open", owner: nil, company: nil, person: nil,
        contact: nil, source: nil, categoryId: nil, notes: nil, followUpDate: nil, phase: nil, next: nil,
        createdAt: nil, expectedCents: nil, history: nil, changes: nil, timeline: nil, materials: nil)

    var body: some View {
        Group {
            if let page {
                LeadEditor(client: client, page: page, lead: blank, action: .creation, saved: saved)
            } else if !failure.isEmpty {
                VStack { Text(failure); Button("重试") { reload = UUID() } }
            } else { ProgressView("正在核对工作室…") }
        }
        .task(id: reload) {
            failure = ""
            do {
                let result = try await client.request("leads", [:])
                try Task.checkCancellation()
                guard result.ok, result.canWrite else { failure = "请先核对线索录入权限。"; return }
                page = result
            } catch { if !Task.isCancelled { failure = error.localizedDescription } }
        }
    }
}

private enum LeadEdit: String, Identifiable {
    case creation = "createLead"
    case touch = "touch_lead", edit = "save_lead", convert = "convert_lead", archive = "archive_lead"
    var id: String { rawValue }
}

@MainActor
private struct LeadEditor: View {
    let client: NativeClient
    let page: WorkspaceReply
    let lead: SalesLead
    let action: LeadEdit
    let saved: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var draft = [String: String]()
    @State private var original = [String: String]()
    @StateObject private var intake = LeadIntake()
    @State private var chosen: LeadRecognition.Match?
    @State private var beforeMatch: [String: String] = [:]
    @State private var revision: Int?
    @State private var saveID = UUID().uuidString
    private var supportsMaterials: Bool {
        page.canIntake == true && (action == .creation || action == .edit || action == .touch)
    }
    private var following: Bool { action == .touch || chosen != nil }
    private var dirty: Bool { draft != original || intake.dirty || chosen != nil }
    private var empty: Bool {
        let key = following ? "note" : "title"
        return action != .archive && (draft[key] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
    private var blocked: Bool {
        conflict || !client.available || saving || intake.running || empty || intake.unstored
    }
    @State private var saving = false
    @State private var discard = false
    @State private var confirm = false
    @State private var conflict = false
    @State private var issue = ""

    private var clients: [SalesLead.Option] { (page.clients ?? []).filter { $0.ledgerMissing != true } }
    private var people: [SalesLead.Option] { (page.team ?? []).filter { $0.clientId == draft["clientId"] && !$0.id.isEmpty } }
    private var isNew: Bool { draft["clientId", default: ""].isEmpty }
    private var name: String {
        switch action {
        case .creation: chosen == nil ? "新增线索" : "追加跟进"
        case .archive: lead.status == "archived" ? "恢复线索" : "归档线索"
        case .touch: "记录跟进"
        case .edit: "保存线索"
        case .convert: "转为商机"
        }
    }

    private func binding(_ field: String) -> Binding<String> {
        Binding(get: { draft[field] ?? "" }, set: {
            draft[field] = $0
            if field == "clientId" { draft["personId"] = "" }
            if field == "clientId" || field == "personId" { draft["createPerson"] = "false" }
        })
    }
    var body: some View {
        Form {
            if let chosen {
                Section("将追加到") {
                    Text(chosen.title).font(.headline)
                    Text(chosen.company).font(.subheadline).foregroundStyle(.secondary)
                    Button("返回新建线索") {
                        draft = beforeMatch
                        revision = page.revision
                        conflict = false
                        issue = ""
                        self.chosen = nil
                    }.disabled(intake.running)
                }
            } else if action != .creation {
                Section { Text(lead.title).font(.headline) }
            }
            if action == .archive {
                Text(lead.status == "archived" ? "恢复后回到跟进列表。" : "归档会保留客户和跟进记录，之后可以恢复。")
            } else {
                if supportsMaterials {
                    LeadMaterialPanel(intake: intake, client: client, follow: following)
                    if intake.running {
                        Button("停止处理") { intake.stop() }
                    }
                    if let result = intake.review {
                        LeadSuggestionPanel(result: result, follow: following, canMatch: action == .creation && chosen == nil,
                                            categories: page.categories ?? [], draft: $draft, choose: select)
                    }
                }
                if following { touch } else { fields }
                if !following || draft["phase"] != "lost" {
                    Section { LeadDay(title: "下次跟进", value: binding("followUpDate")) }
                }
            }
            Section {
                if intake.unstored { Text("还有文件未上传。请先识别、仅上传，或移出文件。").font(.footnote) }
                if !issue.isEmpty { Text(issue).foregroundStyle(.secondary) }
                if conflict && action == .creation && chosen == nil {
                    Button("保留填写内容并刷新") { Task { await refresh() } }
                }
                if action != .creation || chosen != nil {
                    Button { confirm = true } label: {
                        Text(saving ? "正在提交…" : name).frame(maxWidth: .infinity, minHeight: 28)
                    }.modifier(PrimarySaveStyle()).disabled(blocked).accessibilityIdentifier("lead-save-confirm")
                }
            }
        }
        .privacySensitive().disabled(saving).scrollDismissesKeyboard(.interactively)
        .scrollContentBackground(.hidden).background(MobileCanvas())
        .navigationTitle(name).navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden()
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("取消") { if dirty || intake.running { discard = true } else { dismiss() } }.disabled(saving)
            }
            ToolbarItemGroup(placement: .primaryAction) {
                WorkspaceGuide(topic: .leadForm, client: client)
                if action == .creation && chosen == nil {
                    Button("保存") { Task { await submit() } }.disabled(blocked)
                        .fontWeight(.semibold).accessibilityIdentifier("native-save")
                }
            }
        }
        .confirmationDialog("放弃未保存的修改？", isPresented: $discard, titleVisibility: .visible) {
            Button("放弃修改", role: .destructive) { intake.stop(); dismiss() }
            Button("继续填写", role: .cancel) {}
        }
        .alert("确认" + name + "？", isPresented: $confirm) {
            Button("返回核对", role: .cancel) {}
            Button("确认") { Task { await submit() } }
        } message: { Text(chosen?.title ?? draft["title"] ?? lead.title) }
        .interactiveDismissDisabled(saving || dirty || intake.running)
        .onDisappear { if intake.running { intake.stop() } }
        .onAppear {
            guard original.isEmpty else { return }
            intake.start(existing: action == .edit ? lead.materials ?? [] : [])
            let matched = clients.first { $0.name == lead.company }
            let amount = lead.expectedCents.map { String(format: "%lld.%02d", Int64($0 / 100), $0 % 100) }
            draft = ["title": lead.title, "company": lead.company ?? "", "categoryId": lead.categoryId ?? "",
                     "person": lead.person ?? "", "contact": lead.contact ?? "", "source": lead.source ?? "其他",
                     "notes": lead.notes ?? "", "amount": amount ?? "", "followUpDate": lead.followUpDate ?? "",
                     "phase": lead.phase ?? "brief", "next": lead.next ?? "", "note": "", "stage": "brief",
                     "clientId": matched?.id ?? "", "personId": "", "createPerson": "false"]
            if action == .creation { draft["source"] = "" }
            if action == .touch {
                draft["company"] = ""
                draft["person"] = ""
                draft["contact"] = ""
            }
            original = draft
        }
    }

    private func select(_ match: LeadRecognition.Match) {
        guard action == .creation, match.type == "lead",
              let recognition = intake.review, let rev = recognition.revision else { return }
        beforeMatch = draft
        chosen = match
        revision = rev
        if draft["notes", default: ""].trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            draft["note"] = recognition.follow?.note ?? recognition.draft?.notes ?? ""
        } else {
            draft["note"] = draft["notes"]
        }
        draft["phase"] = match.phase ?? "brief"
        draft["next"] = match.next ?? ""
        draft["followUpDate"] = match.followUpDate ?? ""
        for key in ["company", "person", "contact"] where (draft[key] ?? "").isEmpty {
            let d = recognition.draft
            draft[key] = (key == "company" ? d?.company : key == "contact" ? d?.contact : d?.person) ?? ""
        }
    }

    private func refresh() async {
        saving = true
        defer { saving = false }
        do {
            let latest = try await client.request("leads", [:])
            guard latest.ok, latest.canWrite else { issue = "无权保存，请核对工作室。"; return }
            revision = latest.revision
            conflict = false
            intake.resetReview()
            issue = latest.items.contains(where: { $0.title == draft["title"] }) ? "已有同名线索，请先核对。" : "已刷新，请核对后保存。"
        } catch { issue = "请稍后刷新。" }
    }

    @ViewBuilder private var touch: some View {
        Section("本次沟通") {
            Picker("推进阶段", selection: binding("phase")) {
                ForEach(Array(LeadPhase.allCases.prefix(7)), id: \.rawValue) { phase in
                    Text(phase.title).tag(phase.rawValue)
                }
            }
            entryLabel("沟通记录（必填）", "note", lines: 3...10)
            entryLabel("下一步", "next", lines: 1...5)
            if draft["phase"] == "lost" { Text("未中选后清除本条线索的跟进日期。").font(.footnote) }
        }
        Section {
            entryLabel("客户或品牌", "company")
            entryLabel("本次联系人", "person")
            entryLabel("本次联系方式", "contact")
        } footer: {
            Text("本次联系人随跟进保存。仅补全可确认的空白资料，不替换原联系人。")
        }
    }

    private func entryLabel(_ title: String, _ key: String, lines: ClosedRange<Int> = 1...1) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title).font(.caption.weight(.medium)).foregroundStyle(.secondary)
            TextField("请输入", text: binding(key), axis: lines.upperBound > 1 ? .vertical : .horizontal)
                .lineLimit(lines)
                .accessibilityLabel(title)
        }
        .padding(.vertical, 3)
    }

    @ViewBuilder private var fields: some View {
        Section(action == .convert ? "商机资料" : "需求与联系") {
            VStack(alignment: .leading, spacing: 5) {
                Text(action == .convert ? "商机名称" : "需求简述").font(.caption.weight(.medium)).foregroundStyle(.secondary)
                TextField(action == .convert ? "商机名称" : "需求简述", text: binding("title"), axis: .vertical)
                    .accessibilityIdentifier("native-editor-title")
            }
            if let categories = page.categories, !categories.isEmpty {
                Picker("业务类型", selection: binding("categoryId")) {
                    Text("暂不指定").tag("")
                    ForEach(categories) { Text($0.name).tag($0.id) }
                }
            }
            if action == .convert { conversion } else {
                entryLabel("客户或品牌", "company")
                entryLabel("联系人", "person")
                entryLabel("联系方式", "contact")
                Picker("来源", selection: binding("source")) {
                    if action == .creation { Text("未指定").tag("") }
                    ForEach(["客户复购", "朋友转介绍", "代理公司", "微信", "小红书", "抖音", "活动现场", "主动开发", "官网", "其他"], id: \.self) { Text($0) }
                }
                entryLabel("预估金额（元）", "amount").keyboardType(.decimalPad)
                entryLabel("需求与备注", "notes", lines: 1...8)
            }
        }
    }

    @ViewBuilder private var conversion: some View {
        Picker("客户公司", selection: binding("clientId")) {
            Text(page.canMaintain == true ? "新建或关联账本客户" : "请选择客户").tag("")
            ForEach(clients) { Text($0.name).tag($0.id) }
        }
        if isNew, page.canMaintain == true {
            TextField("客户公司全称", text: binding("company"))
            Text("确认后建立客户档案及账本往来方。").font(.footnote).foregroundStyle(.secondary)
        } else if !isNew, !people.isEmpty {
            Picker("联系人", selection: binding("personId")) {
                Text("暂不关联").tag("")
                ForEach(people) { Text([$0.name, $0.phone ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")).tag($0.id) }
            }
        }
        if page.canMaintain == true, let person = lead.person, !person.isEmpty,
           draft["personId"] == "", !people.contains(where: { $0.name == person }) {
            Toggle("将\(person)和联系方式加入客户档案", isOn: Binding(
                get: { draft["createPerson"] == "true" }, set: { draft["createPerson"] = String($0) }))
        }
        Picker("商机阶段", selection: binding("stage")) {
            Text("确认需求").tag("brief")
            Text("创意提案").tag("proposal")
            Text("报价").tag("quote")
            Text("洽谈").tag("negotiation")
        }
    }

    private func submit() async {
        guard !blocked, page.canWrite else { return }
        let command: LeadEdit = chosen == nil ? action : .touch
        var body: [String: Any] = ["kind": command.rawValue, "revision": revision ?? page.revision,
                                   "id": chosen?.id ?? lead.id]
        if intake.approved { body["materialIds"] = intake.ids }
        func value(_ key: String) -> String { (draft[key] ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
        switch command {
        case .archive: body["archived"] = lead.status != "archived"
        case .touch:
            guard !value("note").isEmpty else { issue = "请填写本次沟通记录。"; return }
            body["requestId"] = saveID
            for key in ["phase", "note", "next", "followUpDate", "company", "person", "contact"] { body[key] = value(key) }
            if value("phase") == "lost" { body["followUpDate"] = "" }
        case .convert, .edit, .creation:
            guard !value("title").isEmpty else { issue = "请填写名称。"; return }
            for key in ["title", "categoryId", "followUpDate"] { body[key] = value(key) }
            if action == .convert {
                if isNew && (page.canMaintain != true || value("company").isEmpty) {
                    issue = "请选择客户或填写公司全称。"
                    return
                }
                body["clientId"] = value("clientId")
                body["company"] = isNew ? value("company") : ""
                body["personId"] = isNew ? "" : value("personId")
                body["createPerson"] = value("createPerson") == "true" && value("personId").isEmpty
                body["stage"] = value("stage")
            } else {
                body["requestId"] = saveID
                for key in ["company", "person", "contact", "source", "notes"] { body[key] = value(key) }
                if value("amount").isEmpty { body["expectedCents"] = NSNull() }
                else if let cents = PitchAllocation.hundredths(value("amount"), lead: true) { body["expectedCents"] = cents }
                else { issue = "请填写有效金额，最多两位小数。"; return }
            }
        }
        saving = true
        defer { saving = false }
        do {
            let result = try await client.request(command == .creation ? "createLead" : "leadChange", body)
            try Task.checkCancellation()
            guard result.ok else {
                conflict = result.status == 409 || result.status == 403
                issue = result.error.isEmpty ? "未保存，请关闭表单并刷新核对。" : result.error
                return
            }
            saved()
        } catch { if !Task.isCancelled { issue = error.localizedDescription } }
    }
}
