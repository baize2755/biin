import SwiftUI

struct ProjectSummary: View {
    let page: WorkspaceReply
    let lifecycle: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            let caption = typeSize >= .xxLarge ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
                                                : AnyLayout(HStackLayout(spacing: 8))
            caption {
                Text("项目情况").font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
                if typeSize < .xxLarge { Spacer(minLength: 0) }
                if page.canLifecycle == true {
                    Button(action: lifecycle) {
                        HStack(spacing: 4) {
                            Text("全周期管理")
                            Image(systemName: "chevron.right").font(.caption.weight(.semibold))
                        }
                        .font(.subheadline.weight(.medium))
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderless)
                    .accessibilityIdentifier("native-project-lifecycle")
                }
            }
            VStack(alignment: .leading, spacing: 7) {
                Text(page.title).font(.title2.bold()).accessibilityAddTraits(.isHeader)
                if !page.subtitle.isEmpty { Text(page.subtitle).font(.subheadline).foregroundStyle(.secondary) }
            }
            if !page.metrics.isEmpty {
                Divider()
                MetricSummary(fields: page.metrics)
            }
        }
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct ProjectControls: View {
    let section: NativeSection
    let page: WorkspaceReply
    let perform: (ProjectOperation) -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    @ViewBuilder
    var body: some View {
        if section == .projects && page.canCreate == true {
            HStack {
                Spacer()
                Button { perform(.create) } label: {
                    Image(systemName: "plus").font(.title2.weight(.semibold))
                        .frame(width: 32, height: 32)
                }
                .modifier(PrimarySaveStyle())
                .buttonBorderShape(.circle)
                .tint(Color(red: 0.23, green: 0.31, blue: 0.67))
                .accessibilityLabel("新建项目")
                .accessibilityIdentifier("native-project-create")
            }
            .padding(.trailing, 20).padding(.bottom, 12)
        } else if section == .project && (page.canContracts == true || page.canRecord == true || page.canEdit == true) {
            let layout = typeSize >= .xxLarge ? AnyLayout(VStackLayout(spacing: 4))
                                               : AnyLayout(HStackLayout(spacing: 12))
            layout {
                if page.canContracts == true {
                    Button { perform(.contracts) } label: {
                        Label("合同", systemImage: "doc.text")
                            .frame(minWidth: 44, minHeight: 48)
                            .contentShape(Rectangle())
                    }
                    .accessibilityIdentifier("native-project-contracts")
                }
                if page.canRecord == true {
                    Button { perform(.entry) } label: {
                        Text("记业务").font(.headline).frame(maxWidth: .infinity, minHeight: 28)
                    }
                    .modifier(PrimarySaveStyle())
                    .tint(Color(red: 0.23, green: 0.31, blue: 0.67))
                    .accessibilityIdentifier("native-project-entry")
                } else if typeSize < .xxLarge {
                    Spacer()
                }
                if page.canEdit == true {
                    Menu {
                        Button { perform(.edit) } label: { Label("编辑", systemImage: "pencil") }
                            .accessibilityIdentifier("native-project-edit")
                    } label: {
                        Image(systemName: "ellipsis.circle").font(.title2)
                            .frame(width: 44, height: 48).contentShape(Rectangle())
                    }
                    .accessibilityLabel("更多项目操作")
                    .accessibilityIdentifier("native-project-more")
                }
            }
            .padding(.horizontal, 20).padding(.vertical, 8)
            .background(.regularMaterial)
        }
    }
}
