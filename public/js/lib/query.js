import { store } from '../store.js';

export function hostBase() {
  return store.settings.host === 'e621.net' ? 'https://e621.net' : 'https://e926.net';
}

export function hostLabel() {
  return store.settings.host === 'e621.net' ? 'e621 · all ratings' : 'e926 · safe';
}

export function enabledRatings() {
  const r = store.settings.ratings || {};
  return ['s', 'q', 'e'].filter((k) => r[k]);
}

/**
 * Build the final `tags` query: user query + rating filter + blacklist
 * exclusions. Client-side filtering still runs as a backstop.
 */
export function buildTags(query = '') {
  const parts = [];
  const q = String(query || '').trim();
  if (q) parts.push(q);

  const ratings = enabledRatings();
  if (ratings.length && ratings.length < 3) parts.push('rating:' + ratings.join(','));

  for (const raw of store.settings.blacklist || []) {
    const term = String(raw || '').trim();
    if (!term) continue;
    if (term.startsWith('-')) {
      parts.push(term);
      continue;
    }
    // Only simple tag exclusions can be pushed into the query reliably.
    if (/^[a-zA-Z0-9_.()'~-]+$/.test(term)) parts.push('-' + term);
  }

  return parts.join(' ').trim();
}

export function tokens(query) {
  return String(query || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function removeToken(query, index) {
  const list = tokens(query);
  list.splice(index, 1);
  return list.join(' ');
}

export function queryKey(prefix, query) {
  return `${prefix}:${store.settings.host}:${String(query || '').trim().toLowerCase()}`;
}
