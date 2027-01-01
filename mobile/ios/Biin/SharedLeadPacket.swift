import Foundation
import ImageIO
import UniformTypeIdentifiers

// Used in both the app and its share extension. No API client, login, pasteboard
// reads or arbitrary file paths enter the extension. One packet is one user action.
enum LeadInputError: LocalizedError {
    case unsupported, size, total, empty, tooMany, text, group, unavailable, full
    var errorDescription: String? {
        switch self {
        case .unsupported: "请选择图片、Word、PDF、Excel、PPT 或纯文本。"
        case .size: "单个文件最多 8 MB，请压缩或拆分后再试。"
        case .total: "每次材料合计最多 24 MB。"
        case .tooMany: "一次最多添加 8 份材料。"
        case .text: "聊天文字合计最多 16,000 字，请分次导入。"
        case .group: "此安装包尚未启用共享容器。请打开柏应，在记线索中直接选择材料。"
        case .empty: "材料为空，请重新选择。"
        case .full: "待处理分享已满，请先回柏应处理之前的材料。"
        case .unavailable: "无法读取，材料可能已失效。请从来源重新分享。"
        }
    }
}

struct LeadInputFile: Codable, Identifiable, Sendable {
    var id = UUID()
    let name: String
    let bytes: Data
    static let limit = 8 * 1024 * 1024
    static let suffixes = ["jpg", "jpeg", "png", "webp", "txt", "md", "csv", "pdf", "doc", "docx", "xlsx", "pptx"]
    static let types = [UTType.image] + suffixes.compactMap { UTType(filenameExtension: $0) }

    init(name: String, data: Data) throws {
        let ext = (name as NSString).pathExtension.lowercased()
        guard Self.suffixes.contains(ext) else { throw LeadInputError.unsupported }
        guard !data.isEmpty else { throw LeadInputError.empty }
        guard data.count <= Self.limit else { throw LeadInputError.size }
        let unsafe = CharacterSet.controlCharacters.union(CharacterSet(charactersIn: "/\\:"))
        let base = (name as NSString).deletingPathExtension.components(separatedBy: unsafe).joined(separator: "_")
        self.name = String(base.prefix(45)) + "." + ext
        bytes = data
    }

    static func photo(_ data: Data, name: String) throws -> LeadInputFile {
        guard data.count <= 32 * 1024 * 1024,
              let image = CGImageSourceCreateWithData(data as CFData, nil),
              let type = CGImageSourceGetType(image) else { throw LeadInputError.unavailable }
        let suffix = UTType(type as String)?.preferredFilenameExtension ?? ""
        let base = (name as NSString).deletingPathExtension
        if ["jpeg", "jpg", "png", "webp"].contains(suffix), data.count <= limit {
            return try Self(name: base + "." + suffix, data: data)
        }
        // The studio reads JPEG/PNG/WebP. Convert camera HEIC without embedding
        // location metadata, and label derivatives instead of calling them originals.
        let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                                         kCGImageSourceCreateThumbnailWithTransform: true,
                                         kCGImageSourceThumbnailMaxPixelSize: 2560]
        let output = NSMutableData()
        guard let thumbnail = CGImageSourceCreateThumbnailAtIndex(image, 0, options as CFDictionary),
              let destination = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil)
        else { throw LeadInputError.unsupported }
        CGImageDestinationAddImage(destination, thumbnail, [kCGImageDestinationLossyCompressionQuality: 0.87] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { throw LeadInputError.unavailable }
        return try Self(name: base + "-转换.jpg", data: output as Data)
    }

    static func read(_ url: URL, name: String? = nil, type: UTType? = nil) throws -> Self {
        guard url.isFileURL, !url.hasDirectoryPath else { throw LeadInputError.unavailable }
        let values = try url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey])
        guard values.isRegularFile == true, values.isSymbolicLink != true else { throw LeadInputError.unavailable }
        let ext = url.pathExtension.lowercased()
        let photo = type?.conforms(to: .image) == true || UTType(filenameExtension: ext)?.conforms(to: .image) == true
        let maximum = photo ? 32 * 1024 * 1024 : limit
        guard let size = values.fileSize, size > 0, size <= maximum else { throw LeadInputError.size }
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        guard let data = try file.read(upToCount: maximum + 1), data.count == size else { throw LeadInputError.unavailable }
        let filename = (name?.isEmpty == false ? name : nil) ?? url.lastPathComponent
        if photo { return try Self.photo(data, name: filename) }
        let suffix = (filename as NSString).pathExtension.lowercased()
        let resolved = suffixes.contains(ext) ? ext : type?.preferredFilenameExtension ?? ext
        return try Self(name: suffixes.contains(suffix) ? filename : filename + "." + resolved, data: data)
    }
}

struct SharedLeadPacket: Codable, Identifiable, Sendable {
    var id = UUID()
    var date = Date()
    var text = ""
    var files: [LeadInputFile] = []
    static let group = "group.com.biin.workspace.leads"
    static let lifetime: TimeInterval = 3600

    mutating func add(_ file: LeadInputFile) throws {
        guard !files.contains(where: { $0.bytes == file.bytes }) else { return }
        guard files.count < 8 else { throw LeadInputError.tooMany }
        guard files.reduce(file.bytes.count, { $0 + $1.bytes.count }) <= 3 * LeadInputFile.limit else { throw LeadInputError.total }
        files.append(file)
    }

    mutating func append(_ value: String) throws {
        let combined = [text, value].filter { !$0.isEmpty }.joined(separator: "\n")
        guard combined.utf16.count <= 16000 else { throw LeadInputError.text }
        text = combined
    }

    struct Pending: Codable, Identifiable, Sendable {
        let id: UUID
        let date: Date
        let count: Int
        let hasText: Bool
    }

    private static func folder() throws -> URL {
        let manager = FileManager.default
        guard let container = manager.containerURL(forSecurityApplicationGroupIdentifier: group) else { throw LeadInputError.group }
        var url = container.appendingPathComponent("Library/Caches/BiinLeadInbox", isDirectory: true)
        try manager.createDirectory(at: url, withIntermediateDirectories: true,
                                    attributes: [.protectionKey: FileProtectionType.complete])
        var options = URLResourceValues()
        options.isExcludedFromBackup = true
        try url.setResourceValues(options)
        return url
    }

    static func pending() throws -> [Pending] {
        let manager = FileManager.default
        let folder = try self.folder()
        let urls = try manager.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles])
        var result: [Pending] = []
        for url in urls where UUID(uuidString: url.lastPathComponent) != nil {
            guard let data = try? Data(contentsOf: url.appendingPathComponent("meta")),
                  let entry = try? PropertyListDecoder().decode(Pending.self, from: data),
                  entry.id.uuidString == url.lastPathComponent else { continue }
            guard (0..<lifetime).contains(-entry.date.timeIntervalSinceNow) else {
                try? manager.removeItem(at: url)
                continue
            }
            result.append(entry)
        }
        return result.sorted { $0.date < $1.date }
    }

    func store() throws {
        guard !files.isEmpty || !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw LeadInputError.empty }
        guard try Self.pending().count < 3 else { throw LeadInputError.full }
        let folder = try Self.folder()
        let temp = folder.appendingPathComponent("." + id.uuidString, isDirectory: true)
        let manager = FileManager.default
        try manager.createDirectory(at: temp, withIntermediateDirectories: false, attributes: [.protectionKey: FileProtectionType.complete])
        defer { try? manager.removeItem(at: temp) }
        let header = Pending(id: id, date: date, count: files.count, hasText: !text.isEmpty)
        let encoder = PropertyListEncoder()
        encoder.outputFormat = .binary
        try encoder.encode(header).write(to: temp.appendingPathComponent("meta"), options: [.completeFileProtection, .atomic])
        try encoder.encode(self).write(to: temp.appendingPathComponent("packet"), options: [.completeFileProtection, .atomic])
        try manager.moveItem(at: temp, to: folder.appendingPathComponent(id.uuidString, isDirectory: true))
    }

    static func load(_ id: UUID) throws -> SharedLeadPacket {
        guard try pending().contains(where: { $0.id == id }) else { throw LeadInputError.unavailable }
        let file = try folder().appendingPathComponent(id.uuidString + "/packet")
        let packet = try PropertyListDecoder().decode(Self.self, from: Data(contentsOf: file))
        guard packet.id == id, packet.files.count <= 8, packet.text.utf16.count <= 16000,
              packet.files.allSatisfy({ $0.bytes.count <= LeadInputFile.limit }),
              packet.files.reduce(0, { $0 + $1.bytes.count }) <= 3 * LeadInputFile.limit else { throw LeadInputError.unavailable }
        return packet
    }

    static func discard(_ id: UUID) {
        if let url = try? folder().appendingPathComponent(id.uuidString) { try? FileManager.default.removeItem(at: url) }
    }
}
