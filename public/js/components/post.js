import { el, icon, clear, lockBody, unlockBody } from '../ui.js';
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

const PULL_THRESHOLD = 120;

function pullTransform(root, distance) {
  const span = Math.max(240, (window.innerHeight || 600) * 0.6);
  const progress = Math.min(1, distance / span);
  root.style.transform = `translate3d(0, ${distance}px, 0) scale(${1 - progress * 0.12})`;
  root.style.borderRadius = `${Math.round(progress * 22)}px`;
  root.style.opacity = String(1 - progress * 0.3);
}

/** Animate a released pull: minimize past the threshold, otherwise spring back. */
function settlePull({ root, dy, startedAt, onDismiss, isClosed }) {
  const velocity = dy / Math.max(1, Date.now() - startedAt);
  root.style.transition = 'transform .24s cubic-bezier(.22,.8,.28,1), opacity .24s ease, border-radius .24s ease';

  if (dy > PULL_THRESHOLD || (dy > 60 && velocity > 0.6)) {
    root.style.transform = `translate3d(0, ${Math.max(window.innerHeight, 400)}px, 0) scale(.72)`;
    root.style.borderRadius = '26px';
    root.style.opacity = '0';
    root.style.pointerEvents = 'none';
    setTimeout(() => {
      if (!isClosed()) onDismiss();
    }, 220);
    return;
  }

  root.style.transform = '';
  root.style.borderRadius = '';
  root.style.opacity = '';
  setTimeout(() => {
    root.style.transition = '';
    root.style.transformOrigin = '';
  }, 250);
}

/** Click that follows a drag is not a tap on whatever was under the finger. */
function guardClicks(root, isSuppressed) {
  root.addEventListener(
    'click',
    (event) => {
      if (!isSuppressed()) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true
  );
}

/**
 * Pull a non-scrolling handle downward to dismiss its overlay.
 *
 * The target must be `touch-action: none` (see `.post-view-top`), otherwise
 * the browser claims vertical touch drags and fires `pointercancel`.
 */
function attachPullToDismiss({ root, target, onDismiss, isClosed }) {
  let start = null;
  let suppressClick = false;

  target.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.isPrimary === false) return;
    start = { id: event.pointerId, x: event.clientX, y: event.clientY, time: Date.now(), dy: 0, active: false };
  });

  target.addEventListener('pointermove', (event) => {
    if (!start || event.pointerId !== start.id) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.active) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
        start = null;
        return;
      }
      start.active = true;
      try {
        target.setPointerCapture(start.id);
      } catch {
        /* capture is best-effort */
      }
      root.style.transition = 'none';
      root.style.transformOrigin = '50% 100%';
    }
    start.dy = Math.max(0, dy);
    pullTransform(root, start.dy);
  });

  const finish = (event) => {
    if (!start || (event && event.pointerId !== start.id)) return;
    const gesture = start;
    start = null;
    if (!gesture.active) return;

    suppressClick = true;
    setTimeout(() => {
      suppressClick = false;
    }, 350);

    settlePull({ root, dy: gesture.dy, startedAt: gesture.time, onDismiss, isClosed });
  };

  target.addEventListener('pointerup', finish);
  target.addEventListener('pointercancel', finish);
  guardClicks(root, () => suppressClick);
}

/**
 * Pull the scrollable content down to dismiss, but only while it is scrolled
 * to the very top. Touch needs `touchmove` with `preventDefault` here: the
 * container is genuinely scrollable, so `touch-action: none` would kill normal
 * scrolling and pointer events get cancelled by the browser's pan.
 */
function attachScrollPull({ root, scroller, onDismiss, isClosed }) {
  let start = null;
  let pulling = false;
  let suppressClick = false;

  const begin = (x, y) => {
    start = { x, y, time: Date.now(), dy: 0, axis: null };
    pulling = false;
  };

  const cancel = () => {
    start = null;
    if (!pulling) return;
    pulling = false;
    root.style.transition = 'transform .2s ease, opacity .2s ease, border-radius .2s ease';
    root.style.transform = '';
    root.style.borderRadius = '';
    root.style.opacity = '';
    setTimeout(() => {
      root.style.transition = '';
      root.style.transformOrigin = '';
    }, 220);
  };

  /** @returns {'ignore'|'pull'|'wait'} */
  const track = (x, y) => {
    if (!start) return 'ignore';
    const dx = x - start.x;
    const dy = y - start.y;
    if (!start.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return 'wait';
      start.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      // Pulling only makes sense downward from the very top; anything else
      // stays a normal scroll.
      if (start.axis !== 'y' || dy <= 0 || scroller.scrollTop > 0) {
        start = null;
        return 'ignore';
      }
      pulling = true;
      root.style.transition = 'none';
      root.style.transformOrigin = '50% 100%';
    }
    if (!pulling) return 'ignore';
    if (scroller.scrollTop > 0) {
      cancel();
      return 'ignore';
    }
    start.dy = Math.max(0, dy);
    pullTransform(root, start.dy);
    return 'pull';
  };

  const finish = () => {
    if (!start) return;
    const gesture = start;
    start = null;
    if (!pulling) return;
    pulling = false;
    suppressClick = true;
    setTimeout(() => {
      suppressClick = false;
    }, 350);
    settlePull({ root, dy: gesture.dy, startedAt: gesture.time, onDismiss, isClosed });
  };

  scroller.addEventListener(
    'touchstart',
    (event) => {
      if (event.touches.length !== 1) {
        cancel();
        return;
      }
      const touch = event.touches[0];
      begin(touch.clientX, touch.clientY);
    },
    { passive: true }
  );

  scroller.addEventListener(
    'touchmove',
    (event) => {
      if (event.touches.length !== 1) {
        cancel();
        return;
      }
      if (!start) return;
      const touch = event.touches[0];
      if (track(touch.clientX, touch.clientY) === 'pull') {
        // At the top, a downward move belongs to the dismiss gesture.
        event.preventDefault();
      }
    },
    { passive: false }
  );

  scroller.addEventListener('touchend', finish);
  scroller.addEventListener('touchcancel', cancel);

  // Mouse/pen path for the same area (no touch-action conflict there).
  scroller.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    begin(event.clientX, event.clientY);
  });
  scroller.addEventListener('pointermove', (event) => {
    if (!start || event.pointerType !== 'mouse') return;
    if (track(event.clientX, event.clientY) === 'pull') event.preventDefault();
  });
  scroller.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'mouse') finish();
  });
  scroller.addEventListener('pointercancel', (event) => {
    if (event.pointerType === 'mouse') finish();
  });

  guardClicks(root, () => suppressClick);
}

/**
 * Post details overlay.
 *
 * Tapping a grid tile lands here first instead of jumping straight into the
 * fullscreen viewer: the media is shown inline with the artist line and every
 * tag group (artist / character / copyright / species / general …) below it.
 * Tapping the media opens the fullscreen viewer, so the viewer stays one tap
 * away without being the only way to see what a post is.
 *
 * Swiping down on the top handle minimizes the view. When the viewer on top
 * moves to another post, this view follows it on close instead of staying
 * stuck on the post it originally opened.
 */
export function openPostView({ post: initialPost, source = null, index = 0, onClose = null } = {}) {
  if (!initialPost) return null;
  let post = initialPost;

  const root = el('div', {
    class: 'post-view',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': `Post ${initialPost.id}`,
  });
  const topArea = el('div', { class: 'post-view-top' }, el('div', { class: 'post-view-grip' }, el('span')));
  const bar = el('div', { class: 'post-view-bar' });
  const scroll = el('div', { class: 'post-view-scroll' });
  const inner = el('div', { class: 'post-view-inner' });
  const mediaHost = el('div');
  const artistHost = el('div');
  const infoHost = el('div', { class: 'post-view-info' });
  inner.append(mediaHost, artistHost, infoHost);
  scroll.append(inner);
  topArea.append(bar);
  root.append(topArea, scroll);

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
      app.openViewer(source, live >= 0 ? live : index, {
        onClose: (info) => {
          const current = info && info.current;
          if (!current || current.id === post.id) return;
          // The viewer moved on: show the post the user actually ended on.
          post = current;
          render();
          scroll.scrollTop = 0;
        },
      });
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

  function render() {
    root.setAttribute('aria-label', `Post ${post.id}`);
    idLabel.textContent = `#${post.id}`;
    clear(mediaHost);
    clear(artistHost);
    clear(infoHost);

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
    mediaHost.append(media);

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
    artistHost.append(artistLine);

    /* ---------- Details ---------- */

    infoHost.append(renderInfo(post));
    store.markSeen(post.id);
  }

  render();

  document.getElementById('overlays').append(root);
  lockBody();
  attachPullToDismiss({ root, target: topArea, onDismiss: close, isClosed: () => closed });
  attachScrollPull({ root, scroller: scroll, onDismiss: close, isClosed: () => closed });
  // History-aware: back / edge-swipe closes this view just like the viewer.
  handle = openModal({ destroy: teardown });
  document.addEventListener('keydown', onKey);
  setTimeout(() => back.focus({ preventScroll: true }), 40);

  return { root, close };
}
