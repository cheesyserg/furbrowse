import { el, icon, clear, toast, debounce, promptDialog } from '../ui.js';
import { store } from '../store.js';
import { api } from '../api.js';
import { buildTags, hostLabel, tokens, removeToken, queryKey } from '../lib/query.js';
import { createGrid } from '../components/grid.js';
import { app } from '../runtime.js';

const RATING_CHOICES = [
  ['s', 'Safe'],
  ['q', 'Questionable'],
  ['e', 'Explicit'],
];

export function searchView(ctx) {
  const initialQuery = ctx.params.q || '';
  const root = el('div', { class: 'view-inner' });

  const input = el('input', {
    type: 'search',
    placeholder: 'Search tags…',
    value: initialQuery,
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    'aria-label': 'Search tags',
  });
  const acHost = el('div');
  const searchRow = el(
    'div',
    { class: 'searchbar' },
    el('div', { class: 'searchbar-inner' }, icon('search'), input),
    el('button', { class: 'search-go', type: 'button', onclick: () => run(input.value) }, 'Go')
  );
  const modeRow = el('div', { class: 'chiprow', style: { paddingTop: '0' } });
  const tokenRow = el('div', { class: 'chiprow', style: { paddingTop: '0' } });
  const savedRow = el('div', { class: 'chiprow', style: { paddingTop: '0' } });
  const metaLine = el('div', { class: 'section-head', style: { paddingTop: '4px', paddingBottom: '6px' } });
  const gridHost = el('div');
  const idleHost = el('div');

  let grid = null;
  let acItems = [];
  let acIndex = -1;

  app.setHeader({
    title: 'Search',
    subtitle: hostLabel(),
    back: true,
    actions: [
      el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Save search', onclick: saveCurrent }, icon('bookmark')),
      el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Filters', onclick: () => app.navigate({ name: 'settings' }) }, icon('filter')),
    ],
  });

  /* ---------- Autocomplete ---------- */

  function closeAc() {
    clear(acHost);
    acItems = [];
    acIndex = -1;
  }

  function lastToken() {
    const m = input.value.match(/([^\s]+)$/);
    return m ? m[1] : '';
  }

  function acceptTag(name) {
    const head = input.value.replace(/[^\s]*$/, '');
    input.value = `${head}${name} `;
    closeAc();
    input.focus();
  }

  function categoryColor(category) {
    switch (Number(category)) {
      case 1:
        return 'var(--tag-artist)';
      case 3:
        return 'var(--tag-copyright)';
      case 4:
        return 'var(--tag-character)';
      case 5:
        return 'var(--tag-species)';
      case 6:
        return 'var(--tag-invalid)';
      case 7:
      case 8:
        return 'var(--tag-meta)';
      default:
        return 'var(--tag-general)';
    }
  }

  function renderAc(items) {
    clear(acHost);
    acItems = items;
    acIndex = -1;
    if (!items.length) return;
    const box = el('div', { class: 'ac' });
    items.forEach((tag, i) => {
      const row = el(
        'button',
        {
          class: 'ac-item',
          type: 'button',
          onclick: () => acceptTag(tag.name),
          onmouseenter: () => {
            acIndex = i;
            highlight();
          },
        },
        el('span', { class: 'ac-dot', style: { background: categoryColor(tag.category) } }),
        el('span', { class: 'ac-name' }, tag.name),
        el('span', { class: 'ac-count' }, Number(tag.post_count || 0).toLocaleString())
      );
      box.append(row);
    });
    acHost.append(box);
  }

  function highlight() {
    acHost.querySelectorAll('.ac-item').forEach((node, i) => {
      node.style.background = i === acIndex ? 'var(--bg-elev-2)' : '';
    });
  }

  const lookup = debounce(async () => {
    const token = lastToken();
    if (token.length < 2 || /^[-~@]/.test(token) || token.includes(':')) {
      closeAc();
      return;
    }
    try {
      const items = await api.tags(token, 8);
      if (Array.isArray(items)) renderAc(items);
      else closeAc();
    } catch {
      closeAc();
    }
  }, 200);

  input.addEventListener('input', lookup);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' && acItems.length) {
      event.preventDefault();
      acIndex = (acIndex + 1) % acItems.length;
      highlight();
    } else if (event.key === 'ArrowUp' && acItems.length) {
      event.preventDefault();
      acIndex = (acIndex - 1 + acItems.length) % acItems.length;
      highlight();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (acIndex >= 0 && acItems[acIndex]) acceptTag(acItems[acIndex].name);
      else {
        closeAc();
        input.blur();
        run(input.value);
      }
    } else if (event.key === 'Escape') {
      closeAc();
    }
  });
  input.addEventListener('blur', () => setTimeout(closeAc, 140));

  /* ---------- Filters ---------- */

  function renderModeRow() {
    clear(modeRow);
    if (store.settings.host === 'e621.net') {
      for (const [key, label] of RATING_CHOICES) {
        modeRow.append(
          el(
            'button',
            {
              class: 'chip' + (store.settings.ratings[key] ? ' active' : ''),
              type: 'button',
              onclick: () => {
                store.setRating(key, !store.settings.ratings[key]);
                renderModeRow();
                if (tokens(input.value).length) run(input.value);
              },
            },
            label
          )
        );
      }
    } else {
      modeRow.append(el('span', { class: 'chip active', style: { opacity: 0.85 } }, icon('shield'), 'Safe only (e926)'));
    }
    modeRow.append(
      el(
        'button',
        { class: 'chip', type: 'button', onclick: () => app.navigate({ name: 'settings' }) },
        icon('settings'),
        'Blacklist & filters'
      )
    );
  }

  function renderTokens(raw) {
    clear(tokenRow);
    const parts = tokens(raw);
    parts.forEach((token, index) => {
      const isRating = token.startsWith('rating:');
      tokenRow.append(
        el(
          'button',
          {
            class: 'chip' + (isRating ? ' active' : ''),
            type: 'button',
            title: 'Remove ' + token,
            onclick: () => {
              input.value = removeToken(input.value, index);
              run(input.value);
            },
          },
          el('span', { class: isRating ? '' : 'mono' }, token),
          el('span', { class: 'x' }, icon('close'))
        )
      );
    });
  }

  function renderSavedRow() {
    clear(savedRow);
    const saved = store.savedSearches.slice(0, 12);
    const current = input.value.trim().toLowerCase();
    // Avoid duplicating the exact query that is already shown as a token chip.
    const recents = store.recentSearches.filter(
      (r) => r.toLowerCase() !== current && !saved.some((s) => s.query.toLowerCase() === r.toLowerCase())
    );
    if (!saved.length && !recents.length) return;
    for (const s of saved) {
      savedRow.append(
        el(
          'button',
          {
            class: 'chip',
            type: 'button',
            onclick: () => {
              input.value = s.query;
              run(s.query);
            },
          },
          icon('bookmark'),
          s.name
        )
      );
    }
    for (const recent of recents.slice(0, 6)) {
      savedRow.append(
        el(
          'button',
          {
            class: 'chip',
            type: 'button',
            onclick: () => {
              input.value = recent;
              run(recent);
            },
          },
          icon('clock'),
          recent
        )
      );
    }
  }

  async function saveCurrent() {
    const q = input.value.trim();
    if (!q) {
      toast('Enter a search first', 'error');
      return;
    }
    const name = await promptDialog({ title: 'Save search', label: 'Name', value: q, confirmText: 'Save' });
    if (name == null) return;
    store.addSavedSearch(name, q);
    renderSavedRow();
    toast('Search saved', 'success');
  }

  /* ---------- Results ---------- */

  function showIdle() {
    clear(idleHost);
    const saved = store.savedSearches;
    if (!saved.length && !store.recentSearches.length) {
      idleHost.append(
        el(
          'div',
          { class: 'empty' },
          el('div', { class: 'emoji' }, icon('search')),
          el('h3', {}, 'Search e926'),
          el('p', {}, 'Combine tags to narrow things down:'),
          el(
            'div',
            { class: 'tag-list', style: { justifyContent: 'center' } },
            ...['dragon', 'anthro', 'male', 'solo', '-human'].map((t) =>
              el('button', { class: 'tag general', type: 'button', onclick: () => { input.value = t; run(t); } }, t)
            )
          )
        )
      );
      return;
    }

    if (saved.length) {
      const head = el('div', { class: 'section-head' }, el('h2', {}, 'Saved searches'));
      const list = el('div', { class: 'list' });
      for (const s of saved) {
        list.append(
          el(
            'button',
            {
              class: 'list-item',
              type: 'button',
              onclick: () => {
                input.value = s.query;
                run(s.query);
              },
            },
            el('div', { class: 'li-icon' }, icon('bookmark')),
            el('div', { class: 'li-main' }, el('div', { class: 'li-title' }, s.name), el('div', { class: 'li-sub mono' }, s.query)),
            el('div', { class: 'li-chev' }, icon('chevron-right'))
          )
        );
      }
      idleHost.append(head, list);
    }

    if (store.recentSearches.length) {
      const head = el(
        'div',
        { class: 'section-head' },
        el('h2', {}, 'Recent'),
        el('button', { class: 'btn btn-sm btn-ghost', onclick: () => { store.clearRecent(); showIdle(); renderSavedRow(); } }, 'Clear')
      );
      const list = el('div', { class: 'list' });
      for (const r of store.recentSearches.slice(0, 15)) {
        list.append(
          el(
            'button',
            { class: 'list-item', type: 'button', onclick: () => { input.value = r; run(r); } },
            el('div', { class: 'li-icon' }, icon('clock')),
            el('div', { class: 'li-main' }, el('div', { class: 'li-title mono' }, r)),
            el('div', { class: 'li-chev' }, icon('chevron-right'))
          )
        );
      }
      idleHost.append(head, list);
    }
  }

  function run(raw) {
    const value = String(raw || '').trim();
    closeAc();
    renderTokens(value);
    renderSavedRow();
    input.blur();

    if (grid) grid.destroy();
    grid = null;
    clear(gridHost);
    clear(metaLine);

    if (!value) {
      clear(idleHost);
      showIdle();
      idleHost.classList.remove('hidden');
      return;
    }
    idleHost.classList.add('hidden');

    store.addRecent(value);
    renderSavedRow();
    if (ctx.params.q !== value) {
      ctx.setParams({ q: value }, { replace: true });
    }

    const key = queryKey('search', value);
    metaLine.append(el('h2', {}, 'Results'), el('span', { class: 'muted', style: { fontSize: '12px' } }, 'Loading…'));

    const activeGrid = createGrid({
      fetchPage: (page) => api.posts({ tags: buildTags(value), page, limit: 75, mode: 'extended' }),
      onOpen: (index) => app.openViewer(activeGrid, index, { key }),
      queryKey: key,
      emptyTitle: 'No posts found',
      emptyText: 'Try removing a tag or adjusting your filters.',
      onLoaded: ({ visible, done, hidden }) => {
        if (grid !== activeGrid) return;
        const label = metaLine.querySelector('span.muted');
        if (label) label.textContent = `${visible}${done ? '' : '+'} posts${hidden ? ` · ${hidden} hidden` : ''}`;
      },
    });
    grid = activeGrid;
    gridHost.append(grid.el);

    api
      .count(buildTags(value))
      .then((result) => {
        const total = result && Number(result.count);
        if (!Number.isFinite(total)) return;
        const label = metaLine.querySelector('span.muted');
        if (label && label.textContent === 'Loading…') label.textContent = `${total.toLocaleString()} posts`;
      })
      .catch(() => {});
  }

  /* ---------- Build ---------- */

  root.append(searchRow, acHost, modeRow, tokenRow, savedRow, metaLine, idleHost, gridHost);

  renderModeRow();
  renderSavedRow();
  renderTokens(initialQuery);

  requestAnimationFrame(() => {
    if (initialQuery) run(initialQuery);
    else {
      showIdle();
      input.focus();
    }
  });

  return {
    el: root,
    destroy() {
      if (grid) grid.destroy();
    },
  };
}
