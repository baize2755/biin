import SwiftUI

enum CalendarScope: String, CaseIterable {
    case month = "月", week = "周", agenda = "列表"

    func interval(_ date: Date) -> (start: String, end: String) {
        let calendar = WorkspaceDates.calendar
        let component: Calendar.Component = self == .week ? .weekOfYear : .month
        let range = calendar.dateInterval(of: component, for: date)
        let end = range.flatMap { calendar.date(byAdding: .day, value: -1, to: $0.end) } ?? date
        return (WorkspaceDates.day(range?.start ?? date), WorkspaceDates.day(end))
    }
}

@MainActor
struct CalendarNavigator: View {
    let rows: [WorkspaceItem]
    @Binding var day: Date
    @Binding var mode: CalendarScope
    @Binding var filter: String
    @Binding var unfinished: Bool
    @Environment(\.dynamicTypeSize) private var typeSize
    private var cal: Calendar { WorkspaceDates.calendar }
    private var month: String { WorkspaceDates.month(day) }
    private var days: [Date] {
        let range = mode.interval(day)
        guard let start = WorkspaceDates.parse(range.start), let end = WorkspaceDates.parse(range.end),
              let begin = cal.dateInterval(of: .weekOfYear, for: start)?.start else { return [] }
        let count = cal.dateComponents([.day], from: begin, to: end).day ?? 0
        return (0..<(count / 7 + 1) * 7).compactMap { cal.date(byAdding: .day, value: $0, to: begin) }
    }
    private var indicators: [String: [String]] {
        var index = [String: [String]]()
        let dates = days.map(WorkspaceDates.day)
        for row in rows where (!unfinished || !row.done) && (filter.isEmpty || filter == row.kind) {
            guard !row.date.isEmpty else { continue }
            for key in dates where key >= row.date && key <= (row.end.isEmpty ? row.date : row.end) {
                index[key, default: []].append(row.kind)
            }
        }
        return index
    }
    private func adjust(_ count: Int) {
        if let date = cal.date(byAdding: mode == .week ? .weekOfYear : .month, value: count, to: day),
           WorkspaceDates.interval.contains(date) { day = date }
    }

    var body: some View {
        Section {
            Picker("日历视图", selection: $mode) {
                ForEach(CalendarScope.allCases, id: \.self) { Text($0.rawValue).tag($0) }
            }.pickerStyle(.segmented)
            HStack {
                DatePicker("选择日期", selection: $day, in: WorkspaceDates.interval, displayedComponents: .date).labelsHidden()
                Spacer()
                Button("今天") { day = Date() }.frame(minHeight: 44)
                Button { adjust(-1) } label: {
                    Image(systemName: "chevron.backward").frame(width: 44, height: 44)
                }.accessibilityLabel(mode == .week ? "上一周" : "上个月")
                Button { adjust(1) } label: {
                    Image(systemName: "chevron.forward").frame(width: 44, height: 44)
                }.accessibilityLabel(mode == .week ? "下一周" : "下个月")
            }.buttonStyle(.borderless)
            if mode != .agenda && !typeSize.isAccessibilitySize {
                matrix
            }
            Picker("筛选日程", selection: $filter) {
                Text("全部日程").tag("")
                Text("个人日程").tag("personal")
                Text("项目排期").tag("task")
                Text("商务跟进").tag("follow")
                Text("委托").tag("order")
                Text("履约节点").tag("milestone")
                Text("税务提醒").tag("tax")
            }
            Toggle("只看未完成", isOn: $unfinished)
        }
    }

    private var matrix: some View {
        let markers = indicators
        let labels = ["一", "二", "三", "四", "五", "六", "日"]
        return LazyVGrid(columns: Array(repeating: GridItem(.flexible(minimum: 20), spacing: 0), count: 7), spacing: 0) {
            ForEach(labels, id: \.self) { Text($0).font(.footnote).foregroundStyle(.secondary) }
            ForEach(days, id: \.self) { date in
                let key = WorkspaceDates.day(date)
                let selected = key == WorkspaceDates.day(day)
                let kinds = markers[key] ?? []
                Button { day = date } label: {
                    VStack(spacing: 4) {
                        Text(String(cal.component(.day, from: date))).font(.body.weight(selected ? .bold : .regular))
                            .foregroundStyle(selected ? Color.accentColor : (mode == .week || key.hasPrefix(month)) ? .primary : .secondary)
                        HStack(spacing: 3) {
                            ForEach(Array(Set(kinds)).sorted().prefix(3), id: \.self) { kind in
                                Circle().fill(kind == "tax" ? Color.orange : kind == "task" ? .indigo : .blue)
                                    .frame(width: 5, height: 5)
                            }
                        }.frame(height: 5)
                    }
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .background(selected ? Color.accentColor.opacity(0.14) : .clear, in: RoundedRectangle(cornerRadius: 12))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain).disabled(!WorkspaceDates.interval.contains(date))
                .accessibilityLabel("\(key)，\(kinds.count) 项日程").accessibilityAddTraits(selected ? .isSelected : [])
            }
        }.listRowInsets(EdgeInsets(top: 6, leading: 4, bottom: 6, trailing: 4))
    }
}

@MainActor
struct CalendarDetail: View {
    let client: NativeClient
    let page: WorkspaceReply
    let item: WorkspaceItem
    let writable: Bool
    let changed: (Date?) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var editing = false

    var body: some View {
        List {
            Section {
                Text(item.title).font(.title2.bold())
                Label(item.period, systemImage: "calendar")
                Text([item.status, item.subtitle].filter { !$0.isEmpty }.joined(separator: " · ")).foregroundStyle(.secondary)
                if !item.detail.isEmpty { Text(item.detail) }
                if !item.note.isEmpty { Text(item.note) }
            }
            Section {
                ForEach(item.fields, id: \.label) { LabeledContent($0.label, value: $0.value) }
            }
            if writable && page.canWrite && item.editable == true {
                if item.kind == "personal" {
                    Button("编辑个人日程") { editing = true }
                } else if item.kind == "task", !item.done, (page.taskRevision ?? -1) >= 0, page.studioActions == true {
                    Button("核对负责人和档期") { editing = true }
                }
            }
            if item.kind == "order", !item.ref.isEmpty {
                NavigationLink("查看协作单") { NetworkDesk(client: client, route: .job(item.ref)) }
            }
        }
        .privacySensitive().navigationTitle("日程详情").navigationBarTitleDisplayMode(.inline)
        .scrollContentBackground(.hidden).background(MobileCanvas())
        .toolbar { ToolbarItem(placement: .primaryAction) { WorkspaceGuide(topic: .calendar, client: client) } }
        .sheet(isPresented: $editing) {
            CalendarEdit(client: client, item: item, page: page) { next in
                editing = false
                dismiss()
                changed(next)
            }
        }
    }
}

@MainActor
struct CalendarEdit: View {
    let client: NativeClient
    let item: WorkspaceItem
    let page: WorkspaceReply
    let saved: (Date?) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var note = ""
    @State private var done = false
    @State private var busy = false
    @State private var timed = false
    @State private var assignee = ""
    @State private var tentative = false
    @State private var start = Date()
    @State private var end = Date()
    @State private var from = Date()
    @State private var to = Date()
    @State private var discard = false
    @State private var remove = false
    @State private var saving = false
    @State private var failed = false
    @State private var initialized = false
    @State private var issue = ""
    @State private var overlap = false
    @State private var prior = [String: AnyHashable]()
    private var personal: Bool { item.kind == "personal" }

    var body: some View {
        NavigationStack {
            Form {
                if personal {
                    Section("个人日程") {
                        TextField("标题", text: $title)
                        TextField("备注", text: $note, axis: .vertical)
                        Toggle("占用档期", isOn: $busy)
                        Toggle("已完成", isOn: $done)
                    }
                } else {
                    Section("项目任务") {
                        Text(item.title).font(.headline)
                        Picker("负责人", selection: $assignee) {
                            Text("未指定").tag("")
                            ForEach(page.participants ?? []) { Text($0.name).tag($0.id) }
                        }
                        Toggle("暂占档期", isOn: $tentative)
                    }
                }
                Section("时间") {
                    DatePicker("开始", selection: $start, in: WorkspaceDates.interval, displayedComponents: .date)
                    if personal { Toggle("指定时段", isOn: $timed) }
                    if timed && personal {
                        DatePicker("开始时间", selection: $from, displayedComponents: .hourAndMinute)
                        DatePicker("结束时间", selection: $to, displayedComponents: .hourAndMinute)
                    } else {
                        DatePicker("结束", selection: $end, in: WorkspaceDates.interval, displayedComponents: .date)
                    }
                }
                Section {
                    if !issue.isEmpty { Text(issue).font(.subheadline).foregroundStyle(.secondary) }
                    Button { Task { await submit() } } label: {
                        Text(saving ? "正在保存…" : "保存修改").frame(maxWidth: .infinity, minHeight: 28)
                    }.modifier(PrimarySaveStyle()).disabled(failed || !client.available)
                    if personal { Button("删除个人日程", role: .destructive) { remove = true }.disabled(failed) }
                }
            }
            .privacySensitive().disabled(saving).scrollDismissesKeyboard(.interactively)
            .navigationTitle(personal ? "编辑个人日程" : "调整项目排期").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { discard = true }.disabled(saving) }
                ToolbarItem(placement: .primaryAction) { WorkspaceGuide(topic: .eventForm, client: client) }
            }
            .confirmationDialog("删除「\(item.title)」？删除后无法恢复。", isPresented: $remove, titleVisibility: .visible) {
                Button("确认删除", role: .destructive) { Task { await submit(delete: true) } }
                Button("保留", role: .cancel) {}
            }
            .confirmationDialog("放弃本次修改？", isPresented: $discard, titleVisibility: .visible) {
                Button("放弃", role: .destructive) { dismiss() }
                Button("继续编辑", role: .cancel) {}
            }
            .alert("排期重叠", isPresented: $overlap) {
                Button("返回调整", role: .cancel) {}
                Button("仍然保存") { Task { await submit(allowOverlap: true) } }
            } message: { Text(issue) }
        }
        .interactiveDismissDisabled()
        .environment(\.calendar, WorkspaceDates.calendar).environment(\.timeZone, WorkspaceDates.calendar.timeZone)
        .onAppear { initialize() }
    }

    private func initialize() {
        guard !initialized else { return }
        initialized = true
        title = item.title; note = item.note; done = item.done; busy = item.busy == true
        assignee = item.assigneeId ?? ""; tentative = item.tentative == true
        start = WorkspaceDates.parse(item.date) ?? Date()
        end = WorkspaceDates.parse(item.end) ?? start
        timed = personal && !item.fromTime.isEmpty && !item.toTime.isEmpty
        func time(_ value: String, fallback: Int) -> Date {
            let parts = value.split(separator: ":").compactMap { Int($0) }
            let hour = parts.first ?? fallback
            return WorkspaceDates.calendar.date(bySettingHour: hour, minute: parts.count == 2 ? parts[1] : 0,
                                                second: 0, of: start) ?? start
        }
        from = time(item.fromTime, fallback: 9)
        to = time(item.toTime, fallback: 10)
    }

    private func submit(delete: Bool = false, allowOverlap: Bool = false) async {
        guard !saving, !failed, client.available, page.canWrite, item.editable == true else { return }
        var body: [String: AnyHashable] = ["revision": personal ? page.revision : page.taskRevision ?? -1,
            "id": personal ? item.ref : item.id]
        if delete && personal { body["remove"] = true; body["confirmed"] = true }
        else {
            body["start"] = WorkspaceDates.day(start)
            body["end"] = WorkspaceDates.day(timed ? start : end)
            guard timed || WorkspaceDates.day(start) <= WorkspaceDates.day(end) else { issue = "结束日期应不早于开始日期。"; return }
            if personal {
                guard !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { issue = "请填写标题。"; return }
                guard !timed || WorkspaceDates.time(from) < WorkspaceDates.time(to) else { issue = "开始时间需早于结束时间。"; return }
                body["title"] = title; body["note"] = note; body["done"] = done; body["busy"] = busy
                body["fromTime"] = timed ? WorkspaceDates.time(from) : ""
                body["toTime"] = timed ? WorkspaceDates.time(to) : ""
            } else {
                guard item.kind == "task", !item.done, (page.taskRevision ?? -1) >= 0 else { return }
                body["tentative"] = tentative
                if item.assigneeId != assignee { body["assigneeId"] = assignee }
            }
            if allowOverlap {
                guard prior == body else { issue = "排期已变化，请重新核对。"; return }
                body["confirmOverlap"] = true
            }
        }
        saving = true
        defer { saving = false }
        do {
            let reply = try await client.request(personal ? "changeEvent" : "scheduleEvent", body.mapValues(\.base))
            try Task.checkCancellation()
            if !reply.ok {
                issue = reply.error.isEmpty ? "请返回日历刷新核对。" : reply.error
                if reply.status == 412 { prior = body; overlap = true }
                else { failed = [403, 409, 408].contains(reply.status) || reply.status >= 500 }
                return
            }
            saved(delete ? nil : start)
        } catch { if !Task.isCancelled { failed = true; issue = error.localizedDescription } }
    }
}

@MainActor
struct LifecycleDesk: View {
    let client: NativeClient
    let projectID: String
    let changed: () -> Void
    @State private var page: WorkspaceReply?
    @State private var selection: WorkspaceItem?
    @State private var completion: WorkspaceItem?
    @State private var draft: ProjectTaskDraft?
    @State private var actual = Date()
    @State private var notice = ""
    @State private var failure = ""
    @State private var reload = UUID()
    @State private var saving = false
    @State private var requestID = UUID()
    @State private var filter = ""
    @State private var confirm = false
    @State private var session: Int?

    var body: some View {
        List {
            if !failure.isEmpty {
                Text(failure)
                Button("刷新项目") { reload = UUID() }
            }
            if let page, client.available, session == client.session {
                let tasks = page.items.filter { $0.kind == "task" }
                Section {
                    Text(page.title).font(.title2.bold())
                    Text(page.subtitle).font(.subheadline).foregroundStyle(.secondary)
                    ProgressView(value: Double(tasks.filter(\.done).count), total: Double(max(1, tasks.count)))
                    Text("已完成 \(tasks.filter(\.done).count) / \(tasks.count) 项任务")
                    ForEach(page.metrics, id: \.label) { metric in NetworkAmount(name: metric.label, value: metric.value) }
                }
                Picker("进度", selection: $filter) {
                    Text("全部").tag("")
                    Text("待办").tag("open")
                    Text("已完成").tag("done")
                }.pickerStyle(.segmented)
                Section("执行排期") {
                    if page.canWrite && (page.taskRevision ?? -1) >= 0 {
                        Button { draft = ProjectTaskDraft(item: nil) } label: {
                            Label("新增任务", systemImage: "plus.circle.fill")
                        }.accessibilityIdentifier("native-lifecycle-new-task")
                    }
                    rows(tasks, page: page)
                }
                Section("履约节点") { rows(page.items.filter { $0.kind == "milestone" }, page: page) }
            } else if failure.isEmpty { ProgressView("正在读取项目…") }
        }
        .privacySensitive().scrollContentBackground(.hidden).background(MobileCanvas())
        .navigationTitle("全周期管理").navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                WorkspaceGuide(topic: .lifecycle, client: client, projectID: projectID)
                Button { reload = UUID() } label: { Label("刷新", systemImage: "arrow.clockwise") }
            }
        }
        .sheet(item: $selection) { item in
            if let page, session == client.session {
                CalendarEdit(client: client, item: item, page: page) { _ in
                    selection = nil; changed(); reload = UUID()
                }
            }
        }
        .sheet(item: $draft) { draft in
            if let page, page.canWrite, let revision = page.taskRevision, revision >= 0, session == client.session {
                ProjectTaskEditor(client: client, projectID: projectID, revision: revision, draft: draft) {
                    self.draft = nil
                    filter = ""
                    changed()
                    reload = UUID()
                }
            }
        }
        .sheet(item: $completion) { item in
            NavigationStack {
                Form {
                    Text(item.title).font(.headline)
                    if !item.done {
                        DatePicker("实际完成日", selection: $actual, in: WorkspaceDates.interval, displayedComponents: .date)
                    }
                    if !notice.isEmpty { Text(notice) }
                    Button(item.done ? "恢复为待办" : "登记完成") { confirm = true }.disabled(saving)
                }.navigationTitle("项目任务").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("取消") { completion = nil }.disabled(saving) }
                    ToolbarItem(placement: .primaryAction) { WorkspaceGuide(topic: .lifecycle, client: client) }
                }
                .alert(item.done ? "恢复此项待办并清除完成日期？" : "按所选日期登记完成？", isPresented: $confirm) {
                    Button("返回", role: .cancel) {}
                    Button("确认") { Task { await complete(item) } }
                }
            }
            .interactiveDismissDisabled(saving)
            .environment(\.calendar, WorkspaceDates.calendar).environment(\.timeZone, WorkspaceDates.calendar.timeZone)
        }
        .onChange(of: client.session) { _, _ in completion = nil; selection = nil; draft = nil }
        .task(id: "\(client.session)-\(client.available)-\(reload)") {
            page = nil
            failure = ""
            guard client.available else { return }
            do {
                let reply = try await client.request("lifecycle", ["id": projectID])
                try Task.checkCancellation()
                if reply.ok { session = client.session; page = reply }
                else { failure = reply.error.isEmpty ? "请核对项目权限。" : reply.error }
            } catch { if !Task.isCancelled { failure = error.localizedDescription } }
        }
    }

    private func rows(_ items: [WorkspaceItem], page: WorkspaceReply) -> some View {
        let selected = items.filter { filter.isEmpty || $0.done == (filter == "done") }
        return Group {
            if selected.isEmpty { Text("暂无对应记录").foregroundStyle(.secondary) }
            ForEach(selected) { item in
                DisclosureGroup {
                    ForEach(item.fields, id: \.label) { field in LabeledContent(field.label, value: field.value) }
                    if page.canWrite && item.kind == "task" && (page.taskRevision ?? -1) >= 0 {
                        if !item.done && !item.ref.isEmpty {
                            Button("编辑任务") { draft = ProjectTaskDraft(item: item) }
                        }
                        if !item.done && item.editable == true {
                            Button("调整排期与负责人") { selection = item }
                        }
                        Button(item.done ? "恢复待办" : "登记完成") {
                            actual = Date(); requestID = UUID(); notice = ""; completion = item
                        }
                    }
                } label: {
                    VStack(alignment: .leading, spacing: 5) {
                        Text(item.title).font(.headline)
                        Text([item.subtitle, item.period, item.status].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.footnote).foregroundStyle(.secondary)
                    }.padding(.vertical, 5)
                }
            }
        }
    }

    private func complete(_ item: WorkspaceItem) async {
        guard !saving, let page, let revision = page.taskRevision, page.canWrite, session == client.session else { return }
        saving = true
        defer { saving = false }
        do {
            let reply = try await client.request("taskCompletion", [
                "projectId": projectID, "id": item.ref, "revision": revision, "done": !item.done, "confirmed": true,
                "actualDate": item.done ? "" : WorkspaceDates.day(actual), "requestId": requestID.uuidString
            ])
            try Task.checkCancellation()
            if reply.ok { completion = nil; changed(); reload = UUID() }
            else { notice = reply.error.isEmpty ? "请返回项目刷新核对。" : reply.error }
        } catch { if !Task.isCancelled { notice = error.localizedDescription } }
    }
}

private struct ProjectTaskDraft: Identifiable {
    let id = UUID()
    let item: WorkspaceItem?
}

@MainActor
private struct ProjectTaskEditor: View {
    let client: NativeClient
    let projectID: String
    let revision: Int
    let draft: ProjectTaskDraft
    let saved: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var place = ""
    @State private var phase = "custom"
    @State private var start = ""
    @State private var end = ""
    @State private var initialized = false
    @State private var discard = false
    @State private var issue = ""
    @State private var overlap = false
    @State private var saving = false
    @State private var stale = false
    @State private var requestID = UUID()
    @State private var previous = [String: String]()

    var body: some View {
        NavigationStack {
            Form {
                Section("工作内容") {
                    TextField("任务名称", text: $title, axis: .vertical).lineLimit(1...4)
                    Picker("阶段", selection: $phase) {
                        Text("创意脚本").tag("creative")
                        Text("前期筹备").tag("preproduction")
                        Text("拍摄").tag("shoot")
                        Text("剪辑").tag("edit")
                        Text("后期制作").tag("finish")
                        Text("交付").tag("delivery")
                        Text("其他制作").tag("custom")
                    }
                    TextField("地点（选填）", text: $place)
                }
                Section("计划日期") {
                    LeadDay(title: "开始日期", value: $start)
                    LeadDay(title: "结束日期", value: $end)
                    Text("未定档时可以先留空。确定排期后，可在任务中调整负责人。")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section {
                    if !issue.isEmpty { Text(issue).foregroundStyle(.secondary) }
                    Button {
                        Task { await submit() }
                    } label: {
                        Label(saving ? "正在保存" : "保存任务", systemImage: "checkmark.circle")
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .modifier(PrimarySaveStyle())
                    .disabled(!client.available || stale || !initialized)
                    .accessibilityIdentifier("native-lifecycle-save-task")
                }
            }
            .navigationTitle(draft.item == nil ? "新增任务" : "编辑任务")
            .navigationBarTitleDisplayMode(.inline)
            .disabled(saving)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { discard = true }.disabled(saving) }
                ToolbarItem(placement: .primaryAction) { WorkspaceGuide(topic: .lifecycle, client: client, projectID: projectID) }
            }
            .confirmationDialog("放弃本次填写？", isPresented: $discard, titleVisibility: .visible) {
                Button("放弃", role: .destructive) { dismiss() }
            }
            .alert("排期重叠", isPresented: $overlap) {
                Button("返回修改", role: .cancel) {}
                Button("仍然保存") { Task { await submit(allowOverlap: true) } }
            } message: { Text(issue) }
        }
        .interactiveDismissDisabled().privacySensitive()
        .task {
            guard !initialized else { return }
            if let item = draft.item {
                title = item.title
                place = item.location ?? item.fields.first(where: { $0.label == "地点" })?.value ?? ""
                phase = item.phase ?? "custom"
                start = item.date
                end = item.end
            }
            initialized = true
        }
    }

    private func submit(allowOverlap: Bool = false) async {
        guard !saving, !stale, initialized, client.available, revision >= 0, draft.item?.done != true else { return }
        let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let location = place.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, name.utf16.count <= 240, location.utf16.count <= 240 else {
            issue = "请填写任务名称。名称和地点分别不超过 240 字。"
            return
        }
        guard start.isEmpty || end.isEmpty || start <= end else { issue = "结束日不能早于开始日。"; return }
        let fields = ["id": draft.item?.ref ?? "", "projectId": projectID, "title": name,
                      "location": location, "phase": phase, "start": start, "end": end]
        if allowOverlap && previous != fields { issue = "内容已更新，请重新核对。"; return }
        if previous != fields { requestID = UUID(); previous = fields }
        var payload: [String: Any] = fields
        payload["revision"] = revision
        payload["requestId"] = requestID.uuidString
        if allowOverlap { payload["confirmOverlap"] = true }
        saving = true
        defer { saving = false }
        do {
            let response = try await client.request("saveTask", payload)
            try Task.checkCancellation()
            if response.ok { saved(); return }
            issue = response.error.isEmpty ? "请返回项目刷新核对。" : response.error
            overlap = response.status == 412
            stale = [403,408,409].contains(response.status) || response.status >= 500
        } catch { if !Task.isCancelled { stale = true; issue = error.localizedDescription } }
    }
}
