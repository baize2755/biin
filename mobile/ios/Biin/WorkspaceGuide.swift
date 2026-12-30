import SwiftUI

@MainActor
struct WorkspaceGuide: View {
    let topic: GuideTopic
    let client: NativeClient?
    var ready = false
    var offline: (title: String, attention: String, steps: String)? = nil
    @State private var presented = false
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Button { presented = true } label: {
            Image(systemName: "sparkles")
                .font(.system(size: 19, weight: .medium))
                .foregroundStyle(LinearGradient(colors: [.cyan, .indigo, .purple],
                                                startPoint: .topLeading, endPoint: .bottomTrailing))
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel("\((offline ?? topic.guidance).title)使用提示")
        .accessibilityIdentifier("native-guide-\(topic.rawValue)")
        .sheet(isPresented: $presented) {
            GuideSheet(topic: topic, client: offline == nil ? client : nil, info: offline ?? topic.guidance)
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
                .opacity(phase == .active ? 1 : 0)
                .accessibilityHidden(phase != .active)
        }
        .onChange(of: client?.session) { _, _ in presented = false }
        .onChange(of: client?.available) { _, active in if active == false { presented = false } }
        #if DEBUG && targetEnvironment(simulator)
        .task(id: ready) {
            if ready && topic == .project && NativeTestWorkspace.scene == "guide" { presented = true }
        }
        #endif
    }
}

private struct GuideSheet: View {
    let topic: GuideTopic
    let client: NativeClient?
    let info: (title: String, attention: String, steps: String)
    @Environment(\.dismiss) private var dismiss
    @State private var canAsk = false
    @State private var asking = false
    @State private var advice = ""
    @State private var failed = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    paragraph("注意事项", icon: "lightbulb", text: info.attention)
                    paragraph("操作指引", icon: "list.bullet", text: info.steps)
                    if !advice.isEmpty {
                        paragraph("AI 建议", icon: "sparkles", text: advice)
                    }
                    if failed {
                        Text("暂时无法生成建议，可继续查看上面的本机提示。")
                            .foregroundStyle(.secondary)
                    }
                    if canAsk {
                        VStack(spacing: 10) {
                            Button { asking = true } label: {
                                HStack {
                                    if asking { ProgressView() }
                                    Text(asking ? "整理中…" : "请 AI 补充建议")
                                }
                                .frame(maxWidth: .infinity, minHeight: 28)
                            }
                            .modifier(PrimarySaveStyle())
                            .accessibilityIdentifier("native-guide-generate")
                            .disabled(asking)
                            Text("只发送页面类型，不发送表单内容或项目资料。生成建议可能消耗 AI 额度。")
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                }
                .padding(20)
                .frame(maxWidth: 620, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .navigationTitle(info.title + "提示")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }.accessibilityIdentifier("native-guide-close")
                }
            }
        }
        #if DEBUG && targetEnvironment(simulator)
        .task { await NativeTestWorkspace.signal("guide") }
        #endif
        .task {
            // The initial read only asks whether this account can opt into AI.
            guard let client, client.available else { return }
            let access = try? await client.request("guide", ["topic": topic.rawValue, "generate": false])
            if !Task.isCancelled { canAsk = access?.ok == true && access?.canAsk == true }
        }
        .task(id: asking) {
            guard asking, canAsk, let client else { return }
            defer { asking = false }
            failed = false
            do {
                let reply = try await client.request("guide", ["topic": topic.rawValue, "generate": true])
                try Task.checkCancellation()
                guard reply.ok, reply.ai == true, let text = reply.summary, !text.isEmpty else {
                    failed = true
                    return
                }
                advice = text
            } catch is CancellationError {
                return
            } catch {
                failed = true
            }
        }
    }

    private func paragraph(_ title: String, icon: String, text: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(title, systemImage: icon).font(.headline).foregroundStyle(Color.accentColor)
            Text(text).lineSpacing(5).fixedSize(horizontal: false, vertical: true)
        }
    }
}
