import SwiftUI

@MainActor
struct OverviewScreen: View {
    let client: NativeClient
    let reply: WorkspaceReply
    @Binding var selectedMonth: Date
    @Binding var leadSaved: Bool
    @Binding var amountsHidden: Bool
    let createLead: () -> Void
    let reload: () async -> Void
    var stale = false
    @State private var expanded = false
    @State private var taxOnly = false
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 28) {
                TodayHeader(client: client, reply: reply, hideAmounts: amountsHidden)
                if !reply.metrics.isEmpty || reply.canWrite {
                    VStack(spacing: 14) {
                        if !reply.metrics.isEmpty {
                            FinancialOverview(fields: reply.dashboardAmounts, selected: $selectedMonth,
                                              hidden: amountsHidden) {
                                amountsHidden.toggle()
                                if let key = reply.amountPreference {
                                    UserDefaults.standard.set(amountsHidden, forKey: key)
                                }
                            }
                        }
                        if reply.canWrite {
                            Button(action: createLead) {
                                Label("记线索", systemImage: "plus")
                                    .font(.headline)
                                    .frame(maxWidth: .infinity, minHeight: 28)
                            }
                            .disabled(stale)
                            .modifier(PrimarySaveStyle())
                            .tint(Color(red: 0.23, green: 0.31, blue: 0.67))
                            .accessibilityIdentifier("native-quick-lead")
                            if leadSaved {
                                NavigationLink {
                                    NativeScreen(section: .leads, client: client)
                                } label: {
                                    Label("线索已保存，查看线索", systemImage: "checkmark.circle")
                                        .frame(minHeight: 44)
                                }
                                .accessibilityIdentifier("native-view-saved-lead")
                            }
                        }
                    }
                }
                if let agenda = reply.agenda {
                    group(stale ? "上次排期" : "工作排期", items: agenda, section: .calendar,
                          link: "全部排期", empty: stale ? "上次同步时暂无排期" : "今天暂无排期")
                }
                inbox
                if let projects = reply.projects {
                    group("进行中的项目", items: projects, section: .projects, link: "查看全部", empty: "暂无进行中的项目")
                }
                if let entries = reply.recentEntries {
                    group("最近的业务", items: entries, section: .entries, link: "查看流水", empty: "本月暂无业务")
                }
                shortcuts
            }
            .frame(maxWidth: 704, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity)
        }
        .background {
            ZStack(alignment: .topTrailing) {
                Color(uiColor: .systemGroupedBackground)
                LinearGradient(colors: [Color.indigo.opacity(0.14), Color.clear],
                               startPoint: .topLeading, endPoint: .bottom)
                    .frame(height: 455)
                RadialGradient(colors: [Color.cyan.opacity(scheme == .dark ? 0.18 : 0.14), .clear],
                               center: .topTrailing, startRadius: 0, endRadius: 340)
            }
            .ignoresSafeArea()
        }
        .refreshable { await reload() }
        .task {
            // A dashboard left open overnight must not keep yesterday's greeting or calendar.
            let now = Date()
            let calendar = WorkspaceDates.calendar
            guard let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) else { return }
            do {
                try await Task.sleep(for: .seconds(tomorrow.timeIntervalSince(now) + 1))
                if WorkspaceDates.month(selectedMonth) == WorkspaceDates.month(now),
                   WorkspaceDates.month(now) != WorkspaceDates.month(Date()) {
                    selectedMonth = Date()
                } else {
                    await reload()
                }
            } catch { return }
        }
    }

    private var inbox: some View {
        let items = taxOnly ? reply.items.filter { $0.kind == "tax" } : reply.items
        let count = items.count
        let title = reply.metrics.isEmpty && !reply.subtitle.isEmpty ? reply.subtitle : "待处理"
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                heading(title)
                Text("\(count)").foregroundStyle(.secondary).monospacedDigit()
                if reply.items.contains(where: { $0.kind == "tax" }) {
                    Spacer()
                    Toggle("只看税务", isOn: $taxOnly).font(.subheadline).fixedSize()
                }
            }
            if count == 0 {
                Text("暂无待处理事项").font(.subheadline).foregroundStyle(.secondary)
            } else {
                ForEach(items.prefix(expanded ? count : 5)) { item in
                    detailLink(item, section: .overview)
                }
                if count > 5 {
                    Button(expanded ? "收起" : "查看剩余 \(count - 5) 项") { expanded.toggle() }
                        .font(.subheadline.weight(.medium)).frame(maxWidth: .infinity, minHeight: 44)
                }
            }
        }
    }

    private func group(_ name: String, items: [WorkspaceItem], section: NativeSection,
                       link: String, empty: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                heading(name)
                Spacer()
                NavigationLink {
                    NativeScreen(section: section, client: client)
                } label: {
                    Text(link).font(.subheadline.weight(.medium)).frame(minHeight: 44)
                }
            }
            if items.isEmpty {
                Text(empty).font(.subheadline).foregroundStyle(.secondary)
            } else if section == .projects || section == .entries {
                VStack(spacing: 0) {
                    ForEach(items.prefix(section == .projects ? 3 : 4)) { item in
                        if item.id != items.first?.id { Divider().padding(.leading, 48) }
                        detailLink(item, section: section).padding(.vertical, 15)
                    }
                }
                .padding(.horizontal, 16)
                .background(Color(uiColor: .secondarySystemGroupedBackground),
                            in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            } else {
                ForEach(items.prefix(3)) { item in
                    detailLink(item, section: section)
                }
            }
        }
    }

    private func heading(_ text: String) -> some View {
        Text(text).font(.title3.weight(.semibold)).accessibilityAddTraits(.isHeader)
    }

    private func detailLink(_ item: WorkspaceItem, section: NativeSection) -> some View {
        NavigationLink {
            if section == .projects || item.kind == "project" {
                NativeScreen(section: .project, client: client, projectID: item.id)
            } else if item.kind == "tax" {
                NativeScreen(section: .tax, client: client, reminderID: item.ref, reminderDate: item.date)
            } else {
                NativeDetail(section: section, item: item, client: client,
                             month: WorkspaceDates.month(selectedMonth), revision: reply.revision,
                             canWrite: false, refresh: {})
            }
        } label: {
            HStack(spacing: 12) {
                if section == .calendar {
                    Capsule().fill(Color.accentColor).frame(width: 3, height: 38)
                }
                if section == .projects || section == .entries {
                    ActivityRow(item: item, project: section == .projects, hidden: amountsHidden)
                } else {
                    WorkspaceRow(item: item, hideAmounts: amountsHidden)
                }
                Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.tertiary)
            }
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var shortcuts: some View {
        VStack(spacing: 0) {
            Divider()
            ForEach([NativeSection.leads, .tax, .reimbursements]) { target in
                NavigationLink {
                    NativeScreen(section: target, client: client)
                } label: {
                    HStack {
                        Label(target.title, systemImage: target.module.symbol)
                        Spacer()
                        Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.secondary)
                    }
                    .frame(minHeight: 48)
                    .contentShape(Rectangle())
                }
                .accessibilityIdentifier("native-\(target.id)")
            }
        }
    }
}

private struct ActivityRow: View {
    let item: WorkspaceItem
    let project: Bool
    let hidden: Bool

    var body: some View {
        let tint = project ? Color.indigo : Color.teal
        let caption = [item.date, item.subtitle, item.status].filter { !$0.isEmpty }.joined(separator: " · ")
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: project ? "folder" : "doc.text")
                .font(.body.weight(.medium)).foregroundStyle(tint)
                .frame(width: 36, height: 36)
                .background(tint.opacity(0.11), in: RoundedRectangle(cornerRadius: 11))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 6) {
                Text(OverviewPrivacy.text(item.title, hidden: hidden))
                    .font(.body.weight(.semibold)).lineLimit(2)
                if !caption.isEmpty {
                    Text(OverviewPrivacy.text(caption, hidden: hidden))
                        .font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                }
                if !item.amount.isEmpty {
                    let value = Text(hidden ? OverviewPrivacy.mask : item.amount)
                        .font(.headline).monospacedDigit().fixedSize()
                    ViewThatFits(in: .horizontal) {
                        value
                        ScrollView(.horizontal) { value }
                    }
                }
            }.frame(maxWidth: .infinity, alignment: .leading)
        }.accessibilityElement(children: .combine)
    }
}

private struct FinancialOverview: View {
    let fields: [WorkspaceField]
    @Binding var selected: Date
    let hidden: Bool
    let toggle: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        VStack(alignment: .leading, spacing: 17) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 4) {
                    heading.fixedSize()
                    Spacer(minLength: 0)
                    MonthSelector(selected: $selected, compact: true).fixedSize()
                }
                VStack(alignment: .leading, spacing: 2) {
                    heading
                    MonthSelector(selected: $selected)
                }
            }
            ForEach(fields.prefix(2), id: \.label) { entry in
                primary(entry, receipt: entry.label == "本月客户实收")
            }
            Divider()
            ViewThatFits(in: .horizontal) {
                if !typeSize.isAccessibilitySize {
                    Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 17) {
                        ForEach([2, 4], id: \.self) { first in
                            GridRow {
                                secondary(fields[first])
                                secondary(fields[first + 1])
                            }
                        }
                    }
                }
                VStack(alignment: .leading, spacing: 16) {
                    ForEach(fields.dropFirst(2), id: \.label) { secondary($0) }
                }
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 10)
        .padding(.bottom, 22)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            let surface = Color(uiColor: .secondarySystemGroupedBackground)
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .fill(surface)
                .overlay {
                    RoundedRectangle(cornerRadius: 24, style: .continuous)
                        .fill(LinearGradient(colors: [Color.indigo.opacity(0.09), Color.clear],
                                             startPoint: .topTrailing, endPoint: .center))
                }
        }
    }

    private var heading: some View {
        HStack(spacing: 0) {
            Text("经营情况").font(.headline).accessibilityAddTraits(.isHeader)
            Button(action: toggle) {
                Image(systemName: hidden ? "eye.slash" : "eye")
                    .font(.system(size: 17, weight: .medium))
                    .foregroundStyle(.secondary)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("native-overview-privacy")
            .accessibilityLabel(hidden ? "显示首页金额" : "隐藏首页金额")
        }
    }

    private func primary(_ entry: WorkspaceField, receipt: Bool) -> some View {
        let color = receipt
            ? (scheme == .dark ? Color.mint : Color(red: 0.02, green: 0.45, blue: 0.44))
            : (scheme == .dark ? Color.accentColor : Color(red: 0.24, green: 0.31, blue: 0.68))
        return VStack(alignment: .leading, spacing: 5) {
            Label {
                Text(entry.label).foregroundStyle(.secondary)
            } icon: {
                Image(systemName: receipt ? "arrow.down.left" : "arrow.up.right")
                    .foregroundStyle(color)
            }
            .font(.subheadline.weight(.medium))
            amount(entry.value, primary: true)
                .foregroundStyle(color)
        }
        .accessibilityElement(children: .combine)
    }

    private func secondary(_ entry: WorkspaceField) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(entry.label).font(.footnote).foregroundStyle(.secondary)
            amount(entry.value, primary: false)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func amount(_ value: String, primary: Bool) -> some View {
        Text(hidden ? OverviewPrivacy.mask : value)
            .font(primary ? .title.weight(.bold) : .body.weight(.semibold))
            .monospacedDigit()
            .lineLimit(1)
            .allowsTightening(true)
            .minimumScaleFactor(0.2)
    }
}
