import Foundation

enum WorkspaceModule: String, Identifiable {
    case overview, projects, entries, contacts
    case quickEntry = "quick-entry"
    case crm, leads, contracts, drive, calendar, reimbursements
    case network = "opc-network", networkPitches = "network-pitches"
    case networkJobs = "network-jobs", networkFind = "network-find"
    case networkProfile = "network-profile", networkSettings = "network-settings"
    case finance, partnerships
    case companyQuery = "company-query"
    case companySettings = "company-settings"
    case accounts, invoices, people, assets, reports, tax, website, settings, updates, guide
    case planner
    case aiTasks = "ai-tasks"
    case aiSettings = "ai-settings"

    var id: String { rawValue }

    var title: String {
        switch self {
        case .overview: "总览"
        case .projects: "项目"
        case .entries: "流水"
        case .contacts: "往来"
        case .quickEntry: "记一笔业务"
        case .crm: "商机管理"
        case .leads: "销售线索"
        case .contracts: "合同管理"
        case .drive: "工作云盘"
        case .calendar: "工作日历"
        case .reimbursements: "项目报销"
        case .network: "协作网络"
        case .networkPitches: "线索协作"
        case .networkJobs: "协作单"
        case .networkFind: "找伙伴"
        case .networkProfile: "我的主页"
        case .networkSettings: "连接设置"
        case .finance: "资金与收益"
        case .partnerships: "项目合伙与预算"
        case .companyQuery: "企业查询 · 企查查"
        case .companySettings: "企业核验与服务来源"
        case .accounts: "账号与权限"
        case .invoices: "发票"
        case .people: "人员与劳务"
        case .assets: "固定资产"
        case .reports: "财务报表"
        case .tax: "税务"
        case .website: "企业官网"
        case .settings: "公司与设置"
        case .updates: "版本与升级"
        case .guide: "使用指南"
        case .planner: "AI 组队"
        case .aiTasks: "AI 任务"
        case .aiSettings: "助手与豆包连接"
        }
    }

    var symbol: String {
        switch self {
        case .overview: "square.grid.2x2"
        case .projects: "folder"
        case .entries: "list.bullet.rectangle"
        case .contacts: "person.2"
        case .quickEntry: "square.and.pencil"
        case .crm: "chart.line.uptrend.xyaxis"
        case .leads: "person.crop.circle.badge.plus"
        case .contracts: "doc.text"
        case .drive: "externaldrive.connected.to.line.below"
        case .calendar: "calendar"
        case .reimbursements: "creditcard"
        case .network, .networkPitches, .networkJobs, .networkFind, .networkProfile, .networkSettings: "point.3.connected.trianglepath.dotted"
        case .finance: "banknote"
        case .partnerships: "chart.pie"
        case .companyQuery: "building.2"
        case .companySettings: "key"
        case .accounts: "person.badge.key"
        case .invoices: "doc.plaintext"
        case .people: "person.2.badge.gearshape"
        case .assets: "shippingbox"
        case .reports: "chart.bar.xaxis"
        case .tax: "percent"
        case .website: "globe"
        case .settings: "gearshape"
        case .updates: "arrow.triangle.2.circlepath"
        case .guide: "questionmark.circle"
        case .planner: "person.3.sequence"
        case .aiTasks: "checklist"
        case .aiSettings: "sparkles"
        }
    }
}

enum WorkspaceTab: String, CaseIterable, Identifiable {
    case overview, projects, calendar, entries, more

    var id: String { rawValue }

    var module: WorkspaceModule? { WorkspaceModule(rawValue: rawValue) }
    var title: String { self == .calendar ? "日历" : module?.title ?? "我的" }
    var symbol: String { module?.symbol ?? "person.crop.circle" }
}
