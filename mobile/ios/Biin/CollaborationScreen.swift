import SwiftUI

/// Enrollment and invitation flows are independent. Existing order and settlement
/// editors stay in the active workspace, with their permission and review steps.
@MainActor
struct CollaborationScreen: View {
    let client: NativeClient

    private enum SectionChoice: String, CaseIterable {
        case jobs = "协作单", partners = "找伙伴", profile = "我的主页"
    }

    @State private var page: WorkspaceReply?
    @State private var section = SectionChoice.jobs
    @State private var onlyPending = false
    @State private var query = ""
    @State private var invite = ""
    @State private var name = ""
    @State private var city = ""
    @State private var reviewing = false
    @State private var invited = false
    @State private var confirming = false
    @State private var submitting = false
    @State private var issue: String?
    @State private var loading = false
    @State private var requestID = UUID()

    private var invitation: CollaborationInvitation? { CollaborationInvitation(invite) }
    private var requestKey: String { "\(client.session)-\(client.available)" }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 22) {
                if let issue {
                    Label(issue, systemImage: "exclamationmark.circle")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                if loading && page == nil {
                    ProgressView("正在核对工作室状态…").frame(maxWidth: .infinity, minHeight: 160)
                } else if let page, client.available {
                    if page.connected == true && page.revoked != true {
                        connected(page)
                    } else if page.recoveryRequired {
                        Text(page.revoked == true ? "原连接已失效" : "本地已断开")
                            .font(.title2.weight(.semibold))
                        Text("请向运营方领取原号恢复邀请，再到「管理连接」选择「恢复原号」。普通新邀请无法保留原号的协作记录。")
                            .font(.subheadline).foregroundStyle(.secondary)
                    } else if page.mayJoinNetwork {
                        if !invited {
                            EnrollmentView(client: client) {
                                section = .profile
                                // Refresh outlives the enrollment view, including during interrupted purchase recovery.
                                Task { await refresh() }
                            }.id(requestID)
                        }
                        DisclosureGroup("已有邀请链接", isExpanded: $invited) {
                            onboarding(page)
                        }.onChange(of: invited) { _, value in if !value { clearInvitation() } }
                    } else {
                        Text("尚未接入协作网络")
                            .font(.title2.weight(.semibold))
                        Text("请联系有权限的工作室管理员核对连接状态。")
                            .foregroundStyle(.secondary)
                    }
                } else if !loading {
                    Button("重新读取") { Task { await refresh() } }
                        .buttonStyle(.bordered).disabled(!client.available)
                    Text("中台已解除接入？请在「管理连接」选择「恢复原号」，使用运营方提供的恢复邀请。")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                Button { client.open(.network) } label: {
                    Label(page == nil || page?.recoveryRequired == true ? "管理连接" : "打开完整协作工作台",
                          systemImage: "rectangle.on.rectangle")
                        .font(.subheadline).frame(minHeight: 44)
                }
                .disabled(!client.available || loading)
            }
            .frame(maxWidth: 700, alignment: .leading).padding(20)
            .frame(maxWidth: .infinity)
        }
        .background(MobileCanvas())
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle("协作网络")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                WorkspaceGuide(topic: .network, client: client, ready: page != nil)
                Button { Task { await refresh() } } label: {
                    Label("刷新协作网络", systemImage: "arrow.clockwise")
                }
                .disabled(loading || !client.available)
            }
        }
        .refreshable { await refresh() }
        .disabled(submitting)
        .task(id: requestKey) {
            requestID = UUID()
            page = nil
            loading = false
            submitting = false
            issue = nil
            section = .jobs
            query = ""
            clearInvitation()
            if client.available { await refresh() }
        }
        .onDisappear { clearInvitation() }
        .alert("确认加入协作网络？", isPresented: $confirming) {
            Button("取消", role: .cancel) {}
            Button("确认加入") { submitting = true }
        } message: {
            Text("将连接至 \(invitation?.origin ?? "")。协作成员将看到你的公开名称「\(name)」和填写的城市。")
        }
        .task(id: submitting) {
            guard submitting else { return }
            defer { submitting = false }
            guard page?.mayJoinNetwork == true, let payload = invitation?.confirmedPayload(name: name, city: city) else { return }
            await refresh(join: payload)
        }
    }

    private func clearInvitation() {
        invite = ""
        name = ""
        city = ""
        reviewing = false
        confirming = false
    }

    private func refresh(join: [String: Any]? = nil) async {
        guard client.available, !loading, !submitting || join != nil else { return }
        let id = UUID()
        requestID = id
        loading = true
        issue = nil
        defer { if requestID == id { loading = false } }
        do {
            let next = try await client.request(join == nil ? "network" : "joinNetwork", join ?? [:])
            guard requestID == id, !Task.isCancelled else { return }
            guard next.ok, next.connected != nil, join == nil || next.connected == true else {
                if join == nil {
                    page = nil
                    clearInvitation()
                    issue = "无法读取协作网络，请核对工作室权限和连接。"
                } else {
                    // The server may have consumed a one-time invitation. Do not echo
                    // server messages, auto-retry a write or store the invitation.
                    page = nil
                    issue = "未能确认接入结果，请先刷新核对状态，再联系邀请人确认。"
                    clearInvitation()
                }
                return
            }
            page = next
            if next.mayJoinNetwork {
                if name.isEmpty { name = next.myName ?? "" }
            } else {
                clearInvitation()
            }
            if next.pendingOrders.isEmpty { onlyPending = false }
        } catch is CancellationError {
            return
        } catch {
            guard requestID == id, !Task.isCancelled else { return }
            clearInvitation()
            page = nil
            issue = join == nil ? "连接中断，请刷新重试。" : "连接中断，请先刷新核对是否已经接入。"
        }
    }

    @ViewBuilder
    private func onboarding(_ page: WorkspaceReply) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("接入协作网络")
                .font(.title2.weight(.semibold))
            Text(reviewing ? "第 2 步，共 2 步 · 确认公开资料" : "第 1 步，共 2 步 · 核对邀请")
                .font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
            ProgressView(value: reviewing ? 1.0 : 0.5).tint(.indigo)
        }
        VStack(alignment: .leading, spacing: 16) {
            if reviewing, let invitation {
                Text("邀请来源").font(.footnote).foregroundStyle(.secondary)
                Text(verbatim: invitation.origin).font(.headline).textSelection(.enabled)
                Divider()
                Text("工作室公开名称").font(.subheadline.weight(.medium))
                TextField("对外展示的名称", text: $name)
                    .textFieldStyle(.roundedBorder).accessibilityIdentifier("network-public-name")
                Text("城市（选填）").font(.subheadline.weight(.medium))
                TextField("所在城市", text: $city).textFieldStyle(.roundedBorder)
                Text("公开名称最多 50 字，城市最多 40 字。客户、账本和其他项目仍保留在工作台。")
                    .font(.footnote).foregroundStyle(.secondary)
                primary(submitting ? "正在确认…" : "确认公开资料") { confirming = true }
                    .disabled(loading || invitation.confirmedPayload(name: name, city: city) == nil)
                    .accessibilityIdentifier("network-confirm")
                Button("返回核对邀请") { reviewing = false }.frame(minHeight: 44)
            } else {
                Text("邀请链接").font(.headline)
                SecureField("粘贴完整的 HTTPS 邀请链接", text: $invite)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .textFieldStyle(.roundedBorder).privacySensitive()
                    .accessibilityIdentifier("network-invitation")
                if let invitation {
                    Text("请与邀请人核对域名").font(.footnote).foregroundStyle(.secondary)
                    Text(verbatim: invitation.origin).font(.headline)
                } else {
                    Text(invite.isEmpty ? "请向邀请人获取工作室接入链接。粘贴后仅在本机检查格式。"
                         : "无法识别此邀请。请确认链接完整，并使用公网 HTTPS 域名。")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                primary("下一步，核对资料") { reviewing = true }
                    .disabled(loading || invitation == nil)
                    .accessibilityIdentifier("network-next")
            }
        }
        .padding(20).background(.background, in: RoundedRectangle(cornerRadius: 22))
    }

    @ViewBuilder
    private func connected(_ page: WorkspaceReply) -> some View {
        HStack(spacing: 12) {
            Image(systemName: "checkmark.circle.fill").foregroundStyle(.teal)
                .font(.title2).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 5) {
                Text(page.myName.flatMap { $0.isEmpty ? nil : $0 } ?? "本工作室")
                    .font(.title3.weight(.semibold)).accessibilityAddTraits(.isHeader)
                Text(["已接入", page.myCode.map { "柏应号 " + $0 } ?? "", page.myCity ?? ""]
                    .filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.footnote).foregroundStyle(.secondary)
            }
        }
        .task(id: page.myCode) { await DeliveredPurchase.reconcile(client) }
        if page.canPitch == true {
            Button { client.open(.networkPitches) } label: {
                HStack(spacing: 14) {
                    Image(systemName: "person.2.circle.fill").font(.title)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("线索协作").font(.headline).foregroundStyle(.primary)
                        Text("提案、打样与共担进度").font(.footnote).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Image(systemName: "chevron.right").font(.footnote)
                }
                .padding(16).background(.thinMaterial, in: RoundedRectangle(cornerRadius: 18))
            }
            .accessibilityIdentifier("network-pitches")
        }
        Picker("协作功能", selection: $section) {
            ForEach(SectionChoice.allCases, id: \.self) { selection in
                Text(selection.rawValue).tag(selection)
            }
        }.pickerStyle(.segmented)
        switch section {
        case .jobs: jobs(page)
        case .partners: partners(page)
        case .profile: profile(page)
        }
    }

    @ViewBuilder
    private func jobs(_ page: WorkspaceReply) -> some View {
        let waiting = page.pendingOrders
        let displayed = onlyPending ? waiting : page.collaborationOrders
        if let first = waiting.first {
            VStack(alignment: .leading, spacing: 10) {
                Text("待我处理 · \(waiting.count)").font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
                Text(first.title).font(.title3.weight(.semibold))
                Text(first.detail).font(.subheadline)
                if !first.subtitle.isEmpty {
                    Text("在协作工作台找到「\(first.subtitle)」的这笔委托，核对后再操作。")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                primary("处理协作单") { client.open(.networkJobs) }
            }
            .padding(20).background(.background, in: RoundedRectangle(cornerRadius: 22))
            Toggle("只看待我处理", isOn: $onlyPending).font(.subheadline)
        } else if page.collaborationOrders.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Text("还没有协作单").font(.headline)
                if page.canOrder == true {
                    Text("先选择伙伴，再约定项目、交付时间和报价。").foregroundStyle(.secondary)
                    primary("找合作伙伴") { section = .partners }
                } else if page.canPublish == true {
                    Text("先完善公开主页，方便伙伴了解服务内容。").foregroundStyle(.secondary)
                    primary("完善我的主页") { section = .profile }
                } else if page.canReceive == true {
                    Text("收到伙伴的委托后，你可以在这里查看进度。").foregroundStyle(.secondary)
                } else {
                    Text("当前未开放接单和发单，可在「我的主页」核对权限。").foregroundStyle(.secondary)
                }
            }
        } else {
            Label("当前没有待我处理的协作单", systemImage: "checkmark.circle")
                .font(.subheadline).foregroundStyle(.secondary)
        }
        orders("收到的委托", records: displayed.filter { $0.kind == "received" })
        orders("发出的委托", records: displayed.filter { $0.kind == "sent" })
        if page.canFinance == true {
            route(.finance, note: "核对协作中的收付与分配")
        }
    }

    @ViewBuilder
    private func orders(_ title: String, records: [WorkspaceItem]) -> some View {
        if !records.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Text(title + " · \(records.count)").font(.headline)
                ForEach(records) { item in
                    Divider()
                    NavigationLink {
                        CollaborationOrder(item: item, client: client)
                    } label: {
                        HStack(spacing: 10) {
                            VStack(alignment: .leading, spacing: 6) {
                                Text(item.title).font(.headline)
                                Text([item.subtitle, item.status].filter { !$0.isEmpty }.joined(separator: " · "))
                                    .font(.footnote).foregroundStyle(.secondary)
                                if !item.detail.isEmpty {
                                    Text(item.detail).font(.subheadline)
                                        .foregroundStyle(item.note == "pending" ? Color.accentColor : .secondary)
                                }
                            }
                            Spacer(minLength: 0)
                            Image(systemName: "chevron.right").font(.footnote).foregroundStyle(.tertiary)
                        }.frame(minHeight: 48).contentShape(Rectangle())
                    }.buttonStyle(.plain)
                }
            }
        }
    }

    @ViewBuilder
    private func partners(_ page: WorkspaceReply) -> some View {
        let matches = (page.members ?? []).filter { $0.id != page.myCode && ($0.matches(query) || $0.id.contains(query)) }
        TextField("搜索工作室名称、城市或柏应号", text: $query)
            .textInputAutocapitalization(.never).autocorrectionDisabled()
            .padding(14).background(.background, in: Capsule())
        if matches.isEmpty {
            Text(query.isEmpty ? "暂无可见的工作室。" : "未找到匹配的工作室。")
                .foregroundStyle(.secondary)
        }
        ForEach(matches) { member in
            VStack(alignment: .leading, spacing: 8) {
                Text(member.title).font(.headline)
                Text([member.id, kind(member.kind), member.subtitle, member.status].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.footnote).foregroundStyle(.secondary)
                    .textSelection(.enabled)
                if !member.detail.isEmpty { Text(member.detail).font(.subheadline) }
                if !member.note.isEmpty { Text(member.note).font(.subheadline).textSelection(.enabled) }
                Button("前往伙伴列表，按柏应号查找") {
                    client.open(.networkFind)
                }
                .font(.subheadline.weight(.medium)).frame(minHeight: 44)
                .accessibilityHint("在工作台搜索柏应号 \(member.id)，不会自动发送委托")
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16).background(.background, in: RoundedRectangle(cornerRadius: 18))
        }
    }

    private func kind(_ identity: String) -> String {
        switch identity { case "personal": "个人"; case "company": "企业"; default: "" }
    }

    @ViewBuilder
    private func profile(_ page: WorkspaceReply) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("对外介绍").font(.headline)
            if let identity = page.myIdentity, !kind(identity).isEmpty {
                Label(kind(identity), systemImage: identity == "company" ? "building.2" : "person")
            }
            if let contact = page.myContact, !contact.isEmpty {
                Text(contact).textSelection(.enabled)
            } else {
                Text("补充擅长的服务、报价与公开联系方式，方便伙伴发出委托。").font(.subheadline)
            }
            Text(page.myHeadline.flatMap { $0.isEmpty ? nil : $0 } ?? "尚未填写服务介绍")
                .foregroundStyle(.secondary)
            if let canReceive = page.canReceive, let canOrder = page.canOrder {
                Text([canReceive ? "可接单" : "未开放接单", canOrder ? "可发单" : "未开放发单"]
                    .joined(separator: " · ")).font(.footnote).foregroundStyle(.secondary)
            }
            if page.canPublish == true {
                primary("编辑公开主页") { client.open(.networkProfile) }
            }
        }
        if page.canInvite == true {
            route(.networkSettings, note: "核对工作室连接和邀请权限")
        }
        if page.canFinance == true {
            route(.partnerships, note: "查看项目的合作关系和预算")
        }
    }

    private func route(_ destination: WorkspaceModule, note: String) -> some View {
        Button { client.open(destination) } label: {
            HStack(spacing: 12) {
                Image(systemName: destination.symbol)
                VStack(alignment: .leading, spacing: 5) {
                    Text(destination.title).font(.headline)
                    Text(note).font(.footnote).foregroundStyle(.secondary)
                }
                Spacer()
                Image(systemName: "chevron.right").foregroundStyle(.tertiary)
            }.frame(minHeight: 48).contentShape(Rectangle())
        }.buttonStyle(.plain)
    }

    private func primary(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.headline).frame(maxWidth: .infinity, minHeight: 28)
        }
        .modifier(PrimarySaveStyle())
        .tint(Color(red: 0.23, green: 0.31, blue: 0.67))
    }
}

@MainActor
private struct CollaborationOrder: View {
    let item: WorkspaceItem
    let client: NativeClient

    var body: some View {
        List {
            Section {
                Text(item.title).font(.title3.weight(.semibold))
                LabeledContent("状态", value: item.status)
                LabeledContent(item.kind == "received" ? "委托方" : "接单方", value: item.subtitle)
                if !item.ref.isEmpty { LabeledContent("柏应号", value: item.ref) }
                if !item.date.isEmpty { LabeledContent("日期", value: item.date) }
                if !item.amount.isEmpty { LabeledContent("约定金额", value: item.amount).monospacedDigit() }
            }
            Section("下一步") {
                Text(item.detail).font(.subheadline)
                Text("进入完整工作台后，按委托名称和伙伴核对这笔协作单。")
                    .font(.footnote).foregroundStyle(.secondary)
                Button("前往协作单列表") { client.open(.networkJobs) }.frame(minHeight: 44)
            }
        }
        .scrollContentBackground(.hidden)
        .background(MobileCanvas())
        .navigationTitle("协作单详情")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) { WorkspaceGuide(topic: .network, client: client) }
        }
    }
}
