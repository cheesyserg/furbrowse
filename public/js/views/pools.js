import { el, icon, clear, debounce } from '../ui.js';
import { api } from '../api.js';
import { createGrid } from '../components/grid.js';
import { app } from '../runtime.js';

function poolCard(pool, onOpen) {
  const id = pool.id;
  return el(
    'button',
    {
      class: 'pool-card',
      type: 'button',
      onclick: onOpen,
    },
    el('div', { class: 'pc-icon' }, icon(pool.is_active === false ? 'layers' : 'bookmark')),
    el(
      'div',
      { class: 'pc-main' },
      el('div', { class: 'pc-name' }, pool.name || `Pool #${id}`),
      el(
        'div',
        { class: 'pc-sub' },
        `${pool.post_count ?? (pool.post_ids || []).length} posts` +
          (pool.creator_name ? ` · by ${pool.creator_name}` : '') +
          (pool.category === 'series' ? ' · series' : '')
      )
    ),
    el('div', { class: 'li-chev' }, icon('chevron-right'))
  );
}

export function poolsView() {
  const root = el('div', { class: 'view-inner' });
  const searchInput = el('input', {
    type: 'search',
    placeholder: 'Search pools…',
    autocomplete: 'off',
    'aria-label': 'Search pools',
  });
  const searchRow = el('div', { class: 'searchbar' }, el('div', { class: 'searchbar-inner' }, icon('search'), searchInput));
  const gridHost = el('div');
  let grid = null;

  function load(query = '') {
    if (grid) grid.destroy();
    clear(gridHost);
    grid = createGrid({
      fetchPage: (page) => api.pools({ search: query, page, limit: 50 }),
      renderItem: (pool, index, onOpen) => poolCard(pool, () => onOpen(index)),
      onOpen: (index) => {
        const pool = grid.getItems()[index];
        if (pool) app.navigate({ name: 'pool', params: { id: pool.id } });
      },
      queryKey: `pools:${query.toLowerCase()}`,
      emptyTitle: 'No pools found',
      emptyText: 'Try a different name.',
    });
    gridHost.append(grid.el);
  }

  const run = debounce(() => load(searchInput.value.trim()), 400);
  searchInput.addEventListener('input', run);
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      run.cancel();
      load(searchInput.value.trim());
    }
  });

  root.append(searchRow, gridHost);
  requestAnimationFrame(() => load(''));

  return {
    el: root,
    destroy() {
      if (grid) grid.destroy();
    },
  };
}

export function poolView(ctx) {
  const root = el('div', { class: 'view-inner' });
  const header = el('div', { class: 'section-head' });
  const gridHost = el('div');
  const id = ctx.params.id;
  let grid = null;

  async function load() {
    clear(header);
    clear(gridHost);
    header.append(el('h2', {}, 'Loading pool…'));
    try {
      const pool = await api.pool(id);
      clear(header);
      header.append(
        el(
          'div',
          { class: 'col', style: { gap: '4px', flex: '1' } },
          el('h2', { style: { color: 'var(--text)', fontSize: '18px', letterSpacing: '0' } }, pool.name || `Pool #${id}`),
          el(
            'div',
            { class: 'dim', style: { fontSize: '12.5px' } },
            `${pool.post_count || (pool.post_ids || []).length} posts · ${pool.category || 'pool'}${pool.creator_name ? ' · by ' + pool.creator_name : ''}`
          )
        ),
        pool.is_active === false ? el('span', { class: 'pill' }, 'Inactive') : null
      );

      const ids = Array.from(new Set(pool.post_ids || []));
      if (!ids.length) {
        gridHost.append(el('div', { class: 'empty' }, el('h3', {}, 'This pool is empty'), el('p', {}, 'No posts have been added yet.')));
        return;
      }

      grid = createGrid({
        fetchPage: () => api.postsByIds(ids.slice(0, 320), 'extended'),
        pageSize: 320,
        onOpen: (index) => app.openViewer(grid, index, { key: `pool:${id}` }),
        queryKey: `pool:${id}`,
        emptyTitle: 'Pool is empty',
        emptyText: 'No viewable posts.',
      });
      gridHost.append(grid.el);
    } catch (err) {
      clear(header);
      gridHost.append(
        el(
          'div',
          { class: 'empty' },
          el('div', { class: 'emoji' }, icon('alert')),
          el('h3', {}, 'Could not load pool'),
          el('p', {}, err.message),
          el('button', { class: 'btn btn-primary', onclick: load }, 'Try again')
        )
      );
    }
  }

  root.append(header, gridHost);
  load();

  return {
    el: root,
    destroy() {
      if (grid) grid.destroy();
    },
  };
}
