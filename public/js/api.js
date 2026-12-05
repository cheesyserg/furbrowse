import { store } from './store.js';

export class ApiError extends Error {
  constructor(status, message, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

const CACHE_TTL = 20_000;
const MIN_INTERVAL = 320;
const REQUEST_TIMEOUT = 25_000;
const cache = new Map();
const inflight = new Map();
let chain = Promise.resolve();
let lastRequestAt = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function hostBase() {
  return store.settings.host === 'e621.net' ? 'https://e621.net' : 'https://e926.net';
}

export function authHeader() {
  const { username, apiKey } = store.settings;
  if (!username || !apiKey) return null;
  try {
    return 'Basic ' + btoa(`${username}:${apiKey}`);
  } catch {
    return null;
  }
}

export function hasCredentials() {
  return !!(store.settings.username && store.settings.apiKey);
}

function schedule(fn) {
  const run = async () => {
    const now = Date.now();
    const wait = lastRequestAt + MIN_INTERVAL - now;
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    return fn();
  };
  const task = chain.then(run, run);
  chain = task.then(
    () => {},
    () => {}
  );
  return task;
}

function friendly(status, message) {
  if (status === 401) return 'Login required. Check your username and API key in Settings.';
  if (status === 403) return message || 'Access denied. You may need to log in or solve a Cloudflare check on e926.net.';
  if (status === 404) return message || 'Not found.';
  if (status === 422) return message || 'That search is invalid or too complex.';
  if (status === 429) return 'Rate limited by e926. Please slow down for a moment.';
  if (status >= 500) return 'e926 is having trouble right now. Try again shortly.';
  return message || `Request failed (${status}).`;
}

async function request(path, { query = null, method = 'GET', body = null, ttl = CACHE_TTL, signal = null } = {}) {
  const url = new URL(hostBase() + path);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }

  const cacheKey = method === 'GET' ? url.href : null;
  if (cacheKey && ttl > 0) {
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.time < ttl) return hit.data;
  }
  if (cacheKey && inflight.has(cacheKey)) return inflight.get(cacheKey);

  const run = schedule(async () => {
    const headers = { Accept: 'application/json' };
    const auth = authHeader();
    if (auth) headers.Authorization = auth;
    if (body != null) headers['Content-Type'] = 'application/x-www-form-urlencoded';

    // Bound every request so a stalled connection can never hang the UI.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });

    let response;
    try {
      response = await fetch(url.href, {
        method,
        headers,
        body: body == null ? undefined : body,
        credentials: 'omit',
        signal: controller.signal,
      });
    } catch (error) {
      if (signal && signal.aborted) throw error;
      if (controller.signal.aborted) {
        throw new ApiError(0, 'e926 took too long to respond. Check your connection and try again.');
      }
      if (error.name === 'AbortError') throw error;
      if (navigator.onLine === false) {
        throw new ApiError(0, 'You appear to be offline. Reconnect to load more from e926.');
      }
      throw new ApiError(0, 'Network error. Check your connection and try again.');
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }

    // Cloudflare and other protection layers return HTML challenges instead of JSON.
    const looksLikeHtml = typeof data === 'string' && /^\s*<(!doctype|html)/i.test(data);
    if (looksLikeHtml) {
      if (response.status === 403 || response.status === 503 || response.status === 429) {
        throw new ApiError(
          response.status,
          'e926 is asking for a human check (Cloudflare). Open e926.net in this browser, complete any check, then come back and retry.',
          null
        );
      }
      throw new ApiError(response.status || 0, 'Unexpected response from e926. Try again shortly.', null);
    }

    if (!response.ok) {
      let message = '';
      if (data && typeof data === 'object') {
        if (typeof data.message === 'string') message = data.message;
        else if (typeof data.error === 'string') message = data.error;
        else if (typeof data.reason === 'string') message = data.reason;
        else if (data.errors) message = JSON.stringify(data.errors);
      } else if (typeof data === 'string') {
        message = data.slice(0, 300);
      }
      throw new ApiError(response.status, friendly(response.status, message), data);
    }

    if (cacheKey && ttl > 0) cache.set(cacheKey, { time: Date.now(), data });
    return data;
  });

  if (cacheKey) {
    inflight.set(cacheKey, run);
    run.finally(() => inflight.delete(cacheKey)).catch(() => {});
  }
  return run;
}

function formBody(fields) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) params.set(key, String(value));
  }
  return params.toString();
}

export const api = {
  posts({ tags = '', page = 1, limit = 75, mode = 'extended', signal = null, ttl } = {}) {
    return request('/posts.json', {
      query: { tags, page, limit, mode },
      signal,
      ttl,
    });
  },

  post(id, mode = 'extended', { ttl } = {}) {
    return request(`/posts/${encodeURIComponent(id)}.json`, { query: { mode }, ttl });
  },

  random(tags = '') {
    return request('/posts/random.json', { query: { tags, mode: 'extended' }, ttl: 0 });
  },

  count(tags) {
    return request('/posts/count.json', { query: { tags }, ttl: 30_000 });
  },

  tags(query, limit = 8) {
    const match = String(query || '').trim();
    if (!match) return Promise.resolve([]);
    return request('/tags.json', {
      query: {
        'search[name_matches]': /\*$/.test(match) ? match : `${match}*`,
        'search[order]': 'count',
        limit,
      },
      ttl: 120_000,
    });
  },

  popular(scale = 'day', date = '', mode = 'extended') {
    return request('/popular.json', { query: { scale, date, mode }, ttl: 30_000 });
  },

  pools({ search = '', page = 1, limit = 50 } = {}) {
    return request('/pools.json', {
      query: {
        'search[name_matches]': search ? `${search}*` : '',
        'search[order]': search ? 'post_count' : 'id_desc',
        page,
        limit,
      },
      ttl: 30_000,
    });
  },

  pool(id) {
    return request(`/pools/${encodeURIComponent(id)}.json`, { ttl: 30_000 });
  },

  async postsByIds(ids, mode = 'extended') {
    const clean = Array.from(new Set((ids || []).map(Number).filter(Number.isFinite)));
    const found = [];
    for (let i = 0; i < clean.length; i += 100) {
      const chunk = clean.slice(i, i + 100);
      const tags = chunk.map((id) => `id:${id}`).join(' ');
      const result = await request('/posts.json', {
        query: { tags, limit: chunk.length, mode },
        ttl: 60_000,
      });
      if (Array.isArray(result)) found.push(...result);
    }
    const byId = new Map(found.map((p) => [p.id, p]));
    return clean.map((id) => byId.get(id)).filter(Boolean);
  },

  comments(postId) {
    return request('/comments.json', {
      query: {
        'search[post_id]': postId,
        'search[order]': 'id_asc',
        group_by: 'comment',
        limit: 100,
      },
      ttl: 15_000,
    });
  },

  favorites({ page = 1, limit = 75, mode = 'extended' } = {}) {
    return request('/favorites.json', { query: { page, limit, mode }, ttl: 15_000 });
  },

  me() {
    return request('/users/me.json', { ttl: 0 });
  },

  vote(postId, score) {
    if (!score) {
      return request(`/posts/${encodeURIComponent(postId)}/votes.json`, {
        method: 'DELETE',
        ttl: 0,
      });
    }
    return request(`/posts/${encodeURIComponent(postId)}/votes.json`, {
      method: 'POST',
      query: { score },
      ttl: 0,
    });
  },

  favorite(postId, on) {
    if (on) {
      return request('/favorites.json', {
        method: 'POST',
        body: formBody({ post_id: postId }),
        ttl: 0,
      });
    }
    return request(`/favorites/${encodeURIComponent(postId)}.json`, {
      method: 'DELETE',
      ttl: 0,
    });
  },

  createComment(postId, body) {
    return request('/comments.json', {
      method: 'POST',
      body: formBody({ 'comment[post_id]': postId, 'comment[body]': body }),
      ttl: 0,
    });
  },

  clearCache() {
    cache.clear();
    inflight.clear();
  },
};
