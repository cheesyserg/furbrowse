import { el, icon, clear, formatCount, timeAgo, ratingName, toast, lockBody, unlockBody, openSheet } from '../ui.js';
import { renderDText } from '../dtext.js';
import { store } from '../store.js';
import { api, hasCredentials } from '../api.js';
import { hostBase } from '../lib/query.js';
import { openModal } from '../lib/modal.js';
import { canElementFullscreen, isIOS, isStandalone } from '../lib/platform.js';
import { app } from '../runtime.js';
import { passesFilters } from './grid.js';

const TAG_ORDER = [
  ['artist', 'Artist'],
  ['character', 'Character'],
  ['copyright', 'Copyright'],
  ['species', 'Species'],
  ['general', 'General'],
  ['meta', 'Meta'],
  ['lore', 'Lore'],
  ['contributor', 'Contributor'],
  ['invalid', 'Invalid'],
];
const TAG_LIMIT = 30;

function groupedTags(post) {
  const tags = post.tags;
  if (!tags) return [];
  if (Array.isArray(tags)) return [['general', tags]];
  return TAG_ORDER.map(([key]) => [key, tags[key] || []]).filter(([, list]) => list.length);
}

function mediaFor(post) {
  const f = post.files || {};
  const ext = String(f.meta?.ext || '').toLowerCase();
  const isVideo = ['webm', 'mp4', 'm4v', 'mov'].includes(ext) || f.video?.has === true;

  if (isVideo) {
    const quality = store.settings.mediaQuality;
    const candidates = [];
    if (quality === 'original') {
      candidates.push(f.original?.url, f.video?.original?.url);
    } else if (quality === 'low') {
      candidates.push(f.video?.samples?.['480p']?.url, f.video?.variants?.mp4?.url, f.video?.samples?.['720p']?.url);
    } else {
      candidates.push(
        f.video?.variants?.mp4?.url,
        f.video?.samples?.['720p']?.url,
        f.video?.samples?.['480p']?.url,
        f.video?.original?.url,
        f.original?.url
      );
    }
    candidates.push(f.original?.url, f.video?.original?.url, f.sample?.webp, f.preview?.webp);
    const src = candidates.find(Boolean) || '';
    return { kind: 'video', src, poster: f.sample?.webp || f.sample?.jpg || f.preview?.webp || '' };
  }

  const quality = store.settings.mediaQuality;
  let src = f.original?.url;
  if (quality === 'low') src = f.sample?.webp || f.sample?.jpg || f.preview?.webp || f.original?.url;
  if (!src) src = f.original?.url || f.sample?.webp || f.preview?.webp;
  return { kind: 'image', src, poster: '' };
}

function bestViewUrl(post) {
  return post.files?.original?.url || post.files?.sample?.webp || '';
}

export function createViewer({ source, items, startIndex = 0, onChange = null, onClose = null, context = '' } = {}) {
  const getItems = source && typeof source.getItems === 'function' ? source.getItems : () => items || [];
  let list = getItems().slice();
  let index = Math.max(0, Math.min(startIndex, list.length - 1));
  const original = index;
  let closed = false;
  let loadingMore = false;
  let exhausted = !source || typeof source.loadMore !== 'function';
  /** @type {{close: () => void} | null} */
  let modalHandle = null;
  // True while show() positions the pager, so the scroll handler stays quiet.
  let programmaticScroll = false;
  // True for the whole reposition window, including iOS's late snap animation.
  let settling = false;
  let settleTimer = null;

  const pager = el('div', { class: 'viewer-pager' });
  const top = el('div', { class: 'viewer-top' });
  const bottom = el('div', { class: 'viewer-bottom' });
  const counter = el('div', { class: 'viewer-counter' });
  const root = el('div', { class: 'viewer', role: 'dialog', 'aria-modal': 'true' }, pager, top, bottom, counter);

  const prevBtn = el('button', { class: 'viewer-nav prev', type: 'button', 'aria-label': 'Previous' }, icon('chevron-left'));
  const nextBtn = el('button', { class: 'viewer-nav next', type: 'button', 'aria-label': 'Next' }, icon('chevron-right'));
  root.append(prevBtn, nextBtn);

  const slides = [];

  function renderTop() {
    clear(top);
    const post = list[index];
    const back = el('button', { class: 'iconbtn', 'aria-label': 'Close', onclick: () => close() }, icon('arrow-left'));
    const idLabel = el('span', { class: 'viewer-id' }, post ? `#${post.id}` : '');
    const spacer = el('div', { class: 'spacer' });

    const canFullscreen = canElementFullscreen() && store.settings.immersiveView;

    const fullscreenBtn = el(
      'button',
      {
        class: 'iconbtn' + (canFullscreen ? '' : ' hidden'),
        'aria-label': 'Toggle fullscreen',
        'aria-pressed': document.fullscreenElement ? 'true' : 'false',
        onclick: () => {
          if (document.fullscreenElement) {
            exitImmersive();
            syncFullscreenButton(fullscreenBtn);
          } else {
            enterImmersive();
            setTimeout(() => {
              syncFullscreenButton(fullscreenBtn);
              // Fullscreen relayout can reset the pager; put it back.
              anchorToIndex();
            }, 150);
          }
        },
      },
      icon('expand')
    );

    // iPhone Safari cannot fullscreen an element, so offer the path that works:
    // running as an installed web app, which has no Safari chrome at all.
    const iOSFullscreenHint = !canElementFullscreen() && isIOS()
      ? el(
          'button',
          {
            class: 'iconbtn',
            'aria-label': 'How to go fullscreen on iPhone',
            onclick: () => showIOSFullscreenHelp(),
          },
          icon('info')
        )
      : null;

    const open = el(
      'button',
      {
        class: 'iconbtn',
        'aria-label': 'Open on site',
        onclick: () => {
          if (!post) return;
          window.open(`${hostBase()}/posts/${post.id}`, '_blank', 'noopener');
        },
      },
      icon('external')
    );
    top.append(back, idLabel, spacer, iOSFullscreenHint, fullscreenBtn, open);
  }

  function syncFullscreenButton(btn) {
    const active = !!document.fullscreenElement;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    const glyph = btn.querySelector('svg');
    if (glyph) glyph.replaceWith(icon(active ? 'collapse' : 'expand'));
  }

  /** iPhone Safari has no element fullscreen; explain the one path that works. */
  function showIOSFullscreenHelp() {
    openSheet({
      title: 'Fullscreen on iPhone',
      center: true,
      body(bodyEl, closeSheet) {
        bodyEl.classList.add('pad');
        bodyEl.append(
          el(
            'p',
            { class: 'dim', style: { margin: '0 0 14px', fontSize: '14px', lineHeight: '1.5' } },
            'Safari on iPhone does not allow a website to go fullscreen — Apple only permits it for videos. This is a limit of iOS, not something the app can work around.'
          ),
          el(
            'p',
            { class: 'dim', style: { margin: '0 0 10px', fontSize: '14px', lineHeight: '1.5' } },
            isStandalone()
              ? 'You are already running FurBrowse as an installed app, so it is as fullscreen as iPhone allows.'
              : 'Add FurBrowse to your Home Screen and open it from there. Installed web apps run without Safari’s toolbars.'
          ),
          el(
            'ol',
            {
              style: {
                margin: '0 0 18px',
                paddingLeft: '22px',
                fontSize: '13.5px',
                lineHeight: '1.7',
                color: 'var(--text-dim)',
                textAlign: 'left',
              },
            },
            el('li', {}, 'Tap the Share button in Safari'),
            el('li', {}, 'Choose “Add to Home Screen”'),
            el('li', {}, 'Open FurBrowse from your Home Screen')
          ),
          el('button', { class: 'btn btn-primary btn-block', onclick: () => closeSheet() }, 'Got it')
        );
      },
    });
  }

  function renderActions() {
    clear(bottom);
    const post = list[index];
    if (!post) return;
    const stats = post.stats || {};
    let vote = Number(stats.vote) || 0;

    const voteBtn = el(
      'button',
      {
        class: 'va' + (vote === 1 ? ' vote-on' : ''),
        type: 'button',
        'aria-label': 'Upvote',
        onclick: async () => {
          if (!requireLogin()) return;
          const next = vote === 1 ? 0 : 1;
          try {
            if (next === 0) await api.vote(post.id, 0).catch(() => api.vote(post.id, 0));
            else await api.vote(post.id, 1);
            vote = next;
            voteBtn.classList.toggle('vote-on', vote === 1);
            voteBtn.querySelector('.va-label').textContent = formatCount(Number(stats.score?.total || 0) + (vote === 1 ? 1 : 0));
            toast(vote === 1 ? 'Upvoted' : 'Vote removed', 'success', 1400);
          } catch (err) {
            toast(err.message, 'error');
          }
        },
      },
      icon('arrow-up'),
      el('span', { class: 'va-label' }, formatCount(stats.score?.total || 0))
    );

    let faved = !!stats.is_favorited;
    const favBtn = el(
      'button',
      {
        class: 'va' + (faved ? ' fav-on' : ''),
        type: 'button',
        'aria-label': 'Favorite',
        onclick: async () => {
          if (!requireLogin()) return;
          try {
            await api.favorite(post.id, !faved);
            faved = !faved;
            favBtn.classList.toggle('fav-on', faved);
            favBtn.querySelector('svg')?.replaceWith(icon(faved ? 'heart-fill' : 'heart'));
            toast(faved ? 'Added to favorites' : 'Removed from favorites', 'success', 1400);
          } catch (err) {
            toast(err.message, 'error');
          }
        },
      },
      icon(faved ? 'heart-fill' : 'heart'),
      el('span', { class: 'va-label' }, formatCount(stats.fav_count || 0))
    );

    const commentBtn = el(
      'button',
      { class: 'va', type: 'button', 'aria-label': 'Comments', onclick: () => openDetails(post, 'comments', close) },
      icon('comment'),
      el('span', { class: 'va-label' }, formatCount(stats.comment_count || 0))
    );

    const infoBtn = el(
      'button',
      { class: 'va', type: 'button', 'aria-label': 'Details', onclick: () => openDetails(post, 'info', close) },
      icon('info'),
      el('span', { class: 'va-label' }, 'Info')
    );

    const downloadBtn = el(
      'button',
      { class: 'va', type: 'button', 'aria-label': 'Download', onclick: () => download(list[index]) },
      icon('download'),
      el('span', { class: 'va-label' }, 'Save')
    );

    bottom.append(el('div', { class: 'viewer-actions' }, voteBtn, favBtn, commentBtn, infoBtn, downloadBtn));
  }

  function requireLogin() {
    if (hasCredentials()) return true;
    toast('Log in with your e926 username and API key in Settings', 'error', 3400);
    return false;
  }

  async function download(post) {
    if (!post) return;
    const media = mediaFor(post);
    const url = media.src || bestViewUrl(post);
    if (!url) return;
    const ext = post.files?.meta?.ext || 'jpg';
    const name = `e926_${post.id}.${ext}`;
    try {
      const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
      if (!response.ok) throw new Error('bad status');
      const blob = await response.blob();
      const link = el('a', { href: URL.createObjectURL(blob), download: name });
      document.body.append(link);
      link.click();
      setTimeout(() => {
        URL.revokeObjectURL(link.href);
        link.remove();
      }, 60_000);
      toast('Download started', 'success', 1600);
    } catch {
      window.open(url, '_blank', 'noopener');
      toast('Opened in a new tab — long-press to save', '', 3000);
    }
  }

  function renderCounter() {
    if (list.length <= 1) {
      counter.textContent = '';
      return;
    }
    counter.textContent = `${index + 1} / ${list.length}`;
  }

  function buildSlide(post) {
    const slide = el('div', { class: 'slide' });
    const media = mediaFor(post);
    const scroll = el('div', { class: 'media-scroll' });
    const backdropSrc = post.files?.preview?.jpg || post.files?.preview?.webp || media.poster || '';
    const backdrop = el('div', { class: 'media-backdrop' });
    if (backdropSrc) {
      backdrop.style.backgroundImage = `url("${backdropSrc.replace(/"/g, '%22')}")`;
      scroll.append(backdrop);
    }
    slide.append(scroll);
    const loading = el('div', { class: 'media-loading' }, el('div', { class: 'spinner lg' }));
    slide.append(loading);

    let videoEl = null;

    function fallbackImage() {
      const img = el('img', { alt: `Post ${post.id}`, draggable: 'false' });
      img.src = post.files?.sample?.webp || post.files?.sample?.jpg || post.files?.preview?.webp || media.src;
      img.addEventListener('load', () => loading.remove());
      img.addEventListener('error', () => showError());
      scroll.append(img);
      attachZoom(img);
    }

    function showError() {
      loading.remove();
      if (slide.querySelector('.media-error')) return;
      slide.append(
        el(
          'div',
          { class: 'media-error' },
          icon('alert'),
          el('div', {}, 'This file could not be loaded.'),
          el(
            'button',
            {
              class: 'btn btn-sm btn-primary',
              onclick: (event) => {
                event.stopPropagation();
                window.open(bestViewUrl(post), '_blank', 'noopener');
              },
            },
            'Open original'
          )
        )
      );
    }

    if (media.kind === 'video') {
      videoEl = el('video', {
        playsinline: '',
        controls: '',
        loop: '',
        preload: 'metadata',
        poster: media.poster,
        'webkit-playsinline': '',
      });
      videoEl.src = media.src;
      videoEl.addEventListener('loadeddata', () => loading.remove());
      videoEl.addEventListener('canplay', () => loading.remove());
      videoEl.addEventListener('error', () => fallbackImage());
      setTimeout(() => {
        if (!videoEl.isConnected && videoEl.parentNode) return;
        if (videoEl.readyState >= 2) loading.remove();
      }, 8000);
      scroll.append(videoEl);
      if (store.settings.autoplayVideo) {
        setTimeout(() => {
          videoEl.play().catch(() => {});
        }, 120);
      }
    } else {
      const img = el('img', { alt: `Post ${post.id}`, draggable: 'false' });
      img.src = media.src;
      const candidates = Array.from(
        new Set(
          [
            media.src,
            post.files?.original?.url,
            post.files?.sample?.webp,
            post.files?.sample?.jpg,
            post.files?.preview?.webp,
          ].filter(Boolean)
        )
      );
      let attempt = 0;
      img.addEventListener('load', () => loading.remove());
      img.addEventListener('error', () => {
        attempt += 1;
        if (attempt < candidates.length) {
          const next = candidates[attempt];
          if (next && next !== img.src) {
            img.src = next;
            return;
          }
        }
        showError();
      });
      scroll.append(img);
      attachZoom(img);
    }

    return { slide, videoEl, post };
  }

  function attachZoom(img) {
    const scroll = img.closest('.media-scroll');
    if (!scroll) return;
    let scale = 1;
    let x = 0;
    let y = 0;
    let start = null;
    let initial = null;

    function apply() {
      img.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
      scroll.classList.toggle('zoomed', scale > 1.01);
    }

    function clamp() {
      if (scale <= 1) {
        x = 0;
        y = 0;
      }
    }

    scroll.addEventListener(
      'wheel',
      (event) => {
        if (!event.ctrlKey && Math.abs(event.deltaY) < 1) return;
        event.preventDefault();
        scale = Math.max(1, Math.min(6, scale * (event.deltaY < 0 ? 1.12 : 0.9)));
        clamp();
        apply();
      },
      { passive: false }
    );

    const pointers = new Map();
    scroll.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        initial = {
          dist: Math.hypot(a.x - b.x, a.y - b.y),
          scale,
        };
      } else if (pointers.size === 1 && scale > 1) {
        start = { x: event.clientX, y: event.clientY, ox: x, oy: y };
      }
    });

    scroll.addEventListener('pointermove', (event) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2 && initial) {
        const [a, b] = Array.from(pointers.values());
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        scale = Math.max(1, Math.min(6, initial.scale * (dist / (initial.dist || 1))));
        clamp();
        apply();
      } else if (start && pointers.size === 1) {
        x = start.ox + (event.clientX - start.x);
        y = start.oy + (event.clientY - start.y);
        apply();
      }
    });

    function release(event) {
      pointers.delete(event.pointerId);
      if (pointers.size < 2) initial = null;
      if (!pointers.size) start = null;
    }
    scroll.addEventListener('pointerup', release);
    scroll.addEventListener('pointercancel', release);
    scroll.addEventListener('pointerleave', release);

    img.addEventListener('dblclick', () => {
      scale = scale > 1 ? 1 : 2.4;
      x = 0;
      y = 0;
      apply();
    });
  }

  function ensureSlide(i) {
    if (slides[i]) return slides[i];
    if (!list[i]) return null;
    const built = buildSlide(list[i]);
    // The pager derives its current position from layout, so slides must sit in
    // list order. Slides are created lazily (index-1, index, index+1), so the
    // DOM append order is arbitrary — flex `order` restores the true sequence.
    built.slide.dataset.index = String(i);
    built.slide.style.order = String(i);
    slides[i] = built;
    pager.append(built.slide);
    return built;
  }

  /** Index of the slide currently centred in the pager, read from the DOM. */
  function currentScrollIndex() {
    const center = pager.scrollLeft;
    let best = index;
    let bestDistance = Infinity;
    for (const built of slides) {
      if (!built) continue;
      const distance = Math.abs(built.slide.offsetLeft - center);
      if (distance < bestDistance) {
        bestDistance = distance;
        const parsed = Number(built.slide.dataset.index);
        if (Number.isFinite(parsed)) best = parsed;
      }
    }
    return { index: best, distance: bestDistance };
  }

  /**
   * Re-pin the pager to `index`. Called after anything that can move scrollLeft
   * behind our back: fullscreen enter/exit, resize, rotation, or the soft
   * keyboard. Without this the browser's scroll reset silently rewinds the
   * viewer to the first slide.
   */
  function anchorToIndex() {
    const built = slides[index];
    if (!built) return;
    programmaticScroll = true;
    reposition(built.slide.offsetLeft);
    requestAnimationFrame(() => {
      programmaticScroll = false;
    });
  }

  /**
   * Reposition the pager to `left` and keep it there.
   *
   * iOS Safari re-evaluates scroll snapping whenever the content changes, and
   * with `scroll-snap-type: x mandatory` it animates to whichever snap point it
   * considers current. Inserting a slide while snapped (which happens when you
   * step to a previous post) can therefore trigger a fast scroll animation to
   * the start. Snap is disabled for the duration of the move and restored only
   * once the position has settled, then the target is re-applied to absorb any
   * late adjustment the browser makes.
   */
  function reposition(left) {
    settling = true;
    pager.style.scrollSnapType = 'none';
    pager.scrollLeft = left;

    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      if (closed) return;
      // Correct anything the browser did between our set and now.
      pager.scrollLeft = left;
      requestAnimationFrame(() => {
        if (closed) return;
        pager.style.scrollSnapType = '';
        settling = false;
      });
    }, 90);
  }

  function pauseAll() {
    for (const s of slides) if (s && s.videoEl) s.videoEl.pause();
  }

  function setIndex(next, { scroll = true } = {}) {
    const clamped = Math.max(0, Math.min(next, list.length - 1));
    if (clamped === index) return;
    const prev = slides[index];
    if (prev && prev.videoEl) prev.videoEl.pause();
    index = clamped;
    // Button/keyboard navigation is intentional: treat it as a gesture so the
    // resulting scroll is not mistaken for a browser-initiated reset.
    markGesture();
    show({ scroll });
  }

  function show({ scroll = true } = {}) {
    ensureSlide(index);
    ensureSlide(index + 1);
    ensureSlide(index - 1);
    const slide = slides[index];
    if (slide) {
      // Reposition only after the newly inserted slides have been laid out,
      // otherwise the offset we read is stale and iOS re-snaps to the start.
      if (scroll) {
        const target = slide.slide.offsetLeft;
        programmaticScroll = true;
        pager.scrollLeft = target;
        requestAnimationFrame(() => {
          if (closed) return;
          pager.scrollLeft = target;
          programmaticScroll = false;
          reposition(target);
        });
      }
      store.markSeen(list[index].id);
    }
    renderTop();
    renderActions();
    renderCounter();
    prevBtn.disabled = index <= 0;
    nextBtn.disabled = index >= list.length - 1;
    if (onChange) onChange(index, list[index]);
    maybeLoadMore();
  }

  async function maybeLoadMore() {
    if (!source || loadingMore || exhausted) return;
    // The grid knows when it has reached the last page; stop asking after that.
    if (source.done) {
      exhausted = true;
      return;
    }
    if (index < list.length - 2) return;
    loadingMore = true;
    try {
      await source.loadMore();
      syncFromSource();
      if (source.done) exhausted = true;
    } catch {
      /* surfaced by the grid itself */
    } finally {
      loadingMore = false;
    }
  }

  /** Pull newly-loaded grid items into the viewer, preserving position. */
  function syncFromSource() {
    if (!source) return;
    const fresh = getItems();
    if (fresh.length <= list.length) return;
    const known = new Set(list.map((p) => p.id));
    const additions = fresh.filter((p) => !known.has(p.id) && passesFilters(p));
    if (!additions.length) {
      list = fresh.slice();
      return;
    }
    list = list.concat(additions);
    renderCounter();
  }

  // Teardown only: never touches history, because the modal stack owns it.
  function teardown() {
    if (closed) return;
    closed = true;
    pauseAll();
    exitImmersive();
    clearTimeout(settleTimer);
    window.removeEventListener('resize', onViewportChange);
    window.removeEventListener('orientationchange', onViewportChange);
    document.removeEventListener('fullscreenchange', onViewportChange);
    store.markSeen(list[index]?.id);
    if (root.parentNode) root.remove();
    unlockBody();
    if (onClose) onClose({ index, original, current: list[index], changed: index !== original });
  }

  function close() {
    if (closed) return;
    if (modalHandle) modalHandle.close();
    else teardown();
  }

  function toggleChrome() {
    root.classList.toggle('hide-chrome');
  }

  /* ---------- Immersive fullscreen ---------- */

  // Never auto-request fullscreen here: entering fullscreen makes the browser
  // consume a history entry on some platforms, which breaks the back gesture
  // that closes the viewer. The user asks for it explicitly instead.
  let immersiveRequested = false;

  function enterImmersive() {
    if (!canElementFullscreen()) return;
    try {
      immersiveRequested = true;
      const result = root.requestFullscreen({ navigationUI: 'hide' });
      if (result && result.catch) {
        result.catch(() => {
          immersiveRequested = false;
          toast('This browser would not go fullscreen', '', 2000);
        });
      }
    } catch {
      immersiveRequested = false;
    }
  }

  function exitImmersive() {
    try {
      if (document.fullscreenElement) {
        const result = document.exitFullscreen();
        if (result && result.catch) result.catch(() => {});
      }
    } catch {
      /* ignore */
    }
    immersiveRequested = false;
  }

  /* ---------- Swipe right to dismiss (iOS-style back) ---------- */

  let drag = null;

  function onDragStart(event) {
    if (event.touches.length !== 1) return;
    // Only the first slide can be dismissed by swiping right; otherwise the
    // pager's own horizontal scroll handles moving to the previous post.
    if (index > 0 || pager.scrollLeft > 4) return;
    const touch = event.touches[0];
    drag = { x: touch.clientX, y: touch.clientY, active: false, offset: 0 };
  }

  function onDragMove(event) {
    if (!drag || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - drag.x;
    const dy = touch.clientY - drag.y;

    if (!drag.active) {
      // Wait until the gesture is clearly horizontal and rightward.
      if (Math.abs(dx) < 10) return;
      if (dx <= 0 || Math.abs(dx) < Math.abs(dy)) {
        drag = null;
        return;
      }
      drag.active = true;
      root.classList.add('is-dragging');
    }

    drag.offset = Math.max(0, dx);
    const progress = Math.min(1, drag.offset / Math.max(1, window.innerWidth));
    root.style.transform = `translateX(${drag.offset}px)`;
    root.style.opacity = String(Math.max(0.4, 1 - progress));
    if (event.cancelable) event.preventDefault();
  }

  function onDragEnd() {
    if (!drag) return;
    const active = drag.active;
    const offset = drag.offset;
    drag = null;
    root.classList.remove('is-dragging');
    root.style.transition = 'transform .22s ease, opacity .22s ease';

    if (active && offset > Math.min(110, window.innerWidth * 0.28)) {
      close();
      return;
    }
    // Snap back.
    root.style.transform = '';
    root.style.opacity = '';
    setTimeout(() => {
      root.style.transition = '';
    }, 240);
  }

  function addToList(posts) {
    if (!Array.isArray(posts) || !posts.length) return;
    const filtered = posts.filter(passesFilters);
    list = [...list, ...filtered];
    renderCounter();
  }

  // Navigation wiring.
  //
  // Only a real user gesture may change the current post. A browser-driven
  // scroll reset (fullscreen relayout, resize, rotation, keyboard) fires a
  // scroll event too, and when it lands on slide 0 it is indistinguishable
  // from a swipe purely by geometry. Tracking gestures separates the two.
  let lastGestureAt = 0;
  let gestureActive = false;
  function markGesture() {
    lastGestureAt = Date.now();
  }
  for (const type of ['touchstart', 'pointerdown', 'wheel']) {
    pager.addEventListener(
      type,
      () => {
        gestureActive = true;
        markGesture();
      },
      { passive: true }
    );
  }
  for (const type of ['touchmove', 'pointermove']) {
    pager.addEventListener(
      type,
      () => {
        // A move without a matching start (synthetic events, or a start that
        // landed on a child) must still count as an active drag, otherwise the
        // commit path re-anchors mid-gesture and fights the finger.
        gestureActive = true;
        markGesture();
      },
      { passive: true }
    );
  }
  for (const type of ['touchend', 'touchcancel', 'pointerup', 'pointercancel']) {
    pager.addEventListener(
      type,
      () => {
        gestureActive = false;
        markGesture();
        // The resting position is only meaningful once the finger lifts.
        scheduleCommit(90);
      },
      { passive: true }
    );
  }

  // Commit a paging change only after the scroll has settled.
  //
  // A single scroll event is not trustworthy: while a swipe is in progress the
  // browser may briefly report a different position (content is inserted for the
  // incoming slide, and iOS re-evaluates snapping and scroll anchoring). Acting
  // on that intermediate value is what caused the viewer to snap back to the
  // first post. Waiting for the position to be stable for a moment and then
  // committing means only the resting position can change the post.
  let settleCheck = null;

  function commitFromScroll() {
    // Reschedule rather than drop: these windows are short and transient, and
    // losing the commit would silently ignore a real swipe.
    if (programmaticScroll || settling) {
      scheduleCommit(60);
      return;
    }
    if (pager.classList.contains('no-scroll')) return;
    // A finger is still down: this is an in-progress drag, not a destination.
    if (gestureActive) return;

    // Nothing the user did can explain this position, so the browser moved us
    // (fullscreen relayout, rotation, keyboard). Put it back.
    if (Date.now() - lastGestureAt > 1200) {
      anchorToIndex();
      return;
    }

    // The finger has lifted, so this is where the user let go. Snap to the
    // nearest slide, then re-align exactly so the next swipe starts clean.
    const { index: i, distance } = currentScrollIndex();
    const incoming = Math.max(0, Math.min(i, list.length - 1));

    if (incoming !== index) {
      const prev = slides[index];
      if (prev && prev.videoEl) prev.videoEl.pause();
      index = incoming;
      // Inserting a neighbouring slide shifts the whole row, so the offset we
      // just read is about to move. Re-anchor afterwards in one frame.
      ensureSlide(index + 1);
      ensureSlide(index - 1);
      const target = slides[index]?.slide.offsetLeft;
      if (typeof target === 'number') reposition(target);
      renderTop();
      renderActions();
      renderCounter();
      prevBtn.disabled = index <= 0;
      nextBtn.disabled = index >= list.length - 1;
      if (onChange) onChange(index, list[index]);
      store.markSeen(list[index]?.id);
      maybeLoadMore();
      return;
    }

    if (distance > 2) {
      const target = slides[index]?.slide.offsetLeft;
      if (typeof target === 'number') reposition(target);
    }
  }

  function scheduleCommit(delay = 130) {
    clearTimeout(settleCheck);
    settleCheck = setTimeout(commitFromScroll, delay);
  }

  pager.addEventListener(
    'scroll',
    () => {
      if (pager.classList.contains('no-scroll') || programmaticScroll || settling) return;
      scheduleCommit(130);
    },
    { passive: true }
  );

  // Viewport changes are the trigger for the scroll reset above.
  const onViewportChange = () => {
    if (closed) return;
    anchorToIndex();
  };
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('orientationchange', onViewportChange);
  document.addEventListener('fullscreenchange', onViewportChange);

  prevBtn.addEventListener('click', () => setIndex(index - 1));
  nextBtn.addEventListener('click', () => setIndex(index + 1));

  // Refresh slide content when the same item is edited elsewhere (rare, but cheap).
  const syncTimerId = setInterval(() => {
    if (closed) {
      clearInterval(syncTimerId);
      return;
    }
    if (source) syncFromSource();
  }, 1200);

  root.addEventListener('click', (event) => {
    if (event.target === root) close();
  });

  document.addEventListener(
    'keydown',
    function onKey(event) {
      if (closed) {
        document.removeEventListener('keydown', onKey);
        return;
      }
      if (event.key === 'ArrowRight') setIndex(index + 1);
      else if (event.key === 'ArrowLeft') setIndex(index - 1);
      else if (event.key === 'f' || event.key === 'F') {
        if (document.fullscreenElement) exitImmersive();
        else if (canElementFullscreen()) enterImmersive();
        else if (isIOS()) showIOSFullscreenHelp();
      } else if (event.key === 'Escape') {
        const sheets = document.querySelectorAll('.sheet-backdrop');
        if (!sheets.length) close();
      }
    }
  );

  // Content visibility: pause videos when swiping away.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseAll();
  });

  root.addEventListener('touchstart', () => {
    const current = slides[index];
    if (current && current.videoEl) return;
  });

  // Double-tap toggles chrome for an immersive view.
  let lastTap = 0;
  pager.addEventListener('touchend', (event) => {
    if (event.target.closest('video')) return;
    const now = Date.now();
    if (now - lastTap < 320) toggleChrome();
    lastTap = now;
  });

  // Swipe-right-from-first-slide dismisses, mirroring the OS back gesture.
  pager.addEventListener('touchstart', onDragStart, { passive: true });
  pager.addEventListener('touchmove', onDragMove, { passive: false });
  pager.addEventListener('touchend', onDragEnd);
  pager.addEventListener('touchcancel', onDragEnd);

  lockBody();
  document.getElementById('overlays').append(root);
  // Register with the history-aware modal stack so the back gesture closes it.
  modalHandle = openModal({ destroy: teardown });
  show();

  return {
    root,
    close,
    setIndex,
    get index() {
      return index;
    },
    get post() {
      return list[index];
    },
    append(posts) {
      addToList(posts);
    },
  };
}

function openDetails(post, tab = 'info', closeViewer = null) {
  return openSheet({
    title: `Post #${post.id}`,
    body(bodyEl, closeSheet) {
      bodyEl.classList.add('pad');
      const tabs = el('div', { class: 'segmented', style: { marginBottom: '14px' } });
      const infoTab = el('button', { onclick: () => select('info') }, 'Info');
      const commentsTab = el('button', { onclick: () => select('comments') }, 'Comments');
      tabs.append(infoTab, commentsTab);
      const content = el('div');
      bodyEl.append(tabs, content);

      // Leaving the sheet (e.g. tapping a tag) closes both sheet and viewer.
      const ctx = {
        close: () => {
          closeSheet();
          if (closeViewer) closeViewer();
        },
      };

      function select(name) {
        for (const btn of tabs.children) btn.classList.toggle('active', btn === (name === 'info' ? infoTab : commentsTab));
        clear(content);
        if (name === 'info') content.append(renderInfo(post, ctx));
        else content.append(renderComments(post));
      }
      select(tab);
      return ctx;
    },
  });
}

export function renderInfo(post, ctx = null) {
  const leave = (fn) => {
    if (ctx && typeof ctx.close === 'function') ctx.close();
    fn();
  };
  const wrap = el('div', { class: 'col', style: { gap: '16px' } });
  const stats = post.stats || {};
  const score = stats.score || {};

  wrap.append(
    el(
      'div',
      { class: 'statgrid' },
      el('div', { class: 'statbox' }, el('div', { class: 'v' }, formatCount(score.total)), el('div', { class: 'k' }, 'Score')),
      el('div', { class: 'statbox' }, el('div', { class: 'v' }, formatCount(stats.fav_count)), el('div', { class: 'k' }, 'Favorites')),
      el('div', { class: 'statbox' }, el('div', { class: 'v' }, formatCount(stats.comment_count)), el('div', { class: 'k' }, 'Comments'))
    )
  );

  const rows = el('div', { class: 'meta-rows' });
  const addRow = (key, value) => {
    if (!value) return;
    rows.append(el('div', { class: 'meta-row' }, el('span', { class: 'k' }, key), el('span', { class: 'v' }, value)));
  };
  addRow('Rating', ratingName(post.rating));
  addRow('Uploaded', post.created_at ? timeAgo(post.created_at) : '');
  addRow('Artist', post.uploader_name || '');
  addRow('Size', post.files?.meta?.size ? `${(post.files.meta.size / 1024 / 1024).toFixed(2)} MB` : '');
  addRow(
    'Res',
    post.files?.original?.width ? `${post.files.original.width}×${post.files.original.height}` : ''
  );
  addRow('Type', String(post.files?.meta?.ext || '').toUpperCase());
  if (post.files?.meta?.duration) addRow('Length', `${Math.round(post.files.meta.duration)}s`);
  wrap.append(rows);

  const sourceLinks = el('div', { class: 'tag-list', style: { marginTop: '4px' } });
  for (const src of (post.sources || []).slice(0, 8)) {
    try {
      const u = new URL(src);
      if (!/^https?:$/.test(u.protocol)) continue;
      sourceLinks.append(
        el('a', { class: 'tag', href: src, target: '_blank', rel: 'noopener noreferrer nofollow' }, u.hostname.replace(/^www\./, '') + ' ↗')
      );
    } catch {
      /* ignore invalid URLs */
    }
  }
  if (sourceLinks.children.length) {
    wrap.append(el('div', { class: 'tag-group' }, el('h4', {}, 'Sources'), sourceLinks));
  }

  if (post.description && post.description.trim()) {
    const desc = renderDText(post.description);
    const group = el('div', { class: 'tag-group' }, el('h4', {}, 'Description'));
    const collapsed = desc.textContent.length > 400;
    group.append(desc);
    if (collapsed) {
      desc.style.maxHeight = '150px';
      desc.style.overflow = 'hidden';
      const more = el(
        'button',
        {
          class: 'btn btn-sm btn-ghost',
          style: { marginTop: '8px' },
          onclick: () => {
            desc.style.maxHeight = '';
            desc.style.overflow = '';
            more.remove();
          },
        },
        'Read more'
      );
      group.append(more);
    }
    wrap.append(group);
  }

  const groups = groupedTags(post);
  if (groups.length) {
    const tagsWrap = el('div', { class: 'tag-groups' });
    for (const [key, list] of groups) {
      const shown = list.slice(0, TAG_LIMIT);
      const tagList = el('div', { class: 'tag-list' });
      for (const tag of shown) {
        tagList.append(
          el(
            'button',
            {
              class: 'tag ' + key,
              type: 'button',
              onclick: () => leave(() => app.navigate({ name: 'search', params: { q: tag } })),
            },
            tag
          )
        );
      }
      if (list.length > TAG_LIMIT) tagList.append(el('span', { class: 'tag-more' }, `+${list.length - TAG_LIMIT} more`));
      tagsWrap.append(el('div', { class: 'tag-group' }, el('h4', {}, el('span', { class: 'dot', style: { background: `var(--tag-${key}, var(--tag-general))` } }), key), tagList));
    }
    wrap.append(tagsWrap);
  }

  const pools = (post.pools || []).filter(Boolean);
  if (pools.length) {
    const poolRow = el('div', { class: 'tag-list' });
    for (const poolId of pools.slice(0, 10)) {
      poolRow.append(
        el(
          'button',
          {
            class: 'pill primary',
            type: 'button',
            onclick: () => leave(() => app.navigate({ name: 'pool', params: { id: poolId } })),
          },
          'Pool #' + poolId
        )
      );
    }
    wrap.append(el('div', { class: 'tag-group' }, el('h4', {}, 'Pools'), poolRow));
  }

  return wrap;
}

function renderComments(post) {
  const wrap = el('div', { class: 'col' });
  const listHost = el('div');
  wrap.append(listHost);

  const composer = el('div', { class: 'composer' });
  const textarea = el('textarea', { placeholder: 'Add a comment…', rows: 1, 'aria-label': 'Comment' });
  const send = el('button', { class: 'btn btn-primary btn-sm', type: 'button' }, 'Post');
  send.addEventListener('click', async () => {
    const body = textarea.value.trim();
    if (!body) return;
    if (!hasCredentials()) {
      toast('Log in with your API key to comment', 'error', 3000);
      return;
    }
    send.disabled = true;
    try {
      await api.createComment(post.id, body);
      textarea.value = '';
      toast('Comment posted', 'success');
      load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      send.disabled = false;
    }
  });
  composer.append(textarea, send);
  wrap.append(composer);

  async function load() {
    clear(listHost);
    listHost.append(el('div', { class: 'sheet-body pad' }, el('div', { class: 'row', style: { justifyContent: 'center', padding: '20px' } }, el('span', { class: 'spinner' }))));
    try {
      const comments = await api.comments(post.id);
      clear(listHost);
      if (!Array.isArray(comments) || !comments.length) {
        listHost.append(el('div', { class: 'empty' }, el('h3', {}, 'No comments yet'), el('p', {}, 'Be the first to say something.')));
        return;
      }
      const sorted = comments.slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
      for (const c of sorted) listHost.append(renderComment(c));
    } catch (err) {
      clear(listHost);
      listHost.append(
        el('div', { class: 'empty' }, el('h3', {}, 'Could not load comments'), el('p', {}, err.message), el('button', { class: 'btn btn-primary', onclick: load }, 'Retry'))
      );
    }
  }
  load();
  return wrap;
}

function renderComment(comment) {
  const node = el('div', { class: 'comment' });
  const head = el(
    'div',
    { class: 'comment-head' },
    el('span', { class: 'comment-author' }, comment.creator_name || 'Unknown'),
    el('span', { class: 'comment-time' }, timeAgo(comment.created_at))
  );
  if (Number.isFinite(comment.score)) {
    head.append(el('span', { class: 'comment-score' }, icon('arrow-up'), formatCount(comment.score)));
  }
  node.append(head);
  node.append(renderDText(comment.body || ''));
  return node;
}

export { mediaFor };
