import Foundation

/// The adapter only returns server-authorized display values. Amounts preserve
/// both the server's financial basis and the difference between zero and unknown.
struct WorkspaceField: Decodable {
    let label: String
    let value: String
}

struct WorkspaceItem: Decodable, Identifiable {
    let id, title, subtitle, detail, status, amount: String
    let date, end, kind, ref, fromTime, toTime, note: String
    let done: Bool
    let fields: [WorkspaceField]

    var period: String {
        if !end.isEmpty && end != date { return "\(date) 至 \(end)" }
        if !fromTime.isEmpty { return "\(date)  \(fromTime) – \(toTime)" }
        return date
    }

    func matches(_ keyword: String) -> Bool {
        keyword.isEmpty || [title, subtitle, detail, status, date, amount, note]
            .contains { $0.localizedStandardContains(keyword) }
    }
}

/// Sanitize the actual text before SwiftUI and VoiceOver receive it. Calendar dates and
/// project numbers remain readable. Financial fields are masked independently of format.
enum OverviewPrivacy {
    static let mask = "••••"

    static func text(_ value: String, hidden: Bool) -> String {
        guard hidden else { return value }
        let amount = #"[-−]?(?:[¥￥$]|人民币)\s*[-−]?[0-9][0-9,，]*(?:\.[0-9]+)?(?:\s*[万亿]?元)?|[-−]?[0-9][0-9,，]*(?:\.[0-9]+)?\s*[万亿]?元|[-−]?[0-9][0-9,，]*\.[0-9]{2}(?![0-9])"#
        return value.replacingOccurrences(of: amount, with: mask, options: .regularExpression)
    }
}

struct WeatherPlace: Decodable {
    let city: String
    let lat, lon: Double

    static func closest(in places: [WeatherPlace], distance: (WeatherPlace) -> Double) -> String? {
        var limit = 65_000.0
        var city: String?
        for place in places where !place.city.isEmpty && abs(place.lat) <= 90 && abs(place.lon) <= 180 {
            let metres = distance(place)
            if metres >= 0 && metres <= limit {
                limit = metres
                city = place.city
            }
        }
        return city
    }
}

struct WorkspaceReply: Decodable {
    let ok: Bool
    let status: Int
    let error, title, subtitle: String
    let revision: Int
    let canWrite: Bool
    let metrics: [WorkspaceField]
    let items: [WorkspaceItem]

    // Optional additions keep older servers and all non-overview replies readable.
    var accountKey, date, greeting, summary: String?
    var canAsk, ai: Bool?
    var agenda, projects: [WorkspaceItem]?
    var cities: [String]?
    var places: [WeatherPlace]?
    var city, condition, label, asOf: String?
    var temperature: Int?

    var dashboardAmounts: [WorkspaceField] {
        guard !metrics.isEmpty else { return [] }
        let pairs = [("本月客户实收", ""), ("本月供应商实付", ""),
                     ("期末应收", "应收账款"), ("本月确认收入", "营业收入"),
                     ("本月项目毛利", "毛利润"), ("期末银行账面", "银行存款")]
        return pairs.map { name, legacy in
            let metric = metrics.first { $0.label == name || (!legacy.isEmpty && $0.label == legacy) }
            let value = metric?.value ?? ""
            return WorkspaceField(label: name, value: value.isEmpty ? "待核对" : value)
        }
    }

    private var validAccount: String? {
        guard let key = accountKey, key.utf8.count == 64, key.allSatisfy({ $0.isHexDigit }) else { return nil }
        return key
    }

    var weatherPreference: String? { validAccount.map { "biin.weather.city." + $0 } }
    var amountPreference: String? { validAccount.map { "biin.overview.hideAmounts." + $0 } }
}

enum NativeSection: String, Identifiable {
    case overview, projects, project, calendar, entries, contacts, leads, tax, drive, reimbursements, contracts

    var id: String { rawValue }

    var module: WorkspaceModule {
        switch self {
        case .overview: .overview
        case .projects, .project: .projects
        case .calendar: .calendar
        case .entries: .entries
        case .contacts: .contacts
        case .leads: .leads
        case .tax: .tax
        case .drive: .drive
        case .reimbursements: .reimbursements
        case .contracts: .contracts
        }
    }

    var title: String {
        switch self {
        case .calendar: "日历"
        case .tax: "税务提醒"
        case .project: "项目详情"
        default: module.title
        }
    }

    var hasMonth: Bool { self == .overview || self == .entries || self == .tax }
    var hasSearch: Bool { self != .overview && self != .calendar && self != .project }

    var emptyTitle: String {
        switch self {
        case .overview: "暂无待处理事项"
        case .project: "暂无排期任务"
        case .calendar: "当天没有日程"
        case .entries: "当月没有流水"
        case .tax: "暂无税务提醒"
        default: "暂无\(title)"
        }
    }
}

struct WorkspaceLoadError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

@MainActor
struct NativeClient {
    let request: (String, [String: Any]) async throws -> WorkspaceReply
    let open: (WorkspaceModule) -> Void
    let session: Int
    let available: Bool
}

enum WorkspaceDates {
    static var calendar: Calendar {
        var result = Calendar(identifier: .gregorian)
        result.timeZone = TimeZone(identifier: "Asia/Shanghai") ?? .gmt
        return result
    }

    static var interval: ClosedRange<Date> {
        let first = calendar.date(from: DateComponents(year: 2000, month: 1, day: 1))!
        let last = calendar.date(from: DateComponents(year: 2099, month: 12, day: 31, hour: 23, minute: 59))!
        return first...last
    }

    static func month(_ date: Date) -> String {
        String(format: "%04d-%02d", calendar.component(.year, from: date), calendar.component(.month, from: date))
    }

    static func day(_ date: Date) -> String {
        String(format: "%@-%02d", month(date), calendar.component(.day, from: date))
    }

    static func time(_ date: Date) -> String {
        String(format: "%02d:%02d", calendar.component(.hour, from: date), calendar.component(.minute, from: date))
    }
}
