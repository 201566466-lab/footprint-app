/* 自动记录主逻辑：启动即记录 + 后台持续 + 智能分段自动保存 */
import { Storage } from './storage.js';
import { Geo } from './geo.js';

const $ = id => document.getElementById(id);

// 自动分段参数
const IDLE_TIMEOUT_MS = 10 * 60 * 1000;   // 静止超过 10 分钟自动分段保存
const IDLE_SPEED_KMH = 2;                  // 低于此速度视为静止
const SESSION_SAVE_INTERVAL = 5;           // 每 5 个点持久化一次会话

const MODES = {
  walk:   { name: '步行', cls: 'dot-walk' },
  bike:   { name: '骑行', cls: 'dot-bike' },
  drive:  { name: '驾车', cls: 'dot-drive' },
  static: { name: '静止', cls: 'dot-static' }
};

let session = null;
let demoMode = false;
let paused = false;
let tickTimer = null;
let idleSince = null;        // 开始静止的时间
let pointCount = 0;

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
function fmtDurationShort(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  return h > 0 ? fmtDuration(ms) : [Math.floor((t % 3600) / 60), t % 60].map(pad).join(':');
}
function fmtDate(ts) {
  const d = new Date(ts);
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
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
  return { walk: {dist:0,dur:0}, bike: {dist:0,dur:0}, drive: {dist:0,dur:0}, static: {dist:0,dur:0} };
}
function newSession() {
  return {
    startTime: Date.now(), lastActiveTime: Date.now(),
    distance: 0, currentSpeed: 0, points: [], lastPoint: null,
    modeStats: newModeStats()
  };
}

// ---------- 会话持久化 ----------
function persistSession() {
  if (session) Storage.saveSession(session);
}

// ---------- 分段保存 ----------
function saveSegment(reason) {
  if (!session || session.points.length === 0) return false;
  const track = {
    id: 'trk_' + Date.now(),
    startTime: session.startTime,
    endTime: Date.now(),
    durationMs: session.lastActiveTime - session.startTime,
    distance: session.distance,
    modeStats: session.modeStats,
    pointCount: session.points.length,
    points: session.points,
    reason: reason || 'auto'
  };
  Storage.saveTrack(track);
  renderHistory();
  console.log('[自动分段] 已保存:', reason, (track.distance / 1000).toFixed(2), 'km');
  return true;
}

function startNewSegment(reason) {
  saveSegment(reason);
  session = newSession();
  idleSince = null;
  pointCount = 0;
  persistSession();
  renderToday();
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
  $('statSpeed').innerHTML = session.currentSpeed.toFixed(1) + ' <small>km/h</small>';
  $('statPoints').innerHTML = session.points.length + ' <small>个</small>';
  // 当前段时长按最后活跃时间算
  $('statDuration').textContent = fmtDuration(session.lastActiveTime - session.startTime);

  let totalDist = 0;
  Object.keys(MODES).forEach(m => { totalDist += session.modeStats[m].dist; });
  Object.keys(MODES).forEach(m => {
    const row = document.querySelector('#modeTable tr[data-mode="' + m + '"]');
    const d = session.modeStats[m].dist;
    row.children[1].textContent = (d / 1000).toFixed(2) + ' km';
    row.children[2].textContent = fmtDurationShort(session.modeStats[m].dur);
    row.children[3].textContent = (totalDist > 0 ? Math.round(d / totalDist * 100) : 0) + '%';
  });
}

function renderToday() {
  const today = new Date();
  let total = 0;
  Storage.getAllTracks().forEach(t => {
    if (isSameDay(t.startTime, today.getTime())) total += (t.distance || 0);
  });
  if (session && isSameDay(session.startTime, today.getTime())) total += session.distance;
  $('todayDistance').textContent = (total / 1000).toFixed(2) + ' km';
}

function renderHistory() {
  const list = Storage.getAllTracks();
  $('historyCount').textContent = '共 ' + list.length + ' 条';
  const tbody = document.querySelector('#historyTable tbody');
  if (!list.length) {
    tbody.innerHTML = '<tr class="empty-row"><td colspan="4">暂无记录 · 自动记录已启动，行程结束后会自动保存至此</td></tr>';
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

function refreshControls() {
  $('btnPause').textContent = paused ? '▶ 继续记录' : '❚❚ 暂停记录';
  if (paused) {
    setPill($('autoPill'), '❚❚ 已暂停', 'pill-amber');
  } else {
    setPill($('autoPill'), '● 自动记录中', 'pill-red');
  }
}

// ---------- 定位回调 ----------
function onPosition(pos) {
  if (!session || paused) return;
  const now = Date.now();
  setPill($('gpsPill'), '● 定位正常', 'pill-green');
  $('gpsInfo').textContent = '精度 ±' + Math.round(pos.accuracy || 0) + ' m' +
    (demoMode ? ' · 演示' : '') + (Geo.isNative() ? ' · 原生后台' : ' · 浏览器');

  if (pos.accuracy > 120) return;

  const last = session.lastPoint;
  if (!last) {
    session.points.push({ lat: pos.lat, lng: pos.lng, ts: pos.timestamp, tsLocal: now });
    session.lastPoint = session.points[session.points.length - 1];
    session.lastActiveTime = now;
    updateStats(); renderToday(); persistSession();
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
  session.modeStats[mode].dur += dt;
  session.currentSpeed = speedKmh;

  // 仅在实际移动时更新时间，静止时段不计入活跃时长
  if (speedKmh >= IDLE_SPEED_KMH) {
    session.lastActiveTime = now;
  }

  const p = { lat: pos.lat, lng: pos.lng, ts: pos.timestamp, tsLocal: now };
  session.points.push(p);
  session.lastPoint = p;
  pointCount++;

  // 静止检测 → 自动分段
  if (speedKmh < IDLE_SPEED_KMH) {
    if (idleSince === null) idleSince = now;
    if (now - idleSince >= IDLE_TIMEOUT_MS) {
      startNewSegment('静止超时');
      return;
    }
  } else {
    idleSince = null;
  }

  // 跨天检测 → 自动分段
  if (!isSameDay(session.startTime, now)) {
    startNewSegment('跨天');
    return;
  }

  if (pointCount % SESSION_SAVE_INTERVAL === 0) persistSession();
  updateStats();
  renderToday();
}

function onGeoError(msg) {
  setPill($('gpsPill'), '定位异常', 'pill-amber');
  $('gpsInfo').textContent = '定位错误：' + msg;
}

// App 回到前台：恢复会话并重启定位（防止后台被系统暂停）
async function onAppResume() {
  if (paused) return;
  console.log('[自动记录] App 回到前台，检查会话');
  if (!session) {
    session = Storage.getSession() || newSession();
  }
  await Geo.start(
    { demo: demoMode },
    onPosition, onGeoError, onAppResume
  );
}

// ---------- 按钮 ----------
$('btnPause').addEventListener('click', async () => {
  paused = !paused;
  if (paused) {
    await Geo.stop();
    persistSession();
    setPill($('gpsPill'), '已暂停', 'pill-gray');
  } else {
    setPill($('gpsPill'), '恢复定位中', 'pill-amber');
    await Geo.start({ demo: demoMode }, onPosition, onGeoError, onAppResume);
  }
  refreshControls();
});

$('btnSegment').addEventListener('click', () => {
  startNewSegment('手动分段');
  if (demoMode) {
    // 演示模式下重启 demo 定位循环
    Geo.stop();
    setTimeout(() => Geo.start({ demo: true }, onPosition, onGeoError, onAppResume), 50);
  }
});

$('btnClearAll').addEventListener('click', () => {
  if (confirm('确定清空所有历史轨迹？此操作不可恢复。')) {
    Storage.clearAll();
    Storage.clearSession();
    renderHistory(); renderToday();
  }
});

$('demoToggle').addEventListener('change', function () {
  $('demoCard').style.borderColor = this.checked ? 'var(--red)' : 'var(--line)';
});

// ---------- 启动自动记录 ----------
async function bootstrap() {
  demoMode = $('demoToggle').checked || location.search.indexOf('demo=1') >= 0;
  if (demoMode) $('demoToggle').checked = true;

  // 恢复上次的会话（未保存的当前段）
  session = Storage.getSession() || newSession();
  persistSession();

  renderHistory();
  renderToday();
  refreshControls();
  updateStats();

  setPill($('autoPill'), paused ? '❚❚ 已暂停' : '● 自动记录中', paused ? 'pill-amber' : 'pill-red');
  setPill($('gpsPill'), '定位启动中', 'pill-amber');
  $('gpsInfo').textContent = (demoMode ? '演示模式：模拟 GPS 自动记录' : '正在请求定位权限…') +
    (Geo.isNative() ? ' · 原生后台定位' : ' · 浏览器定位');

  // 真机先请求权限（首次弹窗），浏览器无需
  if (Geo.isNative() && !demoMode) {
    await Geo.requestPermissions();
  }

  await Geo.start({ demo: demoMode }, onPosition, onGeoError, onAppResume);

  // 秒级刷新时长显示（静止时也要走字）
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = setInterval(() => {
    if (session && !paused) {
      updateStats();
      $('segmentDuration').textContent = fmtDuration(session.lastActiveTime - session.startTime);
    }
  }, 1000);
}

bootstrap();
