/* 主逻辑：轨迹记录、统计、界面更新 */
import { Storage } from './storage.js';
import { Geo } from './geo.js';

const $ = id => document.getElementById(id);

const MODES = {
  walk:   { name: '步行', cls: 'dot-walk' },
  bike:   { name: '骑行', cls: 'dot-bike' },
  drive:  { name: '驾车', cls: 'dot-drive' },
  static: { name: '静止', cls: 'dot-static' }
};

let state = 'idle';          // idle | recording | paused
let session = null;
let demoMode = false;
let activeStart = 0;
let activeMs = 0;
let tickTimer = null;

// ---------- 工具函数 ----------
function haversine(a, b) {
  const R = 6371000;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) *
            Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function fmtDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return [h, m, s].map(n => (n < 10 ? '0' + n : n)).join(':');
}

function fmtDurationShort(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return h > 0 ? fmtDuration(ms) : [m, s].map(n => (n < 10 ? '0' + n : n)).join(':');
}

function fmtDate(ts) {
  const d = new Date(ts);
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' +
         [d.getHours(), d.getMinutes()].map(n => (n < 10 ? '0' + n : n)).join(':');
}

function modeFromSpeed(kmh) {
  if (kmh < 3) return 'static';
  if (kmh < 18) return 'walk';
  if (kmh < 45) return 'bike';
  return 'drive';
}

function currentDurationMs() {
  if (!session) return 0;
  return activeMs + (state === 'recording' ? (Date.now() - activeStart) : 0);
}

// ---------- 界面更新 ----------
function setPill(el, text, cls) {
  el.textContent = text;
  el.className = 'pill ' + cls;
}

function updateStats() {
  if (!session) {
    $('statDistance').innerHTML = '0.00 <small>km</small>';
    $('statDuration').textContent = '00:00:00';
    $('statSpeed').innerHTML = '0.0 <small>km/h</small>';
    $('statPoints').innerHTML = '0 <small>个</small>';
    return;
  }
  $('statDistance').innerHTML = (session.distance / 1000).toFixed(2) + ' <small>km</small>';
  $('statDuration').textContent = fmtDuration(currentDurationMs());
  $('statSpeed').innerHTML = session.currentSpeed.toFixed(1) + ' <small>km/h</small>';
  $('statPoints').innerHTML = session.points.length + ' <small>个</small>';

  let totalDist = 0;
  Object.keys(MODES).forEach(m => {
    totalDist += session.modeStats[m].dist;
  });
  Object.keys(MODES).forEach(m => {
    const row = document.querySelector('#modeTable tr[data-mode="' + m + '"]');
    const d = session.modeStats[m].dist;
    const t = session.modeStats[m].dur;
    row.children[1].textContent = (d / 1000).toFixed(2) + ' km';
    row.children[2].textContent = fmtDurationShort(t);
    row.children[3].textContent = (totalDist > 0 ? Math.round(d / totalDist * 100) : 0) + '%';
  });
}

function renderHistory() {
  const list = Storage.getAllTracks();
  $('historyCount').textContent = '共 ' + list.length + ' 条';
  const tbody = document.querySelector('#historyTable tbody');
  if (!list.length) {
    tbody.innerHTML = '<tr class="empty-row"><td colspan="4">暂无记录，点击「开始记录」创建第一条轨迹</td></tr>';
    return;
  }
  tbody.innerHTML = list.map(t => {
    let mainMode = 'static', max = -1;
    Object.keys(MODES).forEach(m => {
      if (t.modeStats && t.modeStats[m] && t.modeStats[m].dist > max) {
        max = t.modeStats[m].dist; mainMode = m;
      }
    });
    return '<tr>' +
      '<td>' + fmtDate(t.startTime) + '</td>' +
      '<td>' + (t.distance / 1000).toFixed(2) + ' km</td>' +
      '<td>' + fmtDurationShort(t.durationMs) + '</td>' +
      '<td><span class="dot ' + MODES[mainMode].cls + '"></span>' + MODES[mainMode].name + '</td>' +
      '</tr>';
  }).join('');
}

function refreshButtons() {
  $('btnStart').disabled = (state !== 'idle');
  $('btnPause').disabled = (state !== 'recording' && state !== 'paused');
  $('btnStop').disabled = (state === 'idle');
  $('btnPause').textContent = (state === 'paused') ? '▶ 继续' : '❚❚ 暂停';
  if (state === 'recording') setPill($('recPill'), '● 记录中', 'pill-red');
  else if (state === 'paused') setPill($('recPill'), '❚❚ 已暂停', 'pill-amber');
  else setPill($('recPill'), '未记录', 'pill-gray');
}

// ---------- 定位回调 ----------
function onPosition(pos) {
  if (state !== 'recording' || !session) return;
  setPill($('gpsPill'), '● 定位正常', 'pill-green');
  $('gpsInfo').textContent = '精度 ±' + Math.round(pos.accuracy || 0) + ' m' +
    (demoMode ? ' · 演示模式' : '') + (Geo.isNative() ? ' · 原生' : ' · 浏览器');

  if (pos.accuracy > 120) return;

  const last = session.lastPoint;
  if (!last) {
    const p = { lat: pos.lat, lng: pos.lng, ts: pos.timestamp, tsLocal: Date.now() };
    session.points.push(p);
    session.lastPoint = p;
    session.currentSpeed = 0;
    updateStats();
    return;
  }

  const dist = haversine(last, { lat: pos.lat, lng: pos.lng });
  const nowLocal = Date.now();
  let dt = nowLocal - (last.tsLocal || nowLocal - 1000);
  if (dt <= 0 || dt > 30000) dt = 1000;

  let speedKmh = (dist / (dt / 1000)) * 3.6;
  let d = dist;
  if (speedKmh > 200) { d = 0; speedKmh = 0; }

  const mode = modeFromSpeed(speedKmh);
  session.distance += d;
  session.modeStats[mode].dist += d;
  session.modeStats[mode].dur += dt;
  session.currentSpeed = speedKmh;

  const p = { lat: pos.lat, lng: pos.lng, ts: pos.timestamp, tsLocal: nowLocal };
  session.points.push(p);
  session.lastPoint = p;
  updateStats();
}

function onGeoError(msg) {
  setPill($('gpsPill'), '定位异常', 'pill-amber');
  $('gpsInfo').textContent = '定位错误：' + msg;
}

function newModeStats() {
  return { walk: {dist:0,dur:0}, bike: {dist:0,dur:0}, drive: {dist:0,dur:0}, static: {dist:0,dur:0} };
}

// ---------- 按钮事件 ----------
$('btnStart').addEventListener('click', async () => {
  demoMode = $('demoToggle').checked;
  session = {
    startTime: Date.now(), distance: 0, currentSpeed: 0,
    points: [], lastPoint: null, modeStats: newModeStats()
  };
  activeMs = 0;
  activeStart = Date.now();
  state = 'recording';
  refreshButtons();
  setPill($('gpsPill'), '定位启动中', 'pill-amber');
  $('gpsInfo').textContent = (demoMode ? '演示模式：模拟 GPS 轨迹' : '正在请求定位权限…') +
    (Geo.isNative() ? ' · 原生后台定位' : ' · 浏览器定位');
  await Geo.start({ demo: demoMode }, onPosition, onGeoError);

  if (tickTimer) clearInterval(tickTimer);
  tickTimer = setInterval(() => { if (state === 'recording') updateStats(); }, 1000);
});

$('btnPause').addEventListener('click', async () => {
  if (state === 'recording') {
    activeMs += Date.now() - activeStart;
    state = 'paused';
    await Geo.stop();
    setPill($('gpsPill'), '已暂停', 'pill-gray');
  } else if (state === 'paused') {
    activeStart = Date.now();
    state = 'recording';
    refreshButtons();
    setPill($('gpsPill'), '定位恢复中', 'pill-amber');
    await Geo.start({ demo: demoMode }, onPosition, onGeoError);
    return;
  }
  refreshButtons();
});

$('btnStop').addEventListener('click', async () => {
  if (state === 'recording') activeMs += Date.now() - activeStart;
  await Geo.stop();
  if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
  state = 'idle';

  if (session && session.points.length > 0) {
    const track = {
      id: 'trk_' + Date.now(),
      startTime: session.startTime,
      endTime: Date.now(),
      durationMs: activeMs,
      distance: session.distance,
      modeStats: session.modeStats,
      pointCount: session.points.length,
      points: session.points
    };
    Storage.saveTrack(track);
    renderHistory();
  }
  session = null;
  refreshButtons();
  updateStats();
  setPill($('gpsPill'), '定位已停止', 'pill-gray');
  $('gpsInfo').textContent = '等待定位权限 · 精度 -- m';
});

$('btnClearAll').addEventListener('click', () => {
  if (confirm('确定清空所有历史轨迹？此操作不可恢复。')) {
    Storage.clearAll();
    renderHistory();
  }
});

$('demoToggle').addEventListener('change', function () {
  $('demoCard').style.borderColor = this.checked ? 'var(--red)' : 'var(--line)';
});

// ---------- 初始化 ----------
renderHistory();
refreshButtons();
updateStats();
if (Geo.isNative()) setPill($('gpsPill'), '原生模式', 'pill-green');
