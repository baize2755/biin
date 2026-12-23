import Foundation

/// Decode the same responses the Android view tests render, including dates over New Year.
@main
enum NativeReplyTests {
    static func main() throws {
        let data = FileHandle.standardInput.readDataToEndOfFile()
        let pages = try JSONDecoder().decode([String: WorkspaceReply].self, from: data)
        let expected: Set<String> = [
            "overview", "projects", "project", "calendar", "entries", "contacts", "leads",
            "tax", "contracts", "drive", "reimbursements", "createLead", "markTax",
            "createEvent", "readOnlyCalendar"
        ]
        precondition(Set(pages.keys) == expected)
        for (name, page) in pages {
            precondition(page.ok && page.status == 200, name)
            precondition(page.items.allSatisfy { !$0.id.isEmpty && !$0.title.isEmpty }, name)
            precondition(Set(page.items.map(\.id)).count == page.items.count, name)
        }

        precondition(WorkspaceTab.allCases.map(\.title) == ["总览", "项目", "日历", "流水", "我的"])
        precondition(pages["overview"]?.metrics.first?.value == "¥168,000.00")
        precondition(pages["entries"]?.items.first?.amount == "¥28.00")
        precondition(pages["contracts"]?.items.first?.amount == "¥98,000.00")
        precondition(pages["reimbursements"]?.items.first?.amount == "¥860.00")
        precondition(pages["leads"]?.items.first?.matches("新品") == true)
        precondition(pages["leads"]?.canWrite == true && pages["tax"]?.canWrite == true)
        precondition(pages["calendar"]?.canWrite == true && pages["readOnlyCalendar"]?.canWrite == false)
        precondition(pages["calendar"]?.items.first?.period.contains("09:30") == true)
        precondition(pages["project"]?.items.first?.subtitle == "前期筹备")
        precondition(pages["project"]?.items.last?.period == "2026-12-31 至 2027-01-01")

        let instant = ISO8601DateFormatter().date(from: "2026-12-31T16:10:00Z")!
        precondition(WorkspaceDates.day(instant) == "2027-01-01")
        precondition(WorkspaceDates.time(instant) == "00:10")
        print("PASS 15 shared responses, five tabs, financial units, permissions, search and Beijing year boundary")
    }
}
