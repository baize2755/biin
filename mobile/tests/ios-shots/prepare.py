"""Supply synthetic data and initial positions in a disposable simulator build."""
from pathlib import Path
import base64
import json
import sys
from datetime import date, timedelta

project = Path(sys.argv[1])
assert (project / 'Biin.xcodeproj').is_dir()
src = project / 'Biin'
sample = json.loads(Path(sys.argv[2]).read_text())

# Ensure tall lists so that the system tab bar can cover scrolling content.
def extend(page, extra):
    rows = sample[page]['items']
    for i, values in enumerate(extra):
        rows.append({**rows[-1], **values, 'id': f'{page}-example-{i}'})

extend('overview', [
    dict(title='棚拍设备租赁费', subtitle='月结核对 · 待核实发票', status='待核对'),
    dict(title='城市系列 · 咖啡短片', subtitle='应收余额 ¥18,600.00', status='待收款', kind='receivable'),
    dict(title='后期调色服务费', subtitle='月结核对 · 待核实发票', status='待核对', kind='issue')
])
start = date.fromisoformat(sample['calendar']['items'][0]['date'])
def later(days):
    return (start + timedelta(days=days)).isoformat()
extend('project', [dict(title=title, subtitle=phase, date=later(day), end=later(day))
    for title, phase, day in [('初剪审片','剪辑',4),('客户反馈与精剪','剪辑',5),('调色及混音','后期制作',6),('成片交付','交付',7)]])
extend('projects', [dict(title=title, subtitle=code, date=later(d), status=state)
    for title, code, d, state in [
      ('山城漫游 · 城市形象片','P-024 · 山城文旅',2,'制作中'),('晨光系列 · 冬季新品','P-023 · 白昼设计',1,'后期制作'),
      ('拾光 · 年度回顾','P-022 · 海边工作室',0,'制作中'),('春茶上市 · 产品短片','P-021 · 青丘茶社',-3,'已完工'),
      ('城市天台 · 乐队现场','P-020 · 稻田音乐',-7,'已完工')]])
extend('entries', [dict(title=title, subtitle=company, amount=amount, date=later(-i//2))
    for i, (title, company, amount) in enumerate([
      ('收到客户预付款','云岚文化 · 山海之间','¥32,000.00'),('制作分包直接付款','白昼影棚 · 场地租赁','¥3,500.00'),
      ('支付供应商款','海边工作室 · 美术置景','¥8,400.00'),('制片预支备用金','外景拍摄','¥2,000.00'),
      ('收到客户款（冲应收）','野岸咖啡 · 城市系列','¥18,600.00'),('支付供应商款','灯光设备租赁','¥4,800.00'),
      ('制作分包直接付款','后期调色','¥4,200.00')])])
data = base64.b64encode(json.dumps(sample, ensure_ascii=False).encode()).decode()
(src / 'NativeTestWorkspace.swift').write_text('''
#if DEBUG && targetEnvironment(simulator)
import Foundation
import SwiftUI

@MainActor
struct NativeTestWorkspace: View {
    static let route = ProcessInfo.processInfo.environment["BIIN_SCREEN"] ?? "overview"
    static let records = try! JSONDecoder().decode([String: WorkspaceReply].self,
        from: Data(base64Encoded: "FIXTURE")!)
    static var selected: WorkspaceTab {
        route == "project" ? .projects : (WorkspaceTab(rawValue: route) ?? .overview)
    }
    static func path(_ section: NativeSection) -> [String] {
        route == "project" && section == .projects ? ["project"] : []
    }

    var body: some View {
        let client = NativeClient(request: { action, _ in Self.records[action]! },
                                  open: { _ in }, session: 1, available: true)
        Group {
            if Self.route == "editor" {
                NavigationStack {
                    NativeEditor(section: .leads, client: client, revision: 51, day: Date()) { _ in }
                }
                .environment(\\.calendar, WorkspaceDates.calendar)
                .environment(\\.timeZone, WorkspaceDates.calendar.timeZone)
            } else {
                NativeTabs(client: client) { Text("我的") }
            }
        }
        .tint(Color.accentColor)
        .task {
            try? await Task.sleep(for: .seconds(3))
            try? Data(Self.route.utf8).write(to: URL.documentsDirectory.appending(path: "biin-ready"))
        }
    }
}
#endif
'''.replace('FIXTURE', data))

def replace(file, before, after):
    path = src / file
    text = path.read_text()
    assert text.count(before) == 1
    path.write_text(text.replace(before,after))

# Set the initial tab and navigation path. Keep the product's tabs, bars, rows and styles.
replace('BiinApp.swift', 'TabView {',
        'TabView(selection: Binding<WorkspaceTab>.constant(NativeTestWorkspace.selected)) {')
replace('BiinApp.swift', 'NavigationStack { NativeScreen(section: section, client: client) }',
'''NavigationStack(path: Binding<[String]>.constant(NativeTestWorkspace.path(section))) {
                            NativeScreen(section: section, client: client)
                                .navigationDestination(for: String.self) { _ in
                                    NativeScreen(section: .project, client: client, projectID: "mock-p1")
                                }
                        }''')
replace('NativeEditor.swift', 'self.initialDay = day', '''self.initialDay = day
        if NativeTestWorkspace.route == "editor" {
            _title = State(initialValue: "春季品牌片 · 外景拍摄")
            _company = State(initialValue: "云岚文化")
            _person = State(initialValue: "林制片")
            _contact = State(initialValue: "studio@example.com")
            _note = State(initialValue: "周五前确认取景地和主视觉方案。")
        }''')
