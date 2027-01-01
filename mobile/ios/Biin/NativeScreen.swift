import SwiftUI
import ImageIO

@MainActor
struct NativeScreen: View {
    let section: NativeSection
    let client: NativeClient
    var projectID = ""
    var reminderID = ""
    var reminderDate = ""
    @State private var displayed: WorkspaceReply?
    @State private var displayedKey: String?
    @State private var stale = false
    @State private var previousDate: Date?

    private var cacheKey: String? {
        NativeSnapshots.key(section.id, month: month, id: projectID)
    }

    private var reply: WorkspaceReply? {
        // A protected editor may keep its draft, but a new session or selected
        // month must never render amounts from the previous page.
        guard editorOpen || (client.available && loadedSession == client.session && displayedKey == cacheKey) else { return nil }
        return displayed
    }
    @State private var operation: ProjectOperation?
    @State private var operationIssue: String?
    @State private var editingProject = false
    @State private var showingContracts = false
    @State private var leadStage = ""
    @State private var leadRoute: LeadRoute?
    private struct ContactRoute: Hashable {
        let id: String
        let session: Int
        let report: Bool
    }
    @State private var contactRoute: ContactRoute?
    @State private var loadedSession: Int?
    @State private var failure: String?
    @State private var busy = false
    @State private var day = Date()
    @State private var search = ""
    @State private var editorOpen = false
    @State private var leadSaved = false
    @State private var amountsHidden = false
    @State private var overviewSession: Int?
    @State private var generation = UUID()
    @State private var needsRefresh = false
    @State private var compactProjectBar = false
    @State private var showAllReminders = false
    @State private var editingTaxCalendar = false
    var initialDay = ""
    @State private var initializedDay = false
    @State private var calendarMode = CalendarScope.month
    @State private var calendarKind = ""
    @State private var unfinishedOnly = false
    @State private var calendarEditing: WorkspaceItem?
    @State private var lifecycleOpen = false
    @State private var financeOpen = false
    @State private var taxFilter = TaxFilter.all
    @State private var selectedMonth = Date()

    private enum TaxFilter: String, CaseIterable {
        case all = "全部", pending = "待办", done = "已登记"
    }

    private var month: String {
        if section == .tax && !showAllReminders && !reminderID.isEmpty &&
            reminderDate.range(of: #"^20[0-9]{2}-(0[1-9]|1[0-2])-"#, options: .regularExpression) != nil {
            return String(reminderDate.prefix(7))
        }
        return WorkspaceDates.month(selectedMonth)
    }
    private var requestKey: String { "\(projectID)-\(client.session)-\(client.available)-\(month)-\(needsRefresh)" }
    private var keyword: String { search.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        Group {
            if section == .overview, let reply {
                if overviewSession == client.session {
                    OverviewScreen(client: client, reply: reply, selectedMonth: $selectedMonth, leadSaved: $leadSaved,
                                   amountsHidden: $amountsHidden, createLead: { leadSaved = false; editorOpen = true },
                                   reload: { needsRefresh.toggle() }, stale: stale)
                        .id("\(client.session)-\(month)")
                } else {
                    ProgressView()
                }
            } else if section.hasSearch {
                content.searchable(text: $search, prompt: "搜索\(section.title)")
            } else {
                content
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            if !stale, !editorOpen, let reply, reply.canWrite, client.available, section == .overview || section == .leads {
                SharedLeadNotice { leadSaved = false; editorOpen = true }
            }
            if stale && reply != nil {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(busy ? "正在更新" : "暂时无法更新")
                        if let previousDate {
                            Text("上次同步 \(previousDate.formatted(.dateTime.month().day().hour().minute()))")
                        }
                    }
                    .font(.footnote).foregroundStyle(.secondary)
                    Spacer()
                    if !busy { Button("刷新") { needsRefresh.toggle() }.font(.footnote) }
                }
                .padding(.horizontal, 20).padding(.vertical, 6)
                .background(.thinMaterial)
            }
        }
        .overlay(alignment: .bottomTrailing) {
            if let reply, loadedSession == client.session, client.available {
                if !stale && section == .projects && reply.canCreate == true {
                    FloatingCreateButton(label: "新建项目", identifier: "native-project-create") { begin(.create) }
                } else if !stale && section == .entries && reply.canWrite {
                    FloatingCreateButton(label: "记一笔", identifier: "native-entry-create") {
                        client.open(.quickEntry)
                    }
                }
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let reply, loadedSession == client.session, client.available,
               section == .project && !projectID.isEmpty {
                ProjectControls(page: reply, compact: compactProjectBar, perform: begin)
                    .disabled(stale)
            }
        }
        .toolbar(section == .project ? .hidden : .automatic, for: .tabBar)
        .disabled(operation != nil)
        .overlay {
            if operation != nil {
                ProgressView("正在打开…")
                    .padding().background(.regularMaterial, in: Capsule())
            }
        }
        .alert("未能打开", isPresented: Binding(get: { operationIssue != nil },
                                             set: { if !$0 { operationIssue = nil } })) {
            Button("知道了") { operationIssue = nil }
        } message: {
            Text(operationIssue ?? "")
        }
        .task(id: operation) {
            guard let operation else { return }
            await openProjectAction(operation)
        }
        .navigationTitle(section.title)
        .navigationBarTitleDisplayMode(section == .project || section == .overview ? .inline : .automatic)
        .environment(\.calendar, WorkspaceDates.calendar)
        .environment(\.timeZone, WorkspaceDates.calendar.timeZone)
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                WorkspaceGuide(topic: GuideTopic(rawValue: section.rawValue) ?? .general,
                               client: client, ready: reply != nil && !stale, projectID: projectID)
                    .disabled(operation != nil)
                if let reply, reply.canWrite && (section == .leads || section == .calendar) {
                    Button { editorOpen = true } label: {
                        Label(section == .calendar ? "新建个人日程" : "新增线索", systemImage: "plus")
                    }
                    .disabled(busy || stale)
                    .accessibilityIdentifier("native-create-\(section.id)")
                }
                Menu {
                    Button { Task { await refresh() } } label: { Label("刷新", systemImage: "arrow.clockwise") }
                    if !stale && section == .overview && reply?.canRecord == true {
                        Button { client.open(.quickEntry) } label: {
                            Label("记一笔业务", systemImage: "square.and.pencil")
                        }
                    }
                    if section == .projects {
                        Button { client.open(.planner) } label: { Label("智能组队", systemImage: "person.3") }
                        if !stale && reply?.canFinance == true {
                            Button { financeOpen = true } label: { Label("资金与收益", systemImage: "banknote") }
                        }
                    }
                } label: {
                    Label("更多操作", systemImage: "ellipsis.circle")
                }
                .disabled(operation != nil)
            }
        }
        .sheet(isPresented: $editingProject) {
            NavigationStack {
                ProjectRecordEditor(client: client, projectID: projectID) { needsRefresh.toggle() }
            }
        }
        .navigationDestination(isPresented: $showingContracts) {
            LinkedContracts(client: client, projectID: projectID, canReview: reply?.canReview == true)
        }
        .navigationDestination(isPresented: $lifecycleOpen) {
            LifecycleDesk(client: client, projectID: projectID) { needsRefresh.toggle() }
        }
        .navigationDestination(isPresented: $financeOpen) {
            NetworkDesk(client: client, route: .finance)
        }
        .sheet(item: $calendarEditing) { item in
            if let reply, loadedSession == client.session, !stale {
                CalendarEdit(client: client, item: item, page: reply) { date in
                    calendarEditing = nil
                    if let date { day = date }
                    needsRefresh.toggle()
                }
            }
        }
        .sheet(isPresented: $editingTaxCalendar) {
            if let reply, let calendar = reply.taxCalendar, reply.canWrite, calendar.configured,
               client.available, loadedSession == client.session {
                TaxCalendarEditor(client: client, calendar: calendar, month: month, revision: reply.revision) {
                    editingTaxCalendar = false
                    needsRefresh.toggle()
                }
            }
        }
        .onChange(of: client.session) { _, _ in
            editingTaxCalendar = false
            calendarEditing = nil
            contactRoute = nil
            if !editorOpen { displayed = nil }
        }
        .onChange(of: client.available) { _, active in
            if !active { editingTaxCalendar = false; contactRoute = nil }
        }
        .navigationDestination(item: $contactRoute) { route in
            if let reply, route.session == client.session,
               let item = reply.items.first(where: { $0.id == route.id }) {
                if route.report {
                    if !stale && reply.canReport == true && !item.id.isEmpty {
                        CompanyDossier(client: client, contactID: item.id)
                    } else {
                        ContentUnavailableView("请刷新往来列表并核对权限", systemImage: "doc.text.magnifyingglass")
                    }
                } else {
                    NativeDetail(section: .contacts, item: item, client: client,
                                 month: month, revision: reply.revision, canWrite: !stale && reply.canWrite,
                                 canReport: !stale && reply.canReport == true) { needsRefresh.toggle() }
                }
            } else {
                ContentUnavailableView("请返回往来列表重新选择", systemImage: "person.2")
            }
        }
        .navigationDestination(item: $leadRoute) { route in
            route.screen(client: client) { needsRefresh.toggle() }
        }
        .navigationDestination(isPresented: $editorOpen) {
            if let reply {
                if section == .leads || section == .overview {
                    NewLeadScreen(client: client) {
                        editorOpen = false
                        if section == .overview { leadSaved = true }
                        needsRefresh.toggle()
                    }
                } else {
                    NativeEditor(section: section, client: client, revision: reply.revision, day: day) { savedDay in
                        if let savedDay { day = savedDay }
                        needsRefresh.toggle()
                    }
                }
            }
        }
        #if DEBUG && targetEnvironment(simulator)
        .task(id: reply != nil) {
            guard reply != nil else { return }
            await NativeTestWorkspace.signal(section == .overview && amountsHidden ? "privacy" : section.id)
        }
        #endif
        .task(id: requestKey) {
            if !initializedDay, section == .calendar {
                initializedDay = true
                if let initial = WorkspaceDates.parse(initialDay) { day = initial }
            }
            guard client.available, !editorOpen, !editingTaxCalendar else { return }
            await refresh()
        }
    }

    private var content: some View {
        List {
            if section.hasMonth && section != .overview && (reminderID.isEmpty || showAllReminders) {
                MonthSelector(selected: $selectedMonth)
            }
            if section == .calendar {
                CalendarNavigator(rows: reply?.items ?? [], day: $day, mode: $calendarMode,
                                  filter: $calendarKind, unfinished: $unfinishedOnly)
            }
            if let reply {
                if section == .calendar && !reply.subtitle.isEmpty {
                    Label(reply.subtitle, systemImage: "exclamationmark.circle").foregroundStyle(.secondary)
                }
                if section == .project {
                    Section {
                        ProjectSummary(page: reply) { begin(.lifecycle) }
                            .listRowBackground(LinearGradient(
                                colors: [Color(uiColor: .secondarySystemGroupedBackground),
                                         Color.indigo.opacity(0.08)],
                                startPoint: .bottomLeading, endPoint: .topTrailing))
                    }
                    if reply.canFinance == true {
                        Section {
                            Button { financeOpen = true } label: {
                                HStack(spacing: 14) {
                                    Image(systemName: "banknote").font(.title3)
                                        .frame(width: 42, height: 42).background(Color.accentColor.opacity(0.10), in: Circle())
                                    VStack(alignment: .leading, spacing: 6) {
                                        Text("资金与收益").font(.headline).foregroundStyle(.primary)
                                        Text("进入资金台账，按项目名称核对收付和分配")
                                            .font(.footnote).foregroundStyle(.secondary)
                                    }
                                    Spacer(minLength: 0)
                                    Image(systemName: "chevron.right").font(.footnote).foregroundStyle(.tertiary)
                                }
                                .padding(.vertical, 10).contentShape(Rectangle())
                            }
                            .accessibilityIdentifier("native-project-finance")
                        }
                    }
                } else if !reply.metrics.isEmpty {
                    MetricSummary(fields: reply.metrics)
                }
            }
            if section == .overview && failure != nil {
                Section {
                    destination(.leads)
                    destination(.tax)
                    destination(.reimbursements)
                }
            }
            if let failure {
                Section {
                    ContentUnavailableView {
                        Label("暂时无法查看", systemImage: "exclamationmark.circle")
                    } description: {
                        Text(failure)
                    } actions: {
                        Button("重新加载") { Task { await refresh() } }.buttonStyle(.bordered)
                    }
                }
            } else if let reply {
                rows(reply)
            } else if busy {
                ProgressView("正在读取\(section.title)…")
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
            }
        }
        .modifier(ProjectScrollObserver(enabled: section == .project, compact: $compactProjectBar))
        .listStyle(.insetGrouped)
        .listSectionSpacing(22)
        .scrollContentBackground(.hidden)
        .background(MobileCanvas())
        .contentMargins(.bottom, showFloatingAction ? 92 : 16, for: .scrollContent)
        .refreshable { await refresh() }
    }

    private var showFloatingAction: Bool {
        guard client.available, loadedSession == client.session, let reply else { return false }
        return (section == .projects && reply.canCreate == true) || (section == .entries && reply.canWrite)
    }

    private func destination(_ target: NativeSection) -> some View {
        NavigationLink {
            NativeScreen(section: target, client: client)
        } label: {
            Label(target.title, systemImage: target.module.symbol)
        }
        .accessibilityIdentifier("native-\(target.id)")
    }

    // Two NavigationLinks in a List row can both resolve to the trailing action.
    // Give each target its own hit area and use a single destination outside the list.
    private func contactRow(_ item: WorkspaceItem, canReport: Bool) -> some View {
        HStack(spacing: 12) {
            Button {
                contactRoute = ContactRoute(id: item.id, session: client.session, report: false)
            } label: {
                HStack(spacing: 8) {
                    if let id = item.previewId {
                        AttachmentCover(client: client, id: id, cachedOnly: stale)
                    }
                    WorkspaceRow(item: item)
                    Image(systemName: "chevron.forward").font(.caption.bold())
                        .foregroundStyle(.tertiary).accessibilityHidden(true)
                }
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("native-contact-open")
            .accessibilityHint("查看往来详情")

            if canReport && !item.id.isEmpty {
                Button {
                    contactRoute = ContactRoute(id: item.id, session: client.session, report: true)
                } label: {
                    Image(systemName: "doc.text.magnifyingglass")
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
                .accessibilityIdentifier("native-contact-report-shortcut")
                .accessibilityLabel("查看信息报告")
                .accessibilityHint("打开核对页面，在线查询需另行确认")
                .disabled(stale)
            }
        }
        .accessibilityElement(children: .contain)
    }

    private func matchingRows(_ rows: [WorkspaceItem]) -> [WorkspaceItem] {
        let selected = WorkspaceDates.day(day)
        return rows.filter { item in
            if section == .calendar {
                if !calendarKind.isEmpty && item.kind != calendarKind { return false }
                if unfinishedOnly && item.done { return false }
                let range = calendarMode == .month ? (start: selected, end: selected) : calendarMode.interval(day)
                return item.date <= range.end && range.start <= (item.end.isEmpty ? item.date : item.end)
            }
            if section == .leads && !leadStage.isEmpty && item.ref != leadStage { return false }
            if section == .tax && !showAllReminders && !reminderID.isEmpty && item.id != reminderID { return false }
            if section == .tax && taxFilter != .all && item.done != (taxFilter == .done) { return false }
            return item.matches(keyword)
        }
    }

    @ViewBuilder
    private func rows(_ reply: WorkspaceReply) -> some View {
        let records = matchingRows(reply.items)
        if !stale, section == .project || section == .contracts {
            if reply.canReview == true || (reply.canPitch == true && section == .project) {
                Section {
                    if reply.canReview == true {
                        NavigationLink { IncomingContract(client: client, originalProject: projectID) } label: {
                            Label("审查来稿合同", systemImage: "doc.text.magnifyingglass").frame(minHeight: 44)
                        }.accessibilityIdentifier("native-contract-review")
                    }
                    if reply.canPitch == true && section == .project {
                        Button { leadRoute = .project(projectID) } label: {
                            Label("前期投入与协作", systemImage: "person.2").frame(minHeight: 44)
                        }.accessibilityIdentifier("native-project-pitch")
                    }
                }
            }
        }
        if section == .leads {
            Section {
                Picker("推进阶段", selection: $leadStage) {
                    Text("全部线索").tag("")
                    ForEach(Set(reply.items.map(\.ref)).sorted(), id: \.self) { phase in
                        let items = reply.items.filter { $0.ref == phase }
                        Text("\(items.first?.status ?? phase) · \(items.count)").tag(phase)
                    }
                }
                if reply.canPitch == true {
                    Button { leadRoute = .board } label: {
                        Label("线索协作", systemImage: "person.2").frame(minHeight: 44)
                    }
                }
            }
        }
        if section == .tax {
            Section {
                let urgent = reply.items.filter { !$0.done && ["今天", "已过参考日"].contains($0.status) }
                VStack(alignment: .leading, spacing: 6) {
                    Label(urgent.isEmpty ? "暂无到期提醒" : "优先核对 \(urgent.count) 项",
                          systemImage: urgent.isEmpty ? "calendar" : "calendar.badge.exclamationmark")
                        .font(.headline).foregroundStyle(urgent.isEmpty ? Color.accentColor : .orange)
                    Text("待办 \(reply.items.filter { !$0.done }.count) 项 · 已登记 \(reply.items.filter(\.done).count) 项")
                        .font(.footnote).foregroundStyle(.secondary)
                }.padding(.vertical, 6)
                if reply.canWrite, let calendar = reply.taxCalendar {
                    Button {
                        if calendar.configured { editingTaxCalendar = true }
                        else { client.open(.tax) }
                    } label: {
                        HStack {
                            Label("提醒设置", systemImage: "calendar.badge.clock")
                            Spacer()
                            Text(calendar.configured ? (calendar.enabled ? "已加入日历和待办" : "未加入日历和待办") : "先核定税务身份")
                                .font(.footnote).foregroundStyle(.secondary)
                        }.frame(minHeight: 44)
                    }
                    .disabled(!client.available || loadedSession != client.session || busy)
                    .accessibilityIdentifier("native-tax-calendar")
                }
                if !reminderID.isEmpty && !showAllReminders {
                    Button("显示全部提醒") { showAllReminders = true }
                }
                Picker("办理情况", selection: $taxFilter) {
                    ForEach(TaxFilter.allCases, id: \.self) { choice in
                        Text(choice.rawValue).tag(choice)
                    }
                }
                .pickerStyle(.segmented)
            }
        }
        Section {
            if records.isEmpty {
                if !keyword.isEmpty {
                    ContentUnavailableView.search(text: keyword)
                    Button("清除搜索") { search = "" }
                } else {
                    ContentUnavailableView(section.emptyTitle, systemImage: section.module.symbol)
                }
            }
            ForEach(records) { item in
                if section == .leads {
                    StudioLeadRow(item: item, canPitch: reply.canPitch == true) { action in
                        leadRoute = action == "pitch" ? .source(item.id, network: false) :
                            .lead(item.id, timeline: action == "timeline")
                    }
                    .disabled(stale)
                } else if section == .contacts {
                    contactRow(item, canReport: reply.canReport == true)
                } else {
                HStack(spacing: 8) {
                NavigationLink {
                    if section == .projects || item.kind == "project" {
                        NativeScreen(section: .project, client: client, projectID: item.id)
                    } else if section == .calendar && item.kind == "tax" {
                        NativeScreen(section: .tax, client: client, reminderID: item.ref, reminderDate: item.date)
                    } else if section == .calendar {
                        CalendarDetail(client: client, page: reply, item: item, writable: !stale) { date in
                            if let date { day = date }
                            needsRefresh.toggle()
                        }
                    } else {
                        NativeDetail(section: section, item: item, client: client,
                                     month: month, revision: reply.revision, canWrite: !stale && reply.canWrite,
                                     canReport: reply.canReport == true) {
                            needsRefresh.toggle()
                        }
                    }
                } label: {
                    HStack(spacing: 12) {
                        if let id = item.previewId {
                            AttachmentCover(client: client, id: id, cachedOnly: stale)
                        }
                        WorkspaceRow(item: item)
                    }
                }
                        if section == .calendar && reply.studioActions == true && item.kind == "task" && !item.done &&
                            item.editable == true && (reply.taskRevision ?? -1) >= 0 {
                            Button { calendarEditing = item } label: {
                                Image(systemName: "calendar.badge.clock").frame(width: 44, height: 44)
                            }
                            .buttonStyle(.borderless)
                            .accessibilityLabel("核对负责人和档期")
                            .disabled(stale)
                        }
                }
                }
            }
        } header: {
            if section == .calendar {
                HStack {
                    let period = calendarMode.interval(day)
                    let title = calendarMode == .month ? WorkspaceDates.day(day) :
                        calendarMode == .week ? period.start + " 至 " + period.end : WorkspaceDates.month(day)
                    Text("\(title)  ·  \(records.count) 项")
                    Spacer()
                    if !WorkspaceDates.calendar.isDateInToday(day) {
                        Button("今天") { day = Date() }
                    }
                }

            } else if section == .project {
                Text("执行排期")
            } else if !reply.subtitle.isEmpty {
                Text(reply.subtitle)
            }
        }
    }

    private func begin(_ action: ProjectOperation) {
        guard !stale, operation == nil, client.available, loadedSession == client.session,
              let reply, action.payload(for: section, id: projectID, permissions: reply) != nil else { return }
        if action == .create || action == .edit { editingProject = true; return }
        if action == .contracts { showingContracts = true; return }
        if action == .lifecycle { lifecycleOpen = true; return }
        operation = action
    }

    private func openProjectAction(_ action: ProjectOperation) async {
        defer { operation = nil }
        guard let reply, let payload = action.payload(for: section, id: projectID, permissions: reply),
              client.available, loadedSession == client.session else { return }
        do {
            let result = try await client.request("projectAction", payload)
            try Task.checkCancellation()
            if result.ok {
                client.reveal(action)
            } else {
                operationIssue = result.error.isEmpty ? "请刷新项目，核对权限和工作台版本。" : result.error
            }
        } catch is CancellationError {
            return
        } catch {
            operationIssue = "请从「我的」底部打开完整工作台，核对原表单后再决定是否重试。"
        }
    }

    private func display(_ next: WorkspaceReply) {
        loadedSession = client.session
        displayedKey = cacheKey
        if section == .overview {
            // Apply the account's mask before the cached or fresh first frame.
            if let key = next.amountPreference {
                amountsHidden = UserDefaults.standard.bool(forKey: key)
            } else if overviewSession != client.session {
                amountsHidden = false
            }
            #if DEBUG && targetEnvironment(simulator)
            if NativeTestWorkspace.scene == "privacy" { amountsHidden = true }
            #endif
            overviewSession = client.session
        }
        displayed = next
    }

    private func refresh() async {
        guard operation == nil else { return }
        let token = UUID()
        generation = token
        busy = true
        failure = nil
        let previous = client.snapshots?.recent(cacheKey)
        stale = previous != nil
        previousDate = previous?.savedAt
        if let previous { display(previous.reply) } else { displayed = nil }
        // Never wait for Keychain or the optional identity probe before starting
        // a live read. A newer screen, login or live response always wins.
        let restore = Task { @MainActor in
            guard previous == nil, let key = cacheKey,
                  let stored = await client.recentView(key), !Task.isCancelled,
                  generation == token, busy, displayed == nil else { return }
            previousDate = stored.savedAt
            stale = true
            display(stored.reply)
        }
        defer {
            restore.cancel()
            if token == generation { busy = false }
        }
        var payload = [String: Any]()
        if section.hasMonth { payload["month"] = month }
        if section == .project { payload["id"] = projectID }
        do {
            let next = try await client.request(section.id, payload)
            guard !Task.isCancelled, generation == token else { return }
            if next.ok {
                display(next)
                stale = false
            } else if !stale || (next.status != 408 && next.status < 500) {
                stale = false
                displayed = nil
                failure = next.error.isEmpty ? "请核对账号权限和工作台版本。" : next.error
            }
        } catch is CancellationError {
            return
        } catch {
            guard generation == token, !stale else { return }
            failure = error.localizedDescription
        }
    }
}

/// SwiftUI starts the task when the list cell appears and cancels it when it
/// leaves. Missing previews (including older workspaces) add no empty frame.
@MainActor
struct AttachmentCover: View {
    let client: NativeClient
    let id: String
    var cachedOnly = false
    @State private var image: CGImage?
    @State private var excerpt: String?

    var body: some View {
        ZStack {
            if let image {
                Image(decorative: image, scale: 1)
                    .resizable().scaledToFit()
                    .frame(width: 78, height: 76)
            } else if let excerpt {
                Text(excerpt).font(.caption2).lineLimit(4)
                    .frame(width: 78, height: 76)
            }
        }
        .accessibilityHidden(true)
        .task(id: "\(client.session)-\(id)-\(cachedOnly)") {
            image = nil
            excerpt = nil
            guard client.available else { return }
            let key = NativeSnapshots.key("thumbnail", month: "", id: id)
            let preview: WorkspaceReply
            if let cached = client.snapshots?.read(key) {
                preview = cached
            } else {
                guard !cachedOnly else { return }
                do {
                    try await Task.sleep(for: .milliseconds(150))
                    preview = try await client.request("thumbnail", ["id": id])
                    try Task.checkCancellation()
                } catch { return }
            }
            guard preview.ok else { return }
            if preview.previewKind == "text" {
                excerpt = preview.text
            } else if preview.previewKind == "image",
                      let encoded = preview.base64, encoded.utf8.count <= 524288,
                      let data = Data(base64Encoded: encoded),
                      let source = CGImageSourceCreateWithData(data as CFData, nil) {
                let options: [CFString: Any] = [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceThumbnailMaxPixelSize: 320
                ]
                image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
            }
        }
    }
}

struct MonthSelector: View {
    @Binding var selected: Date
    var compact = false

    var body: some View {
        HStack {
            moveMonth(-1, label: "上个月", symbol: "chevron.left")
            if !compact { Spacer() }
            Button { selected = Date() } label: {
                VStack(spacing: 2) {
                    Text(WorkspaceDates.month(selected)).font(compact ? .subheadline.weight(.medium) : .headline).monospacedDigit()
                    if WorkspaceDates.month(selected) != WorkspaceDates.month(Date()) {
                        Text("回到本月").font(.caption)
                    }
                }
            }
            .frame(minHeight: 44)
            .accessibilityLabel("\(WorkspaceDates.month(selected))，回到本月")
            if !compact { Spacer() }
            moveMonth(1, label: "下个月", symbol: "chevron.right")
        }
        .buttonStyle(.borderless)
    }

    private func moveMonth(_ offset: Int, label: String, symbol: String) -> some View {
        let next = WorkspaceDates.calendar.date(byAdding: .month, value: offset, to: selected) ?? selected
        return Button { selected = next } label: {
            Image(systemName: symbol).frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .accessibilityLabel(label)
        .disabled(!WorkspaceDates.interval.contains(next))
    }
}

struct MetricSummary: View {
    let fields: [WorkspaceField]
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let single = typeSize >= .xxLarge || fields.contains { $0.value.count > 12 }
        LazyVGrid(columns: [GridItem(single ? .flexible() : .adaptive(minimum: 150),
                                     spacing: 16, alignment: .topLeading)], alignment: .leading, spacing: 20) {
            ForEach(fields.indices, id: \.self) { index in
                let metric = fields[index]
                VStack(alignment: .leading, spacing: 6) {
                    Text(metric.label).font(.subheadline).foregroundStyle(.secondary)
                    let amount = Text(metric.value).font(.title3.weight(.semibold)).monospacedDigit()
                        .foregroundStyle(index == 0 ? Color.accentColor : Color.primary)
                        .fixedSize(horizontal: true, vertical: false)
                    ViewThatFits(in: .horizontal) {
                        amount
                        ScrollView(.horizontal) { amount }
                    }
                }
                .accessibilityElement(children: .combine)
            }
        }
        .padding(.vertical, 6)
    }
}

struct WorkspaceRow: View {
    let item: WorkspaceItem
    var hideAmounts = false
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            let layout = typeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
                : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 12))
            layout {
                Text(OverviewPrivacy.text(item.title, hidden: hideAmounts)).font(.headline).lineLimit(3).frame(maxWidth: .infinity, alignment: .leading)
                if !item.amount.isEmpty {
                    Text(hideAmounts ? OverviewPrivacy.mask : item.amount).font(.headline).monospacedDigit().foregroundStyle(Color.accentColor)
                }
            }
            if !item.subtitle.isEmpty {
                Text(OverviewPrivacy.text(item.subtitle, hidden: hideAmounts)).font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
            }
            if !item.period.isEmpty || !item.status.isEmpty {
                Text([item.period, OverviewPrivacy.text(item.status, hidden: hideAmounts)].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.footnote).foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 5)
        .accessibilityElement(children: .combine)
    }
}


@MainActor
private struct TaxCalendarEditor: View {
    let client: NativeClient
    let calendar: TaxCalendarSelection
    let month: String
    let revision: Int
    let refresh: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var enabled: Bool
    @State private var selected: Set<String>
    @State private var sending = false
    @State private var failed: String?
    @State private var discard = false

    init(client: NativeClient, calendar: TaxCalendarSelection, month: String, revision: Int, refresh: @escaping () -> Void) {
        self.client = client
        self.calendar = calendar
        self.month = month
        self.revision = revision
        self.refresh = refresh
        _enabled = State(initialValue: calendar.enabled)
        _selected = State(initialValue: Set(calendar.kinds))
    }

    private var changed: Bool { enabled != calendar.enabled || selected != Set(calendar.kinds) }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle("加入全局日历和待办", isOn: $enabled)
                } footer: {
                    Text("仅有财务查看权限的成员可见。关闭后保留选择，税务提醒和办理记录不变。")
                }
                if enabled {
                    Section("提醒事项") {
                        ForEach(calendar.options, id: \.value) { item in
                            Toggle(item.label, isOn: Binding(get: { selected.contains(item.value) }, set: { active in
                                if active { selected.insert(item.value) }
                                else { selected.remove(item.value) }
                            }))
                        }
                        if selected.isEmpty { Text("请至少选择一种提醒，或关闭上方开关。").foregroundStyle(.secondary) }
                    }
                }
                if let failed { Section { Text(failed).foregroundStyle(.secondary) } }
            }
            .disabled(sending || failed != nil)
            .navigationTitle("提醒设置")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { if changed { discard = true } else { dismiss() } }.disabled(sending)
                        .confirmationDialog("放弃这次修改？", isPresented: $discard) {
                            Button("放弃", role: .destructive) { dismiss() }
                            Button("继续编辑", role: .cancel) {}
                        }
                }
                ToolbarItem(placement: .primaryAction) {
                    WorkspaceGuide(topic: .tax, client: client, ready: true).disabled(sending)
                }
                ToolbarItem(placement: .confirmationAction) {
                    if failed != nil { Button("刷新核对", action: refresh) }
                    else {
                        Button(sending ? "保存中…" : "保存") { Task { await save() } }
                            .disabled(!changed || sending || (enabled && selected.isEmpty))
                    }
                }
            }
        }
        .interactiveDismissDisabled(sending || changed)
    }

    private func save() async {
        guard !sending, client.available, changed,
              let payload = calendar.payload(enabled: enabled, selected: selected, month: month, revision: revision) else { return }
        sending = true
        defer { sending = false }
        do {
            let reply = try await client.request("taxCalendar", payload)
            guard !Task.isCancelled else { return }
            if reply.ok { refresh() }
            else { failed = reply.error.isEmpty ? "请刷新后核对设置。" : reply.error }
        } catch { failed = "未确认保存结果，请先刷新核对。" }
    }
}

private struct StudioLeadRow: View {
    let item: WorkspaceItem
    let canPitch: Bool
    let perform: (String) -> Void
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Button { perform("lead") } label: {
                VStack(alignment: .leading, spacing: 5) {
                    Text(item.title).font(.headline).lineLimit(2)
                    if !item.subtitle.isEmpty {
                        Text(item.subtitle).foregroundStyle(.secondary).font(.subheadline).lineLimit(1)
                    }
                    Text([item.date, item.detail].filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                }
                .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading).contentShape(Rectangle())
            }.buttonStyle(.plain).accessibilityHint("查看线索详情")
            VStack(alignment: .trailing, spacing: 0) {
                Button { perform("timeline") } label: {
                    LeadBadge(stage: item.ref, label: item.status)
                }.accessibilityHint("查看推进时间线")
                if canPitch {
                    Button("前期投入") { perform("pitch") }.font(.footnote).frame(minHeight: 44)
                }
            }.buttonStyle(.borderless)
        }
    }
}
