import SwiftUI
import UIKit

enum ProductInfoPage: String, CaseIterable {
    case about, privacy

    @MainActor var label: some View {
        Label(self == .about ? "关于柏应" : "隐私政策", systemImage: self == .about ? "info.circle" : "hand.raised")
    }
}

struct ProductInformationLinks: View {
    var body: some View {
        ForEach(ProductInfoPage.allCases, id: \.self) { page in
            NavigationLink { ProductInformation(page: page) } label: {
                page.label.frame(minHeight: 44).contentShape(Rectangle())
            }
            .accessibilityIdentifier("biin-\(page.rawValue)-link")
        }
    }
}

/// Public information is bundled with the app. It never needs a workspace or a logged-in session.
struct ProductInformation: View {
    let page: ProductInfoPage
    private let email = "liutong@foomym.com"
    private let developer = "杭州推拉摇移文化传媒有限公司"
    @State private var copied = false

    private var edition: String {
        let platform = UIDevice.current.userInterfaceIdiom == .pad ? "iPadOS" : "iOS"
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
        return [platform, version].compactMap { $0 }.joined(separator: " · ")
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                identity
                if page == .about {
                    Text("柏应帮助影视广告团队和独立创作者安排拍摄与剪辑，管理项目、合同和收支。连接自己的工作台即可使用，也可以加入协作网络寻找伙伴。")
                        .lineSpacing(5)
                    NavigationLink {
                        ProductInformation(page: .privacy)
                    } label: {
                        HStack {
                            ProductInfoPage.privacy.label
                            Spacer()
                            Image(systemName: "chevron.forward").font(.footnote).accessibilityHidden(true)
                        }
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                    }
                    .accessibilityIdentifier("biin-about-privacy")
                } else {
                    policy
                }
            }
            .padding(20)
            .frame(maxWidth: 620, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .background(MobileCanvas())
        .navigationTitle(page == .about ? "关于柏应" : "柏应隐私政策")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                WorkspaceGuide(topic: .settings, client: nil, offline: (
                    "隐私联系", "请勿在邮件中发送密码、验证码、完整证件或客户账目。",
                    "点邮箱复制地址，在邮件中说明相关功能和请求。工作台账号或项目资料问题，请联系所属工作室管理员。"
                ))
            }
        }
    }

    private var identity: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 14) {
                Image("WorkspaceMark").resizable().scaledToFit()
                    .frame(width: 56, height: 56)
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    Text("柏应").font(.title.bold()).accessibilityAddTraits(.isHeader)
                    Text(page == .about ? edition : "2026 年 12 月 30 日更新")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
            }
            Divider()
            VStack(alignment: .leading, spacing: 6) {
                Text("应用开发者与运营者").font(.subheadline).foregroundStyle(.secondary)
                Text(verbatim: developer).font(.headline).textSelection(.enabled)
            }
            VStack(alignment: .leading, spacing: 0) {
                Text(copied ? "隐私联系邮箱 · 已复制" : "隐私联系邮箱")
                    .font(.subheadline).foregroundStyle(.secondary)
                Button {
                    UIPasteboard.general.string = email
                    copied = true
                } label: {
                    HStack {
                        Text(verbatim: email)
                        Spacer()
                        Image(systemName: copied ? "checkmark" : "doc.on.doc")
                    }
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .accessibilityLabel(copied ? "已复制隐私联系邮箱，\(email)" : "复制隐私联系邮箱，\(email)")
                .accessibilityIdentifier("biin-copy-email")
                .task(id: copied) {
                    guard copied else { return }
                    do { try await Task.sleep(for: .seconds(3)) } catch { return }
                    copied = false
                }
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    private var policy: some View {
        VStack(alignment: .leading, spacing: 24) {
            Text("本政策适用于柏应 iOS 和 iPadOS 版，说明我们如何处理个人信息，以及你可以如何管理这些信息。")
            ForEach(Self.chapters, id: \.title) { chapter in
                VStack(alignment: .leading, spacing: 12) {
                    Text(chapter.title).font(.title3.bold()).accessibilityAddTraits(.isHeader)
                    ForEach(chapter.paragraphs, id: \.self) { text in
                        Text(verbatim: text).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
        .lineSpacing(5)
        .textSelection(.enabled)
    }

    private struct Chapter {
        let title: String
        let paragraphs: [String]
    }

    private static let chapters = [
        Chapter(title: "工作室与柏应分别处理什么", paragraphs: [
            "工作室自行部署和管理工作台。柏应使用你填写的地址连接对应服务器。该工作台验证账号和密码，并处理连接 IP 地址以保障登录安全。项目、日程、客户信息、合同、票据、收支和附件由所属工作室按权限管理。",
            "柏应中台提供协作、企业查询、智能服务和订单管理等功能。使用这些服务时，会按具体功能处理工作室标识、授权状态、请求内容及用量。加入协作网络不会自动公开工作室的整套账本。"
        ]),
        Chapter(title: "设备上的信息与权限", paragraphs: [
            "应用会记住工作台地址和本机偏好，下次启动时可能自动连接。工作台登录会话由系统网页组件临时保存。应用不持久保存你的密码和登录 Cookie。",
            "部分有权限的主账号可在设备上加密保存最多 8 页摘要。在线核对身份和权限后，可显示最近 72 小时内的摘要。",
            "在「我的」开启设备锁后，系统通过面容 ID、触控 ID 或设备密码验证身份。柏应只获取验证结果，无法读取你的生物识别数据或设备密码。",
            "开启自动天气时，应用在前台用大致位置在本机匹配城市，将城市名称发送给工作台。工作台使用预设的城市中心坐标向挪威气象研究所（MET Norway）请求预报。你可以手选城市、关闭天气或在系统设置撤回位置权限。",
            "选择上传、预览、导出或打印时，系统照片和文件选择器、预览或分享与打印服务会处理你指定的内容。请先确认目标工作台、保存位置或打印设备。"
        ]),
        Chapter(title: "协作身份与公开资料", paragraphs: [
            "申请加入协作网络时，个人提交姓名和身份证人像面，企业提交企业全称和营业执照。材料经工作台交给柏应中台审核申请人的身份。身份证件属于敏感个人信息，泄露可能导致身份冒用。请在有权提供并同意核验后提交。",
            "可跳过证件自动识别，手动填写信息。选择自动识别并确认后，证件图片会交由豆包提取文字。手动填写仍需提交审核材料。你可以不申请加入，继续使用独立工作台。",
            "协作伙伴可按功能查看你的公开名称、身份类别、城市、服务、报价和主动公开的联系方式。发起委托会向相应伙伴提供委托内容。请先在协作网络的个人或工作室主页核对展示范围。"
        ]),
        Chapter(title: "智能服务与企业查询", paragraphs: [
            "启用并使用相关功能时，工作台根据授权直接或经柏应中台访问服务商。豆包由北京火山引擎科技有限公司提供。为识别票据、分析项目或生成简报，会处理该次任务需要的图片、文本或业务摘要。请勿提交与任务无关的个人信息。",
            "查询企业时，企查查科技股份有限公司会处理企业名称、统一社会信用代码等检索条件，并返回工商或风险信息。联系服务商可访问 www.volcengine.com 或 www.qcc.com。"
        ]),
        Chapter(title: "订单、支付与开票", paragraphs: [
            "选购协作服务或服务点时，柏应中台处理工作室标识、商品、金额、订单号、支付渠道及结果，用于核实订单、开通权益和处理售后。通过工作台申请开票时，还需处理发票抬头、按需填写的税号和收票邮箱。",
            "应用内购买使用 Apple 的 StoreKit。应用向 App Store 提交商品编号及用于匹配订单的标识。购买或恢复购买时，应用核对交易信息，并通过工作台向柏应中台提交订单号与交易编号，用于验证和发放权益。柏应不接收你的 Apple 账户密码或银行卡号。App Store 订单的收据和开票按 Apple 的渠道办理。"
        ]),
        Chapter(title: "外部页面和反馈", paragraphs: [
            "点开部署教程会访问教程网站。通过邮箱或飞书反馈时，你选择的服务会处理你主动发送的内容与联系方式。收件方会用这些信息处理问题。请勿在反馈中写入密码、验证码、完整证件或客户账目。"
        ]),
        Chapter(title: "保存地点、期限与保护", paragraphs: [
            "工作室自行选择服务器位置，决定业务数据和备份的保留安排。柏应中台及其备份存放在中国境内。外部服务的处理范围和地点请查看其各自的说明。",
            "柏应在实现相应目的需要的最短期限内保留信息，法律法规另有要求的除外。中台在审核结束后清理入网证件材料，对超过 7 天仍待审的材料定期清理。协作资料随服务使用和退出处理，订单、开票和争议记录按履约及法定要求留存。",
            "我们采用加密传输、访问控制和本地摘要加密等措施保护信息。发生个人信息安全事件时，我们会及时采取补救措施，并依法履行通知和报告义务。"
        ]),
        Chapter(title: "如何管理你的信息", paragraphs: [
            "你可以向所属工作室管理员申请查阅、复制、更正、删除工作台资料或注销工作台账号。通过「我的」进入「工作台连接」，退出账号可清除本机会话及摘要，切换工作台还会移除已记住的地址。导出到设备的文件请自行管理。",
            "对柏应中台处理的信息，你可以通过本页顶部的隐私邮箱申请查阅、复制、更正、删除、限制处理、撤回同意、注销协作账号或提出投诉。请说明相关功能和请求，我们会在必要范围内核验身份，及时处理并反馈结果。依法不能立即删除时，我们会说明原因。",
            "你可以在系统设置中撤回已授予的权限。撤回后相关功能可能无法使用，撤回不影响此前基于同意进行的处理。"
        ]),
        Chapter(title: "未成年人和政策更新", paragraphs: [
            "柏应面向有工作需要的用户。未成年人请在监护人指导下使用。不满 14 周岁的儿童请勿自行提交个人信息。监护人如发现儿童信息被误提交，请通过隐私邮箱联系我们处理。",
            "政策更新后，你可以在「连接工作室」或「我的」中查看新版本。涉及处理目的、方式或信息种类等重要变化时，我们会按法律要求另行告知并在需要时重新征得同意。"
        ])
    ]
}
