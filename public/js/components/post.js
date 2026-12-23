import { el, icon, lockBody, unlockBody } from '../ui.js';
import { store } from '../store.js';
import { openModal } from '../lib/modal.js';
import { hostBase } from '../lib/query.js';
import { app } from '../runtime.js';
import { renderInfo } from './viewer.js';

/** Tags may be an object by category or (legacy) a flat array. */
function tagsOf(post, category) {
  const tags = post.tags;
  if (!tags) return [];
  if (Array.isArray(tags)) return category === 'general' ? tags : [];
  return Array.isArray(tags[category]) ? tags[category] : [];
}

function mediaKind(post) {
  const ext = String(post.files?.meta?.ext || '').toLowerCase();
  if (['webm', 'mp4', 'm4v', 'mov'].includes(ext) || post.files?.video?.has === true) return 'video';
  if (ext === 'gif' || (ext === 'webp' && post.files?.meta?.duration)) return 'gif';
  return 'image';
}

/** Cheap still for the preview: never the original. */
function previewUrl(post) {
  const f = post.files || {};
  return f.sample?.webp || f.sample?.jpg || f.preview?.webp || f.preview?.jpg || '';
}

/**
 * Post details overlay.
 *
 * Tapping a grid tile lands here first instead of jumping straight into the
 * fullscreen viewer: the media is shown inline with the artist line and every
 * tag group (artist / character / copyright / species / general …) below it.
 * Tapping the media opens the fullscreen viewer, so the viewer stays one tap
 * away without being the only way to see what a post is.
 */
export function openPostView({ post, source = null, index = 0, onClose = null } = {}) {
  if (!post) return null;

  const root = el('div', {
    class: 'post-view',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': `Post ${post.id}`,
  });
  const bar = el('div', { class: 'post-view-bar' });
  const scroll = el('div', { class: 'post-view-scroll' });
  const inner = el('div', { class: 'post-view-inner' });
  scroll.append(inner);
  root.append(bar, scroll);

  let handle = null;
  let closed = false;

  const onKey = (event) => {
    // A viewer or sheet opened on top owns Escape; only close this view when
    // nothing else is stacked above it.
    if (event.key !== 'Escape') return;
    if (document.querySelector('.viewer, .sheet-backdrop')) return;
    close();
  };

  function teardown() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    root.remove();
    unlockBody();
    if (onClose) onClose();
  }

  function close() {
    if (handle) handle.close();
    else teardown();
  }

  /** Open the fullscreen viewer at this post, reusing the grid as its source. */
  function openViewer() {
    if (source && typeof source.getItems === 'function') {
      const items = source.getItems();
      const live = items.findIndex((item) => item && item.id === post.id);
      app.openViewer(source, live >= 0 ? live : index);
    } else {
      app.openViewer({ getItems: () => [post], loadMore: async () => {}, done: true }, 0);
    }
  }

  const back = el(
    'button',
    { class: 'iconbtn', type: 'button', 'aria-label': 'Back', onclick: close },
    icon('arrow-left')
  );
  const idLabel = el('span', { class: 'post-view-id' }, `#${post.id}`);
  const openBtn = el(
    'button',
    { class: 'iconbtn', type: 'button', 'aria-label': 'Open in viewer', onclick: openViewer },
    icon('expand')
  );
  const siteBtn = el(
    'button',
    {
      class: 'iconbtn',
      type: 'button',
      'aria-label': 'Open on site',
      onclick: () => window.open(`${hostBase()}/posts/${post.id}`, '_blank', 'noopener'),
    },
    icon('external')
  );
  bar.append(back, idLabel, el('div', { class: 'spacer' }), openBtn, siteBtn);

  /* ---------- Media preview ---------- */

  const kind = mediaKind(post);
  const media = el('button', {
    class: 'post-view-media ' + kind,
    type: 'button',
    'aria-label': kind === 'video' ? 'Play video in viewer' : 'Open in viewer',
    onclick: openViewer,
  });
  const still = previewUrl(post);
  if (still) {
    media.append(el('img', { src: still, alt: '', draggable: 'false', decoding: 'async' }));
  } else {
    media.append(el('div', { class: 'post-view-media-fallback' }, icon(kind === 'video' ? 'video' : 'image')));
  }
  media.append(
    el(
      'span',
      { class: 'post-view-media-badge' },
      icon(kind === 'video' ? 'play' : kind === 'gif' ? 'image' : 'expand'),
      kind === 'video' ? 'Play' : kind === 'gif' ? 'GIF' : 'View'
    )
  );

  /* ---------- Artist line ---------- */

  const artistLine = el('div', { class: 'post-view-artists' });
  const artists = tagsOf(post, 'artist');
  if (artists.length) {
    artistLine.append(el('span', { class: 'dim' }, 'by '));
    artists.forEach((artist, i) => {
      if (i) artistLine.append(el('span', { class: 'dim' }, ', '));
      artistLine.append(
        el(
          'button',
          {
            class: 'tag artist',
            type: 'button',
            onclick: () => app.navigate({ name: 'search', params: { q: artist } }),
          },
          artist
        )
      );
    });
  } else if (post.uploader_name) {
    artistLine.append(el('span', { class: 'dim' }, 'uploaded by '), el('span', {}, post.uploader_name));
  }

  /* ---------- Details ---------- */

  const info = el('div', { class: 'post-view-info' });
  info.append(renderInfo(post));

  inner.append(media, artistLine, info);

  store.markSeen(post.id);
  document.getElementById('overlays').append(root);
  lockBody();
  // History-aware: back / edge-swipe closes this view just like the viewer.
  handle = openModal({ destroy: teardown });
  document.addEventListener('keydown', onKey);
  setTimeout(() => back.focus({ preventScroll: true }), 40);

  return { root, close };
}
