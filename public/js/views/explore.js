import { el, icon, clear, toast } from '../ui.js';
import { api } from '../api.js';
import { store } from '../store.js';
import { createGrid } from '../components/grid.js';
import { app } from '../runtime.js';
import { buildTags } from '../lib/query.js';

const SCALES = [
  ['day', 'Today'],
  ['week', 'This week'],
  ['month', 'This month'],
];

export function exploreView() {
  const root = el('div', { class: 'view-inner' });
  const head = el('div', { class: 'section-head' }, el('h2', {}, 'Popular'));
  const scaleRow = el('div', { class: 'chiprow' });
  const gridHost = el('div');
  let grid = null;
  let scale = 'day';

  function renderScales() {
    clear(scaleRow);
    for (const [value, label] of SCALES) {
      scaleRow.append(
        el(
          'button',
          {
            class: 'chip' + (scale === value ? ' active' : ''),
            type: 'button',
            onclick: () => {
              scale = value;
              renderScales();
              reload();
            },
          },
          label
        )
      );
    }
    scaleRow.append(
      el(
        'button',
        {
          class: 'chip',
          type: 'button',
          onclick: async () => {
            try {
              const post = await api.random(buildTags(''));
              if (post && post.id) app.openViewer({ getItems: () => [post], loadMore: async () => {}, done: true }, 0);
              else toast('No random post found', 'error');
            } catch (err) {
              toast(err.message, 'error');
            }
          },
        },
        icon('shuffle'),
        'Random'
      )
    );
    scaleRow.append(
      el(
        'button',
        { class: 'chip', type: 'button', onclick: () => app.navigate({ name: 'pools' }) },
        icon('layers'),
        'Pools'
      )
    );
  }

  function reload() {
    if (grid) grid.destroy();
    clear(gridHost);
    const key = `popular:${store.settings.host}:${scale}`;
    grid = createGrid({
      fetchPage: () => api.popular(scale),
      onOpen: (index) => app.openViewer(grid, index, { key }),
      queryKey: key,
      emptyTitle: 'Nothing popular yet',
      emptyText: 'Check back later, or try another time range.',
    });
    gridHost.append(grid.el);
  }

  root.append(head, scaleRow, gridHost);
  renderScales();
  requestAnimationFrame(reload);

  return { el: root, destroy: () => grid && grid.destroy() };
}
