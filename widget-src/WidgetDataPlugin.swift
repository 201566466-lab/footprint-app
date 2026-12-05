// Capacitor 插件：把 JS 统计数据写入 App Group 共享存储，供桌面小组件读取
import Foundation
import Capacitor
import WidgetKit

@objc(WidgetDataPlugin)
public class WidgetDataPlugin: CAPPlugin {

    private let groupID = "group.com.tt.footprint"
    private let keyStats = "footprint_widget_stats"

    private func defaults() -> UserDefaults? {
        return UserDefaults(suiteName: groupID)
    }

    // JS 调用：WidgetData.sync({ date, distance, stops, moveMinutes, maxSpeed })
    @objc func sync(_ call: CAPPluginCall) {
        let date = call.getString("date") ?? ""
        let distance = call.getString("distance") ?? "0.00"
        let stops = call.getInt("stops") ?? 0
        let moveMinutes = call.getInt("moveMinutes") ?? 0
        let maxSpeed = call.getString("maxSpeed") ?? "0.00"

        let payload: [String: Any] = [
            "date": date,
            "distance": distance,
            "stops": stops,
            "moveMinutes": moveMinutes,
            "maxSpeed": maxSpeed,
            "updatedAt": Date().timeIntervalSince1970
        ]
        defaults()?.set(payload, forKey: keyStats)
        // 通知小组件刷新时间线
        if #available(iOS 14.0, *) {
            WidgetCenter.shared.reloadAllTimelines()
        }
        call.resolve(["ok": true])
    }
}
