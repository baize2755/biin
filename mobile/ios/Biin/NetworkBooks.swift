import SwiftUI
import UniformTypeIdentifiers

private struct BookCommand: Identifiable {
    let id: String
    let label: String
    let book, line: NetworkData
    let code: String
}

@MainActor
struct NetworkBooks: View {
    let client: NativeClient
    let state: NetworkData
    let finance: Bool
    @State private var rows = [NetworkData]()
    @State private var selection = ""
    @State private var issue = ""
    @State private var busy = true
    @State private var action: BookCommand?
    @State private var reload = UUID()
    @State private var search = ""
    private var api: String { finance ? "finance" : "partnerships" }
    private let statuses = ["inviting":"邀请中", "active":"进行中", "settled":"已清分", "cancelled":"已撤回",
                            "pending":"待核对", "verified":"已核实", "approved":"已通过", "rejected":"已拒绝",
                            "returned":"已退回", "due":"待支付", "paid":"待核实", "posted":"已入账", "ready":"待入账"]

    var body: some View {
        List {
            if busy { ProgressView("正在核对项目…") }
            else if !issue.isEmpty { Text(issue); Button("重试") { reload = UUID() } }
            else if let item = rows.first(where: { $0.id == selection }) {
                Button { selection = "" } label: { Label("全部项目", systemImage: "chevron.backward") }
                heading(item)
                if finance { payments(item) } else { partnership(item) }
            } else {
                if !finance && state["capabilities"]["order"] != .flag(false) {
                    command("create", "发起项目合伙", .null)
                }
                TextField("搜索项目", text: $search)
                if rows.isEmpty { Text(finance ? "暂无协作资金记录。" : "暂无合伙项目。") }
                ForEach(rows.filter { search.isEmpty || $0.str("title").localizedStandardContains(search) }, id: \.id) { item in
                    Button { selection = item.id } label: {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(item.str("title")).font(.headline).foregroundStyle(.primary)
                            Text(label(item)).font(.footnote).foregroundStyle(.secondary)
                            if finance {
                                Text("待承担 " + item["my"].money("dueCents") + " · 待收 " + item["my"].money("receiveCents"))
                                    .font(.subheadline).monospacedDigit()
                            } else { Text("预算 " + item.money("budgetCents")).monospacedDigit() }
                        }.frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .sheet(item: $action) { choice in
            BookEditor(client: client, state: state, finance: finance, op: choice) {
                action = nil
                reload = UUID()
            }
        }
        .task(id: reload) {
            busy = true; issue = ""; rows = []
            defer { busy = false }
            do {
                let reply = try await client.network(api, state: state, body: ["action": "list"])
                let key = finance ? "books" : "items"
                guard case .list(let list) = reply[key], !finance || reply.str("code") == state.code else {
                    issue = "清单或工作室已变化，请重新核对。"
                    return
                }
                rows = list
            } catch { if !Task.isCancelled { issue = error.localizedDescription } }
        }
    }
    private func label(_ item: NetworkData) -> String {
        let status = statuses[item.str("status")] ?? "待核对"
        let role = item.str("owner") == state.code ? "我方发起" : "发起方 " + item.str("owner")
        return role + " · " + status
    }
    private func command(_ key: String, _ label: String, _ book: NetworkData, line: NetworkData = .null, code: String = "") -> some View {
        Button {
            action = BookCommand(id: key, label: label, book: book, line: line, code: code)
        } label: {
            Label(label, systemImage: "arrow.up.right.circle").frame(minHeight: 44)
        }
    }
    private func heading(_ item: NetworkData) -> some View {
        Section {
            Text(item.str("title")).font(.title2.bold())
            Text(label(item)).font(.subheadline)
            NetworkAmount(name: item.str("kind") == "order" ? "委托金额" : "预计净回款", value: item.money("revenueCents"), prominent: true)
            NetworkAmount(name: item.str("kind") == "order" ? "报销额度" : "共担预算", value: item.money("budgetCents"))
            if !item.str("projectId").isEmpty {
                if !finance {
                    NavigationLink("项目评估与执行方案") {
                        PartnershipAssessment(client: client, state: state, projectID: item.str("projectId"))
                    }
                }
                NavigationLink("查看本地项目") { NativeScreen(section: .project, client: client, projectID: item.str("projectId")) }
            }
        }
    }
    @ViewBuilder private func partnership(_ book: NetworkData) -> some View {
        let owner = book.str("owner") == state.code
        let active = book.str("status") == "active"
        if book.str("status") == "inviting" {
            Section("顺序邀请") {
                LabeledContent("剩余份额", value: PitchAllocation.percent(book.int("remainingBps")))
                if owner {
                    LabeledContent("等待认领", value: book.str("current"))
                    command("skip", "跳过当前伙伴", book)
                    command("cancel", "撤回本轮邀请", book)
                } else if book.str("current") == state.code {
                    command("claim", "认领份额", book)
                    command("decline", "谢绝邀请", book)
                }
            }
        }
        Section("份额与清分") {
            ForEach(book["shares"].rows.indices, id: \.self) { i in
                let part = book["shares"].rows[i]
                VStack(alignment: .leading, spacing: 6) {
                    Text(part.str("code") + " · " + PitchAllocation.percent(part.int("bps"))).font(.headline)
                    NetworkAmount(name: "分担上限", value: part.money("budgetCents"))
                    if book.str("status") == "settled" {
                        NetworkAmount(name: "清分金额", value: part.money("payoutCents"))
                        NetworkAmount(name: "实际利润", value: part.money("profitCents"))
                    } else {
                        NetworkAmount(name: "预计利润", value: part.money("expectedProfitCents"))
                        NetworkAmount(name: "待支付", value: part.money("dueCents"))
                    }
                }
            }
        }
        Section("费用分摊") {
            if owner && active { command("expense", "登记费用", book) }
            ForEach(book["expenses"].rows, id: \.id) { line in
                DisclosureGroup(line.str("title") + " · " + line.money("amountCents")) {
                    LabeledContent("发票", value: invoiceTitle(line))
                    NetworkAmount(name: "已含税额", value: line.money("taxCents"))
                    if active && owner { command("invoice", "更新票税", book, line: line) }
                    ForEach(line["parts"].rows.indices, id: \.self) { i in
                        let row = line["parts"].rows[i]
                        let mine = row.str("code") == state.code
                        let status = row.str("state")
                        NetworkAmount(name: row.str("code") + " · " + (statuses[status] ?? "待核对"), value: row.money("amountCents"))
                        if active && owner && (status == "paid" || mine && status == "due") {
                            command("verify", mine ? "核实我方支付" : "核实收款", book, line: line, code: row.str("code"))
                        } else if active && !owner && mine && status == "due" {
                            command("pay", "登记已支付", book, line: line)
                        }
                    }
                }
            }
            if active && owner { command("settle", "清分并锁定", book) }
        }
    }
    private func invoiceTitle(_ row: NetworkData) -> String {
        ["none":"无需开票","received":"已收票","pending":"待补票"][row.str("invoice")] ?? "待核对"
    }

    @ViewBuilder private func payments(_ book: NetworkData) -> some View {
        let joint = book.str("kind") == "partnership"
        let owner = book.str("owner") == state.code
        let active = book.str("status") == "active"
        let canCall = joint && !book["bank"].str("account").isEmpty &&
            (owner || book["delegates"].rows.contains(.string(state.code)))
        Section("项目资金") {
            if owner && active { command("settings", joint ? "收款公户与授权" : "设置报销范围", book) }
            if joint && !owner { command("bind", "关联本工作室项目", book) }
            if active && (joint || (!owner && book.int("limitCents") > 0)) { command("claim", "申请报销", book) }
            if active && canCall { command("call", "申请共同付款", book) }
            if !book.str("categories").isEmpty { Text(book.str("categories")) }
            if joint && book["bank"].present {
                DisclosureGroup("核对收款公户") {
                    Text(book["bank"].str("name"))
                    Text(book["bank"].str("bank"))
                    Text(book["bank"].str("account")).textSelection(.enabled)
                }
            }
        }
        Section("分担与收付") {
            ForEach(book["balances"].rows.indices, id: \.self) { i in
                let row = book["balances"].rows[i]
                let code = row.str("code")
                let cap = row.int(owner ? "receiveCents" : "dueCents")
                VStack(alignment: .leading, spacing: 6) {
                    Text(row.str("name") + " · " + code).font(.headline)
                    NetworkAmount(name: "待承担", value: row.money("dueCents"))
                    NetworkAmount(name: "待收回", value: row.money("receiveCents"))
                    NetworkAmount(name: "待核实", value: row.money("pendingCents"))
                }
                if cap > 0 && code != book.str("owner") && (owner || book["bank"].present) && row.int("pendingCents") == 0 {
                    command("pay", "登记实际汇款", book, line: row, code: owner ? code : book.str("owner"))
                }
            }
            ForEach(book["transfers"].rows, id: \.id) { transfer in
                NetworkAmount(name: transfer.str("from") + " → " + transfer.str("to") + " · " + (statuses[transfer.str("state")] ?? "待核对"),
                              value: transfer.money("amountCents"))
                if transfer.str("to") == state.code && transfer.str("state") == "pending" {
                    Text("银行回单 " + transfer.str("ref")).textSelection(.enabled)
                    command("verify", "核实到账", book, line: transfer)
                    command("return", "退回汇款记录", book, line: transfer)
                }
            }
        }
        Section("费用与审批") {
            ForEach(book["lines"].rows, id: \.id) { line in
                DisclosureGroup(line.str("title") + " · " + line.money("amountCents")) {
                    Text(statuses[line.str("state")] ?? "待核对")
                    Text([line.str("supplier"), line.str("reason"), line.str("evidence"), line.str("note")]
                        .filter { !$0.isEmpty }.joined(separator: "\n"))
                    LabeledContent("发票", value: invoiceTitle(line))
                    if owner && line.str("state") == "pending" && line.str("by") != state.code {
                        command("review", "审批申请", book, line: line)
                    }
                    if owner && line.str("state") == "approved" {
                        command("invoice", "更新票税", book, line: line)
                        if line.str("kind") == "call" && !line.yes("paid") {
                            command("vendorPaid", "登记供应商付款", book, line: line)
                        }
                        if line.str("stage") == "prepay" && line.yes("paid") && !line.yes("recognized") {
                            command("recognize", "确认成本", book, line: line)
                        }
                    }
                }
            }
        }
        if !book["postings"].rows.isEmpty {
            Section("本地入账") {
                ForEach(book["postings"].rows, id: \.id) { posting in
                    Text(posting.str("title") + " · " + posting.money("amountCents"))
                    Text(posting.str("hint")).font(.footnote)
                    if posting.str("state") == "ready" { command("post", "核对入账", book, line: posting) }
                    else { Text(statuses[posting.str("state")] ?? "待核对") }
                }
            }
        }
    }
}

@MainActor
private struct BookEditor: View {
    let client: NativeClient
    let state: NetworkData
    let finance: Bool
    let op: BookCommand
    let saved: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var values = [String: String]()
    @State private var people = [String]()
    @State private var contacts = [WorkspaceItem]()
    @State private var issue = ""
    @State private var loaded = false
    @State private var saving = false
    @State private var confirm = false
    @State private var discard = false
    @State private var risk = false
    @State private var previous = Data()
    @State private var requestID = UUID().uuidString
    @State private var summary = ""
    @State private var day = Date()
    @State private var file: [String: String]?
    @State private var choosingFile = false
    @State private var budgetVersion = 0
    @State private var budgetSummary = ""
    @State private var askAI = false
    @State private var saveBudget = false
    @State private var reading = false
    private var joint: Bool { op.book.str("kind") == "partnership" }
    private var submitting: Bool { finance && ["call","claim"].contains(op.id) }
    private var project: String { values["projectId"] ?? "" }
    private func value(_ name: String) -> String { (values[name] ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
    private func bind(_ key: String) -> Binding<String> { Binding(get: { values[key] ?? "" }, set: { values[key] = $0; risk = false }) }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    if !op.book.str("title").isEmpty { Text(op.book.str("title")).font(.headline) }
                    if !op.line.str("title").isEmpty { Text(op.line.str("title")).font(.headline) }
                    if op.line["amountCents"].present { NetworkAmount(name: "金额", value: op.line.money("amountCents")) }
                    if !op.code.isEmpty { LabeledContent("对方柏应号", value: op.code) }
                    Text(op.id == "post" ? "确认后会在本工作室账套写入或关联流水，请先核对往来方。" :
                         "只登记真实业务，实际汇款请通过银行完成。").font(.footnote)
                }
                if ["create","bind"].contains(op.id) { projects }
                if finance { financeFields } else { partnershipFields }
                if submitting || ["invoice","expense"].contains(op.id) { invoice }
                Section {
                    if !issue.isEmpty { Text(issue).font(.subheadline) }
                    Button { review() } label: {
                        Text(saving ? "正在保存…" : "核对并继续").frame(maxWidth: .infinity, minHeight: 28)
                    }.modifier(PrimarySaveStyle()).disabled(!client.available || reading || !loaded)
                }
            }
            .disabled(saving || reading).scrollDismissesKeyboard(.interactively)
            .navigationTitle(op.label).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { discard = true }.disabled(saving || reading) }
                ToolbarItem(placement: .primaryAction) { WorkspaceGuide(topic: .network, client: client) }
            }
            .alert("确认" + op.label + "？", isPresented: $confirm) {
                Button("返回", role: .cancel) {}
                Button("确认") { Task { await submit() } }
            } message: { Text(summary) }
            .confirmationDialog("放弃本次填写？", isPresented: $discard, titleVisibility: .visible) {
                Button("放弃", role: .destructive) { dismiss() }
                Button("继续填写", role: .cancel) {}
            }
        }
        .interactiveDismissDisabled().privacySensitive()
        .task { await initialize() }
        .fileImporter(isPresented: $choosingFile, allowedContentTypes: [.pdf,.png,.jpeg]) { selected in
            do {
                let url = try selected.get()
                let access = url.startAccessingSecurityScopedResource()
                defer { if access { url.stopAccessingSecurityScopedResource() } }
                let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                guard (1...4_194_304).contains(size) else { throw WorkspaceLoadError(message: "请选择 4 MB 以内的 PDF 或图片。") }
                let bytes = try Data(contentsOf: url, options: .mappedIfSafe)
                guard bytes.count == size else { throw WorkspaceLoadError(message: "文件已变化，请重新选择。") }
                file = ["name": url.lastPathComponent, "content": bytes.base64EncodedString()]
            } catch { issue = error.localizedDescription }
        }
    }

    private func initialize() async {
        guard !loaded else { return }
        loaded = true
        values["invoice"] = op.line.str("invoice").isEmpty ? "pending" : op.line.str("invoice")
        values["tax"] = PitchAllocation.yuan(op.line.int("taxCents"))
        values["invoiceTitle"] = op.line.str("invoiceTitle")
        values["stage"] = "full"
        values["decision"] = "return"
        if op.id == "settings" {
            for key in ["name","bank","account"] { values[key] = op.book["bank"].str(key) }
            people = op.book["delegates"].rows.map(\.text)
            values["limit"] = PitchAllocation.yuan(op.book.int("limitCents"))
            values["categories"] = op.book.str("categories")
        }
        if op.id == "create" { values["stages"] = "前期 20\n制作 50\n后期 30" }
        if finance && op.id == "pay" {
            values["amount"] = PitchAllocation.yuan(op.line.int(op.book.str("owner") == state.code ? "receiveCents" : "dueCents"))
        }
        if op.id == "post" {
            if let reply = try? await client.request("contacts", ["month": WorkspaceDates.month(day)]), reply.ok {
                contacts = reply.items
            } else { issue = "请核对往来方权限。" }
        }
    }

    private var projects: some View {
        Section("本工作室项目") {
            Picker("选择项目", selection: bind("projectId")) {
                Text("请选择").tag("")
                ForEach(state["projects"].rows, id: \.id) { Text($0.str("name")).tag($0.id) }
            }
        }.onChange(of: project) { _, _ in
            budgetVersion = 0; budgetSummary = ""; values["revenue"] = ""; values["budget"] = ""
            values["title"] = state["projects"].rows.first { $0.id == project }?.str("name") ?? ""
        }
    }

    @ViewBuilder private var financeFields: some View {
        if op.id == "settings" {
            Section(joint ? "收款资料" : "报销规则") {
                if joint {
                    TextField("开户名称", text: bind("name"))
                    TextField("开户行", text: bind("bank"))
                    TextField("对公银行账号", text: bind("account")).keyboardType(.numberPad)
                    ForEach(op.book["balances"].rows.indices, id: \.self) { i in
                        let row = op.book["balances"].rows[i]
                        if row.str("code") != state.code { member(row.str("code"), name: row.str("name")) }
                    }
                } else {
                    TextField("报销上限（元）", text: bind("limit")).keyboardType(.decimalPad)
                    TextField("允许报销范围", text: bind("categories"), axis: .vertical)
                }
            }
        }
        if submitting {
            Section("申请资料") {
                if op.id == "call" {
                    Picker("付款阶段", selection: bind("stage")) {
                        Text("供应商预付").tag("prepay")
                        Text("中期款").tag("progress")
                        Text("全款").tag("full")
                    }
                }
                TextField("费用名称", text: bind("title"))
                TextField("供应商", text: bind("supplier"))
                TextField("付款用途", text: bind("reason"), axis: .vertical)
                TextField("依据说明", text: bind("evidence"), axis: .vertical)
                Button(file?["name"] ?? "附上 PDF 或图片（选填）") { choosingFile = true }
                if file != nil { Button("移除附件") { file = nil } }
            }
        }
        if submitting || ["pay","vendorPaid"].contains(op.id) {
            Section("核对金额与依据") {
                if op.id != "vendorPaid" { TextField("金额（元）", text: bind("amount")).keyboardType(.decimalPad) }
                TextField(submitting ? "业务编号" : "银行回单号", text: bind("ref"))
            }
        }
        if op.id == "review" {
            Section("审批结果") {
                Picker("处理方式", selection: bind("decision")) {
                    Text("同意").tag("approve")
                    Text("退回补充").tag("return")
                    Text("拒绝").tag("reject")
                }
                TextField("审批说明", text: bind("note"), axis: .vertical)
            }
        }
        if op.id == "recognize" { TextField("结算依据", text: bind("evidence"), axis: .vertical) }
        if op.id == "post" {
            Section("本地流水") {
                DatePicker("日期", selection: $day, in: WorkspaceDates.interval, displayedComponents: .date)
                    .environment(\.timeZone, WorkspaceDates.calendar.timeZone)
                Picker("往来方", selection: bind("contactId")) {
                    Text("请选择").tag("")
                    ForEach(contacts) { Text($0.title).tag($0.id) }
                }
                TextField("关联已有流水编号（选填）", text: bind("entryId"))
            }
        }
    }

    @ViewBuilder private var partnershipFields: some View {
        if op.id == "create" {
            Section("共担预算") {
                TextField("对外项目名", text: bind("title"))
                TextField("预计净回款（元）", text: bind("revenue")).keyboardType(.decimalPad)
                TextField("共担预算（元）", text: bind("budget")).keyboardType(.decimalPad)
                TextField("预算分项，每行填写名称和百分比", text: bind("stages"), axis: .vertical)
                if !project.isEmpty { budgetControls }
            }
            Section("按勾选顺序邀请") {
                TextField("开放份额（%）", text: bind("bps")).keyboardType(.decimalPad)
                ForEach(state["members"].rows.indices, id: \.self) { i in
                    let partner = state["members"].rows[i]
                    if partner.str("code") != state.code && partner.yes("available") {
                        member(partner.str("code"), name: partner.str("name"))
                    }
                }
            }
        }
        if op.id == "claim" {
            LabeledContent("可认领", value: PitchAllocation.percent(op.book.int("remainingBps")))
            TextField("认领份额（%）", text: bind("bps")).keyboardType(.decimalPad)
        }
        if ["claim","create"].contains(op.id) {
            Toggle("已核对预算和比例。收益没有保证，按约定共担支出与亏损。", isOn: $risk)
        }
        if op.id == "expense" {
            TextField("费用名称", text: bind("title"))
            TextField("金额（元）", text: bind("amount")).keyboardType(.decimalPad)
            TextField("关联业务号（选填）", text: bind("ref"))
        }
        if op.id == "settle" {
            Text("清分后锁定结算清单，请核对实际净回款和已分摊支出。")
            TextField("实际净回款（元）", text: bind("amount")).keyboardType(.decimalPad)
        }
    }

    private func member(_ code: String, name: String) -> some View {
        let index = people.firstIndex(of: code)
        return Toggle((index.map { "\($0 + 1) · " } ?? "") + name + " · " + code, isOn: Binding(get: {
            people.contains(code)
        }, set: { on in
            people.removeAll { $0 == code }
            if on { people.append(code) }
            risk = false
        }))
    }

    private var invoice: some View {
        Section("发票") {
            Picker("状态", selection: bind("invoice")) {
                Text("待补票").tag("pending")
                Text("已收票").tag("received")
                Text("无需开票").tag("none")
            }
            if finance && value("invoice") == "received" { TextField("发票抬头", text: bind("invoiceTitle")) }
            if value("invoice") != "none" { TextField("已含税额（元）", text: bind("tax")).keyboardType(.decimalPad) }
        }
    }

    private var budgetControls: some View {
        Group {
            if !budgetSummary.isEmpty { Text(budgetSummary).font(.footnote) }
            NavigationLink("项目评估与执行方案") {
                PartnershipAssessment(client: client, state: state, projectID: project)
            }
            Button("读取已有预算") { Task { await budget("read") } }
            TextField("补充项目说明", text: bind("brief"), axis: .vertical)
            Button("请豆包建议分项") { askAI = true }
            Button("保存预算草稿") { saveBudget = true }
        }
        .disabled(reading)
        .alert("发送项目摘要和预算给豆包？", isPresented: $askAI) {
            Button("取消", role: .cancel) {}
            Button("生成建议") { Task { await budget("analyze") } }
        } message: { Text("可能消耗服务点。返回内容仅填入本次草稿，核对后再保存。") }
        .alert("保存当前项目的预算草稿？", isPresented: $saveBudget) {
            Button("取消", role: .cancel) {}
            Button("保存") { Task { await budget("save") } }
        }
    }

    private func number(_ key: String) throws -> Int {
        guard let n = PitchAllocation.hundredths(value(key)) else { throw WorkspaceLoadError(message: "请核对金额与比例，最多两位小数。") }
        return n
    }

    private func stages() throws -> [[String: Any]] {
        var result = [[String: Any]]()
        var total = 0
        for row in value("stages").split(separator: "\n") {
            let parts = row.split(separator: " ")
            guard parts.count > 1, let bps = PitchAllocation.hundredths(String(parts.last ?? "")), (1...10_000).contains(bps) else {
                throw WorkspaceLoadError(message: "预算分项请按「名称 百分比」逐行填写。")
            }
            total += bps
            result.append(["name": parts.dropLast().joined(separator: " "), "bps": bps])
        }
        guard total == 10_000 else { throw WorkspaceLoadError(message: "预算比例合计需为 100%。") }
        return result
    }

    private func budget(_ action: String) async {
        guard !reading, !project.isEmpty else { return }
        reading = true
        let id = project
        defer { reading = false }
        do {
            var body: [String: Any] = ["projectId": id, "action": action]
            if action != "read" {
                body["revenueCents"] = try number("revenue")
                body["budgetCents"] = action == "analyze" && value("budget").isEmpty ? 0 : try number("budget")
                body["confirmed"] = true
                if action == "analyze" { body["brief"] = value("brief") }
                else { body["version"] = budgetVersion; body["stages"] = try stages(); body["summary"] = budgetSummary }
            }
            let result = try await client.network("budget", state: state, body: body, confirmed: action != "read")
            guard project == id else { return }
            if action != "analyze" { budgetVersion = result.int("version") }
            guard result["budgetCents"].present else { issue = "暂无已有预算。"; return }
            if result["revenueCents"].present { values["revenue"] = PitchAllocation.yuan(result.int("revenueCents")) }
            values["budget"] = PitchAllocation.yuan(result.int("budgetCents"))
            values["stages"] = result["stages"].rows.map { $0.str("name") + " " + PitchAllocation.yuan($0.int("bps")) }.joined(separator: "\n")
            budgetSummary = result.str("summary")
            risk = false
            issue = action == "save" ? "预算草稿已保存。" : ""
        } catch { issue = error.localizedDescription }
    }

    private func packet() throws -> [String: Any] {
        var body: [String: Any] = ["action": op.id, "id": op.book.id, "version": op.book.int("version")]
        if submitting || ["invoice","expense"].contains(op.id) {
            body["invoice"] = value("invoice")
            body["taxCents"] = value("invoice") == "none" ? 0 : try number("tax")
            if finance { body["invoiceTitle"] = value("invoice") == "received" ? value("invoiceTitle") : "" }
        }
        if finance {
            switch op.id {
            case "settings":
                if joint {
                    body["bank"] = ["account": value("account"), "name": value("name"), "bank": value("bank")]
                    body["delegates"] = people
                } else { body["limitCents"] = try number("limit"); body["categories"] = value("categories") }
            case "claim","call":
                body["action"] = "submit"
                body["kind"] = op.id
                body["stage"] = op.id == "claim" ? "expense" : value("stage")
                body["amountCents"] = try number("amount")
                for key in ["supplier","reason","title","evidence","ref"] { body[key] = value(key) }
                if let file { body["file"] = file }
            case "pay":
                body["code"] = op.code
                body["amountCents"] = try number("amount")
                body["ref"] = value("ref")
            case "verify","return":
                body["action"] = "verify"; body["transferId"] = op.line.id; body["accept"] = op.id == "verify"
            case "bind": body["projectId"] = project
            case "post":
                guard !value("contactId").isEmpty else { throw WorkspaceLoadError(message: "请选择往来方。") }
                body["date"] = WorkspaceDates.day(day)
                body["projectId"] = op.book.str("projectId")
                body["postingId"] = op.line.id
                body["confirmed"] = true
                body["contactId"] = value("contactId")
                body["entryId"] = value("entryId")
            default:
                body["lineId"] = op.line.id
                if op.id == "review" { body["decision"] = value("decision"); body["note"] = value("note") }
                if op.id == "recognize" { body["evidence"] = value("evidence") }
                if op.id == "vendorPaid" { body["ref"] = value("ref") }
            }
        } else {
            switch op.id {
            case "create","claim":
                guard risk else { throw WorkspaceLoadError(message: "请核对共担风险。") }
                body["riskAccepted"] = true
                if op.id == "claim" { body["bps"] = try number("bps") }
                else {
                    guard !project.isEmpty, !people.isEmpty else { throw WorkspaceLoadError(message: "请选择项目与邀请伙伴。") }
                    body["projectId"] = project
                    body["title"] = value("title")
                    body["poolBps"] = try number("bps")
                    body["revenueCents"] = try number("revenue")
                    body["budgetCents"] = try number("budget")
                    body["invitees"] = people
                    body["stages"] = try stages()
                }
            case "pay","verify","invoice":
                body["expenseId"] = op.line.id
                if op.id == "verify" { body["code"] = op.code }
            case "expense":
                body["ref"] = value("ref")
                body["title"] = value("title")
                body["amountCents"] = try number("amount")
            case "settle": body["actualRevenueCents"] = try number("amount")
            default: break
            }
        }
        return body
    }

    private func review() {
        issue = ""
        do {
            let payload = try packet()
            let encoded = try JSONSerialization.data(withJSONObject: payload, options: .sortedKeys)
            if encoded != previous { previous = encoded; requestID = UUID().uuidString }
            var labels = [op.book.str("title"), op.line.str("title"), value("title"), op.code, value("ref")]
            for k in ["amountCents","actualRevenueCents","budgetCents","taxCents"] {
                if let amount = payload[k] as? Int { labels.append(PitchAllocation.money(amount)) }
            }
            if op.id == "create" { labels.append("伙伴顺序  " + people.joined(separator: " → ")) }
            if op.id == "review" { labels.append(["approve":"审批通过", "return":"退回补充", "reject":"拒绝申请"][value("decision")] ?? "") }
            if let file, let name = file["name"] { labels.append("将向协作方发送附件 " + name) }
            if op.id == "settle" { labels.append("清分后锁定，不再修改。") }
            summary = labels.filter { !$0.isEmpty }.joined(separator: "\n")
            confirm = true
        } catch { issue = error.localizedDescription }
    }

    private func submit() async {
        guard !saving, !reading, client.available else { return }
        saving = true
        defer { saving = false }
        do {
            var body = try packet()
            guard try JSONSerialization.data(withJSONObject: body, options: .sortedKeys) == previous else {
                throw WorkspaceLoadError(message: "内容已变化，请重新核对。")
            }
            body["requestId"] = requestID
            _ = try await client.network(finance ? "finance" : "partnerships", state: state, body: body, confirmed: true)
            saved()
        } catch { if !Task.isCancelled { issue = error.localizedDescription } }
    }
}

@MainActor
private struct PartnershipAssessment: View {
    let client: NativeClient
    let state: NetworkData
    let projectID: String
    @State private var assessment = NetworkData.null
    @State private var summary = ""
    @State private var steps = ""
    @State private var roles = ""
    @State private var risks = ""
    @State private var busy = false
    @State private var consent = false
    @State private var save = false
    @State private var notice = ""
    @State private var editing = false

    private var active: Bool { ["queued","running"].contains(assessment.str("status")) }

    var body: some View {
        Form {
            if busy { ProgressView("核对项目评估…") }
            if !notice.isEmpty { Text(notice).font(.subheadline) }
            if !editing {
                Section("智能评估") {
                    if active { Text("已在后台处理，稍后刷新查看。") }
                    else if assessment.str("status") == "unconfigured" { Text("请先在工作台配置豆包。") }
                    else if assessment.present { Button("请豆包评估项目") { consent = true } }
                    if !assessment.str("error").isEmpty { Text(assessment.str("error")).font(.footnote) }
                    Button("刷新评估") { Task { await update("read") } }
                }
            }
            if assessment["result"].present {
                if editing {
                    Section("执行方案") {
                        TextField("项目思路", text: $summary, axis: .vertical)
                        TextField("执行步骤，每行一条", text: $steps, axis: .vertical)
                        TextField("岗位分工，每行一条", text: $roles, axis: .vertical)
                        TextField("风险，每行一条", text: $risks, axis: .vertical)
                        Button("核对并保存") { save = true }
                        Button("放弃修改") { editing = false }
                    }
                } else {
                    let plan = assessment["overview"].present ? assessment["overview"] : assessment["result"]["overview"]
                    Section("项目思路") {
                        Text(plan.str("summary"))
                        Button("编辑执行方案") {
                            summary = plan.str("summary")
                            steps = plan["steps"].rows.map(\.text).joined(separator: "\n")
                            roles = plan["roles"].rows.map(\.text).joined(separator: "\n")
                            risks = plan["risks"].rows.map(\.text).joined(separator: "\n")
                            editing = true
                        }.disabled(active)
                    }
                    entries(plan["steps"], title: "执行步骤")
                    entries(plan["roles"], title: "岗位分工")
                    entries(plan["risks"], title: "风险提醒")
                    let budget = assessment["result"]["budget"]
                    if budget.present {
                        Section("建议预算") {
                            NetworkAmount(name: "预计制作费用", value: budget.money("budgetCents"), prominent: true)
                            Text(budget.str("summary")).font(.subheadline)
                            ForEach(budget["stages"].rows.indices, id: \.self) { i in
                                let stage = budget["stages"].rows[i]
                                LabeledContent(stage.str("name"), value: PitchAllocation.percent(stage.int("bps")))
                            }
                        }
                    }
                }
            }
        }
        .disabled(busy).privacySensitive().navigationTitle("项目评估")
        .navigationBarTitleDisplayMode(.inline)
        .task { await update("read") }
        .alert("请豆包评估该项目？", isPresented: $consent) {
            Button("取消", role: .cancel) {}
            Button("开始评估") { Task { await update("start") } }
        } message: { Text("项目摘要、排期和预算将发送给豆包分析，可能消耗服务点。不会自动发出邀请或修改账务。") }
        .alert("保存此执行方案？", isPresented: $save) {
            Button("返回修改", role: .cancel) {}
            Button("保存") { Task { await update("edit") } }
        }
    }

    private func entries(_ data: NetworkData, title: String) -> some View {
        Section(title) {
            ForEach(data.rows.indices, id: \.self) { i in Text(data.rows[i].text) }
        }
    }

    private func update(_ action: String) async {
        guard !busy, client.available, !projectID.isEmpty else { return }
        var body: [String: Any] = ["action": action, "projectId": projectID]
        if action == "edit" {
            guard !summary.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, summary.utf16.count <= 1500 else {
                notice = "请填写项目思路，最多 1500 字。"; return
            }
            var overview: [String: Any] = ["summary": summary]
            for (key, raw) in [("steps",steps),("roles",roles),("risks",risks)] {
                let parts = raw.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
                guard parts.count <= 12, parts.allSatisfy({ $0.utf16.count <= 250 }) else {
                    notice = "每类最多 12 行，每行不超过 250 字。"; return
                }
                overview[key] = parts
            }
            body["overview"] = overview
            body["version"] = assessment.int("version")
        }
        busy = true
        defer { busy = false }
        do {
            assessment = try await client.network("assessment", state: state, body: body, confirmed: action != "read")
            editing = false
            notice = action == "edit" ? "执行方案已保存。" : ""
        } catch { if !Task.isCancelled { notice = error.localizedDescription } }
    }
}
