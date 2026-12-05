/* 主逻辑：全屏地图 + 自动记录 + 增强统计 + 定位模式 + 五Tab + 成就 */
import { Storage } from './storage.js';
import { Geo } from './geo.js';
import { MapView } from './map.js';
import { syncWidget } from './widget-sync.js';

const $ = id => document.getElementById(id);

// ---------- 常量 ----------
const IDLE_TIMEOUT_MS = 10 * 60 * 1000;   // 静止超过 10 分钟自动分段
const IDLE_SPEED_KMH = 2;
const SESSION_SAVE_INTERVAL = 5;
const STOP_GAP_MS = 3 * 60 * 1000;        // 两次移动间隔超过 3 分钟记为一次停留
const MODES = {
  walk: { name: '步行', cls: 'dot-walk' },
  bike: { name: '骑行', cls: 'dot-bike' },
  drive: { name: '驾车', cls: 'dot-drive' },
  static: { name: '静止', cls: 'dot-static' }
};
const ACHIEVEMENTS = [
  { id: 'first',  ico: '👣', name: '第一步', desc: '记录 1 段行程', test: s => s.trips >= 1 },
  { id: 'km1',    ico: '🏃', name: '起步者', desc: '累计 1 公里', test: s => s.dist >= 1000 },
  { id: 'km10',   ico: '🚶', name: '健行者', desc: '累计 10 公里', test: s => s.dist >= 10000 },
  { id: 'km50',   ico: '🚴', name: '出行达人', desc: '累计 50 公里', test: s => s.dist >= 50000 },
  { id: 'km100',  ico: '🏅', name: '百里行者', desc: '累计 100 公里', test: s => s.dist >= 100000 },
  { id: 'week',   ico: '📅', name: '坚持一周', desc: '记录满 7 天', test: s => s.days >= 7 }
];

// ---------- 状态 ----------
let session = null;
let demoMode = false;
let paused = false;
let tickTimer = null;
let idleSince = null;
let pointCount = 0;
let locMode = 'power';
let mapMode = 'normal';
let currentTab = 'today';

// ---------- 工具 ----------
function haversine(a, b) {
  const R = 6371000;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}
const pad = n => (n < 10 ? '0' + n : '' + n);
function fmtDuration(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map(pad).join(':');
}
function fmtHumanDur(ms) {
  const m = Math.floor(Math.max(0, ms) / 60000);
  return m >= 60 ? Math.floor(m / 60) + '时' + (m % 60) + '分' : m + '分';
}
function fmtDate(ts) {
  const d = new Date(ts);
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function fmtDay(ts) {
  const d = new Date(ts);
  return (d.getMonth() + 1) + '月' + d.getDate() + '日';
}
function isSameDay(a, b) {
  const da = new Date(a), db = new Date(b);
  return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
}
function modeFromSpeed(kmh) {
  if (kmh < 3) return 'static';
  if (kmh < 18) return 'walk';
  if (kmh < 45) return 'bike';
  return 'drive';
}
function newModeStats() {
  return { walk: { dist: 0, dur: 0 }, bike: { dist: 0, dur: 0 }, drive: { dist: 0, dur: 0 }, static: { dist: 0, dur: 0 } };
}
function newSession() {
  return {
    startTime: Date.now(), lastActiveTime: Date.now(),
    distance: 0, currentSpeed: 0, maxSpeed: 0, moveDuration: 0, stops: 0,
    altitude: null, points: [], lastPoint: null, lastMoveTime: null,
    modeStats: newModeStats()
  };
}

// ---------- 分段保存 ----------
function persistSession() { if (session) Storage.saveSession(session); }
function saveSegment(reason) {
  if (!session || session.points.length === 0) return false;
  const track = {
    id: 'trk_' + Date.now(),
    startTime: session.startTime, endTime: Date.now(),
    durationMs: session.lastActiveTime - session.startTime,
    distance: session.distance, maxSpeed: session.maxSpeed,
    moveDuration: session.moveDuration, stops: session.stops,
    modeStats: session.modeStats, pointCount: session.points.length,
    points: session.points, reason: reason || 'auto'
  };
  Storage.saveTrack(track);
  console.log('[分段] 已保存', reason, (track.distance / 1000).toFixed(2), 'km');
  return true;
}
function startNewSegment(reason) {
  saveSegment(reason);
  session = newSession();
  idleSince = null; pointCount = 0;
  persistSession();
  renderToday(); renderAllPanels();
}

// ---------- 聚合统计 ----------
function aggregate(tracks, sessionObj) {
  const s = { dist: 0, dur: 0, moveDur: 0, maxSpeed: 0, stops: 0, trips: 0, days: new Set(), modeStats: newModeStats() };
  (tracks || []).forEach(t => {
    s.dist += t.distance || 0;
    s.dur += t.durationMs || 0;
    s.moveDur += t.moveDuration || 0;
    s.maxSpeed = Math.max(s.maxSpeed, t.maxSpeed || 0);
    s.stops += t.stops || 0;
    s.trips++;
    s.days.add(new Date(t.startTime).toDateString());
    if (t.modeStats) Object.keys(MODES).forEach(m => {
      if (t.modeStats[m]) { s.modeStats[m].dist += t.modeStats[m].dist || 0; s.modeStats[m].dur += t.modeStats[m].dur || 0; }
    });
  });
  if (sessionObj && sessionObj.points.length) {
    s.dist += sessionObj.distance || 0;
    s.dur += (sessionObj.lastActiveTime - sessionObj.startTime) || 0;
    s.moveDur += sessionObj.moveDuration || 0;
    s.maxSpeed = Math.max(s.maxSpeed, sessionObj.maxSpeed || 0);
    s.stops += sessionObj.stops || 0;
    s.days.add(new Date(sessionObj.startTime).toDateString());
    if (sessionObj.modeStats) Object.keys(MODES).forEach(m => {
      s.modeStats[m].dist += sessionObj.modeStats[m].dist || 0;
      s.modeStats[m].dur += sessionObj.modeStats[m].dur || 0;
    });
  }
  s.days = s.days.size;
  return s;
}
function todayTracks() {
  const now = new Date();
  return Storage.getAllTracks().filter(t => isSameDay(t.startTime, now.getTime()));
}

// ---------- 界面渲染 ----------
function setRecordPill() {
  const el = $('recordPill');
  if (locMode === 'off') {
    el.textContent = '○ 定位已关闭'; el.className = 'record-pill off';
  } else if (paused) {
    el.textContent = '❚❚ 已暂停'; el.className = 'record-pill off';
  } else {
    el.textContent = '● 正在记录中 · ' + (locMode === 'power' ? '省电' : '智能');
    el.className = 'record-pill rec';
  }
}

function renderFloat() {
  const tracks = Storage.getAllTracks();
  const all = aggregate(tracks, session);
  const today = aggregate(todayTracks(), session && isSameDay(session.startTime, Date.now()) ? session : null);
  $('fTotalDist').textContent = (all.dist / 1000).toFixed(2);
  $('fMaxSpeed').textContent = all.maxSpeed.toFixed(2);
  $('fMoveTime').textContent = fmtHumanDur(all.moveDur);
  $('fStops').textContent = all.stops;
  // 海拔
  const alt = session && session.altitude;
  $('altitudeValue').textContent = alt != null ? Math.round(alt) : '--';
  // 运动面板
  $('sTodayDist').innerHTML = (today.dist / 1000).toFixed(2) + ' <small>km</small>';
  $('sTodayMax').innerHTML = today.maxSpeed.toFixed(1) + ' <small>km/h</small>';
  $('sTodayMove').textContent = fmtHumanDur(today.moveDur);
  $('sTodayStops').innerHTML = today.stops + ' <small>次</small>';
  renderModeTable(session ? session.modeStats : newModeStats());

  // 同步到桌面小组件
  const f = new Date();
  const dateStr = f.getFullYear() + '年' + (f.getMonth() + 1) + '月' + f.getDate() + '日';
  syncWidget({
    date: dateStr,
    distance: (today.dist / 1000).toFixed(2),
    stops: today.stops,
    moveMinutes: Math.floor(today.moveDur / 60000),
    maxSpeed: today.maxSpeed.toFixed(2)
  });
}

function renderModeTable(ms) {
  let total = 0;
  Object.keys(MODES).forEach(m => { total += ms[m].dist; });
  Object.keys(MODES).forEach(m => {
    const row = document.querySelector('#modeTable tr[data-mode="' + m + '"]');
    const d = ms[m].dist;
    row.children[1].textContent = (d / 1000).toFixed(2) + ' km';
    row.children[2].textContent = fmtHumanDur(ms[m].dur);
    row.children[3].textContent = (total > 0 ? Math.round(d / total * 100) : 0) + '%';
  });
}

function renderHistory() {
  const list = Storage.getAllTracks();
  $('historyCount').textContent = '共 ' + list.length + ' 条';
  const tbody = document.querySelector('#historyTable tbody');
  if (!list.length) {
    tbody.innerHTML = '<tr class="empty-row"><td colspan="4">暂无记录 · 行程结束后自动保存至此</td></tr>';
    return;
  }
  tbody.innerHTML = list.map(t => {
    let mainMode = 'static', max = -1;
    Object.keys(MODES).forEach(m => {
      if (t.modeStats && t.modeStats[m] && t.modeStats[m].dist > max) { max = t.modeStats[m].dist; mainMode = m; }
    });
    return '<tr data-id="' + t.id + '">' +
      '<td>' + fmtDate(t.startTime) + '</td>' +
      '<td>' + (t.distance / 1000).toFixed(2) + ' km</td>' +
      '<td>' + fmtHumanDur(t.durationMs) + '</td>' +
      '<td><span class="dot ' + MODES[mainMode].cls + '"></span>' + MODES[mainMode].name + '</td></tr>';
  }).join('');
}

function renderFootprint() {
  const tracks = Storage.getAllTracks();
  const all = aggregate(tracks, session && session.points.length ? session : null);
  $('footprintSummary').textContent = '共 ' + all.trips + ' 段行程';
  $('fpDist').textContent = (all.dist / 1000).toFixed(2) + ' km';
  $('fpDur').textContent = fmtHumanDur(all.dur);
  $('fpTrips').textContent = all.trips + ' 次';
  // 按日汇总
  const byDay = {};
  tracks.forEach(t => {
    const k = new Date(t.startTime).toDateString();
    if (!byDay[k]) byDay[k] = { ts: t.startTime, dist: 0, dur: 0, n: 0 };
    byDay[k].dist += t.distance || 0; byDay[k].dur += t.durationMs || 0; byDay[k].n++;
  });
  const rows = Object.values(byDay).sort((a, b) => b.ts - a.ts).slice(0, 30);
  const tbody = document.querySelector('#fpTable tbody');
  if (!rows.length) { tbody.innerHTML = '<tr class="empty-row"><td colspan="4">暂无足迹数据</td></tr>'; return; }
  tbody.innerHTML = rows.map(r => '<tr><td>' + fmtDay(r.ts) + '</td><td>' + (r.dist / 1000).toFixed(2) + ' km</td><td>' + fmtHumanDur(r.dur) + '</td><td>' + r.n + '</td></tr>').join('');
}

function renderAchieve() {
  const all = aggregate(Storage.getAllTracks(), session && session.points.length ? session : null);
  const unlocked = ACHIEVEMENTS.filter(a => a.test(all)).length;
  $('achieveSummary').textContent = '已解锁 ' + unlocked + ' / ' + ACHIEVEMENTS.length;
  $('achieveGrid').innerHTML = ACHIEVEMENTS.map(a => {
    const ok = a.test(all);
    return '<div class="achieve-item' + (ok ? '' : ' locked') + '">' +
      '<div class="achieve-ico">' + (ok ? a.ico : '🔒') + '</div>' +
      '<div class="achieve-name">' + a.name + '</div>' +
      '<div class="achieve-desc">' + a.desc + '</div></div>';
  }).join('');
}

function renderToday() { renderFloat(); }
function renderAllPanels() { renderHistory(); renderFootprint(); renderAchieve(); renderFloat(); }

// ---------- Tab 切换 ----------
function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  const host = $('panelHost');
  if (tab === 'today') {
    host.classList.remove('open');
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('show'));
    setTimeout(() => MapView.invalidate(), 50);
  } else {
    host.classList.add('open');
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('show', p.id === 'panel-' + tab));
    if (tab === 'footprint') renderFootprint();
    if (tab === 'achieve') renderAchieve();
    if (tab === 'history') renderHistory();
    if (tab === 'sport') renderFloat();
  }
}

// ---------- 定位回调 ----------
function onPosition(pos) {
  if (!session || paused || locMode === 'off') return;
  const now = Date.now();
  if (pos.accuracy > 120) return;

  const last = session.lastPoint;
  if (!last) {
    session.points.push({ lat: pos.lat, lng: pos.lng, ts: pos.timestamp, tsLocal: now });
    session.lastPoint = session.points[session.points.length - 1];
    session.lastActiveTime = now;
    if (pos.altitude != null) session.altitude = pos.altitude;
    MapView.updateLive(session.points, session.lastPoint);
    renderToday(); persistSession();
    return;
  }

  let dist = haversine(last, { lat: pos.lat, lng: pos.lng });
  let dt = now - (last.tsLocal || now - 1000);
  if (dt <= 0 || dt > 30000) dt = 1000;
  let speedKmh = (dist / (dt / 1000)) * 3.6;
  if (speedKmh > 200) { dist = 0; speedKmh = 0; }

  const mode = modeFromSpeed(speedKmh);
  session.distance += dist;
  session.modeStats[mode].dist += dist;
  if (speedKmh >= IDLE_SPEED_KMH) {
    session.modeStats[mode].dur += dt;
    session.moveDuration += dt;
    session.lastActiveTime = now;
    // 停留判定：距上次移动超过阈值
    if (session.lastMoveTime && (now - session.lastMoveTime) > STOP_GAP_MS) session.stops++;
    session.lastMoveTime = now;
  } else {
    session.modeStats.static.dur += dt;
  }
  session.currentSpeed = speedKmh;
  session.maxSpeed = Math.max(session.maxSpeed, speedKmh);
  if (pos.altitude != null) session.altitude = pos.altitude;

  const p = { lat: pos.lat, lng: pos.lng, ts: pos.timestamp, tsLocal: now };
  session.points.push(p);
  session.lastPoint = p;
  pointCount++;

  // 静止检测 → 自动分段
  if (speedKmh < IDLE_SPEED_KMH) {
    if (idleSince === null) idleSince = now;
    if (now - idleSince >= IDLE_TIMEOUT_MS) { startNewSegment('静止超时'); return; }
  } else idleSince = null;

  // 跨天检测
  if (!isSameDay(session.startTime, now)) { startNewSegment('跨天'); return; }

  if (pointCount % SESSION_SAVE_INTERVAL === 0) persistSession();
  if (currentTab === 'today') MapView.updateLive(session.points, session.lastPoint);
  renderToday();
}
function onGeoError(msg) { console.warn('[定位]', msg); }

async function onAppResume() {
  if (paused || locMode === 'off') return;
  if (!session) session = Storage.getSession() || newSession();
  await Geo.start({ demo: demoMode, mode: locMode }, onPosition, onGeoError, onAppResume);
}

// ---------- 定位模式 ----------
function applyLocMode(newMode, restart = true) {
  locMode = newMode;
  Storage.saveSettings({ locMode, mapMode });
  setRecordPill();
  // 更新弹窗 tag
  ['power', 'smart', 'off'].forEach(m => {
    const tag = $('tag' + m.charAt(0).toUpperCase() + m.slice(1));
    if (tag) tag.classList.toggle('show', m === newMode);
  });
  document.querySelectorAll('.mode-option').forEach(o => o.classList.toggle('selected', o.dataset.mode === newMode));

  if (!restart) return;
  if (newMode === 'off') {
    Geo.stop();
    persistSession();
  } else {
    Geo.setMode(newMode);
    Geo.start({ demo: demoMode, mode: newMode }, onPosition, onGeoError, onAppResume);
  }
}

// ---------- 事件绑定 ----------
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));

$('btnMenu').addEventListener('click', () => switchTab('achieve'));
$('btnModeShort').addEventListener('click', () => $('modeModal').classList.add('open'));
$('btnModeClose').addEventListener('click', () => $('modeModal').classList.remove('open'));
$('modeModal').addEventListener('click', e => { if (e.target === $('modeModal')) $('modeModal').classList.remove('open'); });
document.querySelectorAll('.mode-option').forEach(o => o.addEventListener('click', () => {
  applyLocMode(o.dataset.mode);
  setTimeout(() => $('modeModal').classList.remove('open'), 250);
}));

$('trackModeBtn').addEventListener('click', () => {
  mapMode = mapMode === 'normal' ? 'sat' : 'normal';
  $('trackModeVal').textContent = (mapMode === 'sat' ? '卫星' : '标准') + ' ⇄';
  Storage.saveSettings({ locMode, mapMode });
  MapView.setMode(mapMode);
});

$('btnLocate').addEventListener('click', () => {
  MapView.focus(session && session.points, session && session.lastPoint);
});
$('btnSegment').addEventListener('click', () => {
  startNewSegment('手动分段');
  if (demoMode) { Geo.stop(); setTimeout(() => Geo.start({ demo: true, mode: locMode }, onPosition, onGeoError, onAppResume), 50); }
});
$('btnShare').addEventListener('click', async () => {
  const all = aggregate(Storage.getAllTracks(), session && session.points.length ? session : null);
  const text = '我的足迹：累计 ' + (all.dist / 1000).toFixed(2) + ' 公里，' + all.trips + ' 段行程，' + all.days + ' 天记录。';
  try {
    if (navigator.share) await navigator.share({ title: '足迹记录', text });
    else { await navigator.clipboard.writeText(text); alert('已复制：' + text); }
  } catch (e) {}
});
$('btnMore').addEventListener('click', () => switchTab('sport'));

$('btnClearAll').addEventListener('click', () => {
  if (confirm('确定清空所有历史轨迹？此操作不可恢复。')) {
    Storage.clearAll(); Storage.clearSession();
    session = newSession();
    renderAllPanels();
  }
});
$('demoToggle').addEventListener('change', function () {
  demoMode = this.checked;
  if (demoMode) { Geo.stop(); Geo.start({ demo: true, mode: locMode }, onPosition, onGeoError, onAppResume); }
  else { Geo.stop(); if (locMode !== 'off') Geo.start({ demo: false, mode: locMode }, onPosition, onGeoError, onAppResume); }
});

// 点击历史行 → 地图回放该轨迹
$('historyTable').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-id]');
  if (!tr) return;
  const t = Storage.getAllTracks().find(x => x.id === tr.dataset.id);
  if (t && t.points) { switchTab('today'); MapView.updateLive(t.points, t.points[t.points.length - 1]); MapView.focus(t.points); }
});

// ---------- 启动 ----------
async function bootstrap() {
  const settings = Storage.getSettings();
  locMode = settings.locMode || 'power';
  mapMode = settings.mapMode || 'normal';
  demoMode = $('demoToggle').checked || location.search.indexOf('demo=1') >= 0;
  if (demoMode) $('demoToggle').checked = true;

  $('trackModeVal').textContent = (mapMode === 'sat' ? '卫星' : '标准') + ' ⇄';

  // 初始化地图
  const savedSession = Storage.getSession();
  const initPt = (savedSession && savedSession.lastPoint) || { lat: 39.9087, lng: 116.3975 };
  MapView.init('map', { lat: initPt.lat, lng: initPt.lng, zoom: 16 });
  MapView.setMode(mapMode);

  session = savedSession || newSession();
  persistSession();

  setRecordPill();
  applyLocMode(locMode, false);
  // 更新模式弹窗选中态
  ['power', 'smart', 'off'].forEach(m => {
    const tag = $('tag' + m.charAt(0).toUpperCase() + m.slice(1));
    if (tag) tag.classList.toggle('show', m === locMode);
    document.querySelectorAll('.mode-option').forEach(o => o.classList.toggle('selected', o.dataset.mode === locMode));
  });

  renderAllPanels();
  MapView.showHistory(Storage.getAllTracks());

  if (locMode !== 'off') {
    if (Geo.isNative() && !demoMode && locMode !== 'off') await Geo.requestPermissions();
    await Geo.start({ demo: demoMode, mode: locMode }, onPosition, onGeoError, onAppResume);
  }

  if (tickTimer) clearInterval(tickTimer);
  tickTimer = setInterval(() => { if (session && !paused) renderFloat(); }, 1000);
}

bootstrap();
