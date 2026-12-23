import { el, icon, clear, formatCount, timeAgo, ratingName, toast, lockBody, unlockBody, openSheet, appendChildren } from '../ui.js';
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

/* ---------- Codec capability detection ---------- */

// e6 serves WebM (VP9) originals plus H.264 MP4 alternates. Safari cannot
// decode VP9/WebM in a <video>, so choosing the original there produces
// "Media failed to decode" and the post looks broken.
//
// `canPlayType` is the standard probe, but it is unreliable: some WebKit builds
// claim "probably" for WebM and then fail at decode time. So it is used only as
// a tie-breaker — H.264 MP4 is preferred structurally, because MP4 support is a
// strict superset of WebM support across engines.
const codecCache = new Map();
function canPlay(mime) {
  if (codecCache.has(mime)) return codecCache.get(mime);
  let result = '';
  try {
    result = document.createElement('video').canPlayType(mime) || '';
  } catch {
    result = '';
  }
  codecCache.set(mime, result);
  return result;
}

function isWebm(url) {
  return /\.webm(\?|$)/i.test(String(url || ''));
}

function isMp4(url) {
  return /\.(mp4|m4v|mov)(\?|$)/i.test(String(url || ''));
}

function isVideoFile(url) {
  return /\.(mp4|m4v|mov|webm)(\?|$)/i.test(String(url || ''));
}

/** `files.*` entries are either a URL string or an object with `.url`. */
function entryUrl(entry) {
  if (!entry) return '';
  return typeof entry === 'string' ? entry : entry.url || '';
}

function unique(list) {
  return Array.from(new Set(list.filter(Boolean)));
}

/**
 * Order candidates so the most widely decodable format wins.
 *
 * MP4 (H.264) plays on every engine; WebM does not. When e6 provides an
 * equivalent MP4 alternate, prefer it structurally rather than trusting
 * `canPlayType`, and keep WebM only as a last resort.
 */
function preferDecodable(urls) {
  const list = urls.filter(Boolean);
  const mp4 = list.filter(isMp4);
  const webm = list.filter(isWebm);
  const other = list.filter((u) => !isMp4(u) && !isWebm(u));
  // Preserve the caller's quality ordering inside each format group.
  return [...mp4, ...other, ...webm];
}

/** First candidate this engine should be able to decode. */
function firstPlayable(urls) {
  const ordered = preferDecodable(urls);
  for (const url of ordered) {
    if (isWebm(url)) {
      // Only reachable when no MP4 equivalent exists at all.
      if (canPlay('video/webm; codecs="vp9"') !== '' || canPlay('video/webm') !== '') return url;
      continue;
    }
    return url;
  }
  return '';
}

/**
 * Pick the media source for a post.
 *
 * Measured on e926, per asset: originals average ~12 MB (individual files reach
 * 63 MB), samples ~80 KB, previews ~14 KB. Loading originals up front is a ~150x
 * cost for detail most screens cannot even show, so the viewer loads the sample
 * first and only fetches the original when the user asks (double-tap to zoom)
 * or when the post is small enough that the original is cheaper than two loads.
 *
 * Every candidate is filtered through codec detection first, so a Safari client
 * never selects a WebM file it cannot decode.
 */
function mediaFor(post) {
  const f = post.files || {};
  const ext = String(f.meta?.ext || '').toLowerCase();
  const quality = store.settings.mediaQuality;

  const videoOriginal = f.video?.original?.url || '';
  const fileOriginal = f.original?.url || '';
  // e6 transcodes WebM originals to H.264: `variants.mp4` is the full-quality
  // alternate, `samples.*` are the smaller versions.
  const variantMp4 = f.video?.variants?.mp4?.url || '';
  const variantWebm = f.video?.variants?.webm?.url || '';
  // Sample keys ("480p", "720p", …) are not fixed, so read them generically
  // instead of hardcoding two names that may not exist on a given post.
  const samples = Object.entries(f.video?.samples || {})
    .map(([label, entry]) => ({
      url: entryUrl(entry),
      height: Number(entry?.height) || parseInt(label, 10) || 0,
    }))
    .filter((s) => s.url)
    .sort((a, b) => b.height - a.height);
  const bestSample = samples[0]?.url || '';
  const smallestSample = samples[samples.length - 1]?.url || '';
  // `files.sample` is a still for most posts, but for some videos it is the
  // actual video sample; only use it when it really is a video file.
  const genericSample = isVideoFile(entryUrl(f.sample)) ? entryUrl(f.sample) : '';

  const isVideo =
    ['webm', 'mp4', 'm4v', 'mov'].includes(ext) || f.video?.has === true;

  if (isVideo) {
    const originals = unique([videoOriginal, fileOriginal]);
    const variants = unique([variantMp4, variantWebm]);
    const everything = unique([
      ...originals,
      ...variants,
      ...samples.map((s) => s.url),
      genericSample,
    ]);

    const preferOriginals = [...originals, ...variants, bestSample, smallestSample];
    const preferSmall = [smallestSample, bestSample, ...variants, ...originals];
    const preferMid = [variantMp4, bestSample, smallestSample, ...variants, ...originals];

    let pick;
    if (quality === 'original') pick = firstPlayable(preferOriginals);
    else if (quality === 'low') pick = firstPlayable(preferSmall);
    else pick = firstPlayable(preferMid);

    // Absolute last resort: anything at all, so a post still shows something.
    const src = pick || preferDecodable(everything)[0] || '';

    // The higher-quality source offered when the user zooms / goes fullscreen.
    // It must also be decodable, or Safari gets a dead end.
    const fullCandidates = [...originals, variantMp4, bestSample];
    const full = firstPlayable(fullCandidates.filter((u) => u && u !== src)) || '';

    return {
      kind: 'video',
      src,
      poster: f.sample?.webp || f.sample?.jpg || f.preview?.webp || f.preview?.jpg || '',
      full,
      fullKind: 'video',
      // Everything the error handler may retry, best first. Deduped, because
      // retrying a URL that already failed is exactly what used to loop.
      candidates: unique([src, ...preferDecodable(everything)]),
    };
  }

  // Animated GIFs must stay animated: the sample/preview for a GIF is a static
  // WebP frame, so falling back to one silently turns the animation into a
  // still image. The GIF original is the only animated source, so always use it
  // when it is reachable.
  const sampleUrl = f.sample?.webp || f.sample?.jpg || '';
  const previewUrl = f.preview?.webp || f.preview?.jpg || '';
  const originalUrl = f.original?.url || '';
  const isAnimatedGif = ext === 'gif' && originalUrl;
  const isAnimatedWebp = ext === 'webp' && f.meta?.duration;

  if (isAnimatedGif || isAnimatedWebp) {
    return {
      kind: 'image',
      src: originalUrl,
      poster: previewUrl,
      full: '',
      fullKind: 'image',
      animated: true,
    };
  }

  // A small original (under ~1.5 MB) is cheaper to load once than sample+original.
  const originalBytes = Number(f.meta?.size) || 0;
  const originalIsSmall = originalBytes > 0 && originalBytes < 1_500_000;

  let src;
  if (quality === 'original') src = originalUrl || sampleUrl || previewUrl;
  else if (quality === 'low') src = sampleUrl || previewUrl || originalUrl;
  else src = originalIsSmall ? originalUrl || sampleUrl : sampleUrl || previewUrl || originalUrl;

  // The higher-resolution source for zoom, when it is not already showing.
  const full = src === originalUrl ? '' : originalUrl;

  return { kind: 'image', src, poster: '', full, fullKind: 'image', animated: false };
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
  // True while the current image is pinch-zoomed or panned; blocks paging.
  let zoomActive = false;
  // Live horizontal drag distance, in px, applied to every slide's transform.
  let dragOffset = 0;
  /** @type {{close: () => void} | null} */
  let modalHandle = null;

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
              // Fullscreen changes the viewport; re-place the slides.
              layout({ animate: false });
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
    // appendChildren skips nullish children; native append() would stringify
    // a null child into a literal "null" text node.
    appendChildren(top, [back, idLabel, spacer, iOSFullscreenHint, fullscreenBtn, open]);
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
      { class: 'va', type: 'button', 'aria-label': 'Comments', onclick: () => openDetails(post, 'comments') },
      icon('comment'),
      el('span', { class: 'va-label' }, formatCount(stats.comment_count || 0))
    );

    const infoBtn = el(
      'button',
      { class: 'va', type: 'button', 'aria-label': 'Details', onclick: () => openDetails(post, 'info') },
      icon('info'),
      el('span', { class: 'va-label' }, 'Info')
    );

    const downloadBtn = el(
      'button',
      { class: 'va', type: 'button', 'aria-label': 'Download', onclick: () => download(list[index]) },
      icon('download'),
      el('span', { class: 'va-label' }, 'Save')
    );

    // Voting and favoriting need an account; showing dead buttons that only
    // pop a login toast is worse than leaving them out.
    const canSave = hasCredentials();
    bottom.append(
      el(
        'div',
        { class: 'viewer-actions' },
        canSave ? voteBtn : null,
        canSave ? favBtn : null,
        commentBtn,
        infoBtn,
        downloadBtn
      )
    );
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
    // Use the tiny preview as the blurred backdrop: a 14 KB asset stretched and
    // blurred is visually identical to the sample behind a 36px blur, and the
    // blur filter is one of the most expensive things on screen.
    const backdropSrc = post.files?.preview?.webp || post.files?.preview?.jpg || media.poster || '';
    const backdrop = el('div', { class: 'media-backdrop' });
    if (backdropSrc) {
      backdrop.style.backgroundImage = `url("${backdropSrc.replace(/"/g, '%22')}")`;
      scroll.append(backdrop);
    }
    slide.append(scroll);
    const loading = el('div', { class: 'media-loading' }, el('div', { class: 'spinner lg' }));
    slide.append(loading);

    let videoEl = null;
    let zoom = null;

    function fallbackImage() {
      // Video failed: show a still, but a CHEAP still. The sample averages
      // ~80 KB against ~12 MB for the original, and it is only a placeholder.
      const img = el('img', { alt: `Post ${post.id}`, draggable: 'false', decoding: 'async' });
      img.src =
        post.files?.sample?.webp ||
        post.files?.sample?.jpg ||
        post.files?.preview?.webp ||
        post.files?.preview?.jpg ||
        '';
      img.addEventListener('load', () => loading.remove());
      img.addEventListener('error', () => showError());
      scroll.append(img);
      attachZoom(img, media);
    }

    function showError(message) {
      loading.remove();
      if (slide.querySelector('.media-error')) return;
      slide.append(
        el(
          'div',
          { class: 'media-error' },
          icon('alert'),
          el('div', {}, message || 'This file could not be loaded.'),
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
        'webkit-playsinline': '',
        loop: '',
        preload: 'metadata',
        poster: media.poster,
        // `muted` is not cosmetic: iOS refuses programmatic play() on an
        // unmuted element without a gesture, so autoplay silently failed.
        muted: '',
      });
      videoEl.muted = true;

      // Ordered, deduplicated sources. `tried` makes retries strictly
      // forward-only: the old handler could bounce between two failing URLs
      // forever, which looked like a black frame with a spinner that never
      // went away.
      const queue = unique([media.src, ...(media.candidates || [])]);
      const tried = new Set();
      let tornDown = false;
      let failed = false;
      let wantsPlay = false;
      let stallTimer = 0;

      const clearStall = () => {
        if (stallTimer) clearTimeout(stallTimer);
        stallTimer = 0;
      };

      const retryNext = () => {
        for (const url of queue) {
          if (tried.has(url)) continue;
          tried.add(url);
          videoEl.src = url;
          videoEl.load();
          if (wantsPlay) armStall();
          return true;
        }
        return false;
      };

      const clearLoading = () => {
        clearStall();
        loading.remove();
      };

      const fail = (message) => {
        failed = true;
        wantsPlay = false;
        clearStall();
        loading.remove();
        scroll.querySelector('.video-glyph')?.remove();
        scroll.querySelector('.video-controls')?.remove();
        videoEl.hidden = true;
        fallbackImage();
        showError(message);
      };

      // Only armed while playback was actually requested: a paused video with
      // `preload=metadata` legitimately never reaches readyState 3.
      const armStall = () => {
        clearStall();
        stallTimer = setTimeout(() => {
          if (tornDown || failed || videoEl.readyState >= 3 || !videoEl.paused) return;
          if (!retryNext()) fail('This video is taking too long to load. Try the original.');
        }, 20_000);
      };

      const requestPlay = () => {
        if (tornDown || failed) return;
        wantsPlay = true;
        const p = videoEl.play();
        if (p && p.catch) p.catch(() => {});
        armStall();
      };

      tried.add(media.src);
      videoEl.src = media.src;

      if (!media.src) {
        fail('No playable video source was found for this post.');
        return {
          slide,
          videoEl,
          post,
          cleanup() {
            tornDown = true;
            clearStall();
          },
        };
      }

      videoEl.addEventListener('loadedmetadata', clearLoading);
      videoEl.addEventListener('loadeddata', clearLoading);
      videoEl.addEventListener('canplay', clearLoading);
      videoEl.addEventListener('playing', () => {
        wantsPlay = false;
        clearLoading();
      });
      videoEl.addEventListener('pause', () => {
        if (tornDown) return;
        wantsPlay = false;
        clearStall();
      });

      videoEl.addEventListener('error', () => {
        if (tornDown) return;
        // Retry an alternate source before giving up. Many posts carry both a
        // WebM original and an H.264 MP4 alternate, and one dead URL should
        // not make the whole post look broken.
        if (retryNext()) return;
        const code = videoEl.error?.code;
        const failed = videoEl.currentSrc || videoEl.src;
        fail(
          code === 4
            ? isWebm(failed) && canPlay('video/webm; codecs="vp9"') === '' && canPlay('video/webm') === ''
              ? 'This video is only available in WebM, which your browser cannot play.'
              : 'This video format is not supported by your browser.'
            : code === 3
              ? 'This video is corrupted or incomplete.'
              : code === 2
                ? 'The video stopped loading. Check your connection.'
                : 'This video could not be played.'
        );
      });

      scroll.append(videoEl);

      // Zoom, pan, pinch and double-tap now work on video exactly as they do on
      // images. A single tap toggles playback; attachZoom waits out the
      // double-tap window before firing it.
      zoom = attachZoom(videoEl, media, {
        onSingleTap: () => {
          // While zoomed, taps are for looking around, not playback.
          if (zoom && zoom.isZoomed()) return;
          if (videoEl.paused) requestPlay();
          else videoEl.pause();
        },
        onZoomChange: setZoomChrome,
      });

      videoEl.addEventListener('play', () => {
        videoEl.classList.remove('paused');
        videoEl.closest('.media-scroll')?.classList.remove('is-paused');
      });
      videoEl.addEventListener('pause', () => {
        videoEl.classList.add('paused');
        videoEl.closest('.media-scroll')?.classList.add('is-paused');
      });

      // A paused video shows a play glyph so the state is unmistakable.
      const playGlyph = el('div', { class: 'video-glyph', 'aria-hidden': 'true' }, icon('play'));
      scroll.append(playGlyph);
      const syncGlyph = () => {
        if (failed) {
          playGlyph.style.display = 'none';
          return;
        }
        // `readyState >= 1` means metadata is in: the poster is visible and the
        // spinner no longer owns the slide. Waiting for >= 2 left paused videos
        // spinning forever.
        playGlyph.style.display = videoEl.readyState >= 1 && videoEl.paused ? '' : 'none';
      };
      videoEl.addEventListener('play', syncGlyph);
      videoEl.addEventListener('pause', syncGlyph);
      videoEl.addEventListener('loadedmetadata', syncGlyph);
      videoEl.addEventListener('loadeddata', syncGlyph);
      videoEl.addEventListener('canplay', syncGlyph);
      // A video with autoplay disabled starts paused with no event, so paint
      // the initial state explicitly.
      syncGlyph();

      /* ---------- Custom player ---------- */
      //
      // Native controls (Safari's especially) swallow pointer gestures, which
      // makes zooming a video impossible. These are plain DOM, so the zoom
      // layer keeps receiving events, and they work the same in every engine.
      const playBtn = el('button', { class: 'vc-btn', type: 'button', 'aria-label': 'Play' }, icon('play'));
      const muteBtn = el('button', { class: 'vc-btn', type: 'button', 'aria-label': 'Unmute' }, icon('volume-off'));
      const timeLabel = el('span', { class: 'vc-time' }, '0:00 / 0:00');
      const seek = el('input', {
        class: 'vc-seek',
        type: 'range',
        min: '0',
        max: '1000',
        step: '1',
        value: '0',
        'aria-label': 'Seek',
      });
      const controls = el(
        'div',
        { class: 'video-controls' },
        seek,
        el('div', { class: 'vc-row' }, playBtn, timeLabel, el('span', { class: 'vc-spacer' }), muteBtn)
      );
      // Control gestures belong to the controls, not to paging or zooming.
      // Include the compatibility mouse/touch families: the zoom layer listens
      // for `mouseup` as well, and a click on mute must not count as a tap.
      for (const type of [
        'pointerdown',
        'pointerup',
        'pointermove',
        'mousedown',
        'mouseup',
        'mousemove',
        'click',
        'touchstart',
        'touchmove',
        'touchend',
      ]) {
        controls.addEventListener(type, (event) => event.stopPropagation());
      }
      scroll.append(controls);

      let hideTimer = 0;
      let scrubbing = false;

      function showControls(sticky = false) {
        controls.classList.remove('hidden');
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = 0;
        if (!sticky && !videoEl.paused) {
          hideTimer = setTimeout(() => controls.classList.add('hidden'), 2600);
        }
      }

      function formatTime(value) {
        const t = Number.isFinite(value) && value > 0 ? value : 0;
        return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
      }

      function syncTime() {
        const duration = Number.isFinite(videoEl.duration) ? videoEl.duration : 0;
        timeLabel.textContent = `${formatTime(videoEl.currentTime)} / ${formatTime(duration)}`;
        if (!scrubbing && duration) seek.value = String(Math.round((videoEl.currentTime / duration) * 1000));
      }

      function syncPlay() {
        playBtn.replaceChildren(icon(videoEl.paused ? 'play' : 'pause'));
        playBtn.setAttribute('aria-label', videoEl.paused ? 'Play' : 'Pause');
      }

      function syncMute() {
        muteBtn.replaceChildren(icon(videoEl.muted ? 'volume-off' : 'volume'));
        muteBtn.setAttribute('aria-label', videoEl.muted ? 'Unmute' : 'Mute');
      }

      playBtn.addEventListener('click', () => {
        if (videoEl.paused) requestPlay();
        else videoEl.pause();
      });

      muteBtn.addEventListener('click', () => {
        videoEl.muted = !videoEl.muted;
        syncMute();
      });

      seek.addEventListener('pointerdown', () => {
        scrubbing = true;
      });
      seek.addEventListener('pointerup', () => {
        scrubbing = false;
        syncTime();
      });
      seek.addEventListener('input', () => {
        const duration = Number.isFinite(videoEl.duration) ? videoEl.duration : 0;
        if (duration) videoEl.currentTime = (Number(seek.value) / 1000) * duration;
      });

      videoEl.addEventListener('timeupdate', syncTime);
      videoEl.addEventListener('durationchange', syncTime);
      videoEl.addEventListener('loadedmetadata', syncTime);
      videoEl.addEventListener('play', () => {
        syncPlay();
        showControls();
      });
      videoEl.addEventListener('pause', () => {
        syncPlay();
        showControls(true);
      });
      videoEl.addEventListener('volumechange', syncMute);

      syncPlay();
      syncMute();
      syncTime();
      showControls(true);

      if (store.settings.autoplayVideo) {
        // Start once metadata exists; calling earlier is ignored by iOS.
        if (videoEl.readyState >= 1) requestPlay();
        else videoEl.addEventListener('loadedmetadata', requestPlay, { once: true });
      }

      return {
        slide,
        videoEl,
        post,
        zoom,
        cleanup() {
          tornDown = true;
          clearStall();
        },
      };
    } else {
      const img = el('img', { alt: `Post ${post.id}`, draggable: 'false', decoding: 'async' });
      img.src = media.src;
      // Deliberately excludes the original. Originals average ~12 MB; using one
      // as an automatic error fallback turns a single broken sample into a huge
      // download. The original is only ever fetched via upgradeToFull().
      const candidates = Array.from(
        new Set(
          [
            media.src,
            post.files?.sample?.webp,
            post.files?.sample?.jpg,
            post.files?.preview?.webp,
            post.files?.preview?.jpg,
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
      zoom = attachZoom(img, media, { onZoomChange: setZoomChrome });
    }

    return { slide, videoEl, post, zoom };
  }

  function attachZoom(img, media = null, options = {}) {
    const scroll = img.closest('.media-scroll');
    if (!scroll) return;
    const MIN = 1;
    const MAX = 5;
    const DOUBLE_TAP_SCALE = 2.5;
    const DOUBLE_TAP_MS = 320;
    const DOUBLE_TAP_SLOP = 40;
    let scale = 1;
    let x = 0;
    let y = 0;
    let panFrom = null;
    let pinchFrom = null;
    let upgraded = false;
    let lastZoomed = false;

    /**
     * Swap in the full-resolution original the first time the user zooms in.
     * Default loads are samples (~80 KB vs ~12 MB), so the bulky original is
     * only fetched when it can actually be seen.
     */
    function upgradeToFull() {
      if (upgraded || !media || !media.full || media.fullKind !== 'image') return;
      upgraded = true;
      const hi = new Image();
      hi.decoding = 'async';
      hi.addEventListener('load', () => {
        // Keep the current transform; just swap the pixels underneath.
        img.src = hi.src;
      });
      hi.addEventListener('error', () => {
        upgraded = false;
      });
      hi.src = media.full;
    }

    /** Keep the panned image covering its box; no empty gaps at the edges. */
    function clampPan() {
      if (scale <= MIN + 0.001) {
        x = 0;
        y = 0;
        return;
      }
      const box = scroll.getBoundingClientRect();
      const maxX = (box.width * (scale - 1)) / 2;
      const maxY = (box.height * (scale - 1)) / 2;
      x = Math.max(-maxX, Math.min(maxX, x));
      y = Math.max(-maxY, Math.min(maxY, y));
    }

    function apply() {
      clampPan();
      img.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
      scroll.classList.toggle('zoomed', scale > MIN + 0.01);
      // Paging must not fight a pinch-zoom or a pan of a zoomed image.
      const isCurrent = scroll === pager.querySelector('.slide[data-index="' + index + '"] .media-scroll');
      if (isCurrent) {
        const zoomed = scale > MIN + 0.01;
        zoomActive = zoomed;
        if (zoomed !== lastZoomed) {
          lastZoomed = zoomed;
          if (options.onZoomChange) options.onZoomChange(zoomed);
        }
      }
    }

    /** Zoom to `next`, keeping `point` (viewport coords) under the finger. */
    function zoomAbout(next, point) {
      const target = Math.max(MIN, Math.min(MAX, next));
      if (point && scale > 0) {
        const box = scroll.getBoundingClientRect();
        const cx = box.left + box.width / 2;
        const cy = box.top + box.height / 2;
        const dx = point.x - cx;
        const dy = point.y - cy;
        const ratio = target / scale;
        x = dx - (dx - x) * ratio;
        y = dy - (dy - y) * ratio;
      }
      scale = target;
      apply();
    }

    function resetZoom() {
      scale = MIN;
      x = 0;
      y = 0;
      apply();
    }

    scroll.addEventListener(
      'wheel',
      (event) => {
        if (!event.ctrlKey && Math.abs(event.deltaY) < 1) return;
        event.preventDefault();
        const next = scale * (event.deltaY < 0 ? 1.12 : 0.9);
        if (next > MIN) upgradeToFull();
        zoomAbout(next, { x: event.clientX, y: event.clientY });
      },
      { passive: false }
    );

    const pointers = new Map();
    scroll.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        pinchFrom = {
          dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          scale,
          mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        };
        panFrom = null;
        // A pinch is the clearest signal that detail matters.
        upgradeToFull();
      } else if (pointers.size === 1 && scale > MIN + 0.01) {
        panFrom = { x: event.clientX, y: event.clientY, ox: x, oy: y };
      }
    });

    scroll.addEventListener('pointermove', (event) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (pointers.size === 2 && pinchFrom) {
        const [a, b] = Array.from(pointers.values());
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        zoomAbout(pinchFrom.scale * (dist / pinchFrom.dist), pinchFrom.mid);
      } else if (panFrom && pointers.size === 1) {
        x = panFrom.ox + (event.clientX - panFrom.x);
        y = panFrom.oy + (event.clientY - panFrom.y);
        apply();
      }
    });

    function release(event) {
      pointers.delete(event.pointerId);
      if (pointers.size < 2) pinchFrom = null;
      if (!pointers.size) panFrom = null;
      // Settle back to fit if a pinch ended below 1x.
      if (!pointers.size && scale < MIN + 0.05) resetZoom();
    }
    scroll.addEventListener('pointerup', release);
    scroll.addEventListener('pointercancel', release);
    scroll.addEventListener('pointerleave', release);

    // `dblclick` never fires for touch, so double-tap is detected here.
    //
    // Engines that support both input families fire pointerup AND a
    // compatibility mouseup for the same physical tap. Counting both would make
    // every first tap look like the second tap of a pair, so a tap is only
    // counted once per short window.
    let lastTapAt = 0;
    let lastTapPoint = null;
    let lastTapCountedAt = 0;
    let lastTapSource = '';
    let singleTapTimer = 0;
    let lastZoomGestureAt = 0;
    const TAP_DEDUPE_MS = 45;

    function registerTap(x, y, source = 'pointer') {
      const now = Date.now();
      // A drag ending is not a tap: without this, the release of a swipe can
      // pair with the previous tap and trigger an unwanted zoom.
      if (now - lastDragMoveAt < 400) return false;
      // Engines that support both input families fire pointerup AND a
      // compatibility mouseup for one physical tap. Only dedupe across
      // families: two genuine fast taps from the same family are a double tap.
      if (source !== lastTapSource && now - lastTapCountedAt < TAP_DEDUPE_MS) return false;
      lastTapCountedAt = now;
      lastTapSource = source;

      const near =
        lastTapPoint && Math.hypot(x - lastTapPoint.x, y - lastTapPoint.y) < DOUBLE_TAP_SLOP;

      if (now - lastTapAt < DOUBLE_TAP_MS && near) {
        if (singleTapTimer) {
          clearTimeout(singleTapTimer);
          singleTapTimer = 0;
        }
        lastTapAt = 0;
        lastTapPoint = null;
        lastZoomGestureAt = now;
        if (scale > MIN + 0.01) {
          resetZoom();
        } else {
          upgradeToFull();
          zoomAbout(DOUBLE_TAP_SCALE, { x, y });
        }
        img.classList.add('zoom-pop');
        setTimeout(() => img.classList.remove('zoom-pop'), 240);
        return true;
      }
      lastTapAt = now;
      lastTapPoint = { x, y };
      // Video uses a single tap to toggle its controls; wait out the
      // double-tap window before committing to that.
      if (options.onSingleTap) {
        if (singleTapTimer) clearTimeout(singleTapTimer);
        singleTapTimer = setTimeout(() => {
          singleTapTimer = 0;
          options.onSingleTap({ x, y });
        }, DOUBLE_TAP_MS);
      }
      return false;
    }

    scroll.addEventListener('pointerup', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (pointers.size > 0) return; // end of a pinch
      registerTap(event.clientX, event.clientY, 'pointer');
    });

    // Mouse-only environments (and any engine that does not synthesise pointer
    // events from a mouse) still get double-tap-to-zoom.
    scroll.addEventListener('mouseup', (event) => {
      if (event.button !== 0) return;
      if (pointers.size > 0) return;
      registerTap(event.clientX, event.clientY, 'mouse');
    });

    // Native dblclick as a final safety net.
    img.addEventListener('dblclick', () => {
      // The manual detector already handled this double tap; acting again
      // would zoom and then immediately undo it.
      if (Date.now() - lastZoomGestureAt < 400) return;
      if (singleTapTimer) {
        clearTimeout(singleTapTimer);
        singleTapTimer = 0;
      }
      if (scale > MIN + 0.01) resetZoom();
      else {
        upgradeToFull();
        zoomAbout(DOUBLE_TAP_SCALE, null);
      }
    });

    return {
      reset: resetZoom,
      isZoomed: () => scale > MIN + 0.01,
    };
  }

  function ensureSlide(i) {
    if (slides[i]) return slides[i];
    if (!list[i]) return null;
    const built = buildSlide(list[i]);
    built.slide.dataset.index = String(i);
    slides[i] = built;
    pager.append(built.slide);
    // Place it relative to the current index straight away, so adding a
    // neighbouring slide never disturbs the ones already on screen.
    positionSlide(i);
    return built;
  }

  /**
   * Warm the decode cache for the next post so paging feels instant.
   *
   * Only the cheap sample is preloaded: it averages ~80 KB, so speculatively
   * fetching both neighbours costs less than a single preview round trip. The
   * browser may still decline if data saver is on or memory is tight.
   */
  const preloaded = new Set();
  function preloadNeighbour(i) {
    const post = list[i];
    if (!post) return;
    const media = mediaFor(post);
    if (!media || media.kind !== 'image' || !media.src) return;
    if (preloaded.has(media.src)) return;
    preloaded.add(media.src);
    if (preloaded.size > 12) preloaded.clear();
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'image';
    link.href = media.src;
    link.fetchPriority = 'low';
    document.head.append(link);
    setTimeout(() => link.remove(), 20_000);
  }

  /**
   * Position one slide relative to the current index.
   *
   * Each slide is absolutely positioned and moved by whole viewport widths
   * (`(i - index) * 100%`). Nothing is derived from the DOM or from scroll
   * offsets, so inserting a slide is a pure addition: existing slides do not
   * shift, and the index can never be read back incorrectly.
   */
  function positionSlide(i) {
    const built = slides[i];
    if (!built) return;
    const offset = (i - index) * 100;
    built.slide.style.transform = dragOffset
      ? `translate3d(calc(${offset}% + ${dragOffset}px), 0, 0)`
      : `translate3d(${offset}%, 0, 0)`;
  }

  /** Lay out every live slide; optionally animate the move. */
  function layout({ animate = false } = {}) {
    pager.classList.toggle('is-animating', animate);
    for (const built of slides) {
      if (!built) continue;
      positionSlide(Number(built.slide.dataset.index));
    }
  }

  /**
   * Release slides that are far from the current index.
   *
   * Without this, every visited post keeps its full decoded image plus a blurred
   * backdrop in memory for the whole session — measured as a steady slowdown in
   * paging over time. Only the immediate neighbours are kept mounted, so memory
   * stays flat no matter how far the user browses.
   */
  const RETAIN = 2;
  function pruneSlides() {
    for (let i = 0; i < slides.length; i++) {
      const built = slides[i];
      if (!built) continue;
      if (Math.abs(i - index) <= RETAIN) continue;
      destroySlide(built);
      slides[i] = undefined;
    }
  }

  /** Tear down one slide and drop references so memory can be reclaimed. */
  function destroySlide(built) {
    if (!built) return;
    if (built.videoEl) {
      try {
        // Stop retry/timer callbacks before detaching the source, otherwise
        // `load()` can fire an error that starts a fresh download on a slide
        // that is already gone.
        built.cleanup?.();
        built.videoEl.pause();
        // Detach the source so the decoder buffer is released immediately.
        built.videoEl.removeAttribute('src');
        built.videoEl.load();
      } catch {
        /* ignore */
      }
    }
    const img = built.slide.querySelector('img');
    if (img) {
      img.removeAttribute('src');
      img.removeAttribute('srcset');
    }
    built.slide.remove();
  }

  function pauseAll() {
    for (const s of slides) if (s && s.videoEl) s.videoEl.pause();
  }

  function setIndex(next, { animate = true } = {}) {
    const clamped = Math.max(0, Math.min(next, list.length - 1));
    if (clamped === index) {
      layout({ animate });
      return;
    }
    const prev = slides[index];
    // Leaving a post always drops its zoom, so the next post cannot inherit a
    // hidden UI or a stuck `zoomActive` gesture lock.
    if (prev?.zoom?.isZoomed()) prev.zoom.reset();
    if (prev && prev.videoEl) prev.videoEl.pause();
    index = clamped;
    show({ animate });
  }

  function show({ animate = false } = {}) {
    ensureSlide(index);
    ensureSlide(index + 1);
    ensureSlide(index - 1);
    layout({ animate });
    pruneSlides();
    // Speculatively warm the post the user is most likely to see next.
    preloadNeighbour(index + 1);
    store.markSeen(list[index].id);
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
    clearInterval(syncTimerId);
    for (const built of slides) destroySlide(built);
    slides.length = 0;
    document.removeEventListener('mousemove', movePointer);
    document.removeEventListener('mouseup', endPointer);
    window.removeEventListener('pointerup', untrackPointer);
    window.removeEventListener('pointercancel', untrackPointer);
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

  /** Hide the viewer chrome while the current medium is zoomed in. */
  function setZoomChrome(zoomed) {
    root.classList.toggle('is-zoomed', zoomed);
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

  function addToList(posts) {
    if (!Array.isArray(posts) || !posts.length) return;
    const filtered = posts.filter(passesFilters);
    list = [...list, ...filtered];
    renderCounter();
  }

  // Navigation wiring.
  //
  // Gestures are driven by Pointer Events — the standard unified input API —
  // with a Mouse Event fallback. Some environments (notably automation drivers
  // and older WebViews) synthesise only mouse events even though Pointer Events
  // are supported, and relying on a single input family made swiping silently
  // dead there. Both families normalise into the same handlers, and a short
  // de-dupe window stops a real pointerdown+ mousedown pair from starting the
  // gesture twice.
  //
  // Positions always come from our own index, never from scroll offsets, so
  // browser scroll anchoring, snapping and scroll resets cannot interfere.
  let drag = null;
  let lastBeginAt = 0;
  let lastDragMoveAt = 0;
  // Live touch/pen contacts. Two of them mean a pinch, which belongs to the
  // zoom layer, never to paging or pull-to-minimize.
  const activePointers = new Set();
  const POINTER_AND_MOUSE_GAP = 80; // ms
  // A downward flick past either threshold minimizes the viewer.
  const MINIMIZE_DISTANCE = 140;
  const MINIMIZE_VELOCITY = 0.9;

  /** Touches on a video's native control bar belong to the controls. */
  function startsOnVideoControls(event) {
    const video = event.target && event.target.closest ? event.target.closest('video') : null;
    if (!video) return false;
    const rect = video.getBoundingClientRect();
    return event.clientY > rect.bottom - 44;
  }

  /** Shrink the whole viewer toward the bottom while the finger pulls down. */
  function applyMinimize(distance) {
    const span = Math.max(240, (window.innerHeight || 600) * 0.6);
    const progress = Math.min(1, distance / span);
    root.classList.add('is-minimizing');
    root.style.transform = `translate3d(0, ${distance}px, 0) scale(${1 - progress * 0.16})`;
    root.style.borderRadius = `${Math.round(progress * 24)}px`;
    root.style.opacity = String(1 - progress * 0.25);
  }

  function resetMinimize({ animate = false } = {}) {
    root.classList.remove('is-minimizing');
    if (animate) {
      root.style.transition = 'transform .24s cubic-bezier(.22,.8,.28,1), opacity .24s ease, border-radius .24s ease';
      setTimeout(() => {
        root.style.transition = '';
        root.style.transformOrigin = '';
      }, 250);
    } else {
      root.style.transition = '';
      root.style.transformOrigin = '';
    }
    root.style.transform = '';
    root.style.opacity = '';
    root.style.borderRadius = '';
  }

  /** Animate the minimized card off the bottom, then close the viewer. */
  function minimizeOut() {
    root.classList.remove('is-minimizing');
    root.style.transition = 'transform .24s cubic-bezier(.22,.8,.28,1), opacity .24s ease, border-radius .24s ease';
    root.style.transform = `translate3d(0, ${Math.max(window.innerHeight, 400)}px, 0) scale(.72)`;
    root.style.opacity = '0';
    root.style.borderRadius = '26px';
    root.style.pointerEvents = 'none';
    setTimeout(() => {
      root.style.transition = '';
      close();
    }, 220);
  }

  /** Normalise a PointerEvent or MouseEvent into the fields the gesture uses. */
  function gesturePoint(event) {
    const isPointer = typeof event.pointerId === 'number';
    return {
      id: isPointer ? event.pointerId : 'mouse',
      x: event.clientX,
      y: event.clientY,
      primary: isPointer ? event.isPrimary !== false : true,
      type: isPointer ? event.pointerType || 'mouse' : 'mouse',
      button: event.button || 0,
      isPointer,
      source: event,
    };
  }

  function beginPointer(rawEvent) {
    const p = gesturePoint(rawEvent);

    // Track contacts before the primary check: the second finger of a pinch is
    // non-primary, and it is exactly the one that must cancel the drag.
    if (p.isPointer) {
      activePointers.add(p.id);
      // A real touch supersedes any compatibility-mouse drag.
      if (drag && !drag.isPointer) drag = null;
      if (activePointers.size > 1) {
        // A second finger means pinch-zoom; drop any single-pointer gesture.
        if (drag) {
          releaseCapture();
          drag = null;
        }
        return;
      }
    } else if (activePointers.size > 0) {
      // Compatibility mouse events synthesised during a touch must not start
      // a second, parallel gesture (it made pinches page the viewer).
      return;
    }

    if (!p.primary) return;
    if (p.button !== 0) return;
    if (zoomActive) return;
    // The native control bar owns its own taps and scrubbing.
    if (startsOnVideoControls(rawEvent)) return;

    // A pointerdown is normally followed by a compatibility mousedown. Ignore
    // the duplicate so the gesture is not restarted mid-drag.
    const now = Date.now();
    if (drag && now - lastBeginAt < POINTER_AND_MOUSE_GAP) return;
    lastBeginAt = now;

    drag = {
      id: p.id,
      x: p.x,
      y: p.y,
      time: now,
      axis: null,
      offset: 0,
      index,
      isPointer: p.isPointer,
      captured: false,
      minimize: false,
    };
    // Capture is deliberately deferred until the gesture proves horizontal:
    // capturing here would retarget every later event to the pager and starve
    // the zoom layer's own pointerup, which broke double-tap-to-zoom.
  }

  function movePointer(rawEvent) {
    if (!drag) return;
    if (activePointers.size > 1) return;
    const p = gesturePoint(rawEvent);
    if (p.id !== drag.id) return;

    const dx = p.x - drag.x;
    const dy = p.y - drag.y;

    if (!drag.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      drag.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';

      if (drag.axis === 'y') {
        // Swiping down minimizes the viewer, YouTube-style. Upward swipes are
        // not ours: release the pointer and let the browser have it.
        if (dy <= 0) {
          releaseCapture();
          drag = null;
          return;
        }
        drag.minimize = true;
        root.style.transition = 'none';
        root.style.transformOrigin = '50% 100%';
        if (drag.isPointer && !drag.captured) {
          drag.captured = true;
          try {
            pager.setPointerCapture(drag.id);
          } catch {
            /* capture is best-effort */
          }
        }
      } else if (drag.isPointer && !drag.captured) {
        // Horizontal: this is now a page turn, so take ownership of the pointer.
        drag.captured = true;
        try {
          pager.setPointerCapture(drag.id);
        } catch {
          /* capture is best-effort */
        }
      }
    }

    lastDragMoveAt = Date.now();

    if (drag.axis === 'y') {
      if (!drag.minimize) return;
      drag.offset = Math.max(0, dy);
      applyMinimize(drag.offset);
      return;
    }
    if (drag.axis !== 'x') return;

    // On the first post, a rightward swipe dismisses the viewer instead of
    // paging. Move the whole sheet with the pointer so it feels native.
    if (index === 0 && dx > 0) {
      drag.offset = dx;
      root.classList.add('is-dragging');
      root.style.transform = `translate3d(${dx}px, 0, 0)`;
      root.style.opacity = String(Math.max(0.35, 1 - dx / Math.max(1, window.innerWidth)));
      return;
    }

    // Resist dragging past the ends, like a native gallery.
    let offset = dx;
    const atEnd = index >= list.length - 1 && dx < 0;
    if (atEnd) offset = dx * 0.32;

    drag.offset = offset;
    dragOffset = offset;
    pager.classList.remove('is-animating');
    pager.classList.add('is-dragging');
    layout({ animate: false });
  }

  function releaseCapture() {
    if (!drag || !drag.isPointer) return;
    try {
      if (pager.hasPointerCapture(drag.id)) pager.releasePointerCapture(drag.id);
    } catch {
      /* ignore */
    }
  }

  function endPointer(rawEvent) {
    if (!drag) return;
    if (rawEvent) {
      const p = gesturePoint(rawEvent);
      if (p.id !== drag.id) return;
    }
    const state = drag;
    const dx = state.offset;
    const elapsed = Date.now() - state.time;
    const width = pager.clientWidth || window.innerWidth || 1;
    const wasDismissing = root.classList.contains('is-dragging');

    // Vertical pull-down: minimize when it went far or fast enough,
    // otherwise spring back into place.
    if (state.axis === 'y' && state.minimize) {
      releaseCapture();
      drag = null;
      pager.classList.remove('is-dragging');
      const dy = state.offset;
      const velocityY = dy / Math.max(1, elapsed);
      if (dy > MINIMIZE_DISTANCE || (dy > 80 && velocityY > MINIMIZE_VELOCITY)) minimizeOut();
      else resetMinimize({ animate: true });
      return;
    }

    releaseCapture();
    drag = null;
    dragOffset = 0;
    pager.classList.remove('is-dragging');

    // Treat a fast flick as a deliberate page turn even if it was short.
    const velocity = Math.abs(dx) / Math.max(1, elapsed);
    const passed = Math.abs(dx) > width * 0.22 || (Math.abs(dx) > 28 && velocity > 0.45);

    if (wasDismissing) {
      root.classList.remove('is-dragging');
      root.style.transition = 'transform .22s ease, opacity .22s ease';
      if (passed && state.index === 0 && dx > 0) {
        close();
        return;
      }
      root.style.transform = '';
      root.style.opacity = '';
      setTimeout(() => {
        root.style.transition = '';
      }, 240);
      return;
    }

    if (!passed) {
      layout({ animate: true });
      return;
    }

    if (dx < 0 && state.index < list.length - 1) {
      setIndex(state.index + 1, { animate: true });
    } else if (dx > 0 && state.index > 0) {
      setIndex(state.index - 1, { animate: true });
    } else {
      layout({ animate: true });
    }
  }

  function cancelPointer(event) {
    if (!drag || (event && event.pointerId !== drag.id)) return;
    const wasMinimize = drag.axis === 'y' && drag.minimize;
    releaseCapture();
    drag = null;
    dragOffset = 0;
    pager.classList.remove('is-dragging');
    root.classList.remove('is-dragging');
    if (wasMinimize) {
      resetMinimize({ animate: true });
      return;
    }
    root.style.transform = '';
    root.style.opacity = '';
    layout({ animate: true });
  }

  // Viewport changes only need a relayout: positions are expressed in
  // percentages of the slide width, so they stay correct across any resize.
  const onViewportChange = () => {
    if (closed) return;
    layout({ animate: false });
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
    if (now - lastDragMoveAt < 400) {
      lastTap = 0;
      return;
    }
    if (now - lastTap < 320) toggleChrome();
    lastTap = now;
  });

  // Swipe-right-from-first-slide dismisses, mirroring the OS back gesture.
  // Pointer events are the primary path; the mouse pair is the documented
  // compatibility mapping and covers environments that only synthesise those.
  pager.addEventListener('pointerdown', beginPointer);
  pager.addEventListener('pointermove', movePointer);
  pager.addEventListener('pointerup', endPointer);
  pager.addEventListener('pointercancel', cancelPointer);
  const untrackPointer = (event) => {
    if (typeof event.pointerId === 'number') activePointers.delete(event.pointerId);
  };
  // Window-level so a contact that ends outside the pager cannot leave a
  // phantom finger behind and block every later gesture.
  window.addEventListener('pointerup', untrackPointer);
  window.addEventListener('pointercancel', untrackPointer);

  pager.addEventListener('mousedown', beginPointer);
  // mousemove/up on the document so a drag that leaves the pager still ends
  // cleanly instead of leaving a stuck gesture.
  document.addEventListener('mousemove', movePointer);
  document.addEventListener('mouseup', endPointer);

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

function openDetails(post, tab = 'info') {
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

      function select(name) {
        for (const btn of tabs.children) btn.classList.toggle('active', btn === (name === 'info' ? infoTab : commentsTab));
        clear(content);
        if (name === 'info') content.append(renderInfo(post));
        else content.append(renderComments(post));
      }
      select(tab);
    },
  });
}

export function renderInfo(post) {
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
              onclick: () => app.navigate({ name: 'search', params: { q: tag } }),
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
            onclick: () => app.navigate({ name: 'pool', params: { id: poolId } }),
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
  // Commenting needs an account. Keep reading comments available, but do not
  // show a composer that can only fail.
  if (hasCredentials()) {
    wrap.append(composer);
  } else {
    wrap.append(
      el(
        'div',
        { class: 'composer' },
        el(
          'button',
          { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => app.navigate({ name: 'settings' }) },
          'Log in to comment'
        )
      )
    );
  }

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
