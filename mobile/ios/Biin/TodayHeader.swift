import SwiftUI

@MainActor
struct TodayHeader: View {
    let client: NativeClient
    let reply: WorkspaceReply
    @State private var brief: WorkspaceReply?
    @State private var ask = false
    @State private var failed = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .horizontal) {
                HStack {
                    greeting.fixedSize()
                    Spacer(minLength: 12)
                    weather.fixedSize()
                }
                VStack(alignment: .leading, spacing: 10) {
                    greeting
                    weather
                }
            }
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(brief?.summary ?? reply.summary ?? "今天的工作安排可以在日历中查看。")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineSpacing(4)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if reply.canAsk == true {
                    Button {
                        failed = false
                        ask = true
                    } label: {
                        Group {
                            if ask {
                                ProgressView()
                            } else {
                                Text(brief?.ai == true ? "AI 更新" : "AI 简报")
                                    .font(.subheadline.weight(.semibold))
                            }
                        }
                        .frame(minWidth: 44, minHeight: 44)
                        .fixedSize()
                    }
                    .accessibilityIdentifier("native-ask-today")
                    .accessibilityHint("使用工作台连接的豆包整理今天的日程和待办")
                    .disabled(ask)
                }
            }
            if failed {
                Text("AI 简报暂不可用，已保留原有摘要。").font(.footnote).foregroundStyle(.secondary)
            }
        }
        .task(id: ask) {
            guard ask else { return }
            defer { ask = false }
            do {
                let updated = try await client.request("brief", [:])
                try Task.checkCancellation()
                guard updated.ok, updated.ai == true, updated.summary?.isEmpty == false,
                      updated.date == reply.date else {
                    failed = true
                    return
                }
                brief = updated
            } catch is CancellationError {
                return
            } catch {
                failed = true
            }
        }
    }

    private var greeting: some View {
        VStack(alignment: .leading, spacing: 7) {
            let day = Date()
            Text(day, format: .dateTime.month().day().weekday(.wide).locale(Locale(identifier: "zh_CN")))
                .font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
            HStack(spacing: 9) {
                Image(systemName: "sparkles")
                    .foregroundStyle(LinearGradient(colors: [.cyan, .indigo, .purple],
                                                    startPoint: .topLeading, endPoint: .bottomTrailing))
                    .accessibilityHidden(true)
                Text(brief?.greeting ?? reply.greeting ?? "你好")
                    .accessibilityAddTraits(.isHeader)
            }
            .font(.title.bold())
        }
    }

    private var weather: some View {
        WeatherButton(client: client, page: reply)
    }
}

private struct WeatherButton: View {
    let client: NativeClient
    let page: WorkspaceReply
    @State private var city = ""
    @State private var loaded = false
    @State private var choosing = false
    @State private var forecast: WorkspaceReply?
    @State private var failed = false
    @Environment(\.scenePhase) private var phase

    var body: some View {
        Button {
            choosing = true
        } label: {
            HStack(spacing: 9) {
                WeatherDrawing(condition: forecast?.condition)
                VStack(alignment: .leading, spacing: 3) {
                    if city.isEmpty {
                        Text("添加天气").font(.subheadline.weight(.medium))
                    } else if let degrees = forecast?.temperature, let label = forecast?.label {
                        Text("\(degrees)°").font(.title2.weight(.semibold)).monospacedDigit()
                        Text("\(city) · \(label)").font(.caption).foregroundStyle(.secondary)
                    } else {
                        Text(city).font(.subheadline.weight(.medium))
                        Text(failed ? "暂不可用" : "正在更新…").font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("native-weather")
        .accessibilityHint("更换城市、关闭天气或查看数据来源")
        .onAppear {
            guard !loaded else { return }
            loaded = true
            if let key = page.weatherPreference {
                city = UserDefaults.standard.string(forKey: key) ?? ""
            } else {
                city = page.city ?? ""
            }
        }
        .onChange(of: client.available) { _, active in
            if !active { choosing = false }
        }
        .sheet(isPresented: $choosing) {
            CityPicker(client: client, selection: city, asOf: forecast?.asOf) { value in
                if let key = page.weatherPreference {
                    if value.isEmpty {
                        UserDefaults.standard.removeObject(forKey: key)
                    } else {
                        UserDefaults.standard.set(value, forKey: key)
                    }
                }
                city = value
            }
            .opacity(phase == .active ? 1 : 0)
            .accessibilityHidden(phase != .active)
        }
        .task(id: city) {
            failed = false
            forecast = nil
            let selected = city
            guard !selected.isEmpty else { return }
            do {
                let result = try await client.request("weather", ["city": selected])
                try Task.checkCancellation()
                guard selected == city, result.ok, result.city == city,
                      result.temperature != nil, result.label != nil else {
                    failed = true
                    return
                }
                forecast = result
            } catch is CancellationError {
                return
            } catch {
                failed = true
            }
        }
    }
}

private struct CityPicker: View {
    let client: NativeClient
    let selection: String
    let asOf: String?
    let choose: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var search = ""
    @State private var cities: [String]?
    @State private var retry = false

    private var matches: [String] {
        (cities ?? []).filter { search.isEmpty || $0.localizedStandardContains(search) }
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    if !selection.isEmpty {
                        Button("关闭天气") { choose(""); dismiss() }
                    }
                } footer: {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("仅将所选城市发给工作台，不读取定位。可随时关闭。")
                        Text("天气来自 MET Norway，气温取整、天气简译。")
                        Link("CC BY 4.0", destination: URL(string: "https://creativecommons.org/licenses/by/4.0/")!)
                        if let asOf {
                            let parser = ISO8601DateFormatter()
                            if let instant = parser.date(from: asOf) {
                                Text("预报时间 \(instant.formatted(date: .abbreviated, time: .shortened))")
                            }
                        }
                    }
                }
                if let cities {
                    if cities.isEmpty {
                        Button("城市列表暂不可用，点此重试") { retry.toggle() }
                    } else if matches.isEmpty {
                        ContentUnavailableView.search(text: search)
                    } else {
                        ForEach(matches, id: \.self) { place in
                            Button { choose(place); dismiss() } label: {
                                HStack {
                                    Text(place).foregroundStyle(.primary)
                                    Spacer()
                                    if place == selection {
                                        Image(systemName: "checkmark").accessibilityLabel("已选择")
                                    }
                                }
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                            }
                        }
                    }
                } else {
                    ProgressView("正在加载城市…")
                }
            }
            .searchable(text: $search, prompt: "搜索城市")
            .navigationTitle("天气城市")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
            }
            .task(id: retry) {
                cities = nil
                let result = try? await client.request("weather", [:])
                guard !Task.isCancelled else { return }
                cities = result?.ok == true ? result?.cities ?? [] : []
            }
        }
    }
}

private struct WeatherDrawing: View {
    let condition: String?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var phase

    private var symbol: String {
        switch condition {
        case "sun": "sun.max.fill"
        case "rain": "cloud.rain.fill"
        case "storm": "cloud.bolt.rain.fill"
        case "snow": "cloud.snow.fill"
        case "fog": "cloud.fog.fill"
        case "cloudy": "cloud.fill"
        default: "cloud.sun.fill"
        }
    }

    var body: some View {
        let animated = condition != nil && phase == .active && !reduceMotion
        TimelineView(.animation(minimumInterval: 1.0 / 15, paused: !animated)) { clock in
            let t = animated ? clock.date.timeIntervalSinceReferenceDate : 0
            ZStack {
                Image(systemName: symbol)
                    .symbolRenderingMode(.multicolor)
                    .font(.system(size: 34))
                    .shadow(color: Color.indigo.opacity(0.25), radius: 5, y: 3)
                    .offset(y: animated ? 1.5 * sin(t * 1.6) : 0)
                if condition == "snow" || condition == "rain" || condition == "storm" {
                    Canvas { context, _ in
                        for i in 0..<7 {
                            let progress = (t * 0.65 + Double(i) / 7).truncatingRemainder(dividingBy: 1)
                            let x = 10 + Double((i * 7) % 34) - progress * 4
                            let y = 30 + progress * 18
                            let flake = condition == "snow"
                            let rect = CGRect(x: x, y: y, width: flake ? 3 : 1.6, height: flake ? 3 : 4)
                            context.fill(Path(ellipseIn: rect), with: .color(.cyan.opacity(1 - progress)))
                        }
                    }
                } else if condition == "sun" {
                    Image(systemName: "sparkle")
                        .font(.caption2)
                        .foregroundStyle(.orange)
                        .offset(x: 18, y: -14)
                        .opacity(0.7 + 0.3 * cos(t * 2))
                }
            }
        }
        .frame(width: 50, height: 50)
        .accessibilityHidden(true)
    }
}
