import UIKit
import UniformTypeIdentifiers

/// Runs inside the source app's share sheet. It cannot access a studio session.
/// The app asks the user to import locally and to review before transmission.
@objc(ShareViewController)
final class ShareViewController: UIViewController {
    private let status = UILabel()
    private let save = UIButton(type: .system)
    private let cancel = UIButton(type: .system)
    private var providers: [NSItemProvider] = []
    private var completed = false

    override func viewDidLoad() {
        super.viewDidLoad()
        providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        view.backgroundColor = .systemGroupedBackground
        view.tintColor = UIColor(red: 0.28, green: 0.36, blue: 0.78, alpha: 1)
        let image = UIImageView(image: UIImage(systemName: "tray.and.arrow.down.fill"))
        image.contentMode = .scaleAspectFit
        image.heightAnchor.constraint(equalToConstant: 44).isActive = true
        let heading = UILabel()
        heading.font = .preferredFont(forTextStyle: .title2)
        heading.text = "发给柏应"
        heading.textAlignment = .center
        status.text = "收到 \(providers.count) 项内容。仅在本机暂存 1 小时。\n打开柏应，选择新建线索或记录跟进后导入。"
        status.textColor = .secondaryLabel
        status.font = .preferredFont(forTextStyle: .body)
        status.numberOfLines = 0
        status.textAlignment = .center
        for label in [heading, status] { label.adjustsFontForContentSizeCategory = true }
        save.configuration = .filled()
        save.configuration?.cornerStyle = .capsule
        save.setTitle("暂存到柏应", for: .normal)
        save.heightAnchor.constraint(greaterThanOrEqualToConstant: 50).isActive = true
        save.addTarget(self, action: #selector(receive), for: .touchUpInside)
        cancel.setTitle("取消", for: .normal)
        cancel.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
        cancel.addTarget(self, action: #selector(close), for: .touchUpInside)
        let content = UIStackView(arrangedSubviews: [image, heading, status, save, cancel])
        content.axis = .vertical
        content.spacing = 16
        let scroll = UIScrollView()
        view.addSubview(scroll)
        scroll.addSubview(content)
        scroll.translatesAutoresizingMaskIntoConstraints = false
        content.translatesAutoresizingMaskIntoConstraints = false
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            scroll.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            scroll.topAnchor.constraint(equalTo: safe.topAnchor),
            scroll.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            content.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor, constant: -48),
            content.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 32),
            content.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor, constant: 24),
            content.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor, constant: -24),
            content.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -24)
        ])
        preferredContentSize = CGSize(width: 480, height: 390)
    }

    @objc private func close() {
        if completed { extensionContext?.completeRequest(returningItems: nil) }
        else { extensionContext?.cancelRequest(withError: CocoaError(.userCancelled)) }
    }

    @objc private func receive() {
        guard !completed, save.isEnabled else { return }
        save.isEnabled = false
        cancel.isEnabled = false
        status.text = "正在读取所选内容…"
        Task {
            do {
                guard providers.count <= 8 else { throw LeadInputError.tooMany }
                var packet = SharedLeadPacket()
                for p in providers {
                    let types = p.registeredTypeIdentifiers.compactMap { UTType($0) }
                    let pick = types.first { type in
                        type.conforms(to: .image) || (LeadInputFile.suffixes.contains(type.preferredFilenameExtension ?? "") && !type.conforms(to: .plainText))
                    }
                    let namedFile = p.suggestedName.flatMap { name in
                        LeadInputFile.suffixes.contains((name as NSString).pathExtension.lowercased()) ? name : nil
                    }
                    if let type = pick ?? (namedFile != nil ? types.first : nil) {
                        try packet.add(try await attachment(p, type))
                    } else if p.canLoadObject(ofClass: NSString.self) {
                        try packet.append(try await text(p))
                    } else if let type = types.first(where: { $0.conforms(to: .data) }) {
                        try packet.add(try await attachment(p, type))
                    } else { throw LeadInputError.unsupported }
                }
                let ready = packet
                try await Task.detached { try ready.store() }.value
                completed = true
                status.text = "已暂存。回到柏应导入后，再选择保存到哪条线索。"
                save.isHidden = true
                cancel.setTitle("完成", for: .normal)
            } catch {
                status.text = (error as? LeadInputError)?.errorDescription ?? "无法读取分享内容。请保存到文件后，在柏应里选择。"
                save.isEnabled = true
            }
            cancel.isEnabled = true
        }
    }

    private func text(_ provider: NSItemProvider) async throws -> String {
        try await withCheckedThrowingContinuation { next in
            provider.loadObject(ofClass: NSString.self) { value, _ in
                guard let string = value as? String else { next.resume(throwing: LeadInputError.unavailable); return }
                next.resume(returning: string)
            }
        }
    }

    private func attachment(_ provider: NSItemProvider, _ type: UTType) async throws -> LeadInputFile {
        let name = provider.suggestedName
        return try await withCheckedThrowingContinuation { next in
            provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                guard let url else { next.resume(throwing: LeadInputError.unavailable); return }
                // The provider may revoke its temporary URL as soon as this callback returns.
                next.resume(with: Result { try LeadInputFile.read(url, name: name, type: type) })
            }
        }
    }
}
