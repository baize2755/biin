import SwiftUI
import UIKit
import WebKit

struct WorkspaceNotice: Identifiable {
    let id = UUID()
    let text: String
}

struct WorkspaceFile: Identifiable {
    let id = UUID()
    let url: URL
}

struct WorkspaceDialog: Identifiable {
    enum Kind {
        case message, confirmation, input(defaultValue: String)
    }

    let id = UUID()
    let title: String
    let kind: Kind
    let reply: (String?) -> Void
}

@MainActor
final class WorkspaceBrowser: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate,
    WKScriptMessageHandler {
    let address: WorkspaceAddress
    let view: WKWebView

    @Published private(set) var isDashboard = false
    @Published private(set) var loading = true
    @Published private(set) var pendingModule: WorkspaceModule?
    @Published var notice: WorkspaceNotice?
    @Published var sharedFile: WorkspaceFile?
    @Published private(set) var dialog: WorkspaceDialog?

    private let downloadDirectory = FileManager.default.temporaryDirectory
        .appendingPathComponent("Biin-\(UUID().uuidString)", isDirectory: true)
    private var downloads = [ObjectIdentifier: URL]()
    private var completedFiles = [URL]()
    private var activeShare: URL?
    @Published private(set) var presentationsProtected = false
    @Published private(set) var sessionEpoch = 0
    let snapshots: NativeSnapshots
    private var nativeRequests: Set<String> = []
    private var latestPageRequest = [String: String]()
    private var active = true

    init(address: WorkspaceAddress, bridge: String) {
        self.address = address
        snapshots = NativeSnapshots(vault: ProtectedViewStore(origin: address.root))
        let configuration = WKWebViewConfiguration()
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
        configuration.applicationNameForUserAgent = "BIINMobile/" + version
        configuration.websiteDataStore = .nonPersistent()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        configuration.allowsInlineMediaPlayback = true
        let approvedHost = address.host
        let approvedPort = address.root.port.map(String.init) ?? ""
        let trustedDocument = """
            location.protocol === 'https:' && location.hostname === '\(approvedHost)'
            && location.port === '\(approvedPort)'
            && (location.pathname === '/ledger/' || location.pathname === '/ledger/index.html')
            """
        let scripts = configuration.userContentController
        scripts.addUserScript(WKUserScript(
            source: "if (\(trustedDocument)) {\n\(bridge)\n}",
            injectionTime: .atDocumentEnd,
            forMainFrameOnly: true
        ))
        scripts.addUserScript(WKUserScript(
            source: "if (\(trustedDocument)) { window.print = () => window.webkit.messageHandlers.biinPrint.postMessage(null); }",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))
        view = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        scripts.add(WeakPrintHandler(self), name: "biinPrint")
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = false
        view.accessibilityIdentifier = "workspace-browser"
        view.load(URLRequest(url: address.accessPage, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    func invalidateNativeRequests(forget: Bool = false) {
        snapshots.clear(forget: forget)
        sessionEpoch += 1
        for id in nativeRequests { cancelNativeRequest(id) }
        nativeRequests.removeAll()
        latestPageRequest.removeAll()
    }

    func recentView(_ key: String) async -> RecentView? {
        let epoch = sessionEpoch
        guard active, isDashboard, !loading, !presentationsProtected else { return nil }
        let recent = await snapshots.restore(key) {
            try await self.request("cacheIdentity", payload: [:])
        }
        guard epoch == sessionEpoch, active, isDashboard, !loading, !presentationsProtected else { return nil }
        return recent
    }

    private func cancelNativeRequest(_ id: String) {
        guard address.isDashboard(view.url) else { return }
        // The identifier is generated here, never supplied by a user or a page.
        view.evaluateJavaScript("window.BiinMobile?.cancel('\(id)')", completionHandler: nil)
    }

    func request(_ action: String, payload: [String: Any]) async throws -> WorkspaceReply {
        let id = UUID().uuidString
        let epoch = sessionEpoch
        let generation = snapshots.generation
        func checkSession() throws {
            try Task.checkCancellation()
            guard active, !presentationsProtected, isDashboard, !loading,
                  sessionEpoch == epoch, address.isDashboard(view.url) else { throw CancellationError() }
        }
        try checkSession()
        nativeRequests.insert(id)
        let month = payload["month"] as? String ?? ""
        let item = payload["id"] as? String ?? ""
        let page = NativeSnapshots.supportsDisk(action) ? NativeSnapshots.key(action, month: month, id: item) : nil
        if let page { latestPageRequest[page] = id }
        defer {
            if let page, latestPageRequest[page] == id { latestPageRequest[page] = nil }
            if nativeRequests.remove(id) != nil { cancelNativeRequest(id) }
        }
        let unavailable = WorkspaceLoadError(message: "连接中断，请检查网络并刷新。若刚才已提交，请先核对结果。")
        do {
            // Pass values as WebKit arguments, never splice form text into JavaScript.
            var input = payload
            if (action == "contractReview" && payload["action"] as? String == "start") ||
                (action == "leadIntake" && payload["action"] as? String == "upload"),
               let content = input.removeValue(forKey: "content") as? String {
                let size = content.utf8.count
                guard size > 0, size <= 16_777_216 else { throw unavailable }
                var start = content.utf8.startIndex
                var offset = 0
                while offset < size {
                    try checkSession()
                    let length = min(size - offset, 131072)
                    let end = content.utf8.index(start, offsetBy: length)
                    let piece = String(decoding: content.utf8[start..<end], as: UTF8.self)
                    let appended = try await view.callAsyncJavaScript(
                        "return window.BiinMobile?.contractPart(id,offset,piece) ?? 0",
                        arguments: ["id":id, "offset":offset, "piece":piece], in: nil, contentWorld: .page)
                    guard (appended as? NSNumber)?.intValue == 1 else { throw unavailable }
                    start = end
                    offset += length
                }
                try checkSession()
                input["contentLength"] = size
                input["chunked"] = true
            }
            let accepted = try await view.callAsyncJavaScript(
                "return window.BiinMobile?.request(id, action, payload) ?? 0",
                arguments: ["id": id, "action": action, "payload": input], in: nil, contentWorld: .page)
            try checkSession()
            guard (accepted as? NSNumber)?.intValue == 1 else {
                throw WorkspaceLoadError(message: "工作台尚未就绪，请稍后刷新或打开完整工作台。")
            }
            let deadline = ContinuousClock.now + .seconds(["leadIntake", "companyDossier"].contains(action) ? 115 : ["enroll", "billing"].contains(action) ? 65 : 35)
            while ContinuousClock.now < deadline {
                try await Task.sleep(for: .milliseconds(action == "cacheIdentity" ? 50 : 120))
                try checkSession()
                let result = try await view.evaluateJavaScript("window.BiinMobile?.take('\(id)') ?? ''")
                try checkSession()
                guard let raw = result as? String, !raw.isEmpty else { continue }
                nativeRequests.remove(id)
                let reply = try JSONDecoder().decode(WorkspaceReply.self, from: Data(raw.utf8))
                if reply.status == 401 {
                    invalidateNativeRequests(forget: true)
                    isDashboard = false
                    view.load(URLRequest(url: address.accessPage, cachePolicy: .reloadIgnoringLocalCacheData))
                    notify("登录已过期，请重新登录工作室。")
                    throw CancellationError()
                }
                let networkWrite = (action == "networkAction" && payload["confirmed"] as? Bool == true) ||
                    (action == "pitches" && payload["requestId"] != nil)
                if reply.status == 403 || (reply.ok && networkWrite) || (reply.ok && ["saveProject", "saveTask", "createLead", "leadChange", "createEvent", "changeEvent", "scheduleEvent", "taskCompletion", "markTax", "taxCalendar"].contains(action)) {
                    snapshots.clear()
                } else if generation == snapshots.generation && (reply.ok || reply.status == 404) {
                    // A refresh or second open may have superseded a slow older request.
                    if page.map({ latestPageRequest[$0] == id }) ?? true {
                        snapshots.save(reply, route: action, month: month, id: item, bytes: raw.utf8.count)
                    }
                }
                return reply
            }
        } catch let error as WorkspaceLoadError {
            throw error
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            try checkSession()
            throw unavailable
        }
        throw unavailable
    }

    func canReturnToNative() async -> Bool {
        guard active, !presentationsProtected, isDashboard, pendingModule == nil else { return false }
        guard await number("window.BiinMobile?.canLeave() === true") == 1 else {
            notify("请先完成或关闭工作台中打开的表单。")
            return false
        }
        guard active, !presentationsProtected, isDashboard, pendingModule == nil else { return false }
        view.endEditing(true)
        return true
    }

    func open(_ module: WorkspaceModule, reveal: () -> Void) async {
        guard active, !presentationsProtected, isDashboard, pendingModule == nil else { return }
        pendingModule = module
        defer { pendingModule = nil }
        var opened = false
        for _ in 0..<10 {
            guard active, !presentationsProtected, isDashboard, !Task.isCancelled else { return }
            if await number("window.BiinMobile?.canLeave() === false") == 1 {
                reveal()
                notify("请先完成或关闭工作台中打开的表单。")
                return
            }
            if await number("window.BiinMobile?.open('\(module.rawValue)')") == 1 {
                // Show the existing session before waiting for asynchronous web dialogs.
                // A timeout or device lock must never leave an editor hidden behind a tab.
                reveal()
                opened = true
                break
            }
            try? await Task.sleep(for: .milliseconds(100))
        }
        guard opened else {
            notify("当前账号无法打开「\(module.title)」。请核对工作台权限。")
            return
        }
        for _ in 0..<45 {
            guard active, !presentationsProtected, isDashboard, !Task.isCancelled else { return }
            if await number("window.BiinMobile?.ready('\(module.rawValue)')") == 1 { return }
            try? await Task.sleep(for: .milliseconds(100))
        }
        notify("「\(module.title)」尚未就绪，请核对工作台版本和账号权限。")
    }

    func reload() async {
        guard active else { return }
        if isDashboard, await number("window.BiinMobile?.canLeave() === true") != 1 {
            notify("请先完成或关闭工作台中打开的表单。")
            return
        }
        if view.url == nil {
            view.load(URLRequest(url: address.accessPage, cachePolicy: .reloadIgnoringLocalCacheData))
        } else {
            view.reload()
        }
    }

    func printPage() {
        guard active, !presentationsProtected, address.isDashboard(view.url),
              view.window?.windowScene?.activationState == .foregroundActive,
              UIPrintInteractionController.isPrintingAvailable else {
            notify("此设备暂时无法打印当前页面。")
            return
        }
        let printer = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .general
        info.jobName = "柏应"
        printer.printInfo = info
        printer.printFormatter = view.viewPrintFormatter()
        if UIDevice.current.userInterfaceIdiom == .pad {
            let anchor = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            printer.present(from: anchor, in: view, animated: true, completionHandler: nil)
        } else {
            printer.present(animated: true, completionHandler: nil)
        }
    }

    func protectPresentations(_ protect: Bool) {
        if presentationsProtected != protect { invalidateNativeRequests() }
        presentationsProtected = protect
        if protect {
            sharedFile = nil
            UIPrintInteractionController.shared.dismiss(animated: false)
            resolveDialog(nil)
        } else {
            showNextDownloadedFile()
        }
    }

    func close() async {
        guard active else { return }
        invalidateNativeRequests(forget: true)
        active = false
        resolveDialog(nil)
        if let current = view.url, address.allowsDocument(current) {
            _ = try? await view.callAsyncJavaScript("""
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 2500);
                try {
                    await fetch('/ledger/auth/logout', {
                        method: 'POST', credentials: 'same-origin', signal: controller.signal,
                        headers: { 'Content-Type': 'application/json' }, body: '{}'
                    });
                } catch {
                } finally { clearTimeout(timeout); }
                """, arguments: [:], in: nil, contentWorld: .page)
        }
        view.stopLoading()
        view.configuration.userContentController.removeScriptMessageHandler(forName: "biinPrint")
        view.navigationDelegate = nil
        view.uiDelegate = nil
        view.configuration.websiteDataStore.removeData(
            ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast, completionHandler: {}
        )
        downloads.removeAll()
        completedFiles.removeAll()
        sharedFile = nil
        activeShare = nil
        try? FileManager.default.removeItem(at: downloadDirectory)
    }

    private func number(_ expression: String) async -> Int {
        guard active, address.isDashboard(view.url) else { return 0 }
        let result = try? await view.evaluateJavaScript(expression)
        guard active, address.isDashboard(view.url) else { return 0 }
        return (result as? NSNumber)?.intValue ?? 0
    }

    private func notify(_ text: String) { notice = WorkspaceNotice(text: text) }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard active, let destination = action.request.url,
              action.targetFrame?.isMainFrame != false else {
            decisionHandler(.cancel)
            return
        }

        let trustedSource = action.sourceFrame.isMainFrame
            && action.sourceFrame.request.url.map { address.isDashboard($0) } == true

        if trustedSource && (address.isDownload(destination) || address.isWorkspaceBlob(destination)) {
            guard action.request.httpMethod == "GET" || action.request.httpMethod == nil else {
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.download)
            return
        }

        guard address.allowsDocument(destination) else {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated {
                notify("此链接不属于当前工作台。请按所属服务的指引打开。")
            }
            return
        }

        if action.targetFrame == nil {
            decisionHandler(.cancel)
            webView.load(action.request)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        guard active, response.isForMainFrame, let url = response.response.url,
              address.allowsDocument(url),
              (response.response as? HTTPURLResponse)?.statusCode == 200,
              response.response.mimeType?.lowercased() == "text/html" else {
            decisionHandler(.cancel)
            loading = false
            notify("无法打开工作台页面。请核对服务器状态或重试。")
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        // Keep the archive for the initial login, never after a signed-in
        // document begins navigating away (including logout from the web UI).
        invalidateNativeRequests(forget: isDashboard)
        isDashboard = false
        loading = true
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loading = false
        isDashboard = address.isDashboard(webView.url)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        loading = false
        if (error as NSError).code != NSURLErrorCancelled {
            notify("无法连接工作台。请检查网络和证书后重试。")
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        self.webView(webView, didFailProvisionalNavigation: navigation, withError: error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        invalidateNativeRequests()
        isDashboard = false
        loading = false
        notify("工作台页面已关闭。请从右上角重新载入。")
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest, decisionHandler: @escaping (WKDownload.RedirectPolicy) -> Void) {
        decisionHandler(active && request.url.map(address.isDownload) == true ? .allow : .cancel)
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        guard active, let url = response.url,
              address.isDownload(url) || address.isWorkspaceBlob(url),
              (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) != false else {
            completionHandler(nil)
            if active { notify("下载失败。请核对文件权限后重试。") }
            return
        }
        let name = suggestedFilename.replacingOccurrences(of: "\\", with: "/")
            .split(separator: "/").last.map(String.init) ?? "工作台文件"
        let safeName = name.trimmingCharacters(in: CharacterSet.controlCharacters.union(.init(charactersIn: ".")))
        let directory = downloadDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                attributes: [.protectionKey: FileProtectionType.complete])
            let destination = directory.appendingPathComponent(safeName.isEmpty ? "工作台文件" : String(safeName.prefix(120)))
            downloads[ObjectIdentifier(download)] = destination
            completionHandler(destination)
        } catch {
            completionHandler(nil)
            notify("无法在本机保存文件。")
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard active, let url = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        if !presentationsProtected, sharedFile == nil, activeShare == nil {
            activeShare = url
            sharedFile = WorkspaceFile(url: url)
        } else {
            completedFiles.append(url)
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let url = downloads.removeValue(forKey: ObjectIdentifier(download)) {
            try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
        }
        if active { notify("下载未完成，请重新下载。") }
    }

    func dismissSharedFile() {
        if let activeShare { try? FileManager.default.removeItem(at: activeShare.deletingLastPathComponent()) }
        activeShare = nil
        showNextDownloadedFile()
    }

    private func showNextDownloadedFile() {
        if active, !presentationsProtected, activeShare == nil, !completedFiles.isEmpty {
            let next = completedFiles.removeFirst()
            activeShare = next
            sharedFile = WorkspaceFile(url: next)
        }
    }

    private func presentDialog(_ dialog: WorkspaceDialog, frame: WKFrameInfo) {
        guard active, !presentationsProtected, self.dialog == nil, frame.isMainFrame,
              frame.request.url.map(address.allowsDocument) == true else {
            dialog.reply(nil)
            return
        }
        self.dialog = dialog
    }

    func resolveDialog(_ value: String?) {
        let current = dialog
        dialog = nil
        current?.reply(value)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        presentDialog(WorkspaceDialog(title: message, kind: .message, reply: { _ in completionHandler() }), frame: frame)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        presentDialog(WorkspaceDialog(title: message, kind: .confirmation,
            reply: { completionHandler($0 != nil) }), frame: frame)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        presentDialog(WorkspaceDialog(title: prompt, kind: .input(defaultValue: defaultText ?? ""),
            reply: completionHandler), frame: frame)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "biinPrint", message.frameInfo.isMainFrame,
           address.isDashboard(message.frameInfo.request.url), message.webView === view {
            printPage()
        }
    }
}

@MainActor
private final class WeakPrintHandler: NSObject, WKScriptMessageHandler {
    weak var browser: WorkspaceBrowser?

    init(_ browser: WorkspaceBrowser) { self.browser = browser }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        browser?.userContentController(userContentController, didReceive: message)
    }
}
