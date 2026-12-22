import LocalAuthentication
import QuickLook
import SwiftUI
import UIKit
import WebKit

@main
struct BiinApp: App {
    var body: some Scene {
        WindowGroup { ConnectionRoot() }
    }
}

@MainActor
private struct ConnectionRoot: View {
    @AppStorage("biin.workspace-origin") private var rememberedAddress = ""
    @AppStorage("biin.device-lock") private var usesDeviceLock = false
    @Environment(\.scenePhase) private var scenePhase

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
                privacyCover { EmptyView() }
            }
        }
        .tint(Color.accentColor)
        .onAppear {
            guard !triedRememberedAddress else { return }
            triedRememberedAddress = true
            address = rememberedAddress
            if !address.isEmpty { connect() }
        }
        .onChange(of: scenePhase) { _, phase in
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
                            .frame(width: 56, height: 56)
                            .accessibilityHidden(true)
                        Text("柏应工作台")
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
                }
                .frame(maxWidth: 480, alignment: .leading)
                .padding(24)
                .frame(maxWidth: .infinity, alignment: .center)
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle("连接工作室")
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
                Text("柏应工作台").font(.headline)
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
        authenticate(reason: "解锁柏应工作台") {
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

    @State private var selection = WorkspaceTab.overview
    @State private var showExitOptions = false
    @State private var showWebDialog = false
    @State private var promptValue = ""

    var body: some View {
        Group {
            if browser.isDashboard {
                TabView(selection: Binding(get: { selection }, set: selectTab)) {
                    ForEach(WorkspaceTab.allCases) { tab in
                        Group {
                            if tab == .more {
                                more
                            } else if tab == selection {
                                webScreen
                            } else {
                                Color.clear
                            }
                        }
                        .tabItem { Label(tab.title, systemImage: tab.symbol) }
                        .tag(tab)
                    }
                }
            } else {
                webScreen
            }
        }
        .confirmationDialog("工作台连接", isPresented: $showExitOptions, titleVisibility: .visible) {
            Button("退出账号", role: .destructive) { endSession(false) }
            Button("切换工作台", role: .destructive) { endSession(true) }
            Button("取消", role: .cancel) {}
        } message: {
            Text("退出会结束当前会话。请先保存工作台中正在编辑的内容。")
        }
        .onChange(of: browser.isDashboard) { _, dashboard in
            if !dashboard { selection = .overview }
        }
        .onChange(of: browser.dialog?.id) { _, _ in
            if case let .input(initial)? = browser.dialog?.kind { promptValue = initial }
            showWebDialog = browser.dialog != nil
        }
        .alert("柏应工作台", isPresented: $showWebDialog, presenting: browser.dialog) { dialog in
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
                .overlay(alignment: .top) {
                    if browser.loading || closing {
                        ProgressView()
                            .padding(10)
                            .background(.regularMaterial, in: Capsule())
                            .padding()
                            .accessibilityLabel(closing ? "正在退出工作室" : "正在加载工作台")
                            .allowsHitTesting(false)
                    }
                }
                .navigationTitle(browser.isDashboard ? "工作台" : "工作室登录")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .primaryAction) {
                        Menu {
                            if browser.isDashboard {
                                Button { open(.quickEntry) } label: { Label("记一笔业务", systemImage: "square.and.pencil") }
                                Button(action: browser.printPage) { Label("打印此页", systemImage: "printer") }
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
                    rows([.finance, .partnerships, .network, .planner, .calendar, .drive])
                }
                Section("客户与合同") {
                    rows([.leads, .crm, .companyQuery, .contracts, .website])
                }
                Section("业务与账务") {
                    rows([.quickEntry, .reimbursements, .invoices, .people, .assets, .reports, .tax])
                }
                Section("AI 与企业核验") {
                    rows([.aiTasks, .aiSettings, .companySettings])
                }
                Section("公司与账号") {
                    rows([.accounts, .settings, .updates, .guide])
                }
                Section("本机") {
                    Toggle("设备锁", isOn: Binding(get: { usesDeviceLock }, set: setDeviceLock))
                    LabeledContent("当前工作台", value: browser.address.displayName)
                    Button { showExitOptions = true } label: {
                        Label("工作台连接", systemImage: "arrow.left.arrow.right")
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("我的")
        }
    }

    private func rows(_ modules: [WorkspaceModule]) -> some View {
        ForEach(modules) { module in
            Button { open(module) } label: {
                HStack(spacing: 12) {
                    Label(module.title, systemImage: module.symbol)
                    Spacer()
                    if browser.pendingModule == module {
                        ProgressView()
                    } else {
                        Image(systemName: "chevron.right")
                            .font(.footnote)
                            .foregroundStyle(.tertiary)
                            .accessibilityHidden(true)
                    }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(browser.pendingModule != nil)
            .accessibilityIdentifier("workspace-shortcut-\(module.rawValue)")
        }
    }

    private func selectTab(_ next: WorkspaceTab) {
        guard next != selection else { return }
        if let module = next.module {
            open(module, tab: next)
        } else {
            // Keep the WebView attached while a key or a business form is being edited.
            Task { if await browser.canShowMore() { selection = next } }
        }
    }

    private func open(_ module: WorkspaceModule, tab: WorkspaceTab = .overview) {
        Task { if await browser.open(module) { selection = tab } }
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
