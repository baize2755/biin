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
    let page: WorkspaceReply
    let compact: Bool
    let perform: (ProjectOperation) -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    @ViewBuilder
    var body: some View {
        if (page.canContracts == true || page.canRecord == true || page.canEdit == true) {
            let condensed = compact && typeSize < .xLarge
            let layout = typeSize >= .xxLarge ? AnyLayout(VStackLayout(spacing: 4))
                                               : AnyLayout(HStackLayout(spacing: 12))
            layout {
                if page.canContracts == true {
                    Button { perform(.contracts) } label: {
                        Text("合同").font(.headline)
                            .frame(minWidth: 44, minHeight: 48)
                            .contentShape(Rectangle())
                    }
                    .accessibilityIdentifier("native-project-contracts")
                }
                if page.canRecord == true {
                    Button { perform(.entry) } label: {
                        Label("记业务", systemImage: "plus").font(.headline)
                            .frame(maxWidth: .infinity, minHeight: 48)
                            .background(Color(red: 0.23, green: 0.31, blue: 0.67), in: Capsule())
                            .foregroundStyle(.white)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("native-project-entry")
                } else if typeSize < .xxLarge {
                    Spacer()
                }
                if page.canEdit == true {
                    Menu {
                        Button { perform(.edit) } label: { Label("编辑", systemImage: "pencil") }
                            .accessibilityIdentifier("native-project-edit")
                    } label: {
                        Image(systemName: "ellipsis").font(.title3.weight(.semibold))
                            .frame(width: 44, height: 48).contentShape(Rectangle())
                    }
                    .accessibilityLabel("更多项目操作")
                    .accessibilityIdentifier("native-project-more")
                }
            }
            .frame(maxWidth: condensed ? 248 : 500)
            .padding(.horizontal, 16).padding(.vertical, condensed ? 4 : 8)
            .modifier(FloatingGlass())
            .padding(.horizontal, 16).padding(.bottom, 10)
        }
    }
}

/// Only transition when crossing a threshold. Keep a small dead band so that
/// changing the safe-area inset cannot flip the bar repeatedly at the boundary.
struct ProjectScrollObserver: ViewModifier {
    let enabled: Bool
    @Binding var compact: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        if #available(iOS 18.0, *), enabled {
            content.onScrollGeometryChange(for: Int.self) { geometry in
                let distance = geometry.contentOffset.y + geometry.contentInsets.top
                return distance > 112 ? 1 : (distance < 48 ? -1 : 0)
            } action: { _, band in
                guard band != 0, compact != (band > 0) else { return }
                withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.22)) {
                    compact = band > 0
                }
            }
        } else {
            content
        }
    }
}

private struct FloatingGlass: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var reduce

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: 30, style: .continuous)
        if reduce {
            content.background(Color(uiColor: .secondarySystemGroupedBackground), in: shape)
        } else if #available(iOS 26.0, *) {
            content.glassEffect(.regular, in: shape)
        } else {
            content.background(.ultraThinMaterial, in: shape)
                .shadow(color: .black.opacity(0.10), radius: 12, y: 5)
        }
    }
}

struct FloatingCreateButton: View {
    let label: String
    let identifier: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: "plus").font(.title2.weight(.semibold))
                .frame(width: 36, height: 36)
        }
        .modifier(PrimarySaveStyle())
        .buttonBorderShape(.circle)
        .tint(Color(red: 0.23, green: 0.31, blue: 0.67))
        .accessibilityLabel(label)
        .accessibilityIdentifier(identifier)
        .padding(.trailing, 20).padding(.bottom, 12)
    }
}

/// Extend the backdrop, leaving the controls within the system's safe area.
struct MobileCanvas: View {
    var body: some View {
        Color(uiColor: .systemGroupedBackground)
            .overlay(alignment: .top) {
                LinearGradient(colors: [Color.indigo.opacity(0.13), Color.teal.opacity(0.05), Color.clear],
                               startPoint: .topLeading, endPoint: .bottom)
                    .frame(height: 330)
            }
            .ignoresSafeArea()
    }
}
