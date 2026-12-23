#if DEBUG && targetEnvironment(simulator)
import SwiftUI

/// Runs only on an explicitly selected simulator fixture. It has no WebKit
/// instance, credentials, disk storage or network connection.
@MainActor
struct NativeTestWorkspace: View {
    @State private var lead = ""
    @State private var marked = false

    var body: some View {
        NativeTabs(client: NativeClient(request: reply, open: { _ in }, session: 1, available: true)) {
            Text("我的")
        }
    }

    private func reply(_ action: String, payload: [String: Any]) async throws -> WorkspaceReply {
        func item(_ title: String, done: Bool = false) -> WorkspaceItem {
            WorkspaceItem(id: "sample", title: title, subtitle: "", detail: "", status: "", amount: "",
                          date: "", end: "", kind: "", ref: "", fromTime: "", toTime: "", note: "", done: done, fields: [])
        }
        var rows: [WorkspaceItem] = []
        var metrics: [WorkspaceField] = []
        switch action {
        case "overview": metrics = [WorkspaceField(label: "营业收入", value: "¥2,580.00")]
        case "projects": rows = [item("春日短片")]
        case "project": rows = [item("分镜讨论")]
        case "leads": rows = lead.isEmpty ? [] : [item(lead)]
        case "createLead": lead = payload["title"] as? String ?? ""
        case "tax": rows = [item("增值税核对", done: marked)]
        case "markTax": marked = payload["done"] as? Bool ?? false
        default: break
        }
        return WorkspaceReply(ok: true, status: 200, error: "", title: "春日短片", subtitle: "",
                              revision: 1, canWrite: true, metrics: metrics, items: rows)
    }
}
#endif
