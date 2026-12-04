/* 定位封装层：Capacitor Geolocation 插件（真机 + 浏览器 Web API 自动兼容）+ 演示模式 */
import { Geolocation } from '@capacitor/geolocation';
import { Capacitor } from '@capacitor/core';

let nativeWatcherId = null;
let demoTimer = null;
let demoIndex = 0;
let demoPrev = null;
let onPos = null;
let onErr = null;

const isNative = Capacitor.isNativePlatform();

// 演示模式：沿虚拟路线模拟 GPS 点（步行 → 骑行 → 驾车）
const demoProfile = [
  { speed: 1.2, seconds: 12 },
  { speed: 5.0, seconds: 16 },
  { speed: 15, seconds: 18 }
];

function demoNext() {
  let seg = null, acc = 0;
  for (let i = 0; i < demoProfile.length; i++) {
    acc += demoProfile[i].seconds;
    if (demoIndex < acc) { seg = demoProfile[i]; break; }
  }
  if (!seg) seg = demoProfile[demoProfile.length - 1];

  if (!demoPrev) {
    demoPrev = { lat: 39.9087, lng: 116.3975, t: Date.now() };
  } else {
    const dist = seg.speed * 1;
    const bearing = 75 * Math.PI / 180;
    const dLat = (dist / 111320) * Math.cos(bearing);
    const dLng = (dist / (111320 * Math.cos(demoPrev.lat * Math.PI / 180))) * Math.sin(bearing);
    demoPrev = { lat: demoPrev.lat + dLat, lng: demoPrev.lng + dLng, t: demoPrev.t + 1000 };
  }
  demoIndex++;

  if (onPos) onPos({ lat: demoPrev.lat, lng: demoPrev.lng, accuracy: 8, speed: seg.speed, timestamp: demoPrev.t });
}

export const Geo = {
  isNative: () => isNative,

  async start(options, onPosition, onError) {
    onPos = onPosition;
    onErr = onError;
    const opts = options || {};

    if (opts.demo) {
      demoIndex = 0; demoPrev = null;
      demoTimer = setInterval(demoNext, 1000);
      demoNext();
      return;
    }

    await this.stop();

    try {
      // Capacitor Geolocation 真机走原生后台定位，浏览器走 Web Geolocation API
      nativeWatcherId = await Geolocation.watchPosition(
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 2000 },
        (pos, err) => {
          if (err) { if (onErr) onErr(err.message || '定位错误'); return; }
          if (onPos && pos && pos.coords) {
            onPos({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
              speed: pos.coords.speed || 0,
              timestamp: pos.timestamp || Date.now()
            });
          }
        }
      );
    } catch (e) {
      if (onErr) onErr('启动定位失败：' + (e.message || e));
    }
  },

  async stop() {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
    if (nativeWatcherId !== null) {
      try { await Geolocation.clearWatch({ id: nativeWatcherId }); } catch (e) {}
      nativeWatcherId = null;
    }
    onPos = null;
    onErr = null;
  }
};
