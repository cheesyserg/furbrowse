/* FurBrowse service worker — works from any GitHub Pages subpath. */
const VERSION = 'v3';
const SHELL_CACHE = `furbrowse-shell-${VERSION}`;
const MEDIA_CACHE = `furbrowse-media-${VERSION}`;
const MEDIA_LIMIT = 450;

const scopeUrl = (p) => new URL(p, self.registration.scope).href;

const CORE = [
  './',
  './index.html',
  './css/styles.css',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/app.js',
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
            /* A missing optional asset should not block install. */
          }
        })
      );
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
          .filter((k) => k.startsWith('furbrowse-') && k !== SHELL_CACHE && k !== MEDIA_CACHE)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

async function trimMedia() {
  const cache = await caches.open(MEDIA_CACHE);
  const keys = await cache.keys();
  if (keys.length <= MEDIA_LIMIT) return;
  const excess = keys.length - MEDIA_LIMIT;
  for (let i = 0; i < excess; i++) {
    try {
      await cache.delete(keys[i]);
    } catch {
      /* ignore */
    }
  }
}

async function cacheFirstMedia(request) {
  const cache = await caches.open(MEDIA_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const response = await fetch(request);
    // Opaque responses (status 0) are still cacheable and useful for <img>.
    if (response && (response.ok || response.type === 'opaque')) {
      await cache.put(request, response.clone());
      trimMedia();
    }
    return response;
  } catch {
    return hit || Response.error();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
      return response;
    })
    .catch(() => hit);
  return hit || network;
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(scopeUrl('./index.html'), response.clone()).catch(() => {});
    return response;
  } catch {
    return (await cache.match(request)) || (await cache.match(scopeUrl('./index.html'))) || (await cache.match(scopeUrl('./'))) || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // App navigations.
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  // Media from the e6 CDN.
  if (url.hostname === 'static1.e621.net' || url.hostname === 'static1.e926.net') {
    if (request.destination === 'image') {
      event.respondWith(cacheFirstMedia(request));
    }
    return;
  }

  // Same-origin static assets.
  if (url.origin === self.location.origin) {
    const ext = url.pathname.split('.').pop().toLowerCase();
    if (['css', 'js', 'mjs', 'svg', 'png', 'jpg', 'webp', 'woff2', 'webmanifest'].includes(ext)) {
      event.respondWith(staleWhileRevalidate(request));
    }
    return;
  }

  // API calls and everything else go straight to the network.
});
