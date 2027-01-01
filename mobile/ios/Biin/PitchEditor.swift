import SwiftUI

/// Only the fields and actions offered by the current studio are rendered.
/// Final allocations, permissions and amounts always come back from the server.
@MainActor
struct PitchEditor: View {
    let client: NativeClient
    let result: PitchResult
    let action: PitchAction
    let audience, origin: String
    let saved: (PitchResult) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var values = [String: String]()
    @State private var people = [PitchAllocation.Partner]()
    @State private var members = [PitchResult.Member]()
    @State private var loaded = false
    @State private var saving = false
    @State private var discard = false
    @State private var issue = ""
    @State private var previous = [String: String]()
    @State private var requestID = UUID().uuidString
    private var own: String { result.code ?? "" }
    private var dirty: Bool { loaded && values != action.defaults }
    private var preview: Result<PitchAllocation, Error> {
        Result { try PitchAllocation.preview(people, owner: own, budget: values["budgetCents"] ?? "") }
    }
    private var validation: String? {
        for field in action.fields {
            let v = (values[field.key] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if field.kind == "check" {
                if field.required && v != "true" { return "请先核对并勾选确认。" }
            } else if field.key == "people" {
                if case .failure(let error) = preview { return error.localizedDescription }
            } else if field.required, v.isEmpty { return "请填写" + field.label + "。" }
            else if field.kind == "amount", (PitchAllocation.hundredths(v) ?? 0) <= 0 { return "金额须大于零，最多两位小数。" }
            else if field.kind == "number", (Int(v) ?? 0) <= 0 { return "请填写正整数。" }
            else if field.kind == "choice", !field.options.contains(where: { $0.value == v }) { return "请选择" + field.label + "。" }
        }
        return nil
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(result.item?.title ?? result.lead?.title ?? action.label).font(.headline)
                    if !action.hint.isEmpty { Text(action.hint).font(.subheadline).foregroundStyle(.secondary) }
                }
                ForEach(action.fields) { field in
                    if field.key == "people" { partners }
                    else { Section { input(field) } }
                }
                Section {
                    if !issue.isEmpty { Text(issue).foregroundStyle(.secondary) }
                    if let validation { Text(validation).font(.footnote) }
                    Button { Task { await submit() } } label: {
                        Text(saving ? "正在提交…" : "确认 · " + action.label).frame(maxWidth: .infinity, minHeight: 28)
                    }.modifier(PrimarySaveStyle()).disabled(!client.available || validation != nil || !loaded)
                        .accessibilityIdentifier("native-pitch-confirm")
                }
            }.privacySensitive().disabled(saving).scrollDismissesKeyboard(.interactively)
            .navigationTitle(action.label).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { if dirty { discard = true } else { dismiss() } }.disabled(saving)
                }
                ToolbarItem(placement: .primaryAction) {
                    WorkspaceGuide(topic: audience == "network" ? .network : .leads, client: client)
                }
            }
            .confirmationDialog("放弃未保存的修改？", isPresented: $discard, titleVisibility: .visible) {
                Button("放弃修改", role: .destructive) { dismiss() }
                Button("继续填写", role: .cancel) {}
            }
        }
        .interactiveDismissDisabled(saving || dirty)
        .task {
            guard !loaded else { return }
            values = action.defaults
            people = (values["people"] ?? "").split(separator: "\n").compactMap { row in
                let fields = row.split(separator: " ")
                guard fields.count == 2 else { return nil }
                return PitchAllocation.Partner(code: String(fields[0]), proportion: String(fields[1]))
            }
            loaded = true
            guard audience == "network", ["create", "terms", "task", "stage"].contains(action.kind),
                  let reply = try? await client.request("pitchMembers", [:]), reply.ok, !Task.isCancelled else { return }
            members = (reply.pitchMembers ?? []).filter { $0.code != own }
        }
    }

    private func update(_ key: String, _ value: String) {
        if key != "confirmed", values["confirmed"] != nil { values["confirmed"] = "" }
        values[key] = value
        issue = ""
    }
    private func value(_ key: String) -> Binding<String> {
        Binding(get: { values[key] ?? "" }, set: { update(key, $0) })
    }
    private func member(_ code: String) -> String {
        if code == own { return "我方" }
        guard let name = members.first(where: { $0.code == code })?.name else { return code }
        return name + " · " + code
    }

    @ViewBuilder private func input(_ field: PitchAction.Field) -> some View {
        let binding = value(field.key)
        switch field.kind {
        case "check":
            Toggle(field.label, isOn: Binding(get: { binding.wrappedValue == "true" }, set: { binding.wrappedValue = String($0) }))
        case "choice":
            Picker(field.label, selection: binding) {
                ForEach(field.options, id: \.value) { option in
                    Text(option.label == option.value ? member(option.value) : option.label).tag(option.value)
                }
            }
        case "date": LeadDay(title: field.label, value: binding)
        default:
            let code = field.label.contains("柏应号")
            VStack(alignment: .leading, spacing: 8) {
                Text(field.label + (field.required ? "" : "（选填）")).font(.subheadline).foregroundStyle(.secondary)
                TextField(field.label, text: binding, axis: .vertical)
                    .lineLimit(field.kind == "long" ? 3...10 : 1...4)
                    .keyboardType(field.kind == "amount" ? .decimalPad : code || field.kind == "number" ? .numberPad : .default)
                if code { directory(binding) }
            }
        }
    }

    @ViewBuilder private func directory(_ code: Binding<String>) -> some View {
        if !members.isEmpty {
            Menu("选择已有伙伴") {
                ForEach(members) { partner in
                    Button(member(partner.code)) { code.wrappedValue = partner.code }
                }
            }.frame(minHeight: 44)
        }
    }

    private func updatePeople() {
        update("people", people.map { $0.code + " " + $0.proportion }.joined(separator: "\n"))
    }

    private var partners: some View {
        Section("合伙人") {
            ForEach($people) { $partner in
                VStack(alignment: .leading, spacing: 8) {
                    Text(member(partner.code).isEmpty ? "合作伙伴" : member(partner.code)).font(.headline)
                    TextField("6 位柏应号", text: $partner.code).keyboardType(.numberPad)
                    directory($partner.code)
                    TextField("承担比例（%）", text: $partner.proportion).keyboardType(.decimalPad)
                    Button("移除伙伴", role: .destructive) { let id = partner.id; people.removeAll { $0.id == id } }
                        .buttonStyle(.borderless).frame(minHeight: 44)
                }
            }
            Button { people.append(.init()) } label: { Label("添加伙伴", systemImage: "plus") }
                .disabled(people.count >= 12)
            switch preview {
            case .failure(let error): Text(error.localizedDescription).font(.footnote)
            case .success(let plan):
                ForEach(plan.percentages.indices, id: \.self) { index in
                    let who = index == 0 ? "我方" : people.indices.contains(index - 1) ? member(people[index - 1].code) : "伙伴"
                    VStack(alignment: .leading, spacing: 5) {
                        Text(who + " · " + PitchAllocation.percent(plan.percentages[index])).font(.headline)
                        Text((values["loss"] == "owner" ? "中选后上限 " : "承担上限 ") + PitchAllocation.money(plan.limits[index]))
                            .monospacedDigit().foregroundStyle(Color.accentColor)
                    }
                }
                Text(people.isEmpty ? "我方独自承担，仍可采购伙伴的服务。" :
                     values["loss"] == "owner" ? "未中选或取消时我方承担全部已确认投入。" : "未中选或取消仍按比例分担，金额以验收为准。")
                    .font(.footnote)
            }
        }.onChange(of: people) { _, _ in updatePeople() }
    }

    private func submit() async {
        guard !saving, loaded else { return }
        if values["people"] != nil { updatePeopleIfNeeded() }
        guard validation == nil else { return }
        saving = true
        defer { saving = false }
        if previous != values { requestID = UUID().uuidString; previous = values }
        do {
            let input = try action.command(result: result, audience: audience, origin: origin, values: values, requestID: requestID)
            let next = try await client.pitch(input)
            guard next.code == result.code, let item = next.item, item.display != nil,
                  action.kind == "create" || item.id == result.item?.id else {
                issue = "结果待核对，请返回后刷新，勿重复提交。"
                return
            }
            saved(next)
        } catch { if !Task.isCancelled { issue = error.localizedDescription } }
    }
    private func updatePeopleIfNeeded() {
        let text = people.map { $0.code + " " + $0.proportion }.joined(separator: "\n")
        if text != values["people"] { update("people", text) }
    }
}
