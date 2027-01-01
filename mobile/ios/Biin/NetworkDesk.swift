import SwiftUI

enum NetworkRoute: Hashable {
    case job(String), partner(String), settings, profile, finance, partnerships
    var name: String {
        switch self {
        case .job: "协作单"
        case .partner: "伙伴主页"
        case .settings: "管理连接"
        case .profile: "我的主页"
        case .finance: "资金与收益"
        case .partnerships: "项目合伙"
        }
    }
}

struct NetworkOperation: Identifiable {
    let id: String
    let target: NetworkData
    init(_ name: String, _ row: NetworkData = .null) { id = name; target = row }
    var title: String {
        let titles = ["order": "发出委托", "profile": "编辑公开主页", "accept": "接受委托", "decline": "谢绝委托",
                      "cancel": "撤回委托", "quote": "提交新报价", "withdrawQuote": "撤回报价", "acceptQuote": "接受新报价",
                      "rejectQuote": "退回报价", "propose": "申请变更", "acceptChange": "接受变更", "rejectChange": "退回变更",
                      "deliver": "提交成果", "revise": "要求修改", "approve": "确认验收", "pay": "登记付款", "receipt": "确认到账",
                      "share": "更新共享资料", "unshare": "停止共享", "costPermission": "制作报价权限", "costSubmit": "提交制作报价",
                      "costApprove": "确认制作预算", "costReject": "退回制作报价", "bind": "关联本工作室项目",
                      "invite": "生成伙伴邀请", "disconnect": "解除连接", "forget": "断开本机连接", "restore": "恢复原号", "replace": "更换柏应号"]
        return titles[id] ?? "核对协作"
    }
    var hint: String {
        switch id {
        case "restore": "请输入运营方提供的原号恢复邀请。恢复后请核对企业服务授权。"
        case "replace": "更换后将使用新的协作身份。原协作记录保留在原柏应号下。"
        case "forget": "仅移除本机网络连接。再次接入原号需要运营方提供恢复邀请。"
        case "disconnect": "当前设备将失去本柏应号的网络权限，项目和账务保留。"
        case "invite": "邀请只能领取一次，请通过可信方式交给指定伙伴。"
        case "profile": "发布后伙伴可见主页资料、报价与作品。只有主动开启共享才会公开忙闲档期。"
        case "order": "仅共享你在这里确认的委托内容和项目资料，内部项目编号保留在本地。"
        case "pay", "receipt": "只登记实际收付，不会划款。请核对银行流水，一笔凭证只登记一次。"
        case "approve": "请先核对交付文件及授权范围。验收后将形成应付款。"
        case "propose": "调价填差额，降价填写负数。仅调整日期请填 0。对方确认后生效。"
        case "acceptChange", "acceptQuote": "确认后立即采用新约定。"
        case "share": "只共享本次核对的资料，未选的字段将停止共享。不会改变费用与交付约定。"
        case "unshare": "对方将看不到共享项目。已发出的文件链接仍需在云盘单独撤销。"
        case "bind": "仅关联本工作室项目，项目编号不会发给对方。"
        case "costApprove": "核对制作费用明细和总额后再确认。"
        default: "请核对委托和合作方，确认后将同步本次操作。"
        }
    }
}

struct NetworkAmount: View {
    let name: String
    let value: String
    var prominent = false
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(name).font(.subheadline).foregroundStyle(.secondary)
            Text(value).monospacedDigit().font(prominent ? .title2.bold() : .headline)
                .foregroundStyle(prominent ? Color.accentColor : .primary)
                .lineLimit(1).minimumScaleFactor(0.55)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct NetworkLink: View {
    let name, address: String
    var body: some View {
        if let url = URL(string: address), url.scheme == "https", url.user == nil,
           url.password == nil, let domain = url.host, !domain.isEmpty {
            Link(destination: url) {
                VStack(alignment: .leading, spacing: 4) {
                    Label(name, systemImage: "arrow.up.right.square")
                    Text(domain).font(.caption).foregroundStyle(.secondary)
                }.frame(minHeight: 44)
            }
        }
    }
}

@MainActor
struct NetworkDesk: View {
    let client: NativeClient
    let route: NetworkRoute
    var expectedCode = ""
    var changed: () -> Void = {}
    @State private var state: NetworkData?
    @State private var operation: NetworkOperation?
    @State private var issued = ""
    @State private var message = ""
    @State private var issue = ""
    @State private var reload = UUID()
    @State private var session: Int?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Group {
            if !issue.isEmpty {
                ContentUnavailableView {
                    Label("无法查看", systemImage: "exclamationmark.circle")
                } description: { Text(issue) } actions: { Button("重新核对") { reload = UUID() } }
            } else if let state, client.available, client.session == session {
                if route == .finance || route == .partnerships {
                    NetworkBooks(client: client, state: state, finance: route == .finance)
                } else {
                    List {
                        if !message.isEmpty { Text(message).foregroundStyle(Color.accentColor) }
                        switch route {
                        case .job(let id):
                            if let item = state["orders"].rows.first(where: { $0.id == id }) { job(item, state) }
                            else { Text("未找到这笔协作单，请刷新。") }
                        case .partner(let code):
                            if let member = state["members"].rows.first(where: { $0.str("code") == code }) {
                                person(member, state: state, own: false)
                            } else { Text("该伙伴暂不可见。") }
                        case .profile: person(state["me"], state: state, own: true)
                        case .settings: settings(state)
                        default: EmptyView()
                        }
                    }.scrollContentBackground(.hidden)
                }
            } else { ProgressView("正在核对协作资料…") }
        }
        .privacySensitive().background(MobileCanvas())
        .navigationTitle(route.name).navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                WorkspaceGuide(topic: .network, client: client)
                Button { issued = ""; message = ""; reload = UUID() } label: {
                    Label("刷新协作资料", systemImage: "arrow.clockwise")
                }
            }
        }
        .sheet(item: $operation) { op in
            if let state, session == client.session {
                NetworkEditor(client: client, state: state, operation: op) { response in
                    operation = nil
                    changed()
                    if op.id == "invite" { issued = response.str("invitation") }
                    if ["disconnect", "forget", "replace", "restore"].contains(op.id) { dismiss() }
                    else { message = op.title + "已完成"; reload = UUID() }
                }
            }
        }
        .onChange(of: phase) { _, value in if value != .active { issued = "" } }
        .onChange(of: client.session) { _, _ in issued = ""; operation = nil }
        .task(id: "\(client.session)-\(client.available)-\(reload)") {
            state = nil
            issue = ""
            guard client.available else { return }
            do {
                let result = try await client.network("state")
                guard (result.yes("connected") || route == .settings),
                      expectedCode.isEmpty || expectedCode == result.code else {
                    issue = "当前连接已变化，请返回协作网络重新选择。"
                    return
                }
                state = result
                session = client.session
            } catch { if !Task.isCancelled { issue = error.localizedDescription } }
        }
    }

    @ViewBuilder private func settings(_ state: NetworkData) -> some View {
        let current = state.yes("connected")
        let previous = state["previous"]
        Section("工作室连接") {
            LabeledContent("状态", value: current ? "已连接" : "待恢复")
            LabeledContent("柏应号", value: current ? state.code : previous.str("code"))
            LabeledContent("协作中台", value: current ? state.str("origin") : previous.str("origin"))
        }
        if current && state.yes("canInvite") {
            Section("邀请伙伴") {
                if !issued.isEmpty {
                    Text(issued).font(.footnote).textSelection(.enabled)
                    Text("仅可领取一次，离开页面后将隐藏。").font(.footnote)
                } else { button("invite") }
            }
        }
        if !state.revision.isEmpty {
            Section("管理连接") {
                if current { button("forget"); button("disconnect") }
                else { button("restore") }
                button("replace")
            }
        }
    }

    @ViewBuilder private func person(_ person: NetworkData, state: NetworkData, own: Bool) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 8) {
                Text(person.str("name")).font(.title2.bold())
                Text([person.str("code"), person.str("city"), person.yes("available") ? "可接洽" : "暂停接单"]
                    .filter { !$0.isEmpty }.joined(separator: " · ")).font(.subheadline).foregroundStyle(.secondary)
                if !person.str("headline").isEmpty { Text(person.str("headline")).font(.headline) }
                if !person.str("bio").isEmpty { Text(person.str("bio")) }
                if !person.str("contact").isEmpty { Text(person.str("contact")).textSelection(.enabled) }
            }.padding(.vertical, 7)
            if own && state["capabilities"]["publish"] != .flag(false) { button("profile", target: person) }
            if !own && state["capabilities"]["order"] != .flag(false) && person.yes("available") && !person["services"].rows.isEmpty {
                button("order", target: person)
            }
        }
        Section("服务报价") {
            if person["services"].rows.isEmpty { Text("暂无公开报价") }
            ForEach(person["services"].rows, id: \.id) { service in
                VStack(alignment: .leading, spacing: 6) {
                    Text([service.str("name"), service.str("tier")].filter { !$0.isEmpty }.joined(separator: " · ")).font(.headline)
                    Text(service.int("priceCents") > 0 ? service.money("priceCents") + " / " + service.str("unit") : "面议")
                        .foregroundStyle(Color.accentColor)
                    Text(service.str("scope")).font(.footnote).foregroundStyle(.secondary)
                }
            }
        }
        if !person["portfolio"].rows.isEmpty {
            Section("代表作品") {
                ForEach(person["portfolio"].rows.indices, id: \.self) { i in
                    let work = person["portfolio"].rows[i]
                    NetworkLink(name: work.str("title"), address: work.str("url"))
                }
            }
        }
        if person.yes("shareBusy") {
            Section("忙碌档期") {
                if person["busy"].rows.isEmpty { Text("暂无共享的忙碌档期") }
                ForEach(person["busy"].rows.indices, id: \.self) { i in
                    let slot = person["busy"].rows[i]
                    Text(slot.str("start") + " 至 " + slot.str("end"))
                }
            }
        }
    }

    @ViewBuilder private func job(_ item: NetworkData, _ state: NetworkData) -> some View {
        let received = item.str("to") == state.code
        let actions = item.orderActions(for: state.code)
        let waiting = item["change"].present ? item["change"] : item["quote"]
        Section {
            Text(item.str("title")).font(.title2.bold())
            LabeledContent(received ? "委托方" : "接单方", value: item.str(received ? "fromName" : "toName"))
            NetworkAmount(name: "约定总额", value: item.money("amountCents"), prominent: true)
            NetworkAmount(name: "已付", value: item.money("paidCents"))
            Text(item.str("scope")).font(.subheadline)
            if !item.str("projectId").isEmpty {
                NavigationLink("本工作室项目") { NativeScreen(section: .project, client: client, projectID: item.str("projectId")) }
            }
        }
        if waiting.present {
            Section(item["change"].present ? "变更申请" : "新报价") {
                if waiting["deltaCents"].present { NetworkAmount(name: "调整金额", value: waiting.money("deltaCents")) }
                else { NetworkAmount(name: "报价", value: waiting.money("amountCents")) }
                dates(waiting)
                Text(waiting.str("note"))
            }
        }
        costs(item["pendingCost"], "待核对制作报价")
        costs(item["approvedCost"], "已确认制作报价")
        if !actions.isEmpty {
            Section("处理协作单") {
                ForEach(actions, id: \.self) { key in button(key, target: item) }
            }
        }
        Section("交付约定") {
            dates(item)
            ForEach(item["lines"].rows.indices, id: \.self) { i in
                let line = item["lines"].rows[i]
                LabeledContent(line.str("name"), value: "\(line.int("qty")) " + line.str("unit"))
            }
        }
        if item["projectView"].present { shared(item["projectView"]) }
        Section("交付与收付") {
            if item["deliveries"].rows.isEmpty && item["payments"].rows.isEmpty { Text("暂无交付或付款记录") }
            ForEach(item["deliveries"].rows.indices, id: \.self) { i in
                let delivery = item["deliveries"].rows[i]
                NetworkLink(name: delivery.str("note").isEmpty ? "查看交付成果" : delivery.str("note"), address: delivery.str("url"))
            }
            ForEach(item["payments"].rows.indices, id: \.self) { i in
                let payment = item["payments"].rows[i]
                NetworkAmount(name: "付款凭证 " + payment.str("ref"), value: payment.money("amountCents"))
            }
        }
        Section("协作记录") {
            ForEach(Array(item["events"].rows.reversed()).indices, id: \.self) { index in
                let event = Array(item["events"].rows.reversed())[index]
                LeadEvent(title: NetworkOperation(event.str("action")).title + " · " + event.str("by"),
                          text: event.str("note"), stamp: event.str("at"))
            }
            Text(item.id).font(.caption).textSelection(.enabled)
        }
    }

    @ViewBuilder private func shared(_ view: NetworkData) -> some View {
        Section("共享项目") {
            Text(view.str("name")).font(.headline)
            Text(view.str("brief"))
            let keys = ["category": "类别", "customer": "客户", "month": "财务月份", "contract": "合同额", "budget": "预算",
                        "revenue": "收入", "cost": "成本", "profit": "收益", "cash": "现金", "ar": "应收"]
            ForEach(view["details"].dictionary.keys.sorted(), id: \.self) { key in
                if let title = keys[key] {
                    let value = view["details"]
                    LabeledContent(title, value: value.str(key).isEmpty ? value.money(key) : value.str(key))
                }
            }
            ForEach(view["files"].rows.indices, id: \.self) { i in
                let file = view["files"].rows[i]
                NetworkLink(name: file.str("name"), address: file.str("url"))
            }
            let tasks = view["timeline"]["tasks"].rows
            ForEach(tasks.indices, id: \.self) { i in
                let task = tasks[i]
                Text([task.str("name"), task.str("start"), task.str("end")].joined(separator: " · "))
            }
        }
    }

    @ViewBuilder private func dates(_ item: NetworkData) -> some View {
        if !item.str("workStart").isEmpty { LabeledContent("工作时间", value: item.str("workStart") + " 至 " + item.str("workEnd")) }
        if !item.str("due").isEmpty { LabeledContent("交付日", value: item.str("due")) }
        if !item.str("payDue").isEmpty { LabeledContent("付款日", value: item.str("payDue")) }
    }

    @ViewBuilder private func costs(_ cost: NetworkData, _ title: String) -> some View {
        if cost.present {
            Section(title) {
                NetworkAmount(name: cost.str("mode") == "extra" ? "额外成本" : "已含在委托中", value: cost.money("totalCents"))
                ForEach(cost["rows"].rows.indices, id: \.self) { i in
                    let row = cost["rows"].rows[i]
                    LabeledContent(row.str("name"), value: row.money("amountCents"))
                }
                Text(cost.str("note"))
            }
        }
    }

    private func button(_ key: String, target: NetworkData = .null) -> some View {
        let op = NetworkOperation(key, target)
        return Button { operation = op } label: {
            Label(op.title, systemImage: "arrow.up.right.circle").frame(minHeight: 44)
        }.accessibilityIdentifier("network-op-" + key)
    }
}
