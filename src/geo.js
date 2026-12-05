/* 定位封装层：Capacitor Geolocation 三种模式（省电/智能/关闭）+ 浏览器 Web API + 演示模式 */
import { Geolocation } from '@capacitor/geolocation';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';

let watchId = null;
let demoTimer = null;
let demoIndex = 0;
let demoPrev = null;
let onPos = null;
let onErr = null;
let onResume = null;
let running = false;
let mode = 'power';   // power / smart / off

const isNative = Capacitor.isNativePlatform();

// 演示模式：模拟连续移动（步行→骑行→驾车→静止循环）
const demoProfile = [
  { speed: 1.2, seconds: 12 },
  { speed: 5.0, seconds: 16 },
  { speed: 15, seconds: 18 },
  { speed: 0,   seconds: 12 }
];
function demoNext() {
  let seg = null, acc = 0;
  for (let i = 0; i < demoProfile.length; i++) {
    acc += demoProfile[i].seconds;
    if (demoIndex < acc) { seg = demoProfile[i]; break; }
  }
  if (!seg) { demoIndex = 0; seg = demoProfile[0]; }
  if (!demoPrev) {
    demoPrev = { lat: 39.9087, lng: 116.3975, alt: 398, t: Date.now() };
  } else {
    const dist = seg.speed * 1;
    const bearing = 75 * Math.PI / 180;
    const dLat = (dist / 111320) * Math.cos(bearing);
    const dLng = (dist / (111320 * Math.cos(demoPrev.lat * Math.PI / 180))) * Math.sin(bearing);
    demoPrev = {
      lat: demoPrev.lat + dLat, lng: demoPrev.lng + dLng,
      alt: 398 + Math.round(Math.sin(demoIndex / 9) * 12), t: demoPrev.t + 1000
    };
  }
  demoIndex++;
  if (onPos) onPos({
    lat: demoPrev.lat, lng: demoPrev.lng, altitude: demoPrev.alt,
    accuracy: 8, speed: seg.speed, timestamp: demoPrev.t
  });
}

try {
  CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive && onResume) onResume();
  });
} catch (e) {}

// 根据模式生成定位选项
function optsForMode(m) {
  if (m === 'power') {
    // 省电：低精度、允许较大缓存、较长超时
    return { enableHighAccuracy: false, timeout: 20000, maximumAge: 10000 };
  }
  // 智能：高精度、实时
  return { enableHighAccuracy: true, timeout: 10000, maximumAge: 2000 };
}

export const Geo = {
  isNative: () => isNative,
  getMode: () => mode,
  setMode(m) { mode = m; },

  async start(options, onPosition, onError, onAppResume) {
    onPos = onPosition;
    onErr = onError;
    onResume = onAppResume || null;
    const opts = options || {};
    mode = opts.mode || mode;

    if (running) await this.stop();

    // 关闭定位模式：不启动任何采样
    if (mode === 'off') {
      running = false;
      return;
    }
    running = true;

    if (opts.demo) {
      demoIndex = 0; demoPrev = null;
      demoTimer = setInterval(demoNext, 1000);
      demoNext();
      return;
    }

    try {
      const gopts = optsForMode(mode);
      watchId = await Geolocation.watchPosition(gopts, (pos, err) => {
        if (err) { if (onErr) onErr(err.message || '定位错误'); return; }
        if (onPos && pos && pos.coords) {
          const alt = pos.coords.altitude;
          onPos({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            altitude: (alt !== null && alt !== undefined && !isNaN(alt)) ? alt : null,
            accuracy: pos.coords.accuracy,
            speed: pos.coords.speed || 0,
            timestamp: pos.timestamp || Date.now()
          });
        }
      });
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
    try { return await Geolocation.requestPermissions(); }
    catch (e) { return null; }
  }
};
