import { el, icon, clear, toast } from '../ui.js';
import { store } from '../store.js';
import { api, hasCredentials } from '../api.js';
import { buildTags, hostLabel, queryKey } from '../lib/query.js';
import { createGrid } from '../components/grid.js';
import { app } from '../runtime.js';

const FEEDS = [
  { id: 'latest', label: 'Latest', ic: 'clock', build: () => 'order:id_desc' },
  { id: 'top', label: 'Top rated', ic: 'star', build: () => 'order:score' },
  { id: 'popular', label: 'Popular today', ic: 'shuffle', build: null },
];

export function homeView() {
  const root = el('div', { class: 'view-inner' });
  let feed = store.settings.defaultSearch ? 'home' : 'latest';
  let grid = null;
  let countLine = null;

  const launcher = el(
    'button',
    {
      class: 'searchbar-inner',
      type: 'button',
      style: { width: '100%', textAlign: 'left', cursor: 'text' },
      onclick: () => app.navigate({ name: 'search' }),
      'aria-label': 'Search',
    },
    icon('search'),
    el('span', { class: 'dim', style: { flex: '1' } }, 'Search tags, artists, characters…')
  );
  const launcherRow = el('div', { class: 'searchbar', style: { display: 'flex' } }, launcher);

  const feedRow = el('div', { class: 'chiprow' });
  const savedRow = el('div', { class: 'chiprow', style: { paddingTop: '0' } });
  const gridHost = el('div');

  function renderFeedRow() {
    clear(feedRow);
    if (store.settings.defaultSearch) {
      feedRow.append(
        el(
          'button',
          {
            class: 'chip' + (feed === 'home' ? ' active' : ''),
            type: 'button',
            onclick: () => loadFeed('home'),
          },
          icon('home'),
          'Home'
        )
      );
    }
    for (const f of FEEDS) {
      feedRow.append(
        el(
          'button',
          {
            class: 'chip' + (feed === f.id ? ' active' : ''),
            type: 'button',
            onclick: () => loadFeed(f.id),
          },
          icon(f.ic),
          f.label
        )
      );
    }
  }

  function renderSavedRow() {
    clear(savedRow);
    const saved = store.savedSearches.slice(0, 10);
    for (const s of saved) {
      savedRow.append(
        el(
          'button',
          {
            class: 'chip',
            type: 'button',
            onclick: () => app.navigate({ name: 'search', params: { q: s.query } }),
          },
          icon('bookmark'),
          s.name
        )
      );
    }
    if (saved.length) {
      // The Saved tab only exists when logged in; don't link to it otherwise.
      if (hasCredentials()) {
        savedRow.append(
          el(
            'button',
            { class: 'chip', type: 'button', onclick: () => app.navigate({ name: 'bookmarks' }) },
            'All saved',
            icon('chevron-right')
          )
        );
      }
    }
  }

  function loadFeed(id) {
    feed = id;
    renderFeedRow();
    if (grid) grid.destroy();
    clear(gridHost);
    countLine = el('div', { class: 'section-head', style: { paddingTop: '6px', paddingBottom: '6px' } });
    gridHost.append(countLine);

    let fetchPage;
    let key;
    let countTags = null;
    let emptyTitle = 'No posts found';
    let emptyText = 'Try again in a moment.';

    if (id === 'popular') {
      key = queryKey('popular', 'day');
      fetchPage = () => api.popular('day');
      emptyTitle = 'Nothing popular right now';
      emptyText = 'Check back later.';
    } else {
      const q = id === 'home' ? store.settings.defaultSearch : FEEDS.find((f) => f.id === id).build();
      key = queryKey(id, q);
      countTags = buildTags(q);
      fetchPage = (page) => api.posts({ tags: buildTags(q), page, limit: 75, mode: 'extended' });
    }

    grid = createGrid({
      fetchPage,
      onOpen: (index) => app.openPost(grid, index, { key }),
      queryKey: key,
      emptyTitle,
      emptyText,
      onLoaded: ({ visible, done }) => {
        if (!countLine) return;
        clear(countLine);
        countLine.append(
          el('h2', {}, id === 'home' ? store.settings.defaultSearch : id === 'popular' ? 'Popular today' : id === 'top' ? 'Top rated' : 'Latest'),
          el('span', { class: 'muted', style: { fontSize: '12px' } }, done ? `${visible} posts` : `${visible}+ posts`)
        );
      },
    });
    gridHost.append(grid.el);

    if (countTags) {
      api
        .count(countTags)
        .then((result) => {
          if (feed !== id || !countLine) return;
          const total = result && Number(result.count);
          if (Number.isFinite(total)) {
            const label = countLine.querySelector('span.muted');
            if (label) label.textContent = `${total.toLocaleString()} posts`;
          }
        })
        .catch(() => {});
    }
  }

  async function random() {
    try {
      const post = await api.random(buildTags(''));
      if (post && post.id) app.openPost({ getItems: () => [post], loadMore: async () => {}, done: true }, 0);
      else toast('No random post found', 'error');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  app.setHeader({
    title: 'FurBrowse',
    subtitle: hostLabel(),
    brand: true,
    actions: [
      el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Search', onclick: () => app.navigate({ name: 'search' }) }, icon('search')),
      el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Random post', onclick: random }, icon('shuffle')),
    ],
  });

  root.append(launcherRow, feedRow, savedRow, gridHost);
  renderFeedRow();
  renderSavedRow();
  requestAnimationFrame(() => loadFeed(feed));

  return {
    el: root,
    destroy() {
      if (grid) grid.destroy();
    },
  };
}
