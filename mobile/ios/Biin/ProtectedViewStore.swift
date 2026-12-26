import Foundation
import CryptoKit
import Security

/// A single encrypted archive for this app installation. Replacing an account or
/// workspace replaces the archive; no user or project identifiers appear in paths.
/// All Keychain and file operations, including erasure, run off the main thread
/// in submission order. Nothing here is needed for a normal online request.
final class ProtectedViewStore: RecentViewStore, Sendable {
    private static let queue = DispatchQueue(label: "com.biin.workspace.last-views", qos: .userInitiated)
    private let origin: String

    init(origin: URL) { self.origin = origin.absoluteString }

    private var folder: URL {
        URL.cachesDirectory.appendingPathComponent("BiinRecentViews", isDirectory: true)
    }
    private var file: URL { folder.appendingPathComponent("pages-v1") }

    func containsViews() async -> Bool {
        await withCheckedContinuation { continuation in
            Self.queue.async {
                continuation.resume(returning: FileManager.default.fileExists(atPath: self.file.path))
            }
        }
    }

    func read(_ key: String, scope: String) async -> LastPage? {
        await withCheckedContinuation { continuation in
            Self.queue.async {
                let now = Date()
                var state = self.open(scope)
                state.prune(at: now)
                if state.isEmpty { self.destroy() }
                continuation.resume(returning: state.read(key, at: now))
            }
        }
    }

    func replace(_ key: String, with page: LastPage?, scope: String) {
        Self.queue.async {
            var state = self.open(scope)
            state.replace(key, with: page, at: Date())
            guard !state.isEmpty else { self.destroy(); return }
            do {
                var directory = self.folder
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                       attributes: [.protectionKey: FileProtectionType.complete])
                var options = URLResourceValues()
                options.isExcludedFromBackup = true
                try directory.setResourceValues(options)
                let plain = try JSONEncoder().encode(state)
                guard plain.count <= 5 * 1024 * 1024 else { self.destroy(); return }
                let sealed = try AES.GCM.seal(plain, using: self.secret(create: true),
                                              authenticating: self.binding(scope))
                guard let bytes = sealed.combined else { self.destroy(); return }
                try bytes.write(to: self.file, options: [.atomic, .completeFileProtection])
            } catch {
                // A protected or unavailable device must never fall back to cleartext.
                self.destroy()
            }
        }
    }

    func erase() { Self.queue.async { self.destroy() } }

    private func binding(_ scope: String) -> Data {
        Data("biin-views-v1\n\(origin)\n\(scope)".utf8)
    }

    private func open(_ scope: String) -> LastPages {
        guard FileManager.default.fileExists(atPath: file.path) else { return LastPages() }
        do {
            let bytes = try Data(contentsOf: file, options: [.mappedIfSafe])
            guard bytes.count <= 5 * 1024 * 1024 + 28 else { destroy(); return LastPages() }
            let box = try AES.GCM.SealedBox(combined: bytes)
            let plain = try AES.GCM.open(box, using: secret(create: false), authenticating: binding(scope))
            return try JSONDecoder().decode(LastPages.self, from: plain)
        } catch {
            destroy()
            return LastPages()
        }
    }

    private var lookup: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "com.biin.workspace.recent-views",
         kSecAttrAccount as String: "v1",
         kSecAttrSynchronizable as String: false]
    }

    private enum VaultError: Error { case unavailable }

    private func secret(create: Bool) throws -> SymmetricKey {
        var query = lookup
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecSuccess, let data = item as? Data, data.count == 32 {
            return SymmetricKey(data: data)
        }
        guard create, status == errSecItemNotFound else { throw VaultError.unavailable }
        let key = SymmetricKey(size: .bits256)
        var record = lookup
        record[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        record[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
        guard SecItemAdd(record as CFDictionary, nil) == errSecSuccess else { throw VaultError.unavailable }
        return key
    }

    private func destroy() {
        SecItemDelete(lookup as CFDictionary)
        try? FileManager.default.removeItem(at: folder)
    }
}
