/* 地图封装：Leaflet + 高德瓦片（可切标准/卫星），实时轨迹线、当前位置、历史轨迹回放 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { wgs84ToGcj02 } from './coords.js';

const GAODE_NORMAL = 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}';
const GAODE_NORMAL_BAK = 'https://wprd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&style=7&x={x}&y={y}&z={z}';
const GAODE_SAT = 'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}';

let map = null;
let liveLayer = null;      // 当前段轨迹
let liveLine = null;
let meMarker = null;
let historyLayer = null;
let curTileLayer = null;
let tileErrCount = 0;      // 连续瓦片错误计数
let usingBackup = false;   // 是否已切到备用源

// 创建瓦片层并附带失败兜底：连续多次加载失败时自动切到备用域名
function makeTileLayer(mode) {
  const url = mode === 'sat' ? GAODE_SAT : (usingBackup ? GAODE_NORMAL_BAK : GAODE_NORMAL);
  const layer = L.tileLayer(url, { subdomains: '1234', maxZoom: 19 });
  layer.on('tileerror', () => {
    tileErrCount += 1;
    // 连续 6 次失败且尚未切换 -> 换备用域名重新加载
    if (tileErrCount >= 6 && !usingBackup && mode !== 'sat') {
      usingBackup = true;
      tileErrCount = 0;
      if (map && curTileLayer) map.removeLayer(curTileLayer);
      curTileLayer = makeTileLayer('normal').addTo(map);
      curTileLayer.bringToBack();
    }
  });
  layer.on('tileload', () => { tileErrCount = 0; });
  return layer;
}

// 多次刷新容器尺寸，兼容 Cordova/Capacitor WebView 首次布局延迟导致的地图塌陷
function scheduleInvalidate() {
  [0, 80, 250, 600, 1200].forEach(ms => setTimeout(() => { if (map) map.invalidateSize(); }, ms));
}

// 两点间距（米）
function distM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// 数字标记图标（蓝底白字，白描边）
function numberIcon(n) {
  return L.divIcon({
    className: 'num-marker',
    html: '<div class="num-dot">' + n + '</div>',
    iconSize: [18, 18],
    iconAnchor: [9, 9]
  });
}

// 沿轨迹挑选编号点：按总距离自动分配间隔，最多约 10 个，绑定时间气泡
function addNumberedMarkers(layer, points) {
  if (!points || points.length < 2) return;
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distM(points[i - 1], points[i]);
  if (total < 60) return; // 太短不标
  const interval = Math.max(total / 10, 80);
  let acc = 0, count = 0;
  for (let i = 1; i < points.length - 1; i++) {
    acc += distM(points[i - 1], points[i]);
    if (acc >= interval) {
      acc = 0;
      count += 1;
      const p = points[i];
      const t = p.tsLocal ? new Date(p.tsLocal) : (p.ts ? new Date(p.ts) : null);
      const label = t ? String(t.getHours()).padStart(2, '0') + ':' +
        String(t.getMinutes()).padStart(2, '0') : '';
      L.marker([p.lat, p.lng], { icon: numberIcon(count) }).addTo(layer)
        .bindPopup(label ? '第 ' + count + ' 个途经点 · ' + label : '途经点');
    }
  }
}

export const MapView = {
  init(el, opts = {}) {
    if (map) return map;
    const o = opts || {};
    map = L.map(el, {
      center: [o.lat || 39.9087, o.lng || 116.3975],
      zoom: o.zoom || 16,
      zoomControl: false,
      attributionControl: false
    });
    curTileLayer = makeTileLayer('normal').addTo(map);
    liveLayer = L.layerGroup().addTo(map);
    historyLayer = L.layerGroup().addTo(map);
    scheduleInvalidate();
    return map;
  },

  setMode(mode) {
    if (!map) return;
    if (curTileLayer) { map.removeLayer(curTileLayer); curTileLayer = null; }
    tileErrCount = 0;
    curTileLayer = makeTileLayer(mode).addTo(map);
    curTileLayer.bringToBack();
    scheduleInvalidate();
  },

  // 更新当前段轨迹：points 为 WGS-84 [{lat,lng}]
  updateLive(points, current) {
    if (!map || !liveLayer) return;
    liveLayer.clearLayers();
    meMarker = null; // clearLayers 会移除旧标记，重置引用避免操作已移除的图层
    if (points && points.length > 1) {
      const gcj = points.map(p => {
        const c = wgs84ToGcj02(p.lng, p.lat);
        return [c.lat, c.lng];
      });
      liveLine = L.polyline(gcj, { color: '#ff4d4f', weight: 5, opacity: 0.92, lineCap: 'round' }).addTo(liveLayer);
      // 起点
      L.circleMarker(gcj[0], { radius: 5, color: '#fff', weight: 2, fillColor: '#28c76f', fillOpacity: 1 }).addTo(liveLayer);
      // 终点（最新位置）
      L.circleMarker(gcj[gcj.length - 1], { radius: 5, color: '#fff', weight: 2, fillColor: '#ff4d4f', fillOpacity: 1 }).addTo(liveLayer);
      // 沿线数字编号点（1、2、3…，点击显示时间）
      addNumberedMarkers(liveLayer, points);
    }
    if (current) {
      const c = wgs84ToGcj02(current.lng, current.lat);
      if (!meMarker) {
        meMarker = L.circleMarker([c.lat, c.lng], {
          radius: 9, color: '#fff', weight: 3, fillColor: '#4c9aff', fillOpacity: 1
        }).addTo(liveLayer);
      } else {
        meMarker.setLatLng([c.lat, c.lng]);
      }
    }
  },

  focus(points, current) {
    if (!map) return;
    if (current) {
      const c = wgs84ToGcj02(current.lng, current.lat);
      map.flyTo([c.lat, c.lng], map.getZoom(), { duration: 0.6 });
    } else if (points && points.length > 1) {
      const gcj = points.map(p => { const c = wgs84ToGcj02(p.lng, p.lat); return [c.lat, c.lng]; });
      map.fitBounds(L.latLngBounds(gcj), { padding: [60, 60] });
    }
  },

  // 画历史轨迹（异步分批，避免一次渲染过多点卡顿）
  showHistory(tracks) {
    if (!map || !historyLayer) return;
    historyLayer.clearLayers();
    (tracks || []).forEach(t => {
      if (!t.points || t.points.length < 2) return;
      const gcj = t.points.filter((_, i) => i % Math.max(1, Math.floor(t.points.length / 300)) === 0)
        .map(p => { const c = wgs84ToGcj02(p.lng, p.lat); return [c.lat, c.lng]; });
      L.polyline(gcj, { color: '#4c9aff', weight: 4, opacity: 0.75 }).addTo(historyLayer);
      // 历史轨迹同样标数字编号点
      addNumberedMarkers(historyLayer, t.points);
    });
  },

  invalidate() { if (map) map.invalidateSize(); }
};
