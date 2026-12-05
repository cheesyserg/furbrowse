import { el, icon, clear, confirmDialog, promptDialog } from '../ui.js';
import { api, hasCredentials } from '../api.js';
import { store } from '../store.js';
import { createGrid } from '../components/grid.js';
import { app } from '../runtime.js';

export function bookmarksView() {
  const root = el('div', { class: 'view-inner' });
  const tabs = el('div', { class: 'chiprow' });
  const body = el('div');
  let tab = 'favorites';
  let grid = null;

  function renderTabs() {
    clear(tabs);
    const options = [
      ['favorites', 'Favorites', 'heart'],
      ['searches', 'Saved searches', 'bookmark'],
    ];
    for (const [key, label, ic] of options) {
      tabs.append(
        el(
          'button',
          {
            class: 'chip' + (tab === key ? ' active' : ''),
            type: 'button',
            onclick: () => {
              tab = key;
              renderTabs();
              renderBody();
            },
          },
          icon(ic),
          label
        )
      );
    }
    if (tab === 'searches') {
      tabs.append(
        el(
          'button',
          { class: 'chip', type: 'button', onclick: () => app.navigate({ name: 'search' }) },
          icon('plus'),
          'Add from search'
        )
      );
    }
  }

  function renderBody() {
    if (grid) {
      grid.destroy();
      grid = null;
    }
    clear(body);
    if (tab === 'favorites') renderFavorites();
    else renderSavedSearches();
  }

  function renderFavorites() {
    if (!hasCredentials()) {
      body.append(
        el(
          'div',
          { class: 'empty' },
          el('div', { class: 'emoji' }, icon('heart')),
          el('h3', {}, 'Log in to see your favorites'),
          el('p', {}, 'Add your e926 username and API key in Settings. Your key is stored only on this device.'),
          el('button', { class: 'btn btn-primary', onclick: () => app.navigate({ name: 'settings' }) }, 'Open settings')
        )
      );
      return;
    }

    const key = `favorites:${store.settings.host}`;
    grid = createGrid({
      fetchPage: (page) => api.favorites({ page, limit: 75 }),
      onOpen: (index) => app.openViewer(grid, index, { key }),
      queryKey: key,
      emptyTitle: 'No favorites yet',
      emptyText: 'Posts you favorite will show up here.',
    });
    body.append(grid.el);
  }

  function renderSavedSearches() {
    const saved = store.savedSearches;
    if (!saved.length) {
      body.append(
        el(
          'div',
          { class: 'empty' },
          el('div', { class: 'emoji' }, icon('bookmark')),
          el('h3', {}, 'No saved searches'),
          el('p', {}, 'Tap the bookmark icon on the search screen to pin a set of tags for quick access.'),
          el('button', { class: 'btn btn-primary', onclick: () => app.navigate({ name: 'search' }) }, 'Go to search')
        )
      );
      return;
    }

    const list = el('div', { class: 'list' });
    for (const s of saved) {
      const openBtn = el(
        'button',
        {
          class: 'list-item',
          type: 'button',
          onclick: () => app.navigate({ name: 'search', params: { q: s.query } }),
        },
        el('div', { class: 'li-icon' }, icon('bookmark')),
        el(
          'div',
          { class: 'li-main' },
          el('div', { class: 'li-title' }, s.name),
          el('div', { class: 'li-sub mono' }, s.query)
        ),
        el('div', { class: 'li-chev' }, icon('chevron-right'))
      );
      const actions = el(
        'div',
        { class: 'row', style: { padding: '0 8px 6px 60px', gap: '8px' } },
        el(
          'button',
          {
            class: 'btn btn-sm btn-ghost',
            onclick: async (event) => {
              event.stopPropagation();
              const name = await promptDialog({ title: 'Rename saved search', value: s.name });
              if (name == null) return;
              store.renameSavedSearch(s.id, name);
              renderBody();
            },
          },
          'Rename'
        ),
        el(
          'button',
          {
            class: 'btn btn-sm btn-ghost danger',
            onclick: async (event) => {
              event.stopPropagation();
              const ok = await confirmDialog({ title: 'Remove saved search?', message: s.name, confirmText: 'Remove', danger: true });
              if (!ok) return;
              store.removeSavedSearch(s.id);
              renderBody();
            },
          },
          'Delete'
        )
      );
      list.append(el('div', {}, openBtn, actions));
    }
    body.append(list);

    if (store.recentSearches.length) {
      const recentHead = el('div', { class: 'section-head' }, el('h2', {}, 'Recent'), el('button', {
        class: 'btn btn-sm btn-ghost',
        onclick: () => {
          store.clearRecent();
          renderBody();
        },
      }, 'Clear'));
      const recentList = el('div', { class: 'list' });
      for (const r of store.recentSearches.slice(0, 20)) {
        recentList.append(
          el(
            'button',
            {
              class: 'list-item',
              type: 'button',
              onclick: () => app.navigate({ name: 'search', params: { q: r } }),
            },
            el('div', { class: 'li-icon' }, icon('clock')),
            el('div', { class: 'li-main' }, el('div', { class: 'li-title mono' }, r)),
            el('div', { class: 'li-chev' }, icon('chevron-right'))
          )
        );
      }
      body.append(recentHead, recentList);
    }
  }

  root.append(tabs, body);
  renderTabs();
  renderBody();

  return {
    el: root,
    destroy() {
      if (grid) grid.destroy();
      grid = null;
    },
  };
}
