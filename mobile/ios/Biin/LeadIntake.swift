import SwiftUI
import PhotosUI
import QuickLook

@MainActor
final class LeadIntake: ObservableObject {
    @Published var selected: [LeadInputFile] = []
    @Published var stored: [SalesLead.Material] = []
    @Published var text = ""
    @Published var message = ""
    @Published var processing = ""
    @Published var ready = false
    @Published var ai = false
    @Published var review: LeadRecognition?
    @Published var pending: [SharedLeadPacket.Pending] = []
    private var original: [String] = []
    private var job: Task<Void, Never>?
    private var generation = UUID()
    var running: Bool { !processing.isEmpty }
    var ids: [String] { stored.map(\.id) }
    var count: Int { selected.count + stored.count }
    var hasInput: Bool { count > 0 || !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    var dirty: Bool { ids != original || !selected.isEmpty || !text.isEmpty }
    var unstored: Bool { !selected.isEmpty }
    var approved: Bool { ready && ids != original }

    func start(existing: [SalesLead.Material]) {
        stored = existing
        original = ids
        refreshInbox()
    }

    func refreshInbox() { pending = (try? SharedLeadPacket.pending()) ?? [] }

    func connect(_ client: NativeClient) async {
        guard !ready, client.available else { return }
        do {
            let reply = try await client.request("leadIntake", ["action": "status"])
            try Task.checkCancellation()
            guard reply.ok, let status = reply.intake, (status.intakeVersion ?? 0) >= 2 else {
                message = reply.status == 403 ? "当前账号只能手填。" : "请升级工作台后识别跟进材料，仍可手动填写。"
                return
            }
            ai = status.aiReady == true
            ready = true
            message = ""
        } catch { if !Task.isCancelled { message = "材料服务暂不可用，仍可手动填写。" } }
    }

    func resetReview() {
        review = nil
        message = ""
    }

    func stop() {
        generation = UUID()
        job?.cancel()
        job = nil
        processing = ""
    }

    func begin(_ status: String, _ body: @escaping @MainActor () async throws -> Void) {
        guard !running else { return }
        let key = UUID()
        generation = key
        processing = status
        message = ""
        job = Task {
            defer { if generation == key { processing = ""; job = nil } }
            do { try await body() }
            catch {
                guard generation == key else { return }
                message = (error as? LeadInputError)?.errorDescription ?? (error as? WorkspaceLoadError)?.message
                    ?? "暂未处理，请核对文件和网络后重试。"
            }
        }
    }

    private func stage(_ packet: SharedLeadPacket) throws {
        try Task.checkCancellation()
        var copy = SharedLeadPacket(text: text, files: selected)
        try copy.append(packet.text)
        for file in packet.files { try copy.add(file) }
        guard copy.files.count + stored.count <= 8 else { throw LeadInputError.tooMany }
        let size = stored.reduce(0) { $0 + ($1.size ?? 0) } + copy.files.reduce(0) { $0 + $1.bytes.count }
        guard size <= 3 * LeadInputFile.limit else { throw LeadInputError.total }
        resetReview()
        text = copy.text
        selected = copy.files
    }

    func importPacket(_ id: UUID) {
        begin("正在导入本机分享…") { [self] in
            let packet = try await Task.detached { try SharedLeadPacket.load(id) }.value
            try stage(packet)
            SharedLeadPacket.discard(id)
            refreshInbox()
        }
    }

    func importPhotos(_ selection: [PhotosPickerItem]) {
        guard !selection.isEmpty else { return }
        begin("正在读取照片…") { [self] in
            var packet = SharedLeadPacket()
            for (index, item) in selection.enumerated() {
                try Task.checkCancellation()
                guard let data = try await item.loadTransferable(type: Data.self) else { throw LeadInputError.unavailable }
                let name = "客户截图-\(count + index + 1)"
                try packet.add(try await Task.detached { try LeadInputFile.photo(data, name: name) }.value)
            }
            try stage(packet)
        }
    }

    func importFiles(_ urls: [URL]) {
        guard !urls.isEmpty else { return }
        begin("正在读取文件…") { [self] in
            guard urls.count + count <= 8 else { throw LeadInputError.tooMany }
            let packet = try await Task.detached {
                var result = SharedLeadPacket()
                for url in urls {
                    let scoped = url.startAccessingSecurityScopedResource()
                    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                    try result.add(LeadInputFile.read(url))
                }
                return result
            }.value
            try stage(packet)
        }
    }

    func camera(_ photo: UIImage) {
        begin("正在准备图片…") { [self] in
            guard let data = photo.jpegData(compressionQuality: 0.90) else { throw LeadInputError.unavailable }
            let file = try await Task.detached { try LeadInputFile.photo(data, name: "现场照片") }.value
            try stage(SharedLeadPacket(files: [file]))
        }
    }

    func paste() {
        // Only entered on a tap. Never poll the pasteboard when entering a screen.
        if let value = UIPasteboard.general.string, !value.isEmpty {
            do { try stage(SharedLeadPacket(text: value)) }
            catch { message = error.localizedDescription }
        } else if let image = UIPasteboard.general.image { camera(image) }
        else { message = "剪贴板没有可用文字或图片。也可直接在文字框内粘贴。" }
    }

    enum Action: String, Identifiable {
        case upload = "仅上传原件", local = "工作室内提取", model = "豆包识别"
        var id: String { rawValue }
    }

    func run(_ mode: Action, _ client: NativeClient) {
        guard !running else { return }
        guard ready, client.available, mode != .model || ai else { message = "材料服务暂不可用，请重新连接。"; return }
        guard hasInput, text.utf16.count <= 16000 else { message = "请添加材料，聊天记录最多 16000 字。"; return }
        let sourceText = text
        resetReview()
        begin("正在准备材料…") { [self] in
            let total = selected.count
            while let first = selected.first {
                try Task.checkCancellation()
                processing = "上传到内部云盘 · \(total - selected.count + 1)/\(total)"
                let reply = try await client.request("leadIntake", ["action": "upload", "confirmed": true,
                    "name": first.name, "content": first.bytes.base64EncodedString()])
                try Task.checkCancellation()
                guard reply.ok, let file = reply.intake?.file, file.size == first.bytes.count else {
                    throw WorkspaceLoadError(message: reply.error.isEmpty ? "未确认上传，请先核对内部云盘。" : reply.error)
                }
                stored.append(file)
                selected.removeFirst()
            }
            if mode == .upload {
                message = "已放入工作室内部云盘，保存后关联本次记录。"
                return
            }
            processing = mode == .model ? "豆包正在整理沟通…" : "正在提取可读文字…"
            let result = try await client.request("leadIntake", ["action": "recognize", "materialIds": ids,
                "text": sourceText, "allowAI": mode == .model, "confirmed": true])
            try Task.checkCancellation()
            guard sourceText == text else { message = "文字已变化，请重新识别。"; return }
            guard result.ok, let intake = result.intake, (intake.intakeVersion ?? 0) >= 2 else {
                throw WorkspaceLoadError(message: result.error.isEmpty ? "识别未完成，请重试或手填。" : result.error)
            }
            review = intake
        }
    }
}

@MainActor
struct SharedLeadNotice: View {
    let open: () -> Void
    @Environment(\.scenePhase) private var phase
    @State private var count = 0
    var body: some View {
        Group {
            if count > 0 {
                Button(action: open) {
                    HStack {
                        Label("\(count) 组分享待导入", systemImage: "tray.and.arrow.down")
                        Spacer()
                        Text("记线索或跟进").font(.subheadline)
                        Image(systemName: "chevron.right")
                    }
                    .padding(.horizontal, 20).frame(minHeight: 48).background(.thinMaterial)
                }.accessibilityIdentifier("lead-inbox-notice")
            } else { Color.clear.frame(height: 0) }
        }
        .task(id: phase) {
            if phase == .active { count = (try? SharedLeadPacket.pending().count) ?? 0 }
        }
        .onReceive(NotificationCenter.default.publisher(for: .leadInboxUpdated)) { _ in
            count = (try? SharedLeadPacket.pending().count) ?? 0
        }
    }
}

extension Notification.Name { static let leadInboxUpdated = Notification.Name("Biin.LeadInboxUpdated") }

@MainActor
struct LeadMaterialPanel: View {
    @ObservedObject var intake: LeadIntake
    let client: NativeClient
    let follow: Bool
    @Environment(\.scenePhase) private var phase
    @State private var photos: [PhotosPickerItem] = []
    @State private var files = false
    @State private var camera = false
    @State private var typing = false
    @FocusState private var editingChat: Bool
    @State private var choice: LeadIntake.Action?
    @State private var removeShare: UUID?

    var body: some View {
        Section {
            if !intake.ready {
                if !intake.message.isEmpty {
                    Text(intake.message).font(.footnote)
                    Button("重新连接") { Task { await intake.connect(client) } }
                } else { ProgressView("正在连接材料服务…") }
            } else {
                ForEach(intake.pending) { entry in
                    HStack {
                        VStack(alignment: .leading) {
                            Label("本机分享 · \(entry.count) 份文件" + (entry.hasText ? " 和文字" : ""), systemImage: "tray")
                                .font(.subheadline.weight(.semibold))
                            Text(entry.date, style: .time).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button("导入") { intake.importPacket(entry.id) }.frame(minHeight: 44)
                        Button(role: .destructive) { removeShare = entry.id } label: {
                            Image(systemName: "trash").frame(width: 44, height: 44)
                        }.accessibilityLabel("移除本机分享")
                    }.buttonStyle(.borderless)
                }
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Label(follow ? "整理本次沟通" : "从客户材料开始", systemImage: "sparkles")
                            .font(.headline)
                        Spacer()
                        if intake.count > 0 { Text("\(intake.count)/8").font(.caption.monospacedDigit()) }
                    }
                    HStack(alignment: .top, spacing: 6) {
                        PhotosPicker(selection: $photos, maxSelectionCount: max(1, 8 - intake.count),
                                     selectionBehavior: .ordered, matching: .images) { tile("截图", "photo.on.rectangle") }
                            .disabled(intake.count >= 8)
                        Button { files = true } label: { tile("文件", "doc") }.disabled(intake.count >= 8)
                        if UIImagePickerController.isSourceTypeAvailable(.camera) {
                            Button { camera = true } label: { tile("拍照", "camera") }.disabled(intake.count >= 8)
                        }
                        Button { typing = true; intake.paste() } label: { tile("粘贴", "doc.on.clipboard") }
                    }.buttonStyle(.borderless)
                    if typing || !intake.text.isEmpty {
                        TextField("粘贴聊天记录或输入需求", text: Binding(get: { intake.text }, set: {
                            guard intake.text != $0 else { return }
                            intake.resetReview()
                            intake.text = $0
                        }), axis: .vertical).lineLimit(3...9).focused($editingChat).accessibilityIdentifier("lead-material-text")
                            .padding(12).background(Color(uiColor: .systemBackground), in: RoundedRectangle(cornerRadius: 14))
                        HStack {
                            Text("\(intake.text.utf16.count) / 16,000").monospacedDigit()
                                .foregroundStyle(intake.text.utf16.count > 16000 ? Color.red : .secondary)
                            Spacer()
                            Button("清空文字") { intake.resetReview(); intake.text = ""; typing = false }
                                .buttonStyle(.borderless).frame(minHeight: 44)
                        }.font(.footnote)
                    } else {
                        Button("输入聊天记录 · 支持 Word 和 PDF") { typing = true }
                            .buttonStyle(.borderless).font(.footnote).frame(minHeight: 44)
                            .accessibilityIdentifier("lead-material-type")
                    }
                }
                .padding(.vertical, 4)
                .listRowBackground(LinearGradient(colors: [Color.blue.opacity(0.10), Color.indigo.opacity(0.07), Color.mint.opacity(0.08)],
                                                  startPoint: .topLeading, endPoint: .bottomTrailing))
                ForEach(intake.stored) { file in
                    HStack {
                        LeadFileLink(client: client, file: file)
                        Spacer()
                        remove(file.name) {
                            intake.stored.removeAll { $0.id == file.id }
                            intake.message = "仅移出本次记录，内部云盘仍保留原件。"
                        }
                    }.buttonStyle(.borderless)
                }
                ForEach(intake.selected) { file in
                    HStack(spacing: 12) {
                        Image(systemName: "doc.badge.clock").foregroundStyle(Color.accentColor)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(file.name).font(.subheadline).lineLimit(2)
                            Text("仅本机 · " + ByteCountFormatter.string(fromByteCount: Int64(file.bytes.count), countStyle: .file))
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        remove(file.name) { intake.selected.removeAll { $0.id == file.id } }
                    }.buttonStyle(.borderless)
                }
                if intake.running { ProgressView(intake.processing) }
                else if intake.review != nil {
                    HStack {
                        Label("已提取，请核对下方建议", systemImage: "checkmark.circle").font(.subheadline.weight(.medium))
                        Spacer()
                        Button("重新识别") { intake.resetReview() }.buttonStyle(.borderless).frame(minHeight: 44)
                    }
                } else if intake.hasInput { actions }
                if !intake.message.isEmpty { Text(intake.message).font(.footnote).foregroundStyle(.secondary) }
            }
        }
        .disabled(intake.running)
        .onChange(of: photos) { _, new in
            guard !new.isEmpty else { return }
            intake.importPhotos(new)
            photos = []
        }
        .fileImporter(isPresented: $files, allowedContentTypes: LeadInputFile.types, allowsMultipleSelection: true) { result in
            switch result {
            case .success(let urls): intake.importFiles(urls)
            case .failure: intake.message = "文件未能读取，请重新选择。"
            }
        }
        .fullScreenCover(isPresented: $camera) {
            LeadCamera { photo in camera = false; if let photo { intake.camera(photo) } }.ignoresSafeArea()
        }
        .confirmationDialog("移除这组本机分享？", isPresented: Binding(get: { removeShare != nil },
            set: { if !$0 { removeShare = nil } }), titleVisibility: .visible, presenting: removeShare) { id in
            Button("移除", role: .destructive) { SharedLeadPacket.discard(id); intake.refreshInbox() }
            Button("取消", role: .cancel) {}
        }
        .alert("确认处理所选材料？", isPresented: Binding(get: { choice != nil },
               set: { if !$0 { choice = nil } }), presenting: choice) { mode in
            Button("取消", role: .cancel) {}
            Button(mode.rawValue) { intake.run(mode, client) }
        } message: { mode in
            Text((intake.unstored ? "文件将上传到当前工作室的内部云盘，取消填表不会删除原件。\n" : "") +
                 (mode == .model ? "将所选内容和聊天文字交由工作室配置的豆包处理，可能消耗额度。请确认有权使用。" :
                    mode == .local ? "只在工作室服务器提取可读文字，不会调用豆包。" : "保存后才会关联到这次记录。"))
        }
        .task(id: client.available) { await intake.connect(client) }
        .onChange(of: phase) { _, new in if new == .active { intake.refreshInbox() } }
        .onChange(of: intake.pending.map(\.id)) { _, _ in NotificationCenter.default.post(name: .leadInboxUpdated, object: nil) }
    }

    nonisolated private func tile(_ name: String, _ image: String) -> some View {
        VStack(spacing: 7) {
            Image(systemName: image).font(.title3)
            Text(name).font(.footnote.weight(.medium))
        }.frame(maxWidth: .infinity, minHeight: 66)
            .background(.background.opacity(0.78), in: RoundedRectangle(cornerRadius: 14))
            .accessibilityElement(children: .combine)
    }

    private func remove(_ name: String, action: @escaping () -> Void) -> some View {
        Button { intake.resetReview(); action() } label: {
            Image(systemName: "minus.circle").frame(width: 44, height: 44)
        }.accessibilityLabel("移出" + name)
    }

    private var actions: some View {
        HStack {
            Button {
                editingChat = false
                let mode: LeadIntake.Action = intake.ai ? .model : .local
                if intake.unstored || intake.ai { choice = mode } else { intake.run(mode, client) }
            } label: {
                Label(intake.ai ? "豆包识别" : "提取可读文字", systemImage: "sparkles").frame(maxWidth: .infinity, minHeight: 36)
            }.buttonStyle(.borderedProminent).accessibilityIdentifier("lead-material-recognize")
            if intake.ai || intake.unstored {
                Menu {
                    if intake.ai { Button("仅在工作室提取文字") { choice = .local } }
                    if intake.unstored { Button("仅上传，不识别") { choice = .upload } }
                } label: {
                    Image(systemName: "ellipsis.circle").frame(width: 44, height: 44)
                }.accessibilityLabel("其他材料处理方式")
            }
        }.disabled(intake.text.utf16.count > 16000)
    }
}

private struct LeadCamera: UIViewControllerRepresentable {
    let done: (UIImage?) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(done) }
    func makeUIViewController(context: Context) -> UIImagePickerController {
        let controller = UIImagePickerController()
        controller.sourceType = .camera
        controller.delegate = context.coordinator
        return controller
    }
    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}
    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let done: (UIImage?) -> Void
        init(_ done: @escaping (UIImage?) -> Void) { self.done = done }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { done(nil) }
        func imagePickerController(_ picker: UIImagePickerController,
                                   didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            done(info[.originalImage] as? UIImage)
        }
    }
}

@MainActor
struct LeadFileLink: View {
    let client: NativeClient
    let file: SalesLead.Material
    @State private var reading = false
    @State private var issue = false
    @State private var url: URL?
    @State private var directory: URL?

    var body: some View {
        Button {
            reading = true
        } label: {
            if reading { ProgressView("读取中…") }
            else { Label(file.name, systemImage: "doc.text").lineLimit(2).frame(minHeight: 44) }
        }.disabled(reading).buttonStyle(.borderless)
            .task(id: reading) { if reading { await preview() } }
            .quickLookPreview($url)
            .onChange(of: url) { _, new in if new == nil { clear() } }
            .onDisappear { clear() }
            .alert("原件暂时无法打开，请刷新线索。", isPresented: $issue) { Button("知道了") {} }
    }

    private func clear() {
        if let directory { try? FileManager.default.removeItem(at: directory) }
        directory = nil
    }

    private func preview() async {
        defer { reading = false }
        guard let size = file.size, (1...LeadInputFile.limit).contains(size) else { issue = true; return }
        do {
            var data = Data()
            while data.count < size {
                let reply = try await client.request("leadIntake", ["action": "preview", "id": file.id,
                    "offset": data.count, "size": size])
                try Task.checkCancellation()
                guard reply.ok, let encoded = reply.base64, let chunk = Data(base64Encoded: encoded),
                      !chunk.isEmpty, data.count + chunk.count <= size else { throw LeadInputError.unavailable }
                data.append(chunk)
            }
            let value = try LeadInputFile(name: file.name, data: data)
            let root = FileManager.default.temporaryDirectory.appendingPathComponent("lead-" + UUID().uuidString, isDirectory: true)
            try FileManager.default.createDirectory(at: root, withIntermediateDirectories: false, attributes: [.protectionKey: FileProtectionType.complete])
            directory = root
            let target = root.appendingPathComponent(value.name)
            try data.write(to: target, options: .completeFileProtection)
            url = target
        } catch { clear(); if !Task.isCancelled { issue = true } }
    }
}

@MainActor
struct LeadSuggestionPanel: View {
    let result: LeadRecognition
    let follow, canMatch: Bool
    let categories: [SalesLead.Option]
    @Binding var draft: [String: String]
    let choose: (LeadRecognition.Match) -> Void
    @State private var applied = false

    struct Suggestion: Identifiable {
        let id, label, value, display: String
    }
    private func field(_ key: String, _ label: String, _ raw: String?, _ display: String? = nil) -> Suggestion? {
        guard let raw, !raw.isEmpty else { return nil }
        return Suggestion(id: key, label: label, value: raw, display: display ?? raw)
    }
    private var values: [Suggestion] {
        let d = result.draft
        let f = result.follow
        var rows = [field("company", "客户", d?.company), field("person", "联系人", d?.person),
                    field("contact", "联系方式", d?.contact)]
        if follow {
            rows.insert(field("note", "沟通记录", f?.note ?? d?.notes), at: 0)
            rows += [field("phase", "阶段", f?.phase, LeadPhase(rawValue: f?.phase ?? "")?.title), field("next", "下一步", f?.next)]
        } else {
            rows.insert(field("title", "需求", d?.title), at: 0)
            rows.append(field("source", "来源", d?.source))
            if let category = categories.first(where: { $0.id == d?.categoryId }) {
                rows.append(field("categoryId", "业务类型", category.id, category.name))
            }
            if let cents = d?.expectedCents {
                let number = String(format: "%lld.%02d", Int64(cents / 100), cents % 100)
                rows.append(field("amount", "预估金额", number, "¥ " + number))
            }
            rows.append(field("notes", "备注", d?.notes))
        }
        rows.append(field("followUpDate", "下次跟进", f?.followUpDate))
        return rows.compactMap { $0 }
    }

    var body: some View {
        if canMatch, let matches = result.matches, !matches.isEmpty {
            Section {
                ForEach(matches) { match in
                    VStack(alignment: .leading, spacing: 7) {
                        Text(match.title).font(.headline)
                        Text([match.company == match.title ? "" : match.company, match.reason].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.footnote).foregroundStyle(.secondary)
                        if match.type == "lead" {
                            HStack {
                                LeadBadge(stage: match.phase ?? "brief")
                                Spacer()
                                Button("追加跟进") { choose(match) }.buttonStyle(.bordered)
                                    .accessibilityIdentifier("lead-append-match")
                            }
                        } else {
                            Button("使用客户名称") { draft["company"] = match.company }.buttonStyle(.bordered)
                        }
                    }.padding(.vertical, 5)
                }
            } header: { Text("可能已有记录") } footer: { Text("不选就继续新建。追加跟进不会修改已有报价或合并线索。") }
        }
        Section {
            ForEach(values) { value in
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(value.label).font(.caption).foregroundStyle(.secondary)
                        Text(value.display).font(.subheadline).textSelection(.enabled)
                    }
                    Spacer()
                    let same = draft[value.id] == value.value
                    Button(same ? "已填" : "采用") { draft[value.id] = value.value }
                        .buttonStyle(.borderless).disabled(same).frame(minWidth: 44, minHeight: 44)
                        .accessibilityLabel((same ? "已填" : "采用") + value.label)
                }
            }
            if !values.isEmpty {
                Button {
                    for value in values where (draft[value.id] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        draft[value.id] = value.value
                    }
                    applied = true
                } label: {
                    Label(applied ? "已填空白项 · 可逐项调整" : "填入空白项", systemImage: "text.badge.checkmark")
                        .frame(minHeight: 44)
                }.accessibilityIdentifier("lead-fill-empty")
            }
            if let notes = result.warnings, !notes.isEmpty {
                Text(notes.joined(separator: "\n")).font(.footnote).foregroundStyle(.secondary)
            }
            if let advice = result.guide {
                DisclosureGroup("沟通建议与回复草稿") {
                    ForEach(Array((advice.nextSteps ?? []).enumerated()), id: \.offset) { _, step in Text(step).font(.subheadline) }
                    if let reply = advice.reply, !reply.isEmpty {
                        Text(reply).textSelection(.enabled).font(.subheadline)
                        Button("复制回复") { UIPasteboard.general.string = reply }
                    }
                }
            }
        } header: {
            Text("核对建议 · " + (result.source ?? "工作室"))
        } footer: {
            Text("只填空白项会保留已填内容。要更新阶段或日期，请在对应项点「采用」。")
        }
    }
}
