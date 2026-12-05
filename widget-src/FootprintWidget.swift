// 桌面小组件：显示日期 + 总里程/共停留/移动时长/最高时速
import WidgetKit
import SwiftUI

struct WidgetStats {
    var date: String
    var distance: String
    var stops: Int
    var moveMinutes: Int
    var maxSpeed: String

    static let empty = WidgetStats(date: "", distance: "0.00", stops: 0, moveMinutes: 0, maxSpeed: "0.00")

    init(dict: [String: Any]?) {
        let d = dict ?? [:]
        self.date = d["date"] as? String ?? ""
        self.distance = d["distance"] as? String ?? "0.00"
        self.stops = d["stops"] as? Int ?? 0
        self.moveMinutes = d["moveMinutes"] as? Int ?? 0
        self.maxSpeed = d["maxSpeed"] as? String ?? "0.00"
    }
}

func loadWidgetStats() -> WidgetStats {
    let defaults = UserDefaults(suiteName: "group.com.tt.footprint")
    let dict = defaults?.dictionary(forKey: "footprint_widget_stats")
    return WidgetStats(dict: dict)
}

struct FootprintEntry: TimelineEntry {
    let date: Date
    let stats: WidgetStats
}

struct FootprintProvider: TimelineProvider {
    func placeholder(in context: Context) -> FootprintEntry {
        FootprintEntry(date: Date(), stats: loadWidgetStats())
    }
    func getSnapshot(in context: Context, completion: @escaping (FootprintEntry) -> Void) {
        completion(FootprintEntry(date: Date(), stats: loadWidgetStats()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<FootprintEntry>) -> Void) {
        let entry = FootprintEntry(date: Date(), stats: loadWidgetStats())
        // 每 15 分钟刷新一次
        let next = Calendar.current.date(byAdding: .minute, value: 15, to: Date()) ?? Date().addingTimeInterval(900)
        completion(Timeline(entries: [entry], policy: .after(next)))
    }
}

struct FootprintWidgetEntryView: View {
    var entry: FootprintProvider.Entry
    @Environment(\.widgetFamily) var family

    var body: some View {
        ZStack {
            LinearGradient(gradient: Gradient(colors: [
                Color(red: 0.09, green: 0.10, blue: 0.14),
                Color(red: 0.14, green: 0.17, blue: 0.24)
            ]), startPoint: .topLeading, endPoint: .bottomTrailing)

            VStack(alignment: .leading, spacing: 8) {
                Text(displayDate(entry.stats.date))
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(.white.opacity(0.92))

                HStack(spacing: 8) {
                    statBox(title: "总里程", value: entry.stats.distance + " 公里", color: .red)
                    statBox(title: "共停留", value: "\(entry.stats.stops) 次", color: .white)
                }
                HStack(spacing: 8) {
                    statBox(title: "移动时长", value: "\(entry.stats.moveMinutes) min", color: .white)
                    statBox(title: "最高时速", value: entry.stats.maxSpeed + " km/h", color: .white)
                }
            }
            .padding(12)
        }
    }

    private func displayDate(_ raw: String) -> String {
        if raw.isEmpty {
            let f = DateFormatter(); f.dateFormat = "yyyy年M月d日"; f.locale = Locale(identifier: "zh_CN")
            return f.string(from: Date())
        }
        return raw
    }

    private func statBox(title: String, value: String, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.system(size: 10)).foregroundColor(.white.opacity(0.55))
            Text(value).font(.system(size: 13, weight: .bold)).foregroundColor(color)
                .minimumScaleFactor(0.7).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(8)
        .background(Color.white.opacity(0.07))
        .cornerRadius(8)
    }
}

@main
struct FootprintWidget: Widget {
    let kind: String = "FootprintWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: FootprintProvider()) { entry in
            FootprintWidgetEntryView(entry: entry)
        }
        .configurationDisplayName("足迹记录")
        .description("总里程、停留、移动时长与最高时速")
        .supportedFamilies([.systemMedium])
    }
}
