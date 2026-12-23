import Foundation
import SwiftUI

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

struct WorkspaceReply: Decodable {
    let ok: Bool
    let status: Int
    let error, title, subtitle: String
    let revision: Int
    let canWrite: Bool
    let metrics: [WorkspaceField]
    let items: [WorkspaceItem]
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
