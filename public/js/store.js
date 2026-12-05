import { scopeKey } from './lib/base.js';

const KEY = scopeKey('v1');
const MAX_SEEN = 8000;

const DEFAULTS = {
  settings: {
    host: 'e926.net',
    username: '',
    apiKey: '',
    theme: 'dark',
    columns: 0, // 0 = automatic via CSS
    thumbQuality: 'preview', // preview | sample
    mediaQuality: 'auto', // auto | low | original
    ratings: { s: true, q: false, e: false },
    blacklist: [],
    defaultSearch: '',
    autoplayVideo: false,
    immersiveView: true,
    hideViewed: false,
    showScores: true,
  },
  savedSearches: [],
  recentSearches: [],
  seen: [],
  lastSeen: {},
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function mergeSaved(base, saved) {
  const out = clone(base);
  if (!saved || typeof saved !== 'object') return out;
  if (saved.settings && typeof saved.settings === 'object') {
    out.settings = { ...out.settings, ...saved.settings };
    out.settings.ratings = { ...base.settings.ratings, ...(saved.settings.ratings || {}) };
    out.settings.blacklist = Array.isArray(saved.settings.blacklist)
      ? saved.settings.blacklist.filter((t) => typeof t === 'string')
      : [];
    out.settings.host = saved.settings.host === 'e621.net' ? 'e621.net' : 'e926.net';
  }
  out.savedSearches = Array.isArray(saved.savedSearches)
    ? saved.savedSearches.filter((s) => s && s.query)
    : [];
  out.recentSearches = Array.isArray(saved.recentSearches)
    ? saved.recentSearches.filter((s) => typeof s === 'string').slice(0, 40)
    : [];
  out.seen = Array.isArray(saved.seen) ? saved.seen.filter((n) => Number.isFinite(n)) : [];
  out.lastSeen = saved.lastSeen && typeof saved.lastSeen === 'object' ? saved.lastSeen : {};
  return out;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return clone(DEFAULTS);
    return mergeSaved(DEFAULTS, JSON.parse(raw));
  } catch {
    return clone(DEFAULTS);
  }
}

let state = load();
let seenIndex = new Set(state.seen);
let persistTimer = null;

function persistNow() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage may be full or blocked; keep working in memory.
  }
}

function persistSoon() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistNow();
  }, 350);
}

function uid() {
  try {
    if (crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    /* ignore */
  }
  return 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function normRatingFilter() {
  const r = state.settings.ratings;
  const enabled = ['s', 'q', 'e'].filter((k) => r[k]);
  return { enabled, all: enabled.length === 0 || enabled.length === 3 };
}

export const store = {
  get settings() {
    return state.settings;
  },
  get savedSearches() {
    return state.savedSearches;
  },
  get recentSearches() {
    return state.recentSearches;
  },
  get seen() {
    return state.seen;
  },
  get state() {
    return state;
  },

  save() {
    persistNow();
  },

  setSetting(key, value) {
    state.settings[key] = value;
    persistNow();
  },

  setRating(rating, on) {
    state.settings.ratings[rating] = !!on;
    persistNow();
  },

  ratingFilter() {
    return normRatingFilter();
  },

  addRecent(query) {
    const q = String(query || '').trim();
    if (!q) return;
    state.recentSearches = [
      q,
      ...state.recentSearches.filter((s) => s.toLowerCase() !== q.toLowerCase()),
    ].slice(0, 30);
    persistSoon();
  },

  clearRecent() {
    state.recentSearches = [];
    persistNow();
  },

  addSavedSearch(name, query) {
    const q = String(query || '').trim();
    if (!q) return null;
    const existing = state.savedSearches.find((s) => s.query.trim().toLowerCase() === q.toLowerCase());
    if (existing) {
      existing.name = String(name || existing.name).trim() || existing.name;
      persistNow();
      return existing;
    }
    const item = {
      id: uid(),
      name: String(name || q).trim() || q,
      query: q,
      createdAt: Date.now(),
    };
    state.savedSearches.unshift(item);
    persistNow();
    return item;
  },

  renameSavedSearch(id, name) {
    const s = state.savedSearches.find((x) => x.id === id);
    if (s) {
      s.name = String(name || s.name).trim() || s.name;
      persistNow();
    }
  },

  removeSavedSearch(id) {
    state.savedSearches = state.savedSearches.filter((s) => s.id !== id);
    persistNow();
  },

  clearSavedSearches() {
    state.savedSearches = [];
    persistNow();
  },

  isSeen(id) {
    return seenIndex.has(id);
  },

  markSeen(id) {
    if (seenIndex.has(id)) return;
    seenIndex.add(id);
    state.seen.push(id);
    if (state.seen.length > MAX_SEEN) {
      const drop = state.seen.splice(0, state.seen.length - MAX_SEEN);
      for (const d of drop) seenIndex.delete(d);
    }
    persistSoon();
  },

  clearSeen() {
    seenIndex = new Set();
    state.seen = [];
    persistNow();
  },

  getLastSeen(key) {
    if (!key) return 0;
    return Number(state.lastSeen[key] || 0);
  },

  setLastSeen(key, id) {
    if (!key || !Number.isFinite(id)) return;
    if (id > Number(state.lastSeen[key] || 0)) {
      state.lastSeen[key] = id;
      persistSoon();
    }
  },

  exportData() {
    return JSON.stringify(state, null, 2);
  },

  importData(text) {
    const parsed = JSON.parse(text);
    state = mergeSaved(DEFAULTS, parsed);
    seenIndex = new Set(state.seen);
    persistNow();
  },

  resetAll() {
    state = clone(DEFAULTS);
    seenIndex = new Set();
    persistNow();
  },
};
