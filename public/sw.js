/* FurBrowse service worker.
 *
 * __BUILD__ is replaced with the deploy's commit SHA by the build step. That is
 * essential: a service worker only updates when its own bytes change, so a
 * static version string would pin every client to the first deploy forever.
 *
 * Strategy:
 *   - App shell (HTML/JS/CSS): network-first, cache as offline fallback. Fresh
 *     code whenever the network is reachable; still usable when it is not.
 *   - e6 media: cache-first (immutable content-addressed files).
 *   - API calls: never intercepted.
 */
const BUILD = '__BUILD__';
const SHELL_CACHE = `furbrowse-shell-${BUILD}`;
const MEDIA_CACHE = 'furbrowse-media-v1';
const MEDIA_LIMIT = 450;

const scopeUrl = (p) => new URL(p, self.registration.scope).href;

// Everything needed to start the app offline. Individual failures are ignored
// so one missing optional asset cannot block installation.
const CORE = [
  './',
  './index.html',
  './css/styles.css',
  './manifest.webmanifest',
  './js/app.js',
  './js/store.js',
  './js/api.js',
  './js/ui.js',
  './js/dtext.js',
  './js/runtime.js',
  './js/lib/base.js',
  './js/lib/modal.js',
  './js/lib/platform.js',
  './js/lib/query.js',
  './js/components/grid.js',
  './js/components/post.js',
  './js/components/viewer.js',
  './js/views/home.js',
  './js/views/search.js',
  './js/views/explore.js',
  './js/views/bookmarks.js',
  './js/views/pools.js',
  './js/views/settings.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(
        CORE.map(async (url) => {
          try {
            await cache.add(new Request(scopeUrl(url), { cache: 'reload' }));
          } catch {
            /* optional asset */
          }
        })
      );
      // Take over immediately; the page shows an update prompt.
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith('furbrowse-shell-') && k !== SHELL_CACHE)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

async function trimMedia() {
  const cache = await caches.open(MEDIA_CACHE);
  const keys = await cache.keys();
  if (keys.length <= MEDIA_LIMIT) return;
  for (let i = 0; i < keys.length - MEDIA_LIMIT; i++) {
    try {
      await cache.delete(keys[i]);
    } catch {
      /* ignore */
    }
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const response = await fetch(request);
    if (response && (response.ok || response.type === 'opaque')) {
      cache.put(request, response.clone()).catch(() => {});
      if (cacheName === MEDIA_CACHE) trimMedia();
    }
    return response;
  } catch {
    return hit || Response.error();
  }
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
    return response;
  } catch {
    return (await cache.match(request)) || (await cache.match(scopeUrl('./index.html'))) || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, SHELL_CACHE));
    return;
  }

  if (url.hostname === 'static1.e621.net' || url.hostname === 'static1.e926.net') {
    // Images only. Video is fetched with Range requests, and caching a partial
    // (206) response poisons playback: every later request for that file gets
    // a truncated body from the cache and the video never plays. The browser's
    // own HTTP cache handles media ranges correctly, so leave video alone.
    if (request.destination === 'image') {
      event.respondWith(cacheFirst(request, MEDIA_CACHE));
    }
    return;
  }

  if (url.origin === self.location.origin) {
    const ext = url.pathname.split('.').pop().toLowerCase();
    if (['css', 'js', 'mjs', 'svg', 'png', 'jpg', 'webp', 'woff2', 'webmanifest'].includes(ext)) {
      // Application code must never be served stale, or a fix can be invisible
      // for days. Network-first guarantees the deployed version is used.
      event.respondWith(networkFirst(request, SHELL_CACHE));
    }
  }
});
