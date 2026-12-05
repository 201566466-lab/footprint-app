/* 原生小组件数据桥接：把统计数据写入 App Group，供 WidgetKit 读取 */
import { registerPlugin } from '@capacitor/core';

const WidgetData = registerPlugin('WidgetData', {
  web: () => ({
    sync: async () => ({ ok: false })   // 浏览器/预览环境无原生插件，静默跳过
  })
});

let lastSync = 0;

/**
 * 同步统计数据到桌面小组件（节流：30 秒最多一次，避免频繁写磁盘）
 * @param {object} s { date, distance(km字符串), stops, moveMinutes, maxSpeed }
 */
export function syncWidget(s, force = false) {
  const now = Date.now();
  if (!force && now - lastSync < 30000) return;
  lastSync = now;
  WidgetData.sync(s).catch(() => {});
}
