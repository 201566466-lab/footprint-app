/* 本地存储层：使用 localStorage 保存轨迹数据（纯本地，不上传） */
const KEY_TRACKS = 'footprint_tracks_v1';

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

export const Storage = {
  getAllTracks() {
    const list = read(KEY_TRACKS, []);
    return Array.isArray(list) ? list : [];
  },
  saveTrack(track) {
    const list = this.getAllTracks();
    list.unshift(track);
    return write(KEY_TRACKS, list);
  },
  deleteTrack(id) {
    const list = this.getAllTracks().filter(t => t.id !== id);
    return write(KEY_TRACKS, list);
  },
  clearAll() {
    return write(KEY_TRACKS, []);
  }
};
