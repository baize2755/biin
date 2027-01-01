import SwiftUI

private struct NetworkLine: Identifiable, Equatable {
    var id = UUID().uuidString
    var name = ""
    var amount = ""
    var group = ""
    var unit = ""
    var scope = ""
    var tier = ""
    var parent = ""
    var url = ""
    var original: NetworkData = .null

    init() {}
    init(_ item: NetworkData, work: Bool = false) {
        original = item
        name = item.str(work ? "title" : "name")
        url = item.str("url")
        if !work {
            id = item.id
            amount = PitchAllocation.yuan(item.int("priceCents"))
            group = item.str("group")
            unit = item.str("unit")
            scope = item.str("scope")
            tier = item.str("tier")
            parent = item.str("parentId")
        }
    }

    func service() throws -> [String: Any] {
        guard let cents = PitchAllocation.hundredths(amount.isEmpty ? "0" : amount) else {
            throw WorkspaceLoadError(message: "请核对服务的单价。")
        }
        var body: [String: Any] = ["id": id, "name": name, "unit": unit, "priceCents": cents,
                                  "group": group, "scope": scope]
        if !tier.isEmpty { body["tier"] = tier }
        if !parent.isEmpty { body["parentId"] = parent }
        return body
    }
    var work: [String: Any] {
        var body = original.str("url") == url ? original.selected(["cover", "fileId"]) : [:]
        body["title"] = name
        body["url"] = url
        return body
    }
}

extension PitchAllocation {
    static func yuan(_ cents: Int) -> String {
        String(format: "%lld.%02d", Int64(cents / 100), Int(cents % 100))
    }
}

@MainActor
struct NetworkEditor: View {
    let client: NativeClient
    let state: NetworkData
    let operation: NetworkOperation
    let saved: (NetworkData) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var values = [String: String]()
    @State private var lines = [NetworkLine]()
    @State private var works = [NetworkLine]()
    @State private var disclosure = NetworkData.null
    @State private var chosen = Set<String>()
    @State private var loading = false
    @State private var saving = false
    @State private var discard = false
    @State private var confirm = false
    @State private var issue = ""
    @State private var requestID = UUID().uuidString
    @State private var previous = Data()
    @State private var loaded = false
    @State private var summary = ""
    private var key: String { operation.id }
    private var target: NetworkData { operation.target }
    private var project: String { values["projectId"] ?? "" }
    private var isConnect: Bool { ["restore", "replace", "disconnect", "forget", "invite"].contains(key) }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    let name = target.str("title").isEmpty ? target.str("name") : target.str("title")
                    if !name.isEmpty { Text(name).font(.headline) }
                    Text(operation.hint).font(.subheadline).foregroundStyle(.secondary)
                }
                if key == "profile" { profile }
                else if isConnect { connection }
                else {
                    if key == "order" || key == "bind" { projects }
                    if key == "order" { order }
                    if key == "order" || key == "propose" { schedule }
                    if key == "share" || key == "order" { sharing }
                    if key == "costSubmit" { costLines }
                    actionFields
                }
                Section {
                    if !issue.isEmpty { Text(issue).foregroundStyle(.secondary) }
                    Button { review() } label: {
                        Text(saving ? "正在提交…" : "核对并继续").frame(maxWidth: .infinity, minHeight: 28)
                    }.modifier(PrimarySaveStyle()).disabled(!client.available || !loaded || loading)
                }
            }
            .privacySensitive().disabled(saving).scrollDismissesKeyboard(.interactively)
            .navigationTitle(operation.title).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { discard = true }.disabled(saving) }
                ToolbarItem(placement: .primaryAction) { WorkspaceGuide(topic: .network, client: client) }
            }
            .confirmationDialog("放弃本次填写？", isPresented: $discard, titleVisibility: .visible) {
                Button("放弃", role: .destructive) { dismiss() }
                Button("继续核对", role: .cancel) {}
            }
            .alert("确认" + operation.title + "？", isPresented: $confirm) {
                Button("返回核对", role: .cancel) {}
                Button("确认") { Task { await submit() } }
            } message: { Text(summary) }
        }
        .interactiveDismissDisabled()
        .task { prepare() }
        .onChange(of: project) { _, _ in chosen.removeAll(); disclosure = .null }
    }

    private func field(_ key: String) -> Binding<String> {
        Binding(get: { values[key] ?? "" }, set: { values[key] = $0 })
    }
    private func toggle(_ key: String) -> Binding<Bool> {
        Binding(get: { values[key] == "true" }, set: { values[key] = String($0) })
    }

    private func prepare() {
        guard !loaded else { return }
        loaded = true
        if key == "profile" {
            for k in ["name","city","headline","bio","contact","accent"] { values[k] = target.str(k) }
            for k in ["available","shareBusy"] { values[k] = String(target.yes(k)) }
            lines = target["services"].rows.map { NetworkLine($0) }
            works = target["portfolio"].rows.map { NetworkLine($0, work: true) }
        }
        if key == "share" || key == "costPermission" {
            let old = target["projectView"]
            values["publicName"] = old.str("name")
            values["brief"] = old.str("brief")
            values["allowCost"] = String(old.yes("allowCost"))
            values["timeline"] = String(old["timeline"].present)
        }
        if !target.str("projectId").isEmpty { values["projectId"] = target.str("projectId") }
        if key == "costSubmit" { values["mode"] = "included"; lines = [NetworkLine()] }
        if key == "pay" { values["amount"] = PitchAllocation.yuan(target.int("amountCents") - target.int("paidCents")) }
        if key == "propose" { values["amount"] = "0" }
        if key == "order" || key == "propose" {
            for k in ["workStart", "workEnd", "due", "payDue"] {
                values[k] = target.str(k).isEmpty ? WorkspaceDates.day(Date()) : target.str(k)
            }
        }
    }

    private var connection: some View {
        Section("工作室") {
            LabeledContent("柏应号", value: state.code.isEmpty ? state["previous"].str("code") : state.code)
            if key == "restore" || key == "replace" {
                SecureField("完整邀请链接", text: field("invitation")).textInputAutocapitalization(.never).autocorrectionDisabled()
                if let invite = CollaborationInvitation(values["invitation"] ?? "") { LabeledContent("目标中台", value: invite.origin) }
            }
            if key == "replace" {
                TextField("新公开名称", text: field("name"))
                TextField("城市", text: field("city"))
            }
        }
    }

    @ViewBuilder private var profile: some View {
        Section("公开资料") {
            TextField("公开名称", text: field("name"))
            TextField("所在城市", text: field("city"))
            TextField("公开联系方式", text: field("contact"))
            TextField("短介绍", text: field("headline"))
            TextField("擅长的服务", text: field("bio"), axis: .vertical)
            TextField("品牌色，例 #354DA4", text: field("accent"))
            Toggle("接受委托", isOn: toggle("available"))
            Toggle("向伙伴共享忙闲档期", isOn: toggle("shareBusy"))
        }
        Section("服务与报价") {
            ForEach($lines) { $line in
                DisclosureGroup(line.name.isEmpty ? "新服务" : line.name) {
                    TextField("服务名称", text: $line.name)
                    TextField("分类", text: $line.group)
                    TextField("单位", text: $line.unit)
                    TextField("单价（元），0 表示面议", text: $line.amount).keyboardType(.decimalPad)
                    TextField("交付说明", text: $line.scope, axis: .vertical)
                    Picker("所属服务", selection: $line.parent) {
                        Text("独立服务").tag("")
                        ForEach(lines.filter { $0.parent.isEmpty && $0.id != line.id }) { Text($0.name).tag($0.id) }
                    }
                    if !line.parent.isEmpty { TextField("报价档位", text: $line.tier) }
                    Button("移除服务", role: .destructive) {
                        let id = line.id
                        lines.removeAll { $0.id == id }
                    }.disabled(lines.contains { $0.parent == line.id })
                }
            }
            Button("添加服务") { lines.append(NetworkLine()) }.disabled(lines.count >= 300)
        }
        Section("作品") {
            ForEach($works) { $work in
                VStack {
                    TextField("作品名称", text: $work.name)
                    TextField("HTTPS 链接", text: $work.url).keyboardType(.URL).textInputAutocapitalization(.never)
                    Button("移除作品", role: .destructive) {
                        let id = work.id
                        works.removeAll { $0.id == id }
                    }.buttonStyle(.borderless)
                }
            }
            Button("添加作品") { works.append(NetworkLine()) }.disabled(works.count >= 10)
        }
    }

    private var projects: some View {
        Section("本工作室项目") {
            Picker("关联项目", selection: field("projectId")) {
                Text(key == "bind" ? "不关联" : "选择项目").tag("")
                ForEach(state["projects"].rows, id: \.id) { project in
                    Text([project.str("code"),project.str("name")].filter { !$0.isEmpty }.joined(separator: " · ")).tag(project.id)
                }
            }
        }
    }

    private var order: some View {
        Section("约定服务") {
            ForEach(target["services"].rows, id: \.id) { service in
                VStack(alignment: .leading) {
                    Text([service.str("name"),service.str("tier")].filter { !$0.isEmpty }.joined(separator: " · ")).font(.headline)
                    Text(service.money("priceCents") + " / " + service.str("unit")).font(.footnote)
                    TextField("数量，未选留空", text: field("qty-" + service.id)).keyboardType(.numberPad)
                }
            }
            TextField("委托名称", text: field("title"))
            TextField("协商总价（元）", text: field("amount")).keyboardType(.decimalPad)
            TextField("交付与验收约定", text: field("scope"), axis: .vertical)
        }
    }

    private var schedule: some View {
        Section("履约安排") {
            ForEach(["workStart","workEnd","due","payDue"], id: \.self) { key in
                let labels = ["workStart":"工作开始", "workEnd":"工作结束", "due":"交付日", "payDue":"付款日"]
                DatePicker(labels[key] ?? "日期", selection: Binding(
                    get: { WorkspaceDates.parse(values[key] ?? "") ?? Date() },
                    set: { values[key] = WorkspaceDates.day($0) }), in: WorkspaceDates.interval, displayedComponents: .date)
            }
        }.environment(\.calendar, WorkspaceDates.calendar).environment(\.timeZone, WorkspaceDates.calendar.timeZone)
    }

    @ViewBuilder private var sharing: some View {
        Section("对外共享") {
            TextField("项目对外名称", text: field("publicName"))
            TextField("项目简介", text: field("brief"), axis: .vertical)
            Toggle("共享并同步项目排期", isOn: toggle("timeline"))
            Toggle("允许对方提交制作报价", isOn: toggle("allowCost"))
            if !project.isEmpty {
                Button("查看可选共享字段") { Task { await fetchFields() } }.disabled(loading)
                ForEach(disclosure["fields"].rows.indices, id: \.self) { i in
                    let item = disclosure["fields"].rows[i]
                    let name = item.str("key")
                    let value = item.yes("amount") ? item.money("value") : item.str("value")
                    Toggle(item.str("label") + " · " + value, isOn: Binding(get: { chosen.contains(name) }, set: { on in
                        if on { chosen.insert(name) } else { chosen.remove(name) }
                    }))
                }
            }
        }
    }

    private func fetchFields() async {
        let id = project
        guard !id.isEmpty, !loading else { return }
        loading = true
        defer { loading = false }
        do {
            let response = try await client.network("disclosure", state: state, body: ["projectId": id])
            if id == project { disclosure = response; chosen.removeAll() }
        } catch { issue = error.localizedDescription }
    }

    private var costLines: some View {
        Section("制作报价") {
            Picker("费用性质", selection: field("mode")) {
                Text("已含在原委托中").tag("included")
                Text("额外成本").tag("extra")
            }
            ForEach($lines) { $row in
                VStack {
                    TextField("制作项目", text: $row.name)
                    TextField("供应商代称（选填）", text: $row.group)
                    TextField("金额（元）", text: $row.amount).keyboardType(.decimalPad)
                    Button("移除明细", role: .destructive) { let id = row.id; lines.removeAll { $0.id == id } }
                        .buttonStyle(.borderless)
                }
            }
            Button("添加费用明细") { lines.append(NetworkLine()) }.disabled(lines.count >= 80)
        }
    }

    @ViewBuilder private var actionFields: some View {
        if ["quote","pay","propose","revise","deliver","costReject","costSubmit","costPermission"].contains(key) {
            Section("核对内容") {
                if key == "costPermission" { Toggle("允许提交制作报价", isOn: toggle("allowCost")) }
                if ["quote","pay","propose"].contains(key) {
                    TextField(key == "propose" ? "调整差额（元）" : "金额（元）", text: field("amount"))
                        .keyboardType(key == "propose" ? .numbersAndPunctuation : .decimalPad)
                }
                if key == "pay" { TextField("付款凭证号", text: field("ref")) }
                if key == "deliver" {
                    TextField("已开放的 HTTPS 审阅链接", text: field("url")).keyboardType(.URL)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                }
                if !["pay","costPermission"].contains(key) { TextField("说明", text: field("note"), axis: .vertical) }
            }
        }
    }

    private func packet() throws -> (route: String, body: [String: Any]) {
        func val(_ k: String) -> String { (values[k] ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
        func amount(_ raw: String, adjust: Bool = false) throws -> Int {
            let negative = raw.hasPrefix("-") && adjust
            guard let value = PitchAllocation.hundredths(negative ? String(raw.dropFirst()) : raw), value > 0 || adjust else {
                throw WorkspaceLoadError(message: "请核对金额，最多两位小数。")
            }
            return negative ? -value : value
        }
        var body: [String: Any] = [:]
        var route = "action"
        if isConnect {
            if key != "invite" { body = ["revision": state.revision, "confirm": true] }
            if ["restore", "replace"].contains(key) {
                guard CollaborationInvitation(val("invitation")) != nil else { throw WorkspaceLoadError(message: "请核对完整邀请链接。") }
                body["invitation"] = val("invitation")
                if key == "replace" { body["name"] = val("name"); body["city"] = val("city") }
            }
            return (key, body)
        }
        if key == "profile" {
            body = target.selected(["version", "avatar"])
            for key in ["name","city","headline","bio","contact","accent"] { body[key] = val(key) }
            body["available"] = val("available") == "true"
            body["shareBusy"] = val("shareBusy") == "true"
            body["services"] = try lines.map { try $0.service() }
            body["portfolio"] = works.map(\.work)
            return (key, body)
        }
        if key == "order" {
            route = "order"
            guard !project.isEmpty else { throw WorkspaceLoadError(message: "请选择本工作室项目。") }
            var entries = [[String: Any]]()
            for service in target["services"].rows {
                let raw = val("qty-" + service.id)
                guard !raw.isEmpty else { continue }
                guard let qty = Int(raw), (1...9999).contains(qty) else { throw WorkspaceLoadError(message: "请填写有效的服务数量。") }
                entries.append(["id": service.id, "qty": qty])
            }
            guard !entries.isEmpty else { throw WorkspaceLoadError(message: "请至少选择一项服务。") }
            body = ["to": target.str("code"), "profileVersion": target.int("version"), "title": val("title"),
                    "scope": val("scope"), "lines": entries, "projectId": project]
        } else {
            guard target.orderActions(for: state.code).contains(key) else { throw WorkspaceLoadError(message: "协作单已变化，请刷新。") }
            body = ["id": target.id, "version": target.int("version"), "action": key]
        }
        if ["order","pay","quote"].contains(key) { body["amountCents"] = try amount(val("amount")) }
        if ["order", "propose"].contains(key) {
            for k in ["workStart", "workEnd", "due", "payDue"] { body[k] = val(k) }
        }
        if ["order", "share"].contains(key) {
            var view: [String: Any] = ["name": val("publicName").isEmpty ? val("title") : val("publicName"),
                                       "brief": val("brief"), "allowCost": val("allowCost") == "true",
                                       "files": target["projectView"]["files"].rows.map(\.field)]
            if val("timeline") != "true" { view["timeline"] = NSNull() }
            if !chosen.isEmpty {
                let fields = disclosure["fields"].rows.filter { chosen.contains($0.str("key")) }
                guard fields.count == chosen.count else { throw WorkspaceLoadError(message: "请重新核对共享字段。") }
                var details: [String: Any] = [:]
                for row in fields {
                    details[row.str("key")] = row["value"].field
                    if row.yes("amount") { details["month"] = disclosure.str("month") }
                }
                view["fields"] = chosen.sorted()
                view["details"] = details
                view["confirmed"] = true
            }
            body["projectView"] = view
        }
        if ["quote","propose","revise","deliver","costReject","costSubmit"].contains(key) { body["note"] = val("note") }
        switch key {
        case "bind": route = "bind"; body["projectId"] = project
        case "costPermission": body["allowCost"] = val("allowCost") == "true"
        case "costApprove": body["totalCents"] = target["pendingCost"].int("totalCents")
        case "costSubmit":
            route = "cost"
            var total = 0
            var rows = [[String: Any]]()
            for line in lines {
                let cents = try amount(line.amount)
                total += cents
                rows.append(["name": line.name, "vendor": line.group, "amountCents": cents])
            }
            guard total > 0 else { throw WorkspaceLoadError(message: "请添加费用明细。") }
            body["rows"] = rows
            body["totalCents"] = total
            body["projectId"] = project
            body["mode"] = val("mode")
            body["confirmed"] = true
        case "deliver": body["url"] = val("url")
        case "propose": body["deltaCents"] = try amount(val("amount"), adjust: true)
        case "pay": body["ref"] = val("ref")
        default: break
        }
        return (route, body)
    }

    private func review() {
        issue = ""
        do {
            let payload = try packet()
            let body = try JSONSerialization.data(withJSONObject: payload.body, options: .sortedKeys)
            if previous != body { previous = body; requestID = UUID().uuidString }
            var notes = [target.str("title"), target.str("name"), values["title"] ?? "", values["publicName"] ?? ""]
            for field in ["amountCents","deltaCents","totalCents"] {
                if let cents = payload.body[field] as? Int { notes.append(PitchAllocation.money(cents)) }
            }
            if !chosen.isEmpty { notes.append("将共享已勾选的 \(chosen.count) 项资料，可能包括客户或财务信息。") }
            if isConnect { notes.append(state.code.isEmpty ? state["previous"].str("code") : state.code) }
            notes.append(operation.hint)
            summary = notes.filter { !$0.isEmpty }.joined(separator: "\n")
            confirm = true
        } catch { issue = error.localizedDescription }
    }

    private func submit() async {
        guard !saving, client.available else { return }
        saving = true
        defer { saving = false }
        do {
            var payload = try packet()
            guard try JSONSerialization.data(withJSONObject: payload.body, options: .sortedKeys) == previous else {
                throw WorkspaceLoadError(message: "表单有变化，请重新核对。")
            }
            if ["order","cost","action"].contains(payload.route) { payload.body["requestId"] = requestID }
            let response = try await client.network(payload.route, state: state, body: payload.body, confirmed: true)
            saved(response)
        } catch { if !Task.isCancelled { issue = error.localizedDescription } }
    }
}
