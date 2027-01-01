import SwiftUI
import UniformTypeIdentifiers

@MainActor
struct NativeDetail: View {
    let section: NativeSection
    let item: WorkspaceItem
    let client: NativeClient
    let month: String
    let revision: Int
    let canWrite: Bool
    var canReport = false
    let refresh: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var confirming = false
    @State private var sending = false
    @State private var failure: String?

    @State private var openingReport = false

    private var markLabel: String { item.done ? "撤销完成登记" : "登记已完成" }

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    Text(item.title).font(.title2.bold())
                    if !item.subtitle.isEmpty { Text(item.subtitle).foregroundStyle(.secondary) }
                    if !item.amount.isEmpty {
                        Text(item.amount).font(.title.weight(.semibold)).monospacedDigit()
                            .foregroundStyle(Color.accentColor)
                    }
                }
                .padding(.vertical, 8)
                if !item.status.isEmpty { LabeledContent("状态", value: item.status) }
                if !item.period.isEmpty { LabeledContent("日期", value: item.period) }
            }
            if !item.fields.isEmpty {
                Section {
                    ForEach(item.fields.indices, id: \.self) { index in
                        let field = item.fields[index]
                        LabeledContent(field.label, value: field.value)
                    }
                }
            }
            if let ids = item.previewIds, !ids.isEmpty {
                Section("附件") {
                    ForEach(ids.indices, id: \.self) { index in
                        HStack(spacing: 14) {
                            AttachmentCover(client: client, id: ids[index])
                            Text("附件 \(index + 1)").font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            if !item.detail.isEmpty || !item.note.isEmpty {
                Section {
                    if !item.detail.isEmpty { Text(item.detail) }
                    if !item.note.isEmpty { Text(item.note) }
                }
            }
            if section == .tax && canWrite {
                Section {
                    if let failure {
                        Text(failure).foregroundStyle(.secondary)
                        Button("刷新并核对办理状态") { returnAndRefresh() }
                    } else {
                        Button { confirming = true } label: {
                            if sending { ProgressView() } else { Label(markLabel, systemImage: item.done ? "arrow.uturn.backward" : "checkmark.circle") }
                        }
                        .disabled(sending)
                        .confirmationDialog(markLabel, isPresented: $confirming, titleVisibility: .visible) {
                            Button(markLabel) { Task { await submitMark() } }
                            Button("取消", role: .cancel) {}
                        } message: {
                            Text("仅更新工作室的提醒状态。请在正式渠道办理申报和缴款。")
                        }
                    }
                }
            }
            Section {
                if section == .calendar && item.kind == "tax" {
                    NavigationLink {
                        NativeScreen(section: .tax, client: client, reminderID: item.ref, reminderDate: item.date)
                    } label: {
                        Label("查看税务提醒", systemImage: "percent")
                    }
                }
                if section == .overview && item.kind == "receivable" && !item.ref.isEmpty {
                    NavigationLink {
                        NativeScreen(section: .project, client: client, projectID: item.ref)
                    } label: {
                        Label("查看项目", systemImage: "folder")
                    }
                }
            }
        }
        .navigationTitle(section.title)
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(sending)
        .scrollContentBackground(.hidden)
        .background(MobileCanvas())
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                if section == .contacts && canReport && !item.id.isEmpty {
                    Button { openingReport = true } label: {
                        Label("综合调查报告", systemImage: "magnifyingglass")
                    }
                    .disabled(!client.available)
                    .accessibilityIdentifier("native-contact-report")
                    .accessibilityHint("只打开预填页面。在线查询需另行确认，可能产生费用。")
                }
                WorkspaceGuide(topic: section == .project ? .lifecycle : GuideTopic(rawValue: section.id) ?? .general,
                               client: client)
                    .disabled(sending)
            }
        }
        .navigationDestination(isPresented: $openingReport) {
            CompanyDossier(client: client, contactID: item.id)
        }
    }

    private func returnAndRefresh() {
        dismiss()
        refresh()
    }

    private func submitMark() async {
        guard !sending else { return }
        sending = true
        defer { sending = false }
        do {
            let reply = try await client.request("markTax", [
                "revision": revision, "id": item.id, "done": !item.done, "month": month
            ])
            guard reply.ok else {
                failure = reply.error.isEmpty ? "工作台状态已变化，请刷新后再试。" : reply.error
                return
            }
            returnAndRefresh()
        } catch {
            failure = "未能确认登记结果，请先刷新核对。"
        }
    }
}

@MainActor
struct NativeEditor: View {
    let section: NativeSection
    let client: NativeClient
    let saved: (Date?) -> Void
    private let initialDay: Date

    @Environment(\.dismiss) private var dismiss
    @State private var revision: Int
    @State private var title = ""
    @State private var company = ""
    @State private var person = ""
    @State private var contact = ""
    @State private var note = ""
    @State private var followUp = false
    @State private var start: Date
    @State private var end: Date
    @State private var timed = false
    @State private var fromTime: Date
    @State private var toTime: Date
    @State private var busy = true
    @State private var saving = false
    @State private var discard = false
    @State private var failure = ""
    @State private var conflict = false
    @State private var requestID = UUID().uuidString
    @State private var overlap: Overlap?

    private struct Overlap {
        let message: String
        let payload: [String: AnyHashable]
    }

    init(section: NativeSection, client: NativeClient, revision: Int, day: Date, saved: @escaping (Date?) -> Void) {
        self.section = section
        self.client = client
        self.saved = saved
        self.initialDay = day
        _revision = State(initialValue: revision)
        _start = State(initialValue: day)
        _end = State(initialValue: day)
        let calendar = WorkspaceDates.calendar
        _fromTime = State(initialValue: calendar.date(bySettingHour: 9, minute: 0, second: 0, of: day) ?? day)
        _toTime = State(initialValue: calendar.date(bySettingHour: 10, minute: 0, second: 0, of: day) ?? day)
    }

    private var isLead: Bool { section == .leads }
    private var trimmedTitle: String { title.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var changed: Bool {
        ![title, company, person, contact, note].allSatisfy(\.isEmpty)
            || followUp || timed || !busy || start != initialDay || end != initialDay
    }

    private var validation: String? {
        let maxTitle = isLead ? 160 : 96
        if trimmedTitle.utf16.count > maxTitle { return "标题最多 \(maxTitle) 个字符。" }
        if note.utf16.count > (isLead ? 2000 : 360) { return "备注过长，请缩短后保存。" }
        if company.utf16.count > 160 || person.utf16.count > 140 || contact.utf16.count > 140 {
            return "公司名称最多 160 个字符，联系人和联系方式各限 140 个字符。"
        }
        if timed && WorkspaceDates.time(fromTime) >= WorkspaceDates.time(toTime) {
            return "结束时间需晚于开始时间。"
        }
        return nil
    }

    var body: some View {
        Form {
            Section(isLead ? "线索内容" : "个人日程") {
                TextField(isLead ? "简述客户需求" : "日程标题", text: $title, axis: .vertical)
                    .accessibilityIdentifier("native-editor-title")
                if isLead {
                    TextField("客户公司（选填）", text: $company)
                    TextField("联系人（选填）", text: $person)
                    TextField("联系方式（选填）", text: $contact)
                }
            }
            if isLead {
                Section {
                    Toggle("安排跟进", isOn: $followUp)
                    if followUp { datePicker("跟进日期", selection: $start) }
                }
            } else {
                Section {
                    datePicker("开始日期", selection: $start)
                    Toggle("指定时间", isOn: $timed)
                    if timed {
                        DatePicker("开始时间", selection: $fromTime, displayedComponents: .hourAndMinute)
                        DatePicker("结束时间", selection: $toTime, displayedComponents: .hourAndMinute)
                    } else {
                        DatePicker("结束日期", selection: $end, in: start...WorkspaceDates.interval.upperBound, displayedComponents: .date)
                    }
                    Toggle("占用档期", isOn: $busy)
                } footer: {
                    Text("按北京时间安排。指定时间的日程在同一天内结束。")
                }
                .onChange(of: start) { _, newDate in if end < newDate { end = newDate } }
            }
            Section("备注") {
                TextField("补充说明（选填）", text: $note, axis: .vertical).lineLimit(3...8)
            }
            if let validation {
                Text(validation).foregroundStyle(.red)
            }
            if !failure.isEmpty {
                Section {
                    Text(failure).foregroundStyle(.secondary)
                    if conflict {
                        Button("保留填写内容并刷新") { Task { await refreshRevision() } }
                    }
                }
            }
            Section {
                Button { Task { await save() } } label: {
                    Group {
                        if saving { ProgressView() } else { Text("保存") }
                    }
                    .frame(maxWidth: .infinity, minHeight: 30)
                }
                .modifier(PrimarySaveStyle())
                .disabled(trimmedTitle.isEmpty || validation != nil || conflict)
                .accessibilityIdentifier("native-save")
                .confirmationDialog("档期重叠", isPresented: Binding(
                    get: { overlap != nil }, set: { if !$0 { overlap = nil } }
                ), titleVisibility: .visible, presenting: overlap) { pending in
                    Button("仍要安排") { Task { await save(confirmed: pending.payload) } }
                    Button("返回修改", role: .cancel) {}
                } message: { pending in
                    Text(pending.message)
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            }
        }
        .disabled(saving)
        .onChange(of: client.session) { _, _ in overlap = nil }
        .navigationTitle(isLead ? "新增线索" : "新建个人日程")
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden()
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                WorkspaceGuide(topic: isLead ? .leadForm : .eventForm, client: client)
                    .disabled(saving)
            }
            ToolbarItem(placement: .cancellationAction) {
                Button("取消") {
                    if changed { discard = true } else { dismiss() }
                }
                .disabled(saving)
                .confirmationDialog("放弃填写的内容？", isPresented: $discard, titleVisibility: .visible) {
                    Button("放弃", role: .destructive) { dismiss() }
                    Button("继续填写", role: .cancel) {}
                }
            }
        }
    }

    private func datePicker(_ label: String, selection: Binding<Date>) -> some View {
        DatePicker(label, selection: selection, in: WorkspaceDates.interval, displayedComponents: .date)
    }

    private var payload: [String: AnyHashable] {
        if isLead {
            return ["revision": revision, "requestId": requestID, "title": trimmedTitle,
                    "company": company, "person": person, "contact": contact, "notes": note,
                    "followUpDate": followUp ? WorkspaceDates.day(start) : ""]
        }
        return ["revision": revision, "title": trimmedTitle, "start": WorkspaceDates.day(start),
                "end": WorkspaceDates.day(timed ? start : end), "busy": busy, "note": note,
                "fromTime": timed ? WorkspaceDates.time(fromTime) : "",
                "toTime": timed ? WorkspaceDates.time(toTime) : ""]
    }

    private func save(confirmed: [String: AnyHashable]? = nil) async {
        guard !saving, !trimmedTitle.isEmpty, validation == nil, !conflict else { return }
        var submission = payload
        if let confirmed {
            guard section == .calendar, submission == confirmed else {
                failure = "日程已修改，请重新核对档期。"
                return
            }
            submission["confirmOverlap"] = true
        }
        saving = true
        failure = ""
        defer { saving = false }
        do {
            let result = try await client.request(isLead ? "createLead" : "createEvent", submission.mapValues { $0.base })
            if section == .calendar && !result.ok && result.status == 412 {
                submission.removeValue(forKey: "confirmOverlap")
                overlap = Overlap(message: result.error, payload: submission)
                return
            }
            guard result.ok else {
                conflict = result.status == 409 || result.status == 408 || result.status >= 500
                failure = result.error.isEmpty ? "保存失败，请检查工作台权限和输入。" : result.error
                return
            }
            dismiss()
            saved(isLead ? nil : start)
        } catch {
            conflict = true
            failure = "暂时无法确认保存结果，请先核对最新记录。"
        }
    }

    private func refreshRevision() async {
        guard !saving else { return }
        saving = true
        defer { saving = false }
        do {
            let latest = try await client.request(section.id, [:])
            guard latest.ok, latest.canWrite else {
                failure = latest.error.isEmpty ? "请核对当前账号的权限。" : latest.error
                return
            }
            revision = latest.revision
            conflict = false
            failure = latest.items.contains(where: { $0.title == trimmedTitle })
                ? "已有同名记录，请先确认是否重复。" : "已刷新。请核对填写内容后再保存。"
        } catch {
            failure = "刷新失败，请稍后重试。"
        }
    }
}

struct PrimarySaveStyle: ViewModifier {
    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.buttonStyle(.glassProminent).controlSize(.large)
        } else {
            content.buttonStyle(.borderedProminent).controlSize(.large)
        }
    }
}


// A report is transient. Navigating here reads saved research and prices only.
@MainActor
struct CompanyDossier: View {
    let client: NativeClient
    let contactID: String
    @State private var data = NetworkData.null
    @State private var pending = ""
    @State private var busy = false
    @State private var problem = ""
    @State private var command = "open"
    @State private var record = ""
    @State private var refresh = UUID()

    private func load(_ kind: String, _ id: String = "") {
        command = kind
        record = id
        refresh = UUID()
    }
    private var price: String {
        let service = data.str("via") == "hub" ? "通过柏应中台" : "使用工作室自有账号"
        return service + "查询企查查 · " + data.str("cost")
    }

    @ViewBuilder private var controls: some View {
        if !data.str("reportId").isEmpty {
            Section {
                Button("生成并保存分析报告") { pending = "generate" }
                Text("豆包 · " + data.str("aiCost")).font(.footnote).foregroundStyle(.secondary)
            }
        }
        if !data.str("summary").isEmpty {
            Section { Button("返回历史报告与查询") { load("open") } }
        } else if data["name"].present {
            Section("已存报告") {
                if data["history"].rows.isEmpty { Text("暂无已存报告").foregroundStyle(.secondary) }
                ForEach(data["history"].rows, id: \.selfIdentifier) { row in
                    Button { load("read", row.str("id")) } label: {
                        Label(row.str("name") + " · " + String(row.str("asOf").prefix(10)), systemImage: "doc.text")
                    }
                }
            }
            Section {
                Text(data.yes("allow") ? price : "请先核对企查查服务授权与定价。")
                    .foregroundStyle(.secondary)
                Button("查询综合调查报告") { pending = "query" }
                    .disabled(!data.yes("allow"))
            } header: { Text("在线查询") } footer: { Text("打开历史报告不会产生查询费用。") }
        }
    }

    private var breakdown: some View {
        ForEach(Array(data["sections"].rows.enumerated()), id: \.offset) { _, section in
            DisclosureGroup(section.str("title")) {
                ForEach(Array(section["lines"].rows.enumerated()), id: \.offset) { _, row in
                    Text(row.text).font(.subheadline).textSelection(.enabled)
                }
            }
        }
    }

    var body: some View {
        List {
            if !data.str("name").isEmpty {
                Section {
                    Text(data.str("name")).font(.title3.bold())
                    if !data.str("summary").isEmpty {
                        Text(data.str("summary"))
                        Text("资料截至 " + String(data.str("asOf").prefix(10))).font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }
            if !problem.isEmpty {
                Section {
                    Text(problem)
                    Button("重新读取历史记录") { load("open") }
                }
            }
            if busy { ProgressView("正在核对…") }
            if data["analysis"].present {
                Section("经营提示") {
                    Text(data["analysis"].str("overview"))
                    ForEach(["focus","steps"], id: \.self) { key in
                        Text(key == "focus" ? "注意事项" : "下一步").font(.headline)
                        ForEach(Array(data["analysis"][key].rows.enumerated()), id: \.offset) { _, item in Text(item.text) }
                    }
                }
            }
            controls
            breakdown
        }
        .disabled(busy || !client.available)
        .navigationTitle("信息报告")
        .navigationBarTitleDisplayMode(.inline)
        .scrollContentBackground(.hidden)
        .background(MobileCanvas())
        .alert(pending == "query" ? "确认查询企业？" : "确认生成报告？",
               isPresented: Binding(get: { !pending.isEmpty }, set: { if !$0 { pending = "" } }), presenting: pending) { operation in
            Button("取消", role: .cancel) {}
            Button("确认") { load(operation) }
        } message: { pending in
            Text(data.str("name") + "\n" + (pending == "query" ? price :
                "将脱敏的查询资料发送至豆包分析并保存到该往来方。可能多次调用，每次按当前价格计费。\n" + data.str("aiCost")))
        }
        .task(id: refresh) {
            guard client.available else { return }
            busy = true
            problem = ""
            defer { if !Task.isCancelled { busy = false } }
            var args: [String: Any] = ["kind":command, "id":contactID, "reportId":record]
            if command == "query" || command == "generate" {
                // A re-mounted view may refresh history but must never repeat a paid request.
                command = "open"
                record = ""
                args["confirmed"] = true
                for field in ["name","via","cost","ai","aiCost","reportId"] { args[field] = data.str(field) }
            }
            do {
                let reply = try await client.request("companyDossier", args)
                try Task.checkCancellation()
                if reply.ok, let report = reply.raw { data = report }
                else { problem = reply.error.isEmpty ? "请核对权限和连接。" : reply.error }
            } catch {
                if !Task.isCancelled { problem = "未能核对结果，请先查看调用记录，避免重复扣点。" }
            }
        }
    }
}

private extension NetworkData {
    var selfIdentifier: String { str("id") }
}
