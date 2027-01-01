import SwiftUI
import UniformTypeIdentifiers

@MainActor
struct ProjectRecordEditor: View {
    let client: NativeClient
    let projectID: String
    let saved: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var initial: NetworkData = .null
    @State private var revision = 0
    @State private var name = ""
    @State private var contact = ""
    @State private var contract = ""
    @State private var budget = ""
    @State private var rate = ""
    @State private var requestID = UUID()
    @State private var busy = false
    @State private var discard = false
    @State private var message = ""
    @State private var reload = UUID()
    private var changed: Bool {
        initial.present && (initial.str("name") != name || initial.str("contactId") != contact ||
            initial.str("contract") != contract || initial.str("budget") != budget || initial.str("rate") != rate)
    }

    var body: some View {
        Form {
            if !message.isEmpty {
                Section {
                    Text(message).foregroundStyle(.secondary)
                    if !initial.present { Button("重新加载") { reload = UUID() } }
                }
            }
            if initial.present {
                Section("项目资料") {
                    if !initial.str("code").isEmpty { LabeledContent("编号", value: initial.str("code")) }
                    TextField("项目名称", text: $name, axis: .vertical)
                    Picker("客户", selection: $contact) {
                        Text("暂不关联").tag("")
                        ForEach(initial["contacts"].rows, id: \.entityID) { row in
                            Text(row.str("name")).tag(row.str("id"))
                        }
                    }
                }
                Section {
                    LabeledContent("合同含税额") { number("元", $contract) }
                    LabeledContent("制作预算") { number("元", $budget) }
                    LabeledContent("税率") { number("%", $rate) }
                } header: { Text("金额与税率") }
                  footer: { Text("按项目约定填写。保存前请核对金额和关联客户。") }
            }
            if busy { ProgressView("正在核对…") }
        }
        .disabled(busy)
        .scrollContentBackground(.hidden)
        .background(MobileCanvas())
        .navigationTitle(projectID.isEmpty ? "新建项目" : "编辑项目")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("取消") { if changed { discard = true } else { dismiss() } }.disabled(busy)
            }
            ToolbarItem(placement: .confirmationAction) {
                Button("保存") { Task { await submit() } }
                    .disabled(!changed || busy || name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .interactiveDismissDisabled(changed || busy)
        .confirmationDialog("放弃未保存的修改？", isPresented: $discard, titleVisibility: .visible) {
            Button("放弃修改", role: .destructive) { dismiss() }
        }
        .task(id: reload) {
            guard client.available else { return }
            busy = true
            message = ""
            defer { busy = false }
            do {
                let reply = try await client.request("projectForm", ["id":projectID])
                try Task.checkCancellation()
                guard reply.ok, let form = reply.projectForm, form.str("id") == projectID else {
                    message = reply.error.isEmpty ? "请刷新核对项目。" : reply.error
                    return
                }
                initial = form
                revision = reply.revision
                name = form.str("name")
                contact = form.str("contactId")
                contract = form.str("contract")
                budget = form.str("budget")
                rate = form.str("rate")
            } catch { message = "未能读取项目，请检查网络。" }
        }
    }

    private func number(_ unit: String, _ value: Binding<String>) -> some View {
        TextField(unit, text: value).keyboardType(.decimalPad).multilineTextAlignment(.trailing).monospacedDigit()
    }

    private func submit() async {
        guard client.available, !busy, changed else { return }
        busy = true
        defer { busy = false }
        do {
            let result = try await client.request("saveProject", ["id":projectID,"name":name,"contactId":contact,
                "contract":contract,"budget":budget,"rate":rate,"revision":revision,"requestId":requestID.uuidString])
            try Task.checkCancellation()
            guard result.ok, let id = result.projectId, !id.isEmpty else {
                message = result.error.isEmpty ? "未收到保存确认，请先核对项目。" : result.error
                return
            }
            saved()
            dismiss()
        } catch { message = "未收到保存确认，请先核对项目，避免重复保存。" }
    }
}

private extension NetworkData {
    var entityID: String { str("id") }
}

@MainActor
struct LinkedContracts: View {
    let client: NativeClient
    let projectID: String
    let canReview: Bool
    @State private var records: [WorkspaceItem] = []
    @State private var heading = ""
    @State private var error = ""
    @State private var loading = true
    var body: some View {
        List {
            if canReview {
                NavigationLink { IncomingContract(client: client, originalProject: projectID) } label: {
                    Label("审查来稿合同", systemImage: "doc.text.magnifyingglass")
                }
            }
            if loading { ProgressView("正在读取合同…") }
            else if !error.isEmpty { Text(error) }
            else if records.isEmpty { ContentUnavailableView("本项目暂无关联合同", systemImage: "doc") }
            else {
                Section(heading) {
                    ForEach(records) { row in
                        NavigationLink {
                            NativeDetail(section: .contracts, item: row, client: client, month: "", revision: 0, canWrite: false) {}
                        } label: {
                            VStack(alignment: .leading, spacing: 5) {
                                Text(row.title).font(.headline)
                                Text(row.subtitle).font(.subheadline).foregroundStyle(.secondary)
                                Text(row.amount).monospacedDigit().foregroundStyle(Color.accentColor)
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("项目合同")
        .task { await load() }
        .refreshable { await load() }
    }
    private func load() async {
        loading = true
        error = ""
        records = []
        defer { loading = false }
        do {
            let page = try await client.request("projectContracts", ["id":projectID])
            try Task.checkCancellation()
            guard page.ok else { error = page.error; return }
            records = page.items
            heading = page.title
        } catch { self.error = "暂时无法读取项目合同，请下拉刷新。" }
    }
}

private extension NativeClient {
    func incoming(_ action: String, _ params: [String:Any]) async throws -> NetworkData {
        guard available else { throw WorkspaceLoadError(message: "请联网后再核对合同。") }
        var payload = params
        payload["action"] = action
        let response = try await request("contractReview", payload)
        try Task.checkCancellation()
        guard response.ok, let record = response.raw else {
            throw WorkspaceLoadError(message: response.error.isEmpty ? "请刷新审查记录，核对操作结果。" : response.error)
        }
        return record
    }
}

@MainActor
struct IncomingContract: View {
    let client: NativeClient
    let originalProject: String
    @State private var project = ""
    @State private var sender = "客户"
    @State private var role = "乙方"
    @State private var file: URL?
    @State private var picking = false
    @State private var consent = false
    @State private var status: NetworkData = .null
    @State private var start = 0
    @State private var refresh = UUID()
    @State private var loading = false
    @State private var job = ""
    @State private var resultID: String?
    @State private var task: Task<Void, Never>?
    @State private var step = ""
    @State private var issue = ""
    @State private var stopping = false

    private var running: Bool { task != nil }

    var body: some View {
        Form {
            if !issue.isEmpty {
                Section {
                    Text(issue).foregroundStyle(.secondary)
                    Button("刷新审查记录") { start = 0; refresh = UUID() }.disabled(running || loading)
                }
            }
            if loading { ProgressView("正在核对服务与记录…") }
            if status.present {
                if running {
                    Section {
                        ProgressView(step)
                        if !job.isEmpty {
                            Button(stopping ? "正在停止…" : "停止审查", role: .destructive) { stopping = true }
                                .disabled(stopping)
                        }
                    } footer: { Text("离开页面后，已提交的审查可能继续进行。请先查看审查记录，避免重复提交。") }
                } else {
                    if status.yes("ready") && !status.str("proof").isEmpty { submission }
                    else { Text("智能服务暂不可用，仍可查看历史审查。") }
                    history
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(MobileCanvas())
        .navigationTitle("审查来稿合同")
        .navigationBarTitleDisplayMode(.inline)
        .navigationDestination(item: $resultID) { id in
            ContractResult(client: client, templateID: id)
        }
        .fileImporter(isPresented: $picking, allowedContentTypes: [.pdf, UTType(filenameExtension: "docx") ?? .data]) { result in
            consent = false
            file = nil
            do {
                let url = try result.get()
                guard ["pdf","docx"].contains(url.pathExtension.lowercased()) else {
                    issue = "请选用 DOCX 或文字版 PDF。"
                    return
                }
                file = url
                issue = ""
            } catch { issue = "未能选择文件。" }
        }
        .task(id: refresh) {
            guard !running else { return }
            loading = true
            status = .null
            consent = false
            issue = ""
            defer { if !Task.isCancelled { loading = false } }
            do {
                status = try await client.incoming("status", ["projectId":originalProject, "start":start])
                project = originalProject
            } catch { if !Task.isCancelled { issue = error.localizedDescription } }
        }
        .onDisappear { task?.cancel(); file = nil; consent = false }
    }

    @ViewBuilder private var submission: some View {
        Section("来稿资料") {
            Picker("关联项目", selection: $project) {
                Text("暂不关联").tag("")
                ForEach(status["projects"].rows, id: \.entityID) { row in
                    Text(row.str("name")).tag(row.str("id"))
                }
            }.onChange(of: project) { consent = false }
            Picker("来稿方", selection: $sender) {
                Text("客户").tag("客户")
                Text("供应商").tag("供应商")
            }.onChange(of: sender) { role = sender == "客户" ? "乙方" : "甲方"; consent = false }
            Picker("我方角色", selection: $role) {
                Text("甲方").tag("甲方")
                Text("乙方").tag("乙方")
            }.onChange(of: role) { consent = false }
            Button { picking = true } label: {
                Label(file?.lastPathComponent ?? "选择 DOCX 或文字版 PDF", systemImage: "doc.badge.plus")
            }
            Text("文件上限 12 MB。审查成功后保存原件和待核对模板，PDF 转换后需复核版式。")
                .font(.footnote).foregroundStyle(.secondary)
        }
        Section("发送前核对") {
            Text([status.str("source"),status.str("model"),status.str("charge")].filter { !$0.isEmpty }.joined(separator: " · "))
            Toggle("我已获授权，同意将提取的合同文字和双方角色发送给上述服务，并确认计费方式。", isOn: $consent).disabled(file == nil)
            Button("审查并存入模板库") {
                guard !running, consent, let source = file else { return }
                task = Task { await submit(source) }
            }.disabled(!consent || file == nil || loading || !client.available)
        }
    }

    private var history: some View {
        Section("审查记录 · \(status.int("total"))") {
            ForEach(status["recent"].rows, id: \.entityID) { row in
                Button { resultID = row.entityID } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(row.str("name")).font(.headline).foregroundStyle(.primary)
                        Text(row.str("project") + " · " + String(row.str("createdAt").prefix(10)))
                            .font(.caption).foregroundStyle(.secondary)
                        Text("优先协商 \(row.int("high")) 项 · 待填 \(row.int("fields")) 项 · " +
                             (row.yes("archived") ? "已归档" : row.yes("pending") ? "待核对" : "已核对"))
                            .font(.subheadline)
                    }
                }
            }
            if start > 0 { Button("上一页") { start -= 10; refresh = UUID() } }
            if status.yes("more") { Button("下一页") { start += 10; refresh = UUID() } }
            if status.int("total") == 0 { Text("暂无审查记录").foregroundStyle(.secondary) }
        }
    }

    private static nonisolated func encode(_ url: URL) throws -> String {
        let granted = url.startAccessingSecurityScopedResource()
        defer { if granted { url.stopAccessingSecurityScopedResource() } }
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        let maxBytes = 12 * 1024 * 1024
        var data = Data()
        while let chunk = try handle.read(upToCount: min(128 * 1024, maxBytes + 1 - data.count)), !chunk.isEmpty {
            data.append(chunk)
            guard data.count <= maxBytes else { throw WorkspaceLoadError(message: "请选用小于或等于 12 MB 的文件。") }
        }
        guard !data.isEmpty else { throw WorkspaceLoadError(message: "无法读取空文件。") }
        return data.base64EncodedString()
    }

    private func startReview(_ source: URL) async throws -> NetworkData {
        let content = try await Task.detached(priority: .userInitiated) { try Self.encode(source) }.value
        try Task.checkCancellation()
        step = "正在提交审查…"
        return try await client.incoming("start", ["id":UUID().uuidString, "projectId":project, "role":role,
            "from":sender, "name":source.lastPathComponent, "content":content, "confirmed":true, "proof":status.str("proof")])
    }

    private func submit(_ source: URL) async {
        issue = ""
        step = "正在读取原件…"
        consent = false
        defer { file = nil; task = nil; stopping = false; job = "" }
        do {
            var state = try await startReview(source)
            while !state.yes("done") {
                if state.yes("stopped") { issue = "已停止本次审查。"; return }
                guard !state.entityID.isEmpty else { issue = "请刷新审查记录核对结果。"; return }
                job = state.entityID
                step = state.str("step")
                try await Task.sleep(for: .milliseconds(1500))
                state = try await client.incoming(stopping ? "stop" : "read", ["id":job])
            }
            guard !state["item"].entityID.isEmpty else { issue = "请刷新审查记录核对结果。"; return }
            start = 0
            resultID = state["item"].entityID
        } catch {
            if !Task.isCancelled { issue = error.localizedDescription + " 请先核对记录再决定是否重新提交。" }
        }
    }
}

@MainActor
private struct ContractResult: View {
    let client: NativeClient
    let templateID: String
    @State private var record: NetworkData = .null
    @State private var confirmed = false
    @State private var issue = ""
    @State private var saving = false
    @State private var refresh = UUID()

    var body: some View {
        List {
            if !issue.isEmpty {
                Text(issue)
                Button("重新核对") { refresh = UUID() }.disabled(saving)
            } else if !record.present { ProgressView("正在获取结果…") }
            if record.present {
                Section {
                    Text(record.str("name")).font(.title3.bold())
                    Text([record.str("project"), record.str("from") + "来稿", "我方" + record.str("role")].joined(separator: " · "))
                        .foregroundStyle(.secondary)
                    Text(record["review"].str("note"))
                    if record.yes("revised") { Text("原文已修改，请在模板库重新核对。").foregroundStyle(.orange) }
                }
                risks
                fields
            }
        }
        .navigationTitle("审查结果")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: refresh) { await load(false) }
    }

    private var risks: some View {
        Section {
            ForEach(Array(record["review"]["risks"].rows.enumerated()), id: \.offset) { _, risk in
                DisclosureGroup {
                    Text(risk.str("quote")).foregroundStyle(.secondary)
                    Text(risk.str("why"))
                    Text(risk.str("suggest")).foregroundStyle(Color.accentColor)
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        let high = risk.str("level") == "high"
                        Text((high ? "优先协商" : risk.str("level") == "medium" ? "建议修改" : "注意") + " · " + risk.str("location"))
                            .font(.caption.bold()).foregroundStyle(high ? Color.red : Color.secondary)
                        Text(risk.str("title")).font(.headline)
                    }
                }
            }
        } header: { Text("需核对 \(record.int("total")) 项 · 优先协商 \(record.int("high")) 项") }
          footer: { Text("智能初筛仅供参考。请结合原文核对，重要条款交由专业人士审阅。") }
    }

    @ViewBuilder private var fields: some View {
        Section("模板字段") {
            ForEach(Array(record["slots"].rows.enumerated()), id: \.offset) { _, slot in
                VStack(alignment: .leading) {
                    Text(slot.str("label")).font(.headline)
                    Text(!slot.yes("enabled") ? "已停用" : slot.str("binding").isEmpty ? "手填" : "自动关联")
                        .font(.caption).foregroundStyle(.secondary)
                    Text(slot.str("original"))
                }
            }
        }
        if record.yes("archived") { Text("模板已归档") }
        else if !record.yes("pending") { Label("模板已核对", systemImage: "checkmark.circle") }
        else if record["slots"].rows.contains(where: { $0.yes("enabled") }) && !record.str("digest").isEmpty {
            Section {
                Toggle("已逐项核对原文、风险提示和待填字段", isOn: $confirmed)
                Button("确认启用模板") { Task { await load(true) } }.disabled(!confirmed || saving || !issue.isEmpty)
            }.disabled(saving)
        } else { Text("请先到模板库配置待填字段。") }
    }

    private func load(_ save: Bool) async {
        guard !saving, !save || confirmed else { return }
        saving = true
        defer { saving = false }
        issue = ""
        confirmed = false
        do {
            var input: [String:Any] = ["id":templateID]
            if save { input["confirmed"] = true; input["digest"] = record.str("digest") }
            let item = try await client.incoming(save ? "confirm" : "detail", input)
            guard item.entityID == templateID else { record = .null; issue = "合同已变更，请返回刷新。"; return }
            record = item
        } catch { if !Task.isCancelled { issue = error.localizedDescription } }
    }
}
