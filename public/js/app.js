import { el, icon, clear, toast, lockBody, unlockBody } from './ui.js';
import { store } from './store.js';
import { hasCredentials } from './api.js';
import { app } from './runtime.js';
import { scopeUrl } from './lib/base.js';
import { hostLabel } from './lib/query.js';
import { syncModals, closeAllModals, rearmModals } from './lib/modal.js';
import { detectDesktop, hasAcknowledgedDesktop, acknowledgeDesktop } from './lib/platform.js';

import { homeView } from './views/home.js';
import { searchView } from './views/search.js';
import { exploreView } from './views/explore.js';
import { bookmarksView } from './views/bookmarks.js';
import { poolsView, poolView } from './views/pools.js';
import { settingsView } from './views/settings.js';
import { createViewer } from './components/viewer.js';
import { openPostView } from './components/post.js';

const VIEWS = {
  home: homeView,
  search: searchView,
  explore: exploreView,
  bookmarks: bookmarksView,
  pools: poolsView,
  pool: poolView,
  settings: settingsView,
};

const TABS = [
  { name: 'home', label: 'Home', ic: 'home' },
  { name: 'search', label: 'Search', ic: 'search' },
  { name: 'explore', label: 'Explore', ic: 'shuffle' },
  { name: 'bookmarks', label: 'Saved', ic: 'bookmark' },
  { name: 'settings', label: 'More', ic: 'settings' },
];

const viewEl = document.getElementById('view');
const appbar = document.getElementById('appbar');
const tabbar = document.getElementById('tabbar');

let currentView = null;
let currentName = 'home';
let renderedRoute = { name: 'home', params: {} };
let headerState = { title: 'FurBrowse', subtitle: '', back: false, actions: [], brand: false };

/* ---------- Theme ---------- */

app.applyTheme = function applyTheme() {
  const choice = store.settings.theme || 'dark';
  const root = document.documentElement;
  let resolved = choice;
  if (choice === 'system') {
    resolved = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  root.dataset.theme = resolved;
  const meta = document.getElementById('theme-color');
  if (meta) meta.setAttribute('content', resolved === 'light' ? '#f5f6fa' : '#0d0e13');
};

window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
  if (store.settings.theme === 'system') app.applyTheme();
});

/* ---------- Header ---------- */

app.setHeader = function setHeader(state) {
  headerState = { ...headerState, ...state, actions: state.actions || [] };
  renderHeader();
};

function renderHeader() {
  clear(appbar);
  const inner = el('div', { class: 'appbar-inner' });
  if (headerState.back) {
    inner.append(
      el(
        'button',
        {
          class: 'iconbtn',
          type: 'button',
          'aria-label': 'Back',
          onclick: () => back(),
        },
        icon('arrow-left')
      )
    );
  }
  const title = el(
    'h1',
    {},
    headerState.brand ? el('img', { class: 'brand-mark', src: scopeUrl('icons/icon.svg'), alt: '' }) : null,
    headerState.title || 'FurBrowse'
  );
  const titleBox = el('div', { class: 'appbar-title' }, title, headerState.subtitle ? el('div', { class: 'subtitle' }, headerState.subtitle) : null);
  inner.append(titleBox);

  const actions = el('div', { class: 'appbar-actions' });
  for (const action of headerState.actions || []) if (action) actions.append(action);
  inner.append(actions);
  appbar.append(inner);
}

/* ---------- Tab bar ---------- */

function renderTabs() {
  clear(tabbar);
  // Saving/favorites needs an account. Without one the tab is dead weight, so
  // it is hidden entirely instead of leading to a login wall.
  const tabs = hasCredentials() ? TABS : TABS.filter((tab) => tab.name !== 'bookmarks');
  for (const tab of tabs) {
    const active = tab.name === currentName || (tab.name === 'explore' && currentName === 'pools') || (tab.name === 'home' && currentName === 'pool');
    tabbar.append(
      el(
        'button',
        {
          class: 'tab' + (active ? ' active' : ''),
          type: 'button',
          'aria-label': tab.label,
          onclick: () => goToTab(tab.name),
        },
        icon(tab.ic),
        el('span', {}, tab.label)
      )
    );
  }
}

// Runtime hook: views call this after login/logout so the tab bar reflects it.
app.refresh = renderTabs;

/* ---------- Router ---------- */

const DEFAULT_ROUTE = { name: 'home', params: {} };

function parseHash() {
  const raw = location.hash.replace(/^#/, '');
  if (!raw) return { ...DEFAULT_ROUTE };
  const [path, queryString] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const name = parts[0] || 'home';
  const params = {};
  if (queryString) {
    for (const [key, value] of new URLSearchParams(queryString)) params[key] = value;
  }
  if (parts[1] && (name === 'pool')) params.id = parts[1];
  if (parts[1] && name === 'search') params.q = decodeURIComponent(parts.slice(1).join('/'));
  return VIEWS[name] ? { name, params } : { ...DEFAULT_ROUTE };
}

function routeToHash({ name, params }) {
  const search = new URLSearchParams();
  if (name === 'search') {
    const q = params.q || '';
    return q ? `#search/${encodeURIComponent(q)}` : '#search';
  }
  if (name === 'pool') return `#pool/${params.id || ''}`;
  for (const [key, value] of Object.entries(params || {})) search.set(key, value);
  const suffix = search.toString();
  return `#${name}${suffix ? '?' + suffix : ''}`;
}

function navigate(route, { replace = false } = {}) {
  const next = { name: route.name, params: { ...(route.params || {}) } };
  if (!VIEWS[next.name]) next.name = 'home';
  const hash = routeToHash(next);
  if (replace) {
    location.replace(hash);
  } else if (location.hash !== hash) {
    location.hash = hash;
  } else {
    render(parseHash());
  }
}

/** The tab bar: switch views without stacking history. */
function goToTab(name) {
  navigate({ name, params: {} }, { replace: true });
}

/** Header back button: pop a route, or fall back to Home. */
function back() {
  if (window.history.length > 1) window.history.back();
  else goToTab('home');
}

function render(route) {
  if (currentView && currentView.destroy) {
    try {
      currentView.destroy();
    } catch {
      /* ignore teardown errors */
    }
  }
  currentView = null;
  renderedRoute = route;
  currentName = route.name;
  clear(viewEl);
  headerState = { title: 'FurBrowse', subtitle: hostLabel(), back: false, actions: [], brand: false };

  const factory = VIEWS[route.name];
  const ctx = {
    params: route.params || {},
    setParams(params, { replace = false } = {}) {
      const merged = { ...(route.params || {}), ...params };
      route.params = merged;
      const hash = routeToHash({ name: route.name, params: merged });
      if (replace) location.replace(hash);
      else location.hash = hash;
    },
  };

  try {
    const instance = factory(ctx);
    currentView = instance;
    viewEl.append(instance.el);
    renderHeader();
    renderTabs();
    window.scrollTo({ top: 0, behavior: 'auto' });
    viewEl.focus({ preventScroll: true });
  } catch (err) {
    console.error(err);
    clear(viewEl);
    viewEl.append(
      el(
        'div',
        { class: 'empty' },
        el('div', { class: 'emoji' }, icon('alert')),
        el('h3', {}, 'Something went wrong'),
        el('p', {}, err.message || 'The view failed to load.'),
        el('button', { class: 'btn btn-primary', onclick: () => render(route) }, 'Reload')
      )
    );
    renderHeader();
  }
}

// Any history pop (back gesture, back button, iOS edge swipe) first closes the
// topmost overlay; only then does the underlying route change.
window.addEventListener('popstate', () => {
  if (syncModals()) return;
  render(parseHash());
});

window.addEventListener('hashchange', () => {
  // popstate already handled this navigation.
  if (syncModals()) return;
  const route = parseHash();
  if (routeToHash(route) === routeToHash(renderedRoute)) return;
  render(route);
});

// Fullscreen transitions can swallow the history entry an overlay pushed.
// Restore it so the back gesture keeps closing the overlay.
document.addEventListener('fullscreenchange', () => {
  rearmModals();
});

/* ---------- Viewer ---------- */

app.openViewer = function openViewer(source, index = 0, options = {}) {
  if (!source) return null;
  const live = typeof source.getItems === 'function';
  const items = live ? source.getItems() : source;
  if (!items || !items.length) {
    toast('No posts to show', 'error');
    return null;
  }
  return createViewer({
    source: live ? source : null,
    items,
    startIndex: index,
    onChange: options.onChange,
    onClose: (info) => {
      if (live && typeof source.refreshSeen === 'function') source.refreshSeen();
      if (options.onClose) options.onClose(info);
    },
  });
};

app.openPost = function openPost(source, index = 0, options = {}) {
  const live = source && typeof source.getItems === 'function';
  const items = live ? source.getItems() : source;
  if (!items || !items.length) {
    toast('No post to show', 'error');
    return null;
  }
  const at = Math.max(0, Math.min(Number(index) || 0, items.length - 1));
  const post = items[at];
  if (!post) {
    toast('No post to show', 'error');
    return null;
  }
  return openPostView({
    post,
    source: live ? source : null,
    index: at,
    onClose: () => {
      if (live && typeof source.refreshSeen === 'function') source.refreshSeen();
      if (options.onClose) options.onClose();
    },
  });
};

app.openSinglePost = async function openSinglePost(id) {
  try {
    const post = await (await import('./api.js')).api.post(id);
    if (post && post.id) createViewer({ items: [post], startIndex: 0 });
  } catch (err) {
    toast(err.message, 'error');
  }
};

/**
 * Navigate to a route from inside the app. Any open overlay is dismissed first,
 * so a tag tap from the info sheet does not leave it stranded on top.
 */
app.navigate = async (route) => {
  await closeAllModals();
  navigate(route);
};

/* ---------- Boot ---------- */

app.applyTheme();
renderTabs();

// Seed a single base history entry. Using replaceState (not location.replace)
// rewrites the current entry in place, so the very first back gesture leaves
// the app instead of stepping onto a duplicate "about:blank" history entry.
const initial = parseHash();
try {
  window.history.replaceState(
    { ...(window.history.state || {}), furbrowseModal: 0 },
    '',
    location.pathname + location.search + routeToHash(initial)
  );
} catch {
  /* ignore */
}
render(initial);

// A desktop visitor gets one dismissible heads-up; the app stays fully usable.
if (detectDesktop() && !hasAcknowledgedDesktop()) {
  setTimeout(showDesktopNotice, 600);
}

/* ---------- Service worker ---------- */

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    const scope = new URL('.', document.baseURI).pathname;

    navigator.serviceWorker
      .register(scopeUrl('sw.js'), { scope })
      .then((registration) => {
        // A new build is installed and waiting: tell the user, and reload onto
        // it when they accept. This is what makes updates actually reach them.
        const promptUpdate = (worker) => {
          if (!worker) return;
          toast('A new version of FurBrowse is ready — reload to update', '', 6000);
          const banner = el(
            'div',
            { class: 'install-banner', style: { marginTop: '10px' } },
            el(
              'div',
              { class: 'ib-main' },
              el('div', { class: 'ib-title' }, 'Update available'),
              el('div', { class: 'ib-sub' }, 'Reload to get the latest version.')
            ),
            el(
              'button',
              {
                class: 'btn btn-primary btn-sm',
                onclick: () => {
                  worker.postMessage('skip-waiting');
                  // controllerchange triggers the reload below.
                },
              },
              'Reload'
            )
          );
          const host = viewEl.querySelector('.view-inner') || viewEl;
          host.prepend(banner);
        };

        if (registration.waiting) promptUpdate(registration.waiting);

        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              promptUpdate(worker);
            }
          });
        });

        // Ask the browser to check for a new deploy periodically.
        setInterval(() => registration.update().catch(() => {}), 30 * 60 * 1000);
      })
      .catch(() => {});

    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      location.reload();
    });
  });
}

/* ---------- Install prompt ---------- */

let installBannerShown = false;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  app.deferredPrompt = event;
  if (installBannerShown) return;
  installBannerShown = true;

  const banner = el(
    'div',
    { class: 'install-banner' },
    el(
      'div',
      { class: 'ib-main' },
      el('div', { class: 'ib-title' }, 'Install FurBrowse'),
      el('div', { class: 'ib-sub' }, 'Add it to your home screen for a full-screen, offline-friendly app.')
    ),
    el(
      'button',
      {
        class: 'btn btn-primary btn-sm',
        onclick: async () => {
          banner.remove();
          if (!app.deferredPrompt) return;
          app.deferredPrompt.prompt();
          try {
            await app.deferredPrompt.userChoice;
          } catch {
            /* ignore */
          }
          app.deferredPrompt = null;
        },
      },
      'Install'
    ),
    el('button', { class: 'iconbtn sm', 'aria-label': 'Dismiss', onclick: () => banner.remove() }, icon('close'))
  );
  // Insert inside the active view so it scrolls with content instead of covering it.
  const host = viewEl.querySelector('.view-inner') || viewEl;
  host.prepend(banner);
});

window.addEventListener('appinstalled', () => {
  app.deferredPrompt = null;
});

/* ---------- Desktop notice ---------- */

function showDesktopNotice() {
  const backdrop = el('div', { class: 'sheet-backdrop center' });
  const sheet = el('div', { class: 'sheet desktop-notice', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'desktop-notice-title' });

  const dismiss = () => {
    acknowledgeDesktop();
    backdrop.style.animation = 'fade .15s ease reverse';
    setTimeout(() => backdrop.remove(), 140);
    unlockBody();
  };

  sheet.append(
    el('div', { class: 'sheet-grip' }, el('span')),
    el(
      'div',
      { class: 'dn-body' },
      el('div', { class: 'dn-icon' }, icon('grid')),
      el('h2', { id: 'desktop-notice-title' }, 'Optimized for phones'),
      el(
        'p',
        {},
        'FurBrowse is built for touch: swipe between posts, pinch to zoom, pull to load more. On a desktop it still works — a mouse, keyboard arrows, and the scroll wheel all do the expected thing.'
      ),
      el(
        'ul',
        { class: 'dn-list' },
        el('li', {}, el('kbd', {}, '←'), ' ', el('kbd', {}, '→'), ' to move between posts'),
        el('li', {}, el('kbd', {}, 'Esc'), ' to close the viewer or a sheet'),
        el('li', {}, el('kbd', {}, '/'), ' to jump to search'),
        el('li', {}, 'Ctrl/⌘ + scroll to zoom the image')
      ),
      el(
        'div',
        { class: 'dn-actions' },
        el('button', { class: 'btn btn-primary grow', onclick: dismiss }, 'Continue anyway')
      ),
      el('p', { class: 'dn-hint' }, 'You can resize the window down to phone width for the intended layout.')
    )
  );

  backdrop.append(sheet);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) dismiss();
  });
  document.getElementById('overlays').append(backdrop);
  lockBody();
  // Not history-tracked: this is an FYI, not a navigation.
  setTimeout(() => sheet.querySelector('.btn')?.focus(), 60);
}

/* ---------- Connectivity ---------- */

window.addEventListener('offline', () => {
  toast('You are offline — showing cached content where possible', 'error', 3200);
});
window.addEventListener('online', () => {
  toast('Back online', 'success', 1600);
});

/* ---------- Keyboard shortcuts ---------- */

document.addEventListener('keydown', (event) => {
  if (event.target.closest('input, textarea, select')) return;
  if (event.key === '/') {
    event.preventDefault();
    app.navigate({ name: 'search' });
  }
});
