import SwiftUI
import CoreLocation

@MainActor
struct TodayHeader: View {
    let client: NativeClient
    let reply: WorkspaceReply
    let hideAmounts: Bool
    @State private var brief: WorkspaceReply?
    @State private var ask = false
    @State private var failed = false
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            let layout = typeSize >= .xLarge ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
                                               : AnyLayout(HStackLayout(spacing: 18))
            layout {
                greeting
                if typeSize < .xLarge { Spacer(minLength: 0) }
                WeatherButton(client: client, page: reply)
            }
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(OverviewPrivacy.text(brief?.summary ?? reply.summary ?? "今天的工作安排可以在日历中查看。", hidden: hideAmounts))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .lineSpacing(5)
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
                .font(.footnote.weight(.medium)).foregroundStyle(.secondary)
            HStack(spacing: 9) {
                Image(systemName: "sparkles").font(.body)
                    .foregroundStyle(LinearGradient(colors: [.cyan, .indigo, .purple],
                                                    startPoint: .topLeading, endPoint: .bottomTrailing))
                    .accessibilityHidden(true)
                Text(brief?.greeting ?? reply.greeting ?? "你好")
                    .accessibilityAddTraits(.isHeader)
            }
            .font(.title2.weight(.semibold))
        }
    }

}

/// CLLocation never leaves the delegate. Only a supported city name is passed to the bridge.
@MainActor
private final class LocalWeatherCity: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published private(set) var city: String?
    @Published private(set) var message: String?
    @Published private(set) var locating = false

    private var source: CLLocationManager?
    private var places: [WeatherPlace] = []
    private var requested = false

    func resolve(_ candidates: [WeatherPlace], interactive: Bool) {
        cancel()
        city = nil
        guard !candidates.isEmpty else {
            message = "城市列表暂不可用，可手动选择。"
            return
        }
        let manager = CLLocationManager()
        source = manager
        manager.desiredAccuracy = kCLLocationAccuracyReduced
        places = candidates
        locating = true
        manager.delegate = self
        if manager.authorizationStatus == .notDetermined {
            if interactive {
                manager.requestWhenInUseAuthorization()
            } else {
                finish("请重新允许定位，或手动选择城市。")
            }
        } else {
            locationManagerDidChangeAuthorization(manager)
        }
    }

    func cancel() {
        finish(nil)
    }

    private func finish(_ error: String?) {
        source?.delegate = nil
        source?.stopUpdatingLocation()
        source = nil
        places.removeAll()
        locating = false
        requested = false
        message = error
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard manager === source else { return }
        switch manager.authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways:
            guard !requested else { return }
            requested = true
            manager.requestLocation()
        case .notDetermined:
            break
        default:
            finish("未允许定位。可在系统设置中开启定位，或手动选择城市。")
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard manager === source else { return }
        guard let fix = locations.last, fix.horizontalAccuracy >= 0, fix.horizontalAccuracy <= 65_000,
              abs(fix.timestamp.timeIntervalSinceNow) < 3600 else {
            finish("暂时无法确定附近城市，请手动选择。")
            return
        }
        let match = WeatherPlace.closest(in: places) { place in
            fix.distance(from: CLLocation(latitude: place.lat, longitude: place.lon))
        }
        guard let match else {
            finish("附近 65 公里内没有支持的城市，请手动选择。")
            return
        }
        finish(nil)
        city = match
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        guard manager === source else { return }
        finish("暂时无法定位，请手动选择城市。")
    }
}

private struct WeatherButton: View {
    let client: NativeClient
    let page: WorkspaceReply
    @StateObject private var location = LocalWeatherCity()
    @State private var preference = ""
    @State private var automaticCheck = 0
    @State private var backgrounded = false
    @State private var weatherVersion = 0
    @State private var loaded = false
    @State private var choosing = false
    @State private var forecast: WorkspaceReply?
    @State private var failed = false
    @Environment(\.scenePhase) private var phase
    private let automatic = "@automatic"

    private var city: String {
        preference == automatic ? location.city ?? "" : preference
    }

    private func choose(_ value: String) {
        if value != automatic { location.cancel() }
        if let key = page.weatherPreference {
            if value.isEmpty {
                UserDefaults.standard.removeObject(forKey: key)
            } else {
                UserDefaults.standard.set(value, forKey: key)
            }
        }
        preference = value
        weatherVersion += 1
        choosing = false
    }

    var body: some View {
        Button {
            choosing = true
        } label: {
            HStack(spacing: 9) {
                WeatherDrawing(condition: forecast?.condition)
                VStack(alignment: .leading, spacing: 3) {
                    if city.isEmpty {
                        Text(preference == automatic ? (location.locating ? "定位中…" : "选择城市") : "添加天气")
                            .font(.subheadline.weight(.medium))
                    } else if let degrees = forecast?.temperature, let label = forecast?.label {
                        Text("\(degrees)°").font(.title2.weight(.semibold)).monospacedDigit()
                        HStack(spacing: 3) {
                            if preference == automatic { Image(systemName: "location.fill").accessibilityLabel("附近") }
                            Text("\(city) · \(label)")
                        }.font(.caption).foregroundStyle(.secondary)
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
            preference = page.weatherPreference.flatMap { UserDefaults.standard.string(forKey: $0) } ?? page.city ?? ""
            if preference == automatic { automaticCheck += 1 }
        }
        .onDisappear { location.cancel() }
        .onChange(of: client.available) { _, active in
            if !active { choosing = false; location.cancel() }
        }
        .onChange(of: phase) { _, next in
            if next == .background {
                location.cancel()
                backgrounded = true
            } else if next == .active && backgrounded {
                backgrounded = false
                if preference == automatic { automaticCheck += 1 }
            }
        }
        .onChange(of: location.city) { _, match in
            if match != nil { choose(automatic) }
        }
        .sheet(isPresented: $choosing, onDismiss: { location.cancel() }) {
            CityPicker(client: client, selection: preference, asOf: forecast?.asOf, location: location, choose: choose)
                .opacity(phase == .active ? 1 : 0)
                .accessibilityHidden(phase != .active)
        }
        .task(id: automaticCheck) {
            guard automaticCheck > 0, preference == automatic, client.available else { return }
            let list = try? await client.request("weather", [:])
            guard !Task.isCancelled, preference == automatic, phase == .active, !choosing else { return }
            location.resolve(list?.places ?? [], interactive: false)
        }
        .task(id: "\(city)-\(weatherVersion)") {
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
    @ObservedObject var location: LocalWeatherCity
    let choose: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var search = ""
    @State private var cities: [String]?
    @State private var places: [WeatherPlace] = []
    @State private var retry = false

    private var matches: [String] {
        (cities ?? []).filter { search.isEmpty || $0.localizedStandardContains(search) }
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    if !places.isEmpty {
                        Button { location.resolve(places, interactive: true) } label: {
                            Label(location.locating ? "正在定位…" : "使用当前位置", systemImage: "location.fill")
                                .frame(minHeight: 44)
                        }
                        .disabled(location.locating)
                        .accessibilityIdentifier("native-local-weather")
                    }
                    if let message = location.message {
                        Text(message).foregroundStyle(.secondary)
                    }
                    if !selection.isEmpty {
                        Button("关闭天气") { choose(""); dismiss() }
                    }
                } footer: {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("可手选城市，或允许使用大致位置。自动模式在本机匹配 65 公里内最近的城市，只发送城市名，不保存坐标。")
                        Text("气温取整、天气简译。")
                        Link("MET Norway", destination: URL(string: "https://api.met.no/weatherapi/locationforecast/2.0/documentation")!)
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
                places = result?.ok == true ? result?.places ?? [] : []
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
