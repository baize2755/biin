import LocalAuthentication
import QuickLook
import SafariServices
import SwiftUI
import UIKit
import WebKit

@main
struct BiinApp: App {
    var body: some Scene {
        WindowGroup {
            #if DEBUG && targetEnvironment(simulator)
            if ProcessInfo.processInfo.arguments.contains("--native-sample") {
                NativeTestWorkspace()
            } else {
                ConnectionRoot()
            }
            #else
            ConnectionRoot()
            #endif
        }
    }
}

@MainActor
private struct ConnectionRoot: View {
    @AppStorage("biin.workspace-origin") private var rememberedAddress = ""
    @AppStorage("biin.device-lock") private var usesDeviceLock = false
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private static let markSize: CGFloat = 64
    @State private var hasBeenActive = false

    @State private var address = ""
    @State private var browser: WorkspaceBrowser?
    @State private var triedRememberedAddress = false
    @State private var checking = false
    @State private var closing = false
    @State private var locked = false
    @State private var checkingDevice = false
    @State private var notice: WorkspaceNotice?

    var body: some View {
        ZStack {
            Group {
                if let browser {
                    WorkspaceShell(browser: browser, closing: closing, usesDeviceLock: usesDeviceLock,
                        setDeviceLock: setDeviceLock, endSession: endSession)
                } else {
                    connectionPage
                }
            }
            .disabled(locked || closing)
            .accessibilityHidden(locked || closing || scenePhase != .active)

            if locked || closing {
                privacyCover {
                    if closing {
                        ProgressView().accessibilityLabel("正在退出工作室")
                    } else {
                        Button(action: unlock) {
                            if checkingDevice {
                                ProgressView()
                            } else {
                                Label("解锁工作台", systemImage: "lock.open")
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(checkingDevice)
                    }
                }
            }
            if scenePhase != .active {
                if !hasBeenActive && scenePhase == .inactive && !locked && !closing {
                    // Keep the launch artwork in place until the scene's first activation.
                    Color(uiColor: .systemBackground).ignoresSafeArea()
                        .overlay {
                            Image("LaunchMark").resizable().scaledToFit()
                                .frame(width: Self.markSize, height: Self.markSize)
                                .accessibilityHidden(true)
                        }
                } else {
                    privacyCover { EmptyView() }
                }
            }
        }
        .tint(Color.accentColor)
        .onAppear {
            guard !triedRememberedAddress else { return }
            triedRememberedAddress = true
            address = rememberedAddress
            if !address.isEmpty { connect() }
        }
        .onChange(of: scenePhase, initial: true) { _, phase in
            if phase == .active && !hasBeenActive { hasBeenActive = true }
            if phase == .background, usesDeviceLock, let browser {
                locked = true
                browser.protectPresentations(true)
            }
        }
        .alert(item: $notice) { alert in
            Alert(title: Text(alert.text), dismissButton: .default(Text("知道了")))
        }
    }

    private var connectionPage: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    HStack(spacing: 14) {
                        Image("WorkspaceMark").resizable().scaledToFit()
                            .frame(width: Self.markSize, height: Self.markSize)
                            .overlay {
                                if !reduceMotion {
                                    LinearGradient(
                                        stops: [
                                            .init(color: .clear, location: 0.27),
                                            .init(color: .white.opacity(0.22), location: 0.5),
                                            .init(color: .clear, location: 0.73)
                                        ],
                                        startPoint: .init(x: 0, y: 0.3),
                                        endPoint: .init(x: 1, y: 0.7)
                                    )
                                    .offset(x: hasBeenActive ? Self.markSize : -Self.markSize)
                                    .animation(.easeInOut(duration: 0.46), value: hasBeenActive)
                                }
                            }
                            .clipShape(RoundedRectangle(cornerRadius: Self.markSize / 4, style: .circular))
                            .allowsHitTesting(false)
                            .accessibilityHidden(true)
                        Text("柏应")
                            .font(.largeTitle.bold())
                            .accessibilityAddTraits(.isHeader)
                    }
                    Text("填写工作室地址，使用已有工作台账号登录。")
                        .foregroundStyle(.secondary)
                    VStack(alignment: .leading, spacing: 10) {
                        Text("工作台地址").font(.headline)
                        TextField("例如 work.example.com", text: $address)
                            .textFieldStyle(.roundedBorder)
                            .keyboardType(.URL)
                            .textContentType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.go)
                            .accessibilityLabel("工作台地址")
                            .accessibilityIdentifier("workspace-address")
                            .onSubmit(connect)
                            .disabled(checking)
                        Text("使用部署管理员提供的 HTTPS 域名，可附端口。")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                    Button(action: connect) {
                        Group {
                            if checking { ProgressView() } else { Text("验证并连接") }
                        }
                        .frame(maxWidth: .infinity, minHeight: 24)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .disabled(checking || address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    .accessibilityIdentifier("workspace-connect")
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 32) { ProductInformationLinks() }.fixedSize(horizontal: true, vertical: false)
                        VStack(alignment: .leading, spacing: 4) { ProductInformationLinks() }
                    }
                    .frame(maxWidth: .infinity)
                    Divider()
                    SetupGuide()
                }
                .frame(maxWidth: 480, alignment: .leading)
                .padding(24)
                .frame(maxWidth: .infinity, alignment: .center)
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle("连接工作室")
            .toolbar {
                ToolbarItem(placement: .primaryAction) { WorkspaceGuide(topic: .settings, client: nil) }
            }
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func privacyCover<Controls: View>(@ViewBuilder controls: () -> Controls) -> some View {
        ZStack {
            Color(uiColor: .systemBackground).ignoresSafeArea()
            VStack(spacing: 18) {
                Image(systemName: "lock.shield")
                    .font(.system(size: 40))
                    .foregroundStyle(Color.accentColor)
                    .accessibilityHidden(true)
                Text("柏应").font(.headline)
                controls()
            }
        }
    }

    private func connect() {
        guard !checking, browser == nil else { return }
        let target: WorkspaceAddress
        do {
            target = try WorkspaceAddress(address)
        } catch {
            notice = WorkspaceNotice(text: error.localizedDescription)
            return
        }
        guard let file = Bundle.main.url(forResource: "workspace", withExtension: "js"),
              let bridge = try? String(contentsOf: file, encoding: .utf8) else {
            notice = WorkspaceNotice(text: "安装包缺少工作台组件，请重新安装。")
            return
        }
        checking = true
        Task {
            defer { checking = false }
            do {
                try await WorkspaceProbe.verify(target)
                if !rememberedAddress.isEmpty && rememberedAddress != target.root.absoluteString {
                    // Also cover switching from an unreachable remembered server.
                    ProtectedViewStore(origin: target.root).erase()
                }
                rememberedAddress = target.root.absoluteString
                address = rememberedAddress
                let next = WorkspaceBrowser(address: target, bridge: bridge)
                locked = usesDeviceLock && scenePhase == .background
                next.protectPresentations(locked)
                browser = next
            } catch {
                notice = WorkspaceNotice(text: WorkspaceConnectionError.accessPage.localizedDescription)
            }
        }
    }

    private func endSession(forget: Bool) {
        guard let browser, !closing else { return }
        closing = true
        browser.protectPresentations(true)
        Task {
            await browser.close()
            self.browser = nil
            locked = false
            closing = false
            if forget {
                rememberedAddress = ""
                address = ""
            }
        }
    }

    private func setDeviceLock(_ enabled: Bool) {
        guard !checkingDevice else { return }
        authenticate(reason: enabled ? "启用工作台设备锁" : "关闭工作台设备锁") {
            usesDeviceLock = enabled
            locked = false
        }
    }

    private func unlock() {
        authenticate(reason: "解锁柏应") {
            locked = false
            browser?.protectPresentations(false)
        }
    }

    private func authenticate(reason: String, onSuccess: @escaping () -> Void) {
        guard !checkingDevice else { return }
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            if locked {
                usesDeviceLock = false
                endSession(forget: false)
            }
            notice = WorkspaceNotice(text: "当前设备无法使用设备认证。请先在系统设置中配置锁屏密码。")
            return
        }
        checkingDevice = true
        Task {
            defer { checkingDevice = false }
            if (try? await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)) == true {
                onSuccess()
            }
        }
    }
}

@MainActor
private struct WorkspaceShell: View {
    @ObservedObject var browser: WorkspaceBrowser
    let closing: Bool
    let usesDeviceLock: Bool
    let setDeviceLock: (Bool) -> Void
    let endSession: (Bool) -> Void

    @State private var showingWeb = false
    @State private var webTopic = GuideTopic.general
    @State private var showExitOptions = false
    @State private var loginInfo: ProductInfoPage?
    @State private var showWebDialog = false
    @State private var promptValue = ""

    private var client: NativeClient { makeClient(web: false) }

    private func makeClient(web: Bool) -> NativeClient {
        NativeClient(
            request: { action, payload in try await browser.request(action, payload: payload) },
            open: open, reveal: { action in
                guard browser.isDashboard, !browser.presentationsProtected, !closing else { return }
                webTopic = action.topic
                showingWeb = true
            }, session: browser.sessionEpoch,
            available: !browser.presentationsProtected && (web == showingWeb) && !closing,
            revealReport: {
                guard browser.isDashboard, !browser.presentationsProtected, !closing else { return }
                webTopic = .contacts
                showingWeb = true
            }, revealStudio: { topic in
                guard browser.isDashboard, !browser.presentationsProtected, !closing else { return }
                webTopic = topic
                showingWeb = true
            }, snapshots: browser.snapshots, recentView: { key in await browser.recentView(key) }
        )
    }

    var body: some View {
        let nativeVisible = browser.isDashboard && !showingWeb
        ZStack {
            // Keep the authenticated WebKit session mounted for same-origin API calls.
            webScreen
                .opacity(nativeVisible ? 0 : 1)
                .allowsHitTesting(!nativeVisible)
                .accessibilityHidden(nativeVisible)
            if browser.isDashboard {
                NativeTabs(client: client) { more }
                    .opacity(nativeVisible ? 1 : 0)
                    .allowsHitTesting(nativeVisible)
                    .accessibilityHidden(!nativeVisible)
                    .disabled(browser.pendingModule != nil)
                if nativeVisible && browser.pendingModule != nil {
                    ProgressView("正在打开工作台…")
                        .padding()
                        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18))
                }
            }
        }
        .confirmationDialog("工作台连接", isPresented: $showExitOptions, titleVisibility: .visible) {
            Button("退出账号", role: .destructive) { endSession(false) }
            Button("切换工作台", role: .destructive) { endSession(true) }
            Button("取消", role: .cancel) {}
        } message: {
            Text("退出会结束当前会话。请先保存工作台中正在编辑的内容。")
        }
        .onChange(of: showingWeb) { _, active in
            if active { browser.invalidateNativeRequests(forget: true) }
        }
        .onChange(of: browser.isDashboard) { _, dashboard in
            if dashboard { loginInfo = nil }
            else { showingWeb = false }
        }
        .onChange(of: browser.dialog?.id) { _, _ in
            if case let .input(initial)? = browser.dialog?.kind { promptValue = initial }
            showWebDialog = browser.dialog != nil
        }
        .alert("柏应", isPresented: $showWebDialog, presenting: browser.dialog) { dialog in
            switch dialog.kind {
            case .message:
                Button("确定") { browser.resolveDialog("") }
            case .confirmation:
                Button("确定") { browser.resolveDialog("") }
                Button("取消", role: .cancel) { browser.resolveDialog(nil) }
            case .input:
                TextField("请输入", text: $promptValue)
                Button("确定") { browser.resolveDialog(promptValue) }
                Button("取消", role: .cancel) { browser.resolveDialog(nil) }
            }
        } message: { dialog in
            Text(dialog.title)
        }
        .background {
            Color.clear.alert(item: $browser.notice) { notice in
                Alert(title: Text(notice.text), dismissButton: .default(Text("知道了")))
            }
        }
        .sheet(item: $browser.sharedFile, onDismiss: browser.dismissSharedFile) { file in
            if QLPreviewController.canPreview(file.url as NSURL) {
                PreviewFile(url: file.url)
            } else {
                ShareFile(url: file.url)
            }
        }
    }

    private var webScreen: some View {
        NavigationStack {
            WorkspaceWebView(webView: browser.view)
                .allowsHitTesting(browser.pendingModule == nil)
                .overlay(alignment: .top) {
                    if browser.loading || browser.pendingModule != nil || closing {
                        ProgressView()
                            .padding(10)
                            .background(.regularMaterial, in: Capsule())
                            .padding()
                            .accessibilityLabel(closing ? "正在退出工作室" : "正在加载工作台")
                            .allowsHitTesting(false)
                    }
                }
                .navigationDestination(item: $loginInfo) { ProductInformation(page: $0) }
                .navigationTitle(browser.isDashboard ? "工作台" : "工作室登录")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    if browser.isDashboard {
                        ToolbarItem(placement: .navigation) {
                            Button {
                                Task { if await browser.canReturnToNative() { showingWeb = false } }
                            } label: {
                                Label("返回", systemImage: "chevron.backward")
                            }
                            .disabled(browser.pendingModule != nil)
                        }
                    }
                    ToolbarItem(placement: .primaryAction) {
                        WorkspaceGuide(topic: browser.isDashboard ? webTopic : .settings,
                                       client: browser.isDashboard ? makeClient(web: true) : nil)
                    }
                    ToolbarItem(placement: .primaryAction) {
                        Menu {
                            if browser.isDashboard {
                                Button { open(.quickEntry) } label: { Label("记一笔业务", systemImage: "square.and.pencil") }
                                Button(action: browser.printPage) { Label("打印此页", systemImage: "printer") }
                            } else {
                                ForEach(ProductInfoPage.allCases, id: \.self) { page in
                                    Button { loginInfo = page } label: { page.label }
                                }
                            }
                            Button { Task { await browser.reload() } } label: { Label("重新载入", systemImage: "arrow.clockwise") }
                            Button { showExitOptions = true } label: { Label("工作台连接", systemImage: "arrow.left.arrow.right") }
                        } label: {
                            Label("工作台操作", systemImage: "ellipsis.circle")
                        }
                    }
                }
        }
    }

    private var more: some View {
        NavigationStack {
            List {
                Section("项目与协作") {
                    rows([.network, .finance, .partnerships, .planner, .calendar, .drive])
                }
                Section("客户与合同") {
                    rows([.leads, .crm, .companyQuery, .contracts, .website])
                }
                Section("业务与账务") {
                    rows([.quickEntry, .contacts, .reimbursements, .invoices, .people, .assets, .reports, .tax])
                }
                Section("助手与服务") {
                    rows([.aiTasks, .aiSettings, .companySettings])
                    NavigationLink {
                        ServiceBillingView(client: client).id(client.session)
                    } label: { Label("服务点与订单", systemImage: "creditcard") }
                }
                Section("公司与账号") {
                    rows([.settings, .accounts])
                }
                Section("版本与帮助") {
                    rows([.updates, .guide])
                    NavigationLink {
                        SupportChannels(client: client)
                    } label: { Label("帮助与反馈", systemImage: "bubble.left.and.bubble.right") }
                }
                Section { ProductInformationLinks() }
                Section("本机") {
                    Toggle("设备锁", isOn: Binding(get: { usesDeviceLock }, set: setDeviceLock))
                    LabeledContent("当前工作台", value: browser.address.displayName)
                    Button { showExitOptions = true } label: {
                        Label("工作台连接", systemImage: "arrow.left.arrow.right")
                    }
                }
                Section {
                    Button { webTopic = .general; showingWeb = true } label: {
                        Label("打开完整工作台", systemImage: "rectangle.on.rectangle")
                            .font(.footnote).foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .accessibilityIdentifier("open-full-workspace")
                    .listRowBackground(Color.clear)
                }
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .background(MobileCanvas())
            .navigationTitle("我的")
            .toolbar {
                ToolbarItem(placement: .primaryAction) { WorkspaceGuide(topic: .profile, client: client) }
            }
        }
    }

    private func rows(_ modules: [WorkspaceModule]) -> some View {
        ForEach(modules) { module in
            if module == .network {
                NavigationLink {
                    CollaborationScreen(client: client).id(client.session)
                } label: {
                    Label(module.title, systemImage: module.symbol)
                }
                .accessibilityIdentifier("workspace-shortcut-opc-network")
            } else if module == .finance || module == .partnerships {
                NavigationLink {
                    NetworkDesk(client: client, route: module == .finance ? .finance : .partnerships)
                } label: { Label(module.title, systemImage: module.symbol) }
                .accessibilityIdentifier("workspace-shortcut-\(module.rawValue)")
            } else if let section = NativeSection(rawValue: module.rawValue) {
                NavigationLink {
                    NativeScreen(section: section, client: client)
                } label: {
                    Label(section.title, systemImage: module.symbol)
                }
                .accessibilityIdentifier("workspace-shortcut-\(module.rawValue)")
            } else {
                Button { open(module) } label: {
                    Label(module.title, systemImage: module.symbol)
                }
                .accessibilityIdentifier("workspace-shortcut-\(module.rawValue)")
            }
        }
    }

    private func open(_ module: WorkspaceModule) {
        Task {
            await browser.open(module) {
                if browser.isDashboard && !closing {
                    switch module {
                    case .quickEntry: webTopic = .entry
                    case .network, .networkPitches, .networkJobs, .networkFind, .networkProfile, .networkSettings: webTopic = .network
                    default: webTopic = GuideTopic(rawValue: module.rawValue) ?? .general
                    }
                    showingWeb = true
                }
            }
        }
    }
}

@MainActor
struct NativeTabs<More: View>: View {
    let client: NativeClient
    @ViewBuilder let more: () -> More
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        if #available(iOS 26.0, *) {
            tabs.tabBarMinimizeBehavior(reduceMotion ? .never : .onScrollDown)
        } else {
            tabs
        }
    }

    private var tabs: some View {
        TabView {
            ForEach(WorkspaceTab.allCases) { tab in
                Group {
                    if let section = NativeSection(rawValue: tab.rawValue) {
                        NavigationStack { NativeScreen(section: section, client: client) }
                    } else {
                        more()
                    }
                }
                .tabItem { Label(tab.title, systemImage: tab.symbol) }
                .tag(tab)
            }
        }
    }
}

@MainActor
private struct WorkspaceWebView: UIViewRepresentable {
    let webView: WKWebView

    func makeUIView(context: Context) -> UIView {
        UIView()
    }

    func updateUIView(_ host: UIView, context: Context) {
        guard webView.superview !== host else { return }
        webView.removeFromSuperview()
        webView.translatesAutoresizingMaskIntoConstraints = false
        host.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: host.trailingAnchor),
            webView.topAnchor.constraint(equalTo: host.topAnchor),
            webView.bottomAnchor.constraint(equalTo: host.bottomAnchor)
        ])
    }
}

private struct ShareFile: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

private struct PreviewFile: UIViewControllerRepresentable {
    let url: URL

    func makeCoordinator() -> Coordinator { Coordinator(url: url) }

    func makeUIViewController(context: Context) -> UINavigationController {
        let preview = QLPreviewController()
        preview.dataSource = context.coordinator
        return UINavigationController(rootViewController: preview)
    }

    func updateUIViewController(_ controller: UINavigationController, context: Context) {}

    final class Coordinator: NSObject, QLPreviewControllerDataSource {
        let file: NSURL

        init(url: URL) { file = url as NSURL }

        func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

        func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { file }
    }
}

private struct SetupGuide: View {
    private static let address = URL(string: "https://biin-setup.bzhome.site/")!
    @State private var visible = false
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("第一次使用柏应？").font(.headline)
            Text("请先在自己的服务器部署工作台。已有工作台可直接连接。")
                .foregroundStyle(.secondary).font(.subheadline)
            Button { visible = true } label: {
                Label("查看部署教程", systemImage: "book").frame(maxWidth: .infinity, minHeight: 32)
            }
            .buttonStyle(.bordered)
            HStack {
                Button(copied ? "已复制网址" : "复制网址") {
                    UIPasteboard.general.string = Self.address.absoluteString
                    copied = true
                }
                Spacer()
                Link("用浏览器打开", destination: Self.address)
            }.font(.subheadline).frame(minHeight: 44)
        }
        .sheet(isPresented: $visible) { SetupBrowser(url: Self.address).ignoresSafeArea() }
    }
}

private struct SetupBrowser: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController {
        SFSafariViewController(url: url)
    }
    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}
