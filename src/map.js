/* 地图封装：Leaflet + 高德瓦片（可切标准/卫星），实时轨迹线、当前位置、历史轨迹回放 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { wgs84ToGcj02 } from './coords.js';

const GAODE_NORMAL = 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}';
const GAODE_SAT = 'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}';

let map = null;
let liveLayer = null;      // 当前段轨迹
let liveLine = null;
let meMarker = null;
let historyLayer = null;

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
    L.tileLayer(GAODE_NORMAL, { subdomains: '1234', maxZoom: 19 }).addTo(map);
    liveLayer = L.layerGroup().addTo(map);
    historyLayer = L.layerGroup().addTo(map);
    return map;
  },

  setMode(mode) {
    if (!map) return;
    map.eachLayer(l => { if (l instanceof L.TileLayer) map.removeLayer(l); });
    const url = mode === 'sat' ? GAODE_SAT : GAODE_NORMAL;
    L.tileLayer(url, { subdomains: '1234', maxZoom: 19 }).addTo(map).bringToBack();
  },

  // 更新当前段轨迹：points 为 WGS-84 [{lat,lng}]
  updateLive(points, current) {
    if (!map || !liveLayer) return;
    liveLayer.clearLayers();
    if (points && points.length > 1) {
      const gcj = points.map(p => {
        const c = wgs84ToGcj02(p.lng, p.lat);
        return [c.lat, c.lng];
      });
      liveLine = L.polyline(gcj, { color: '#ff4d4f', weight: 5, opacity: 0.92, lineCap: 'round' }).addTo(liveLayer);
      // 起点
      L.circleMarker(gcj[0], { radius: 5, color: '#fff', weight: 2, fillColor: '#28c76f', fillOpacity: 1 }).addTo(liveLayer);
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
    });
  },

  invalidate() { if (map) map.invalidateSize(); }
};
