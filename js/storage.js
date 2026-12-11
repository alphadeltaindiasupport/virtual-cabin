// localStorage persistence: the in-progress flight, settings, last SimBrief user and the logbook.
// Every access is wrapped — private browsing, quota errors or disabled storage must never crash a flight.
import { CONFIG } from './config.js';
import { MIN } from './engine.js';

export const KEYS = {
  active: 'virtualCabin.activeFlight.v1',
  logbook: 'virtualCabin.logbook.v1',
  settings: 'virtualCabin.settings.v1',
  lastUser: 'virtualCabin.simbriefUser.v1',
  recentCast: 'virtualCabin.recentCast.v1',
};

const RECENT_CAST_MAX = 60;

// v2: announcements are spoken aloud by default (v1 shipped with speech off).
export const SETTINGS_VERSION = 2;
export const DEFAULT_SETTINGS = { v: SETTINGS_VERSION, theme: 'system', speak: true, voice: '', vibrate: true, wakeLock: true, tickerSpeed: 'slow', mapColour: 'type' };

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

function defaultStorage() {
  try {
    const s = globalThis.localStorage;
    if (!s) return memoryStorage();
    const probe = '__vc_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return memoryStorage();
  }
}

export function createStore(storage = defaultStorage()) {
  const read = (key, fallback) => {
    try {
      const raw = storage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  };
  const write = (key, value) => {
    try {
      storage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  };
  const remove = (key) => {
    try {
      storage.removeItem(key);
    } catch {
      /* ignore */
    }
  };

  const logbook = {
    list() {
      const v = read(KEYS.logbook, []);
      return Array.isArray(v) ? v : [];
    },
    get(id) {
      return this.list().find((e) => e.id === id) || null;
    },
    add(entry) {
      const list = this.list().filter((e) => e.id !== entry.id);
      list.unshift(entry);
      // If storage is full, drop the oldest entries until it fits.
      let trimmed = list.slice(0, CONFIG.logbook.maxEntries);
      let ok = write(KEYS.logbook, trimmed);
      while (!ok && trimmed.length > 1) {
        trimmed = trimmed.slice(0, -1);
        ok = write(KEYS.logbook, trimmed);
      }
      return ok;
    },
    remove(id) {
      write(KEYS.logbook, this.list().filter((e) => e.id !== id));
    },
    clear() {
      remove(KEYS.logbook);
    },
    exportJson() {
      return JSON.stringify({ app: 'virtual-cabin', version: 1, exportedAt: new Date().toISOString(), entries: this.list() }, null, 2);
    },
    importJson(text) {
      const data = JSON.parse(text);
      const entries = Array.isArray(data) ? data : data?.entries;
      if (!Array.isArray(entries)) throw new Error('Not a Virtual Cabin logbook export.');
      const valid = entries.filter((e) => e && typeof e.id === 'string' && typeof e.score === 'number');
      const byId = new Map(this.list().map((e) => [e.id, e]));
      for (const e of valid) byId.set(e.id, e);
      const merged = [...byId.values()].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)).slice(0, CONFIG.logbook.maxEntries);
      write(KEYS.logbook, merged);
      return valid.length;
    },
  };

  return {
    loadActive: () => read(KEYS.active, null),
    saveActive: (state) => write(KEYS.active, state),
    clearActive: () => remove(KEYS.active),
    loadSettings: () => {
      const saved = read(KEYS.settings, {});
      const s = saved && typeof saved === 'object' ? { ...saved } : {};
      if ((Number(s.v) || 1) < 2) delete s.speak; // turn speech on once for installs from before v2
      return { ...DEFAULT_SETTINGS, ...s, v: SETTINGS_VERSION };
    },
    saveSettings: (s) => write(KEYS.settings, s),
    getLastUser: () => read(KEYS.lastUser, ''),
    setLastUser: (u) => write(KEYS.lastUser, u),
    /** Passenger stories used on recent flights, so the next flight's cast is different. */
    getRecentCast: () => {
      const v = read(KEYS.recentCast, []);
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(-RECENT_CAST_MAX) : [];
    },
    addRecentCast: (ids) => {
      const prev = read(KEYS.recentCast, []);
      const list = (Array.isArray(prev) ? prev : []).filter((x) => typeof x === 'string' && !ids.includes(x));
      write(KEYS.recentCast, [...list, ...ids].slice(-RECENT_CAST_MAX));
    },
    logbook,
  };
}

/** Compact logbook record of a finished flight. */
export function logEntryFromFlight(state, report, now = Date.now()) {
  const o = state.ofp;
  const a = state.actual;
  const cats = Object.fromEntries(Object.entries(report.categories).map(([k, c]) => [k, c.score]));
  return {
    id: state.id,
    savedAt: now,
    callsign: o.callsign,
    origin: { icao: o.origin.icao, name: o.origin.name },
    destination: { icao: o.destination.icao, name: o.destination.name },
    aircraft: { icao: o.aircraft.icao, name: o.aircraft.name, reg: o.aircraft.reg },
    route: o.route,
    distanceNm: o.distanceNm,
    cruiseFl: o.cruiseFl,
    pax: state.pax,
    sched: report.times.sched,
    actual: report.times.actual,
    blockMin: a.in && a.out ? Math.round((a.in - a.out) / MIN) : null,
    delays: report.delays,
    score: report.score,
    grade: report.grade,
    categories: cats,
    perType: report.perType.map(({ type, label, count, satisfaction }) => ({ type, label, count, satisfaction })),
    landing: report.landing,
    writeUps: report.writeUps,
    comments: report.comments,
    incidents: state.incidents.map(({ key, category, points, label, detail }) => ({ key, category, points, label, detail })),
    mood: report.mood ?? null,
  };
}
