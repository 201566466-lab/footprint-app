/* 本地存储层：localStorage 保存轨迹、自动记录会话与设置（纯本地，不上传） */
const KEY_TRACKS = 'footprint_tracks_v1';
const KEY_SESSION = 'footprint_auto_session_v1';
const KEY_SETTINGS = 'footprint_settings_v1';

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    console.warn('[storage] 读取失败', key, e);
    return fallback;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn('[storage] 写入失败', key, e);
    return false;
  }
}

const DEFAULT_SETTINGS = { locMode: 'power', mapMode: 'normal' };

export const Storage = {
  // ---- 已保存轨迹 ----
  getAllTracks() {
    const list = read(KEY_TRACKS, []);
    return Array.isArray(list) ? list : [];
  },
  saveTrack(track) {
    const list = this.getAllTracks();
    list.unshift(track);
    // 最多保留 500 段，避免 localStorage 撑爆
    return write(KEY_TRACKS, list.slice(0, 500));
  },
  deleteTrack(id) {
    return write(KEY_TRACKS, this.getAllTracks().filter(t => t.id !== id));
  },
  clearAll() { return write(KEY_TRACKS, []); },

  // ---- 自动记录会话 ----
  getSession() { return read(KEY_SESSION, null); },
  saveSession(session) { return write(KEY_SESSION, session); },
  clearSession() { return write(KEY_SESSION, null); },

  // ---- 设置 ----
  getSettings() { return Object.assign({}, DEFAULT_SETTINGS, read(KEY_SETTINGS, {})); },
  saveSettings(s) { return write(KEY_SETTINGS, Object.assign({}, DEFAULT_SETTINGS, s)); }
};
