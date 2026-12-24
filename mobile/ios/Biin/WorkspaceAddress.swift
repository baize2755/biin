import Foundation

struct WorkspaceAddress: Equatable, Sendable {
    let root: URL
    let accessPage: URL
    let host: String

    init(_ input: String) throws {
        let raw = input.trimmingCharacters(in: .whitespacesAndNewlines)
        let explicit = raw.contains("://")
        guard raw.count <= 300,
              !raw.isEmpty,
              raw.utf8.allSatisfy({ $0 > 32 && $0 < 127 }),
              !raw.contains("\\"),
              !raw.contains("%"),
              !raw.hasSuffix(":"), !raw.hasSuffix(":/"),
              let parsed = URLComponents(string: explicit ? raw : "https://" + raw),
              parsed.scheme?.lowercased() == "https",
              let host = parsed.encodedHost?.lowercased(),
              Self.isDNSName(host),
              parsed.port == nil || (1...65535).contains(parsed.port ?? 0),
              parsed.user == nil, parsed.password == nil,
              parsed.query == nil, parsed.fragment == nil,
              parsed.percentEncodedPath.isEmpty || parsed.percentEncodedPath == "/" else {
            throw WorkspaceConnectionError.address
        }

        var normalized = URLComponents()
        normalized.scheme = "https"
        normalized.host = host
        normalized.port = parsed.port == 443 ? nil : parsed.port
        guard let root = normalized.url else { throw WorkspaceConnectionError.address }
        normalized.path = "/ledger/access/"
        guard let accessPage = normalized.url else { throw WorkspaceConnectionError.address }
        self.root = root
        self.accessPage = accessPage
        self.host = host
    }

    var displayName: String {
        root.port.map { "\(host):\($0)" } ?? host
    }

    static func path(of address: URL) -> String? {
        URLComponents(url: address, resolvingAgainstBaseURL: false)?.percentEncodedPath
    }

    func isSameOrigin(_ address: URL) -> Bool {
        address.scheme?.lowercased() == "https"
            && URLComponents(url: address, resolvingAgainstBaseURL: false)?.encodedHost?.lowercased() == host
            && (address.port ?? 443) == (root.port ?? 443)
            && address.user() == nil
            && address.password() == nil
    }

    func allowsDocument(_ address: URL) -> Bool {
        guard isSameOrigin(address), address.query() == nil,
              let path = Self.path(of: address) else {
            return false
        }
        return ["/ledger/", "/ledger/index.html", "/ledger/access/", "/ledger/portal/"].contains(path)
    }

    func isDashboard(_ address: URL?) -> Bool {
        guard let address, allowsDocument(address) else { return false }
        return Self.path(of: address) == "/ledger/" || Self.path(of: address) == "/ledger/index.html"
    }

    func isDownload(_ address: URL) -> Bool {
        guard isSameOrigin(address),
              let path = Self.path(of: address),
              !path.contains("%"), !path.contains("\\"), !path.contains("//"),
              !path.split(separator: "/").contains(where: { $0 == "." || $0 == ".." }) else {
            return false
        }
        return path.hasPrefix("/ledger/api/") || path.hasPrefix("/ledger/share/d/")
    }

    func isWorkspaceBlob(_ address: URL) -> Bool {
        guard address.scheme == "blob", let owner = URL(string: String(address.absoluteString.dropFirst(5))) else {
            return false
        }
        return isSameOrigin(owner)
    }

    private static func isDNSName(_ host: String) -> Bool {
        let labels = host.split(separator: ".", omittingEmptySubsequences: false)
        guard host.utf8.count <= 253, labels.count >= 2, let firstOfSuffix = labels.last?.utf8.first,
              (97...122).contains(firstOfSuffix) else { return false }
        return labels.allSatisfy { label in
            (1...63).contains(label.utf8.count) && label.first != "-" && label.last != "-"
                && label.utf8.allSatisfy { (97...122).contains($0) || (48...57).contains($0) || $0 == 45 }
        }
    }
}

enum WorkspaceConnectionError: LocalizedError {
    case address
    case accessPage

    var errorDescription: String? {
        switch self {
        case .address:
            "请输入工作台的 HTTPS 域名，可附端口。"
        case .accessPage:
            "未能验证工作台登录页。请核对部署管理员提供的地址、证书和网络。"
        }
    }
}

/// Parse locally before showing a confirmation. Never send the invitation to a navigation URL.
struct CollaborationInvitation {
    let origin: String
    private let value: String

    init?(_ raw: String) {
        let clean = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard clean.utf8.count <= 600, clean.hasPrefix("https://"),
              let delimiter = clean.range(of: "/#join="),
              let authority = try? WorkspaceAddress(String(clean[..<delimiter.lowerBound])),
              authority.root.absoluteString == String(clean[..<delimiter.lowerBound]),
              !authority.host.hasSuffix(".localhost"), !authority.host.hasSuffix(".local"),
              !authority.host.hasSuffix(".internal") else { return nil }
        let token = clean[delimiter.upperBound...]
        guard token.utf8.count == 43, token.utf8.allSatisfy({
            (65...90).contains($0) || (97...122).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 95
        }), !clean[..<delimiter.lowerBound].hasSuffix("/") else { return nil }
        self.origin = authority.root.absoluteString
        self.value = clean
    }

    func confirmedPayload(name: String, city: String) -> [String: Any]? {
        let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedCity = city.trimmingCharacters(in: .whitespacesAndNewlines)
        guard (1...50).contains(trimmedName.utf16.count), trimmedCity.utf16.count <= 40,
              (trimmedName + trimmedCity).rangeOfCharacter(from: .newlines) == nil else { return nil }
        return ["invitation": value, "name": trimmedName, "city": trimmedCity, "confirmed": true]
    }
}
