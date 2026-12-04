/* 定位封装层：Capacitor Geolocation（真机原生后台定位 / 浏览器 Web API）+ 演示模式 */
import { Geolocation } from '@capacitor/geolocation';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';

let watchId = null;
let demoTimer = null;
let demoIndex = 0;
let demoPrev = null;
let onPos = null;
let onErr = null;
let onResume = null;   // App 回到前台的回调
let running = false;

const isNative = Capacitor.isNativePlatform();

// 演示模式：模拟连续移动（步行→骑行→驾车循环），用于浏览器验证自动分段
const demoProfile = [
  { speed: 1.2, seconds: 12 },
  { speed: 5.0, seconds: 16 },
  { speed: 15, seconds: 18 },
  { speed: 0,   seconds: 12 }   // 静止段，验证自动分段
];

function demoNext() {
  let seg = null, acc = 0;
  for (let i = 0; i < demoProfile.length; i++) {
    acc += demoProfile[i].seconds;
    if (demoIndex < acc) { seg = demoProfile[i]; break; }
  }
  if (!seg) { demoIndex = 0; seg = demoProfile[0]; }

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

// 监听 App 回到前台（Web 环境下 Capacitor App 插件可能无实现，做容错）
try {
  CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive && onResume) onResume();
  });
} catch (e) {}

export const Geo = {
  isNative: () => isNative,

  async start(options, onPosition, onError, onAppResume) {
    onPos = onPosition;
    onErr = onError;
    onResume = onAppResume || null;
    const opts = options || {};

    if (running) await this.stop();
    running = true;

    if (opts.demo) {
      demoIndex = 0; demoPrev = null;
      demoTimer = setInterval(demoNext, 1000);
      demoNext();
      return;
    }

    try {
      // 真机：原生持续后台定位（需 UIBackgroundModes=location + 始终授权）
      // 浏览器：Web Geolocation API
      watchId = await Geolocation.watchPosition(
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
    if (watchId !== null) {
      try { await Geolocation.clearWatch({ id: watchId }); } catch (e) {}
      watchId = null;
    }
    running = false;
  },

  async requestPermissions() {
    try {
      const perm = await Geolocation.requestPermissions();
      return perm;
    } catch (e) {
      return null;
    }
  }
};
