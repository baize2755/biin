import SwiftUI
import StoreKit

@MainActor
struct ServiceBillingView: View {
    let client: NativeClient
    @Environment(\.purchase) private var purchase
    @State private var wallet: CreditWallet?
    @State private var products: [Product] = []
    @State private var alive = false
    @State private var busy = false
    @State private var issue = ""
    @State private var page = 0
    @State private var accept = false
    @State private var selected: CreditPlan?
    @State private var cancelling: PendingMerchantOrder?

    var body: some View {
        List {
            if busy { ProgressView("正在核对…") }
            if !issue.isEmpty { Text(issue).font(.subheadline).foregroundStyle(.secondary) }
            if let wallet {
                overview(wallet)
                purchaseOptions(wallet)
                history(wallet)
            }
        }
        .privacySensitive()
        .disabled(busy)
        .navigationTitle("服务点与订单")
        .alert("取消未付款订单？", isPresented: Binding(
            get: { cancelling != nil }, set: { if !$0 { cancelling = nil } }
        ), presenting: cancelling) { target in
            Button("确认取消", role: .destructive) {
                Task {
                    await perform {
                        guard let data = wallet, data.pending?.id == target.id else { try await refresh(page); return }
                        let reply = try await send("cancel", target.payload, code: data.code)
                        try await refresh(page)
                        issue = target.outcome(reply)
                    }
                }
            }
            Button("保留订单", role: .cancel) {}
        } message: { target in Text(target.message) }
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                WorkspaceGuide(topic: .billing, client: nil)
                Button {
                    Task { await perform { try await refresh(page) } }
                } label: { Image(systemName: "arrow.clockwise") }
                    .accessibilityLabel("刷新并核对交易").disabled(busy)
            }
        }
        .task(id: client.session) {
            alive = true
            await perform { try await refresh(0) }
            for await result in StoreKit.Transaction.updates {
                guard !Task.isCancelled, let wallet, matching(result, wallet.recoverable) != nil else { continue }
                await perform { try await refresh(page) }
            }
        }
        .onDisappear { alive = false; wallet = nil; products = []; selected = nil; accept = false }
        .confirmationDialog("确认按当前标准使用工作室服务点？", isPresented: $accept, titleVisibility: .visible) {
            if let wallet {
                Button("确认计费") {
                    Task {
                        await perform {
                            _ = try await send("accept", ["confirmed":true, "revision":wallet.revision], code:wallet.code)
                            try await refresh(0)
                        }
                    }
                }
            }
        }
        .alert("购买服务点？", isPresented: Binding(
            get: { selected != nil }, set: { if !$0 { selected = nil } }
        ), presenting: selected) { plan in
            Button("确认购买") {
                guard let wallet, let item = product(plan) else { return }
                Task { await perform { try await buy(plan, item, wallet) } }
            }
            Button("取消", role: .cancel) {}
        } message: { plan in
            let price = product(plan)?.displayPrice ?? ""
            Text("柏应号 \(wallet?.code ?? "") · \(plan.points) 点 · \(price)\n确认本页计费标准。服务点不过期，不能提现。")
        }
    }

    @ViewBuilder private func overview(_ data: CreditWallet) -> some View {
        Section {
            VStack(alignment:.leading, spacing:8) {
                Text("柏应号 \(data.code)  ·  可用服务点").foregroundStyle(.secondary)
                Text(data.balance.formatted()).font(.largeTitle.bold()).monospacedDigit()
                    .foregroundStyle(LinearGradient(colors:[.blue, .indigo], startPoint:.leading, endPoint:.trailing))
                if data.held > 0 { Text("调用中预留 \(data.held) 点").font(.footnote) }
            }.padding(.vertical, 6)
            if data.paidAccess {
                Text("免费服务可直接使用。收费项目按成功调用扣点，一个任务可能调用多次。缓存与自有凭据不扣点。")
                    .font(.footnote).foregroundStyle(.secondary)
            }
        }
        Section("计费标准") {
            ForEach(data.rates, id:\.label) { row in
                LabeledContent(row.label, value: row.value)
            }
            if data.paidAccess && !data.accepted {
                Button("确认计费标准") { accept = true }
            }
        }
    }

    @ViewBuilder private func purchaseOptions(_ data: CreditWallet) -> some View {
        if data.pending == nil && !data.paidAccess {
            Section("购买服务点") {
                Text(data.purchaseHint).font(.subheadline).foregroundStyle(.secondary)
            }
        } else {
            Section(data.pending == nil ? "购买服务点" : "待确认订单") {
                if let pending = data.pending {
                    Text(pending.id).font(.caption).textSelection(.enabled)
                    if let target = PendingMerchantOrder(id: pending.id, channel: pending.channel,
                                                         platform: pending.platform, wechatH5: pending.wechatH5) {
                        Button("取消订单", role: .destructive) { cancelling = target }.frame(minHeight: 44)
                    }
                    Text("已付款请刷新核对，勿重复购买。").font(.footnote)
                }
                if !data.choices.contains(where: { product($0) != nil }) {
                    Text(data.purchaseHint)
                        .foregroundStyle(.secondary)
                }
                ForEach(data.choices) { plan in
                    if let item = product(plan) {
                        Button { selected = plan } label: {
                            LabeledContent("\(data.pending == nil ? "" : "继续购买 ")\(plan.points) 点", value:item.displayPrice)
                        }.frame(minHeight:44)
                    }
                }
            }
        }
    }

    @ViewBuilder private func history(_ data: CreditWallet) -> some View {
        Section("订单与开票") {
            if data.orders.isEmpty { Text("本页暂无订单").foregroundStyle(.secondary) }
            ForEach(data.orders) { order in
                VStack(alignment:.leading, spacing:7) {
                    LabeledContent(order.title ?? "订单", value:order.amount ?? "").font(.headline)
                    Text("\(order.date ?? "") · \(order.statusLabel)").font(.subheadline)
                    Text(order.id).textSelection(.enabled).font(.caption)
                    if let info = order.invoiceDescription { Text(info).font(.footnote).foregroundStyle(.secondary) }
                }.padding(.vertical,5)
            }
        }
        Section("点数明细") {
            if data.ledger.isEmpty { Text("本页暂无点数明细").foregroundStyle(.secondary) }
            ForEach(data.ledger) { item in
                LabeledContent {
                    Text("\(item.delta > 0 ? "+" : "")\(item.delta) 点").monospacedDigit()
                } label: {
                    Text(item.description)
                    Text(item.date)
                }
            }
        }
        if page > 0 || data.hasMore {
            Section {
                if page > 0 { Button("上一页") { Task { await perform { try await refresh(page - 1) } } } }
                if data.hasMore { Button("下一页") { Task { await perform { try await refresh(page + 1) } } } }
            }
        }
    }

    private func perform(_ operation: () async throws -> Void) async {
        guard alive, client.available, !busy else { return }
        busy = true
        issue = ""
        defer { busy = false }
        do { try await operation() }
        catch let error as WorkspaceLoadError { issue = error.message }
        catch { issue = "暂未确认交易结果，请刷新核对。已付款请勿重复支付。" }
    }

    private func send(_ action:String, _ input:[String:Any], code:String) async throws -> WorkspaceReply {
        guard alive, client.available, !Task.isCancelled else { throw CancellationError() }
        var body = input
        body["action"] = action
        body["platform"] = "ios"
        if action != "status" { body["expectedCode"] = code }
        let reply = try await client.request("billing",body)
        guard alive, !Task.isCancelled else { throw CancellationError() }
        guard reply.ok else {
            if [401,403].contains(reply.status) { wallet = nil; products = [] }
            throw WorkspaceLoadError(message: reply.error)
        }
        return reply
    }

    private func refresh(_ index: Int, reconcile:Bool = true) async throws {
        products = []
        wallet = nil
        guard let next = try await send("status", ["page":index],code:"").billing else {
            throw WorkspaceLoadError(message:"未取得服务点资料，请刷新核对。")
        }
        wallet = next
        page = index
        if reconcile, !next.recoverable.isEmpty, try await recover(next.recoverable, code:next.code) { return }
        if !next.choices.isEmpty {
            products = try await Product.products(for:next.choices.map(\.productId))
        }
    }

    private func product(_ plan:CreditPlan) -> Product? {
        products.first { $0.type == .consumable && $0.id == plan.productId &&
            $0.priceFormatStyle.currencyCode == "CNY" && $0.price * 100 == Decimal(plan.amountCents) }
    }

    private func buy(_ plan:CreditPlan, _ product:Product, _ data:CreditWallet) async throws {
        let reply = try await send("order", ["revision":data.pending?.revision ?? data.revision,
            "channel":"apple","planId":plan.id,"confirmed":true,"requestId":UUID().uuidString], code:data.code)
        guard let order = reply.billingOrder, order.permitsPurchase(plan,prior:data.pending),
              let account = order.account else {
            throw WorkspaceLoadError(message:"订单已变化，请刷新。未发起支付。")
        }
        // Disable more purchases until a fresh status request has checked unfinished transactions.
        products = []
        if try await recover([order],code:data.code) { return }
        guard case .verified(let app) = try await AppTransaction.shared,
              app.environment == (order.sandbox ? .sandbox : .production), alive, !Task.isCancelled else {
            throw WorkspaceLoadError(message:"购买环境与订单不匹配，已停止付款。")
        }
        switch try await purchase(product, options:[.appAccountToken(account)]) {
        case .success(let result):
            guard let (_, item) = matching(result,[order]) else {
                throw WorkspaceLoadError(message:"交易未通过核对，请勿重复购买。")
            }
            try await deliver(item, order, code:data.code)
        case .pending:
            try await refresh(0)
            if wallet?.pending != nil { issue = "交易待批准，请稍后刷新核对。" }
        case .userCancelled:
            try await refresh(0)
            issue = "本次付款已取消，可以继续原订单。"
        @unknown default: issue = "结果待确认，请刷新核对。"
        }
    }

    private func matching(_ result:VerificationResult<StoreKit.Transaction>, _ orders:[CreditOrder])
        -> (CreditOrder, StoreKit.Transaction)? {
        guard case .verified(let item) = result, item.productType == .consumable, item.revocationDate == nil,
              let account = item.appAccountToken,
              let order = orders.first(where:{ $0.account == account && item.productID == $0.productId &&
                  item.environment == ($0.sandbox ? .sandbox : .production) }) else { return nil }
        return (order,item)
    }

    private func recover(_ orders:[CreditOrder], code:String) async throws -> Bool {
        for await result in StoreKit.Transaction.unfinished {
            guard alive, !Task.isCancelled else { throw CancellationError() }
            if let (order, item) = matching(result,orders) {
                try await deliver(item,order,code:code)
                return true
            }
        }
        return false
    }

    private func deliver(_ item:StoreKit.Transaction, _ order:CreditOrder, code:String) async throws {
        let reply = try await send("verify",["orderId":order.id,"proof":["transactionId":String(item.id)]],code:code)
        guard reply.paid == true else {
            throw WorkspaceLoadError(message:"服务点到账待核对，请刷新。请勿重复购买。")
        }
        await item.finish()
        try await refresh(0,reconcile:false)
    }
}
