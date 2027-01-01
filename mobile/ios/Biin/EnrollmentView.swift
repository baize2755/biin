import SwiftUI
import PhotosUI
import StoreKit
import ImageIO
import UniformTypeIdentifiers

@MainActor
private extension NativeClient {
    func enroll(_ action: String, _ values: [String: Any] = [:]) async throws -> WorkspaceReply {
        var input = values
        input["platform"] = "ios"
        input["action"] = action
        let result = try await request("enroll", input)
        guard result.ok else { throw WorkspaceLoadError(message: result.error) }
        return result
    }
}

// An app can exit after activation succeeds and before finish() completes.
// Check only locally pending transactions, without asking members to buy again.
@MainActor
enum DeliveredPurchase {
    static func reconcile(_ client: NativeClient) async {
        var settled: EnrollmentOrder?
        for await result in StoreKit.Transaction.unfinished {
            guard !Task.isCancelled, client.available else { return }
            guard case let .verified(item) = result, item.productType == .nonRenewable,
                  item.revocationDate == nil, let account = item.appAccountToken else { continue }
            if settled == nil { settled = try? await client.enroll("delivered").enrollmentOrder }
            guard let settled else { return }
            if settled.account == account, settled.productId == item.productID,
               item.environment == (settled.sandbox == true ? .sandbox : .production) {
                await item.finish()
                return
            }
        }
    }
}

@MainActor
struct SupportChannels: View {
    let client: NativeClient
    @State private var channels: ContactChannels?
    @State private var error = ""
    var body: some View {
        List {
            Section("开通咨询、合作与问题反馈") {
                if let channels {
                    SupportLinks(channels: channels)
                } else if error.isEmpty {
                    ProgressView()
                } else {
                    Text(error)
                    Button("重新加载") { Task { await load() } }
                }
            }
            Text("请勿附上证件、密码或客户账本。").font(.footnote).foregroundStyle(.secondary)
        }
        .navigationTitle("帮助与反馈")
        .task(id: client.session) { await load() }
    }

    private func load() async {
        channels = nil
        error = ""
        do { channels = try await client.enroll("support").support }
        catch { self.error = "暂未取得联系方式，请刷新核对。" }
    }
}

private struct SupportLinks: View {
    let channels: ContactChannels
    var body: some View {
        if let mail = channels.mailURL {
            Link(destination: mail) { Label(channels.email, systemImage: "envelope") }
                .frame(minHeight: 44).textSelection(.enabled)
        }
        if let feishu = channels.feishuURL {
            Link(destination: feishu) { Label("飞书咨询", systemImage: "message") }.frame(minHeight: 44)
        }
    }
}

@MainActor
struct EnrollmentView: View {
    let client: NativeClient
    let activated: () -> Void

    @Environment(\.purchase) private var purchase
    @State private var catalog: EnrollmentCatalog?
    @State private var products: [Product] = []
    @State private var currentOrder: EnrollmentOrder?
    @State private var busy = false
    @State private var issue = ""
    @State private var withdraw = false
    @State private var cancelling: PendingMerchantOrder?
    @State private var showingApplication = false
    @State private var alive = false

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            introduction
            if let catalog {
                options(catalog)
                DisclosureGroup("咨询与反馈") {
                    SupportLinks(channels: catalog.support)
                }
            }
            if busy { ProgressView("正在核对…") }
            if !issue.isEmpty {
                Text(issue).font(.subheadline).foregroundStyle(.secondary)
                Button("刷新进度") { run { try await load() } }.frame(minHeight: 44)
            }
        }
        .disabled(busy)
        .task {
            alive = true
            await perform { try await load() }
            for await result in StoreKit.Transaction.updates {
                guard !Task.isCancelled, let order = currentOrder else { continue }
                if let record = verified(result, order) {
                    await perform { try await deliver(record, order) }
                }
            }
        }
        .onDisappear { alive = false }
        .alert("取消未付款订单？", isPresented: Binding(
            get: { cancelling != nil }, set: { if !$0 { cancelling = nil } }
        ), presenting: cancelling) { target in
            Button("确认取消", role: .destructive) {
                run {
                    guard currentOrder?.id == target.id else { try await load(); return }
                    let reply = try await client.enroll("cancel", target.payload)
                    try await load()
                    issue = target.outcome(reply)
                }
            }
            Button("保留订单", role: .cancel) {}
        } message: { target in Text(target.message) }
        .confirmationDialog("撤回申请后需重新提交资料。", isPresented: $withdraw, titleVisibility: .visible) {
            Button("撤回申请", role: .destructive) {
                run { try await load(using: "withdraw") }
            }
        }
        .sheet(isPresented: $showingApplication) {
            IdentityApplication(client: client, ocr: catalog?.ocr == true) { next in
                showingApplication = false
                catalog = next
            }
        }
    }

    private var introduction: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("影视与广告制作").font(.caption.bold()).foregroundStyle(Color.accentColor)
                    Text("把专长带进\n下一部作品").font(.title2.bold()).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                Image("NetworkLinks").resizable().scaledToFit().frame(width: 96, height: 96).accessibilityHidden(true)
            }
            point("magnifyingglass", "找人", "按城市和服务找摄影、剪辑或调色伙伴")
            point("person.crop.rectangle", "接单", "展示作品方向和报价，让制片人找到你")
            point("film.stack", "合作", "双方确认委托、档期和交付内容")
            Text("账本和其他项目保留在自己的工作台。").font(.footnote).foregroundStyle(.secondary)
        }
        .padding(20).frame(maxWidth: .infinity, alignment: .leading)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 24))
    }

    private func point(_ symbol: String, _ title: String, _ detail: String) -> some View {
        HStack(spacing: 14) {
            Image(systemName: symbol).font(.headline).frame(width: 40, height: 40)
                .foregroundStyle(.indigo).background(.indigo.opacity(0.1), in: Circle()).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.headline)
                Text(detail).font(.subheadline).foregroundStyle(.secondary)
            }
        }
    }

    @ViewBuilder
    private func options(_ catalog: EnrollmentCatalog) -> some View {
        let state = catalog.application?.status ?? ""
        if let application = catalog.application {
            Text(application.name).font(.title3.bold())
        }
        if state == "paid" || state == "joined" {
            Text("继续领取柏应号，无需再次付款。")
            primary("完成开通") { run { try await activate() } }
        } else if let order = currentOrder {
            pending(order, catalog)
        } else if state == "review" {
            Text("身份资料审核中。审核通过后回到这里继续。")
            primary("刷新进度") { run { try await load() } }
        } else if state == "ordered" {
            Text("尚有未完成的订单，请联系运营方核对。")
        } else if catalog.mode == "invite" {
            Text("目前通过邀请加入。请向邀请人索取完整邀请链接。")
        } else {
            if state == "rejected" {
                Text("需补充资料  " + (catalog.application?.reason ?? "")).foregroundStyle(.secondary)
            }
            if catalog.mode == "paid" {
                prices(catalog, approved: state == "approved")
            } else if catalog.mode == "free" {
                Text("免费加入").font(.headline)
                if state == "approved" {
                    primary("开通并领取柏应号") { run { try await activate() } }
                } else { applicationButton }
            }
        }
        if ["review", "rejected", "approved"].contains(state) && currentOrder == nil {
            Button("撤回申请", role: .destructive) { withdraw = true }.frame(minHeight: 44)
        }
    }

    private var applicationButton: some View {
        primary("选择身份，申请加入") { showingApplication = true }
    }

    private func primary(_ text: String, action: @escaping () -> Void) -> some View {
        Button(action: action) { Text(text).font(.headline).frame(maxWidth: .infinity, minHeight: 28) }
            .modifier(PrimarySaveStyle())
    }

    private func product(_ plan: EnrollmentPlan) -> Product? {
        products.first { $0.id == plan.productId && $0.type == .nonRenewable &&
            $0.priceFormatStyle.currencyCode == "CNY" && $0.price * 100 == Decimal(plan.amountCents) }
    }

    @ViewBuilder
    private func prices(_ catalog: EnrollmentCatalog, approved: Bool) -> some View {
        Text("开通方案").font(.headline)
        Text("审核后通过 App Store 一次支付，不自动续费。").font(.footnote).foregroundStyle(.secondary)
        ForEach(catalog.plans) { plan in
            VStack(alignment: .leading, spacing: 10) {
                Text("\(plan.title) · \(plan.months) 个月").font(.headline)
                if let product = product(plan) {
                    Text(product.displayPrice).font(.title2.bold()).foregroundStyle(Color.accentColor)
                    if approved {
                        primary("购买 " + product.displayPrice) {
                            run { try await buy(plan, product, catalog) }
                        }
                    }
                } else {
                    Text("暂时无法购买，请稍后刷新。").font(.subheadline).foregroundStyle(.secondary)
                }
            }
            .padding(18).frame(maxWidth: .infinity, alignment: .leading)
            .background(.background, in: RoundedRectangle(cornerRadius: 20))
        }
        if !catalog.plans.contains(where: { product($0) != nil }) {
            if catalog.purchaseBlock == "no_channel" || !catalog.channels.contains("apple") {
                Text("运营方尚未启用 App Store 内购。").foregroundStyle(.secondary)
            } else if catalog.purchaseBlock == "no_plan" || catalog.plans.isEmpty {
                Text("暂无可购买的入网方案。").foregroundStyle(.secondary)
            } else {
                Text("未能匹配 App Store 商品或价格，请刷新或联系运营方核对。").foregroundStyle(.secondary)
            }
        } else if !approved { applicationButton }
    }

    @ViewBuilder
    private func pending(_ order: EnrollmentOrder, _ catalog: EnrollmentCatalog) -> some View {
        if order.account == nil {
            Text("请在原支付平台核对未完成订单，避免重复付款。")
            Text("订单号  " + order.id).font(.footnote).foregroundStyle(.secondary).textSelection(.enabled)
            if let target = PendingMerchantOrder(id: order.id, channel: order.channel,
                                                 platform: order.platform, wechatH5: order.wechatH5) {
                Button("取消订单", role: .destructive) { cancelling = target }.frame(minHeight: 44)
            }
        } else {
            Text("付款待确认，已购买请先恢复。").font(.headline)
            Text("订单号  " + order.id).font(.footnote).foregroundStyle(.secondary).textSelection(.enabled)
            primary("恢复购买") {
                run {
                    try await AppStore.sync()
                    if try await recover(order, history: true) == false { issue = "未找到此订单的有效购买记录。" }
                }
            }
            if let plan = catalog.plans.first(where: { $0.id == order.planId && $0.productId == order.productId &&
                $0.amountCents == order.amountCents }), let product = product(plan) {
                Button("继续原订单  " + product.displayPrice) {
                    run { try await buy(plan, product, catalog) }
                }.frame(minHeight: 44)
            }
        }
    }

    private func run(_ action: @escaping () async throws -> Void) {
        Task { await perform(action) }
    }

    private func perform(_ action: () async throws -> Void) async {
        guard alive, !busy, client.available else { return }
        busy = true
        issue = ""
        defer { busy = false }
        do { try await action() }
        catch is CancellationError { return }
        catch let problem as WorkspaceLoadError { issue = problem.message }
        catch { issue = "暂未确认结果，请刷新核对。已付款请勿重复支付。" }
    }

    private func load(using action: String = "catalog") async throws {
        let result = try await client.enroll(action)
        guard alive, let next = result.enrollment else { return }
        catalog = next
        products = []
        currentOrder = next.application?.order
        if let order = currentOrder, order.account != nil, try await recover(order, history: false) { return }
        if next.mode == "paid", next.channels.contains("apple"), !next.plans.isEmpty {
            products = try await Product.products(for: next.plans.map(\.productId).filter { !$0.isEmpty })
        }
    }

    private func buy(_ plan: EnrollmentPlan, _ product: Product, _ catalog: EnrollmentCatalog) async throws {
        let reply = try await client.enroll("order", ["planId":plan.id, "revision":catalog.revision, "channel":"apple"])
        guard alive, let order = reply.enrollmentOrder, order.matches(plan), let account = order.account,
              currentOrder == nil || currentOrder?.id == order.id && currentOrder?.account == account else {
            throw WorkspaceLoadError(message: "订单已变化，请刷新核对。")
        }
        currentOrder = order
        guard try await recover(order, history: true) == false, alive else { return }
        guard case .verified(let app) = try await AppTransaction.shared,
              app.environment == (order.sandbox == true ? .sandbox : .production), alive else {
            throw WorkspaceLoadError(message: "当前 App Store 环境与订单不匹配，已停止付款。请联系运营方。")
        }
        switch try await purchase(product, options: [.appAccountToken(account)]) {
        case .success(let result):
            guard let record = verified(result, order) else {
                throw WorkspaceLoadError(message: "交易未通过核对，请勿重复购买。")
            }
            try await deliver(record, order)
        case .pending: issue = "交易待批准，请稍后刷新。"
        case .userCancelled: issue = "已取消本次付款，可继续原订单。"
        @unknown default: issue = "购买结果待确认，请稍后核对。"
        }
    }

    private func verified(_ result: VerificationResult<StoreKit.Transaction>, _ order: EnrollmentOrder) -> StoreKit.Transaction? {
        guard case let .verified(transaction) = result, transaction.revocationDate == nil, let account = order.account,
              transaction.productID == order.productId, transaction.appAccountToken == account,
              transaction.environment == (order.sandbox == true ? .sandbox : .production) else { return nil }
        return transaction
    }

    private func recover(_ order: EnrollmentOrder, history: Bool) async throws -> Bool {
        for await result in StoreKit.Transaction.unfinished {
            if let record = verified(result, order) {
                try await deliver(record, order)
                return true
            }
        }
        if history {
            for await result in StoreKit.Transaction.all {
                if let record = verified(result, order) {
                    try await deliver(record, order)
                    return true
                }
            }
        }
        return false
    }

    private func deliver(_ transaction: StoreKit.Transaction, _ order: EnrollmentOrder) async throws {
        guard alive, currentOrder?.id == order.id else { throw CancellationError() }
        if catalog?.application?.status == "joined" {
            try await activate(transaction)
            return
        }
        let response = try await client.enroll("verify", ["orderId":order.id, "proof":["transactionId":String(transaction.id)]])
        guard response.paid == true else {
            throw WorkspaceLoadError(message: "付款待核对，切勿重复购买。")
        }
        try await activate(transaction)
    }

    private func activate(_ transaction: StoreKit.Transaction? = nil) async throws {
        guard alive, try await client.enroll("activate").connected == true else {
            throw WorkspaceLoadError(message: "开通结果待确认，请刷新核对。")
        }
        await transaction?.finish()
        activated()
    }
}

@MainActor
private struct IdentityApplication: View {
    let client: NativeClient
    let ocr: Bool
    let submitted: (EnrollmentCatalog) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @State private var kind = "personal"
    @State private var consent = false
    @State private var confirmOCR = false
    @State private var name = ""
    @State private var city = ""
    @State private var legal = ""
    @State private var image = ""
    @State private var photo: PhotosPickerItem?
    @State private var issue = ""
    @State private var busy = false
    @State private var decoding = false

    var body: some View {
        NavigationStack {
            Form {
                Section("加入身份") {
                    Picker("身份", selection: $kind) {
                        Text("个人").tag("personal")
                        Text("企业").tag("company")
                    }.pickerStyle(.segmented)
                    TextField("公开名称", text: $name)
                    TextField("城市（选填）", text: $city)
                    Text("协作伙伴可见名称、身份类别与城市。").font(.footnote).foregroundStyle(.secondary)
                }
                Section("身份审核") {
                    PhotosPicker(selection: $photo, matching: .images) {
                        Label(kind == "personal" ? "选择身份证人像面" : "选择营业执照", systemImage: "photo")
                    }
                    if decoding { ProgressView("正在处理照片…") }
                    if !image.isEmpty { Label("照片已就绪", systemImage: "checkmark.circle").foregroundStyle(.teal) }
                    TextField(kind == "personal" ? "身份证姓名" : "企业全称", text: $legal)
                        .autocorrectionDisabled().privacySensitive()
                    Toggle("同意经当前工作台向柏应中台提交证件照片和证件名称，仅供身份审核。审核后删除证件。", isOn: $consent)
                        .font(.footnote)
                    if ocr {
                        Button("识别并填入证件名称") { confirmOCR = true }
                            .disabled(image.isEmpty || !consent || decoding)
                        Text("点击识别会将照片发送给中台配置的识别服务，也可手填。")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
                if !issue.isEmpty { Text(issue).font(.subheadline) }
                if busy { ProgressView() }
                Button("提交身份审核") { submit(recognize: false) }
                    .disabled(image.isEmpty || !consent || decoding || clean(name).isEmpty || clean(legal).isEmpty)
            }
            .disabled(busy)
            .navigationTitle("申请加入")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() }.disabled(busy) }
            }
            .overlay { if phase != .active { Color(uiColor: .systemBackground).ignoresSafeArea() } }
            .interactiveDismissDisabled(busy)
            .alert("同意本次自动识别？", isPresented: $confirmOCR) {
                Button("取消", role: .cancel) {}
                Button("同意并识别") { submit(recognize: true) }
            } message: {
                Text("照片将经工作台和柏应中台发送至识别服务。取消后可直接手填。")
            }
            .onChange(of: kind) { _, _ in
                photo = nil
                image = ""
                legal = ""
                consent = false
                issue = ""
            }
            .task(id: photo) {
                image = ""
                legal = ""
                decoding = false
                guard let photo else { return }
                issue = ""
                decoding = true
                let data = try? await photo.loadTransferable(type: Data.self)
                let encoded = await Self.compress(data)
                guard !Task.isCancelled else { return }
                decoding = false
                image = encoded
                if image.isEmpty { issue = "无法读取照片，请换一张清晰图片。" }
            }
            .onDisappear { image = ""; legal = ""; photo = nil }
        }
    }

    private func clean(_ value: String) -> String { value.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func submit(recognize: Bool) {
        guard consent, !busy, !decoding, !image.isEmpty else { return }
        var values: [String:Any] = ["image":image, "identityType":kind, "consent":true]
        if !recognize {
            guard clean(name).utf16.count <= 50, clean(city).utf16.count <= 40, clean(legal).utf16.count <= 100 else {
                issue = "公开名称最多 50 字，城市最多 40 字，证件名称最多 100 字。"
                return
            }
            values["legalName"] = clean(legal)
            values["name"] = clean(name)
            values["city"] = clean(city)
        }
        busy = true
        issue = ""
        Task {
            defer { busy = false }
            do {
                let result = try await client.enroll(recognize ? "recognize" : "apply", values)
                if recognize {
                    if let recognized = result.recognizedName, !recognized.isEmpty {
                        legal = recognized
                        issue = "已填入证件名称，请核对。"
                    } else { issue = "未能识别，请手动填写。" }
                } else if let next = result.enrollment {
                    submitted(next)
                } else { issue = "暂未确认结果，请刷新核对。" }
            } catch { issue = error.localizedDescription }
        }
    }

    // Render a fresh JPEG. Source EXIF, location and filenames stay on device.
    nonisolated private static func compress(_ image: Data?) async -> String {
        let settings: [CFString:Any] = [kCGImageSourceCreateThumbnailFromImageAlways:true,
            kCGImageSourceCreateThumbnailWithTransform:true, kCGImageSourceThumbnailMaxPixelSize:2048]
        guard let image, image.count <= 16 * 1024 * 1024,
              let source = CGImageSourceCreateWithData(image as CFData, nil),
              let scaled = CGImageSourceCreateThumbnailAtIndex(source, 0, settings as CFDictionary) else { return "" }
        for quality in [0.90, 0.76, 0.62, 0.48] {
            let buffer = NSMutableData()
            guard let target = CGImageDestinationCreateWithData(buffer as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil) else { continue }
            CGImageDestinationAddImage(target, scaled, [kCGImageDestinationLossyCompressionQuality:quality] as CFDictionary)
            if CGImageDestinationFinalize(target), buffer.length <= 1_572_864 {
                return "data:image/jpeg;base64," + (buffer as Data).base64EncodedString()
            }
        }
        return ""
    }
}
