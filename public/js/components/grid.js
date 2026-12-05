import { el, icon, formatCount, ratingClass } from '../ui.js';
import { store } from '../store.js';
import { enabledRatings } from '../lib/query.js';

export function postTags(post) {
  const tags = post && post.tags;
  if (!tags) return [];
  if (Array.isArray(tags)) return tags;
  return Object.values(tags).flat().filter(Boolean);
}

export function isBlacklisted(post) {
  const list = store.settings.blacklist || [];
  if (!list.length) return false;
  const tags = postTags(post);
  return list.some((raw) => {
    const term = String(raw || '').trim().toLowerCase();
    return term && tags.includes(term);
  });
}

export function passesFilters(post) {
  if (!post || !post.id) return false;
  if (post.flags && post.flags.deleted) return false;
  const ratings = enabledRatings();
  const rating = post.rating || 's';
  if (ratings.length && !ratings.includes(rating)) return false;
  if (isBlacklisted(post)) return false;
  if (store.settings.hideViewed && store.isSeen(post.id)) return false;
  return true;
}

/**
 * Thumbnail source for a grid tile.
 *
 * Never returns the original: previews average ~14 KB and samples ~80 KB, while
 * originals average ~12 MB (files up to 63 MB). Falling back to an original for
 * a grid tile would be catastrophic for a scrolling list.
 */
function thumbUrl(post) {
  const f = post.files || {};
  const preview = f.preview || {};
  const sample = f.sample || {};
  if (store.settings.thumbQuality === 'sample') {
    return sample.webp || sample.jpg || preview.webp || preview.jpg || '';
  }
  return preview.webp || preview.jpg || sample.webp || sample.jpg || '';
}

/** Ordered fallbacks for a tile, cheapest viable first, never the original. */
function thumbCandidates(post) {
  const f = post.files || {};
  return Array.from(
    new Set(
      [
        thumbUrl(post),
        f.preview?.webp,
        f.preview?.jpg,
        f.sample?.webp,
        f.sample?.jpg,
      ].filter(Boolean)
    )
  );
}

function scoreOf(post) {
  if (post.stats && post.stats.score && Number.isFinite(post.stats.score.total)) {
    return post.stats.score.total;
  }
  if (Number.isFinite(post.score)) return post.score;
  return 0;
}

/**
 * Creates a paginated, infinitely scrolling post grid.
 */
export function createGrid({
  fetchPage,
  onOpen,
  pageSize = 75,
  queryKey = '',
  emptyTitle = 'Nothing to show',
  emptyText = 'Try a different search.',
  onLoaded = null,
  renderItem = null,
}) {
  const root = el('div', { class: 'grid-wrap' });
  const grid = el('div', { class: 'post-grid' });
  const sentinel = el('div', { class: 'grid-sentinel' });
  const status = el('div', { class: 'grid-status' });
  const empty = el('div', { class: 'empty hidden' });
  root.append(grid, sentinel, status, empty);

  let posts = [];
  let page = 0;
  let loading = false;
  let done = false;
  let destroyed = false;
  let error = null;
  let hiddenCount = 0;
  let autoFills = 0;
  let newSince = store.getLastSeen(queryKey);
  const tileById = new Map();

  function applyColumns() {
    const cols = Number(store.settings.columns) || 0;
    if (cols >= 2) grid.style.setProperty('--cols', String(cols));
    else grid.style.removeProperty('--cols');
  }

  function showSkeletons() {
    grid.innerHTML = '';
    const count = window.innerWidth < 560 ? 10 : 15;
    for (let i = 0; i < count; i++) grid.append(el('div', { class: 'skeleton-tile' }));
  }

  function renderTile(post, index) {
    const seen = store.isSeen(post.id);
    const isNew = !seen && queryKey && post.id > newSince;
    const ext = String(post.files?.meta?.ext || '').toLowerCase();
    const isVideo = ['webm', 'mp4', 'm4v', 'mov', 'swf'].includes(ext) || post.files?.video?.has === true;
    const isGif = ext === 'gif';

    const img = el('img', {
      loading: 'lazy',
      decoding: 'async',
      alt: '',
      // Tells the browser these tiles are not critical for the first paint.
      // Firefox and WebKit both honour this hint on <img>.
      fetchpriority: 'low',
    });
    img.src = thumbUrl(post);

    // Walk through a short, fixed list of fallbacks exactly once. Never falls
    // back to the original — that would be megabytes per tile.
    const candidates = thumbCandidates(post);
    let attempt = 0;
    img.addEventListener('load', () => {
      img.classList.add('loaded');
      tile.classList.remove('thumb-failed');
    });
    img.addEventListener('error', () => {
      attempt += 1;
      if (attempt < candidates.length) {
        const next = candidates[attempt];
        if (next && next !== img.src) {
          img.src = next;
          return;
        }
      }
      img.classList.add('loaded');
      tile.classList.add('thumb-failed');
    });

    const flags = el('div', { class: 'tile-flags' });
    if (isVideo) flags.append(el('span', { class: 'tiny-badge' }, icon('play')));
    else if (isGif) flags.append(el('span', { class: 'tiny-badge' }, 'GIF'));

    const badges = el(
      'div',
      { class: 'tile-badges' },
      flags,
      store.settings.showScores ? el('span', { class: 'tile-score' }, formatCount(scoreOf(post))) : null
    );

    const tile = el(
      'button',
      { class: 'tile' + (seen ? ' is-seen' : ''), 'aria-label': `Post ${post.id}`, type: 'button' },
      img,
      el('span', { class: 'tile-fallback' }, icon('image')),
      badges,
      el('span', { class: 'rating-dot ' + ratingClass(post.rating) })
    );

    if (seen) tile.append(el('div', { class: 'seen-check' }, icon('check')));
    else if (isNew) tile.append(el('div', { class: 'new-dot' }));

    tile.addEventListener('click', () => onOpen(index));
    tileById.set(post.id, tile);
    return tile;
  }

  function updateStatus() {
    status.innerHTML = '';
    if (error && page > 0) {
      status.append(
        el('span', { class: 'danger' }, error.message || 'Something went wrong.'),
        ' ',
        el(
          'button',
          {
            class: 'btn btn-sm btn-ghost',
            style: { marginLeft: '8px' },
            onclick: () => {
              error = null;
              updateStatus();
              loadMore();
            },
          },
          'Retry'
        )
      );
      return;
    }
    if (loading && page > 0) {
      status.append(el('span', { class: 'spinner' }), ' Loading…');
      return;
    }
    if (done && posts.length) {
      const parts = [`End of results · ${posts.length} post${posts.length === 1 ? '' : 's'}`];
      if (hiddenCount) parts.push(`${hiddenCount} hidden by filters`);
      status.textContent = parts.join(' · ');
      return;
    }
    if (!done && posts.length && !loading) {
      status.textContent = '';
    }
  }

  function showEmpty() {
    empty.innerHTML = '';
    empty.classList.remove('hidden');
    const hiddenNote =
      hiddenCount > 0
        ? `${hiddenCount} post${hiddenCount === 1 ? ' was' : 's were'} hidden by your blacklist or rating filters.`
        : emptyText;
    empty.append(
      el(
        'div',
        { class: 'emoji', style: { color: 'var(--text-faint)' } },
        (() => {
          const svg = icon('image');
          svg.setAttribute('width', '44');
          svg.setAttribute('height', '44');
          return svg;
        })()
      ),
      el('h3', {}, emptyTitle),
      el('p', {}, hiddenNote)
    );
  }

  function showError(err) {
    grid.innerHTML = '';
    empty.innerHTML = '';
    empty.classList.remove('hidden');

    const retry = () => {
      empty.classList.add('hidden');
      error = null;
      page = 0;
      done = false;
      showSkeletons();
      loadMore();
    };

    // A Cloudflare human-check can only be cleared in the user's own browser,
    // so give them the link instead of a useless retry loop.
    if (err.challenge) {
      empty.append(
        el('div', { class: 'emoji', style: { color: 'var(--accent)' } }, icon('shield')),
        el('h3', {}, 'e926 wants to verify this browser'),
        el(
          'p',
          {},
          'Cloudflare stopped the request before the app could read it. Open e926.net in this browser, clear the check if one appears, then come back.'
        ),
        el(
          'div',
          { class: 'row', style: { gap: '10px', justifyContent: 'center', flexWrap: 'wrap', paddingBottom: '8px' } },
          el(
            'a',
            {
              class: 'btn btn-primary',
              href: `https://${store.settings.host}/`,
              target: '_blank',
              rel: 'noopener noreferrer',
            },
            icon('external'),
            'Open e926.net'
          ),
          el('button', { class: 'btn', onclick: retry }, 'I cleared it — retry')
        )
      );
      return;
    }

    empty.append(
      el('div', { class: 'emoji', style: { color: 'var(--red)' } }, icon('alert')),
      el('h3', {}, 'Could not load posts'),
      el('p', {}, err.message || 'Something went wrong.'),
      el('button', { class: 'btn btn-primary', onclick: retry }, 'Try again')
    );
  }

  async function loadMore() {
    if (loading || done || destroyed) return;
    loading = true;
    error = null;
    updateStatus();
    const requestedPage = page + 1;

    try {
      const data = await fetchPage(requestedPage);
      if (destroyed) return;
      if (!Array.isArray(data)) throw new Error('Unexpected response from e926.');

      page = requestedPage;
      if (requestedPage === 1) grid.innerHTML = '';
      const fragment = document.createDocumentFragment();
      let maxId = 0;

      for (const post of data) {
        if (!post || !post.id) continue;
        if (post.id > maxId) maxId = post.id;
        if (!renderItem && !passesFilters(post)) {
          hiddenCount++;
          continue;
        }
        const index = posts.length;
        posts.push(post);
        fragment.append(renderItem ? renderItem(post, index, onOpen) : renderTile(post, index));
      }
      grid.append(fragment);

      if (data.length < pageSize) done = true;
      if (requestedPage === 1 && posts.length) {
        empty.classList.add('hidden');
        store.setLastSeen(queryKey, maxId);
      }
      if (!posts.length && done) showEmpty();
      else if (posts.length) empty.classList.add('hidden');

      if (onLoaded) onLoaded({ page, visible: posts.length, hidden: hiddenCount, done });
    } catch (err) {
      if (err.name === 'AbortError') return;
      error = err;
      if (page === 0) showError(err);
    } finally {
      loading = false;
      updateStatus();
      maybeAutoFill();
    }
  }

  function maybeAutoFill() {
    if (destroyed || done || loading) return;
    if (autoFills >= 6) return;
    if (posts.length >= 14) return;
    const rect = sentinel.getBoundingClientRect();
    if (rect.top < window.innerHeight + 600) {
      autoFills++;
      setTimeout(() => {
        if (!destroyed) loadMore();
      }, 180);
    }
  }

  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !loading && !done) loadMore();
    },
    { rootMargin: '700px 0px' }
  );
  observer.observe(sentinel);

  // Recover automatically when the device comes back online.
  const onOnline = () => {
    if (destroyed) return;
    if (error || (posts.length === 0 && !done)) {
      error = null;
      empty.classList.add('hidden');
      if (posts.length === 0) showSkeletons();
      loadMore();
    }
  };
  window.addEventListener('online', onOnline);

  function reload() {
    posts = [];
    page = 0;
    done = false;
    error = null;
    hiddenCount = 0;
    autoFills = 0;
    newSince = store.getLastSeen(queryKey);
    tileById.clear();
    empty.classList.add('hidden');
    status.textContent = '';
    applyColumns();
    if (!renderItem) showSkeletons();
    loadMore();
  }

  function markSeen(id) {
    const tile = tileById.get(id);
    if (!tile) return;
    tile.classList.add('is-seen');
    const dot = tile.querySelector('.new-dot');
    if (dot) dot.remove();
    if (!tile.querySelector('.seen-check')) tile.append(el('div', { class: 'seen-check' }, icon('check')));
  }

  /** Re-sync the "viewed" styling after returning from the viewer. */
  function refreshSeen() {
    for (const [id, tile] of tileById) {
      if (store.isSeen(id)) markSeen(id);
    }
  }

  function destroy() {
    destroyed = true;
    observer.disconnect();
    window.removeEventListener('online', onOnline);
  }

  applyColumns();
  if (renderItem) grid.classList.add('is-custom');
  else showSkeletons();

  return {
    el: root,
    grid,
    getItems: () => posts,
    loadMore,
    reload,
    markSeen,
    refreshSeen,
    destroy,
    applyColumns,
    get hiddenCount() {
      return hiddenCount;
    },
    get done() {
      return done;
    },
  };
}
