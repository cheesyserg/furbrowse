import { openModal } from './lib/modal.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/>',
  heart: '<path d="M12 20s-7-4.4-7-9.5A4 4 0 0 1 12 7a4 4 0 0 1 7 3.5C19 15.6 12 20 12 20Z"/>',
  'heart-fill': '<path fill="currentColor" stroke="none" d="M12 20s-7-4.4-7-9.5A4 4 0 0 1 12 7a4 4 0 0 1 7 3.5C19 15.6 12 20 12 20Z"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>',
  bookmark: '<path d="M6 4h12v17l-6-4-6 4V4Z"/>',
  'bookmark-fill': '<path fill="currentColor" stroke="none" d="M6 4h12v17l-6-4-6 4V4Z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.98 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.98a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15Z"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'arrow-left': '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  'arrow-up': '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  'arrow-down': '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  comment: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.2-.7L4 21l1.3-3.6A8.4 8.4 0 1 1 21 11.5Z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01"/>',
  tag: '<path d="M20.6 13.4 12 22l-9-9V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.2" fill="currentColor" stroke="none"/>',
  external: '<path d="M14 3h7v7"/><path d="M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>',
  check: '<path d="m5 12 5 5L20 6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 14h10l1-14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path fill="currentColor" stroke="none" d="M8 5v14l11-7-11-7Z"/>',
  pause: '<path fill="currentColor" stroke="none" d="M7 5h4v14H7zM13 5h4v14h-4z"/>',
  volume: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
  'volume-off': '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 9 5 6"/><path d="m21 9-5 6"/>',
  video: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m3 16 5-5 4 4 3-3 6 6"/>',
  star: '<path d="m12 3 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 20.9l1.1-6.5L2.6 9.8l6.5-.9L12 3Z"/>',
  shuffle: '<path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="M4 4l5 5"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8L3 5Z"/>',
  more: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1 0l-2 2a5 5 0 0 0 7.1 7.1l1.1-1.1"/>',
  edit: '<path d="M4 20h4L20 8l-4-4L4 16v4Z"/><path d="m14 6 4 4"/>',
  alert: '<path d="M12 3 2 21h20L12 3Z"/><path d="M12 10v5"/><path d="M12 18h.01"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  'log-out': '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6l8-3Z"/>',
  palette: '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="7.5" r="1" fill="currentColor" stroke="none"/><circle cx="16" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="14.5" r="1" fill="currentColor" stroke="none"/>',
  database: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  'zoom-in': '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/><path d="M11 8v6M8 11h6"/>',
  'zoom-out': '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/><path d="M8 11h6"/>',
  expand: '<path d="M8 3H3v5"/><path d="m3 3 6 6"/><path d="M16 3h5v5"/><path d="m21 3-6 6"/><path d="M8 21H3v-5"/><path d="m3 21 6-6"/><path d="M16 21h5v-5"/><path d="m21 21-6-6"/>',
  collapse: '<path d="M3 8h5V3"/><path d="m8 8-6-6"/><path d="M21 8h-5V3"/><path d="m16 8 6-6"/><path d="M3 16h5v5"/><path d="m8 16-6 6"/><path d="M21 16h-5v5"/><path d="m16 16 6 6"/>',
  dot: '<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
};

export function icon(name, size) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name] || ICONS.dot;
  if (size) {
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
  }
  return svg;
}

export function appendChildren(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) {
      appendChildren(node, child);
      continue;
    }
    if (child instanceof Node) node.append(child);
    else node.append(document.createTextNode(String(child)));
  }
}

export function el(tag, attrs = null, ...children) {
  const node = document.createElement(tag);
  if (attrs && typeof attrs === 'object') {
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key === 'text') node.textContent = value;
      else if (key === 'html') node.innerHTML = value; // trusted markup only
      else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (value === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }
  appendChildren(node, children);
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function formatCount(n) {
  const num = Number(n) || 0;
  if (Math.abs(num) >= 1e9) return (num / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
  if (Math.abs(num) >= 1e6) return (num / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (Math.abs(num) >= 1e4) return (num / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  if (Math.abs(num) >= 1e3) return (num / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(num);
}

export function timeAgo(value) {
  const date = value instanceof Date ? value : new Date(value);
  const t = date.getTime();
  if (!Number.isFinite(t)) return '';
  const diff = Math.max(0, Date.now() - t) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  if (diff < 86400 * 365) return `${Math.floor(diff / (86400 * 7))}w ago`;
  return `${Math.floor(diff / (86400 * 365))}y ago`;
}

export function debounce(fn, ms = 250) {
  let timer = null;
  const wrapped = (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, ms);
  };
  wrapped.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return wrapped;
}

export function ratingClass(rating) {
  return rating === 'e' ? 'rating-e' : rating === 'q' ? 'rating-q' : 'rating-s';
}

export function ratingName(rating) {
  return rating === 'e' ? 'Explicit' : rating === 'q' ? 'Questionable' : 'Safe';
}

/* ---------- Toasts ---------- */

export function toast(message, type = '', ms = 2600) {
  const host = document.getElementById('toasts');
  if (!host) return;
  const node = el('div', { class: 'toast' + (type ? ' ' + type : '') }, message);
  host.append(node);
  setTimeout(() => {
    node.style.transition = 'opacity .2s, transform .2s';
    node.style.opacity = '0';
    node.style.transform = 'translateY(6px)';
    setTimeout(() => node.remove(), 220);
  }, ms);
}

/* ---------- Sheets ---------- */

const openSheets = [];
let bodyLocks = 0;

export function lockBody() {
  bodyLocks++;
  document.body.style.overflow = 'hidden';
}

export function unlockBody() {
  bodyLocks = Math.max(0, bodyLocks - 1);
  if (!bodyLocks) document.body.style.overflow = '';
}

export function isSheetOpen() {
  return openSheets.length > 0;
}

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !openSheets.length) return;
  event.preventDefault();
  openSheets[openSheets.length - 1].requestClose();
});

export function openSheet({ title = '', body = null, center = false, className = '' } = {}) {
  const backdrop = el('div', { class: 'sheet-backdrop' + (center ? ' center' : '') });
  const sheet = el('div', { class: 'sheet ' + className });
  const grip = el('div', { class: 'sheet-grip' }, el('span'));
  const titleEl = el('h2', {}, title);
  const closeBtn = el('button', { class: 'iconbtn sm', 'aria-label': 'Close' }, icon('close'));
  const head = el('div', { class: 'sheet-head' }, titleEl, closeBtn);
  const bodyEl = el('div', { class: 'sheet-body' });
  sheet.append(grip, head, bodyEl);
  backdrop.append(sheet);

  let closed = false;
  let handle = null;

  // Actual DOM teardown; history is managed by the modal stack.
  function teardown() {
    if (closed) return;
    closed = true;
    const idx = openSheets.indexOf(controller);
    if (idx >= 0) openSheets.splice(idx, 1);
    backdrop.style.animation = 'fade .15s ease reverse';
    setTimeout(() => backdrop.remove(), 140);
    unlockBody();
  }

  const controller = {
    root: backdrop,
    sheet,
    body: bodyEl,
    close: () => {
      if (handle) handle.close();
      else teardown();
    },
    requestClose: () => {
      if (handle) handle.close();
      else teardown();
    },
    setTitle(value) {
      titleEl.textContent = value;
    },
  };

  closeBtn.addEventListener('click', () => controller.requestClose());
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) controller.requestClose();
  });

  if (typeof body === 'function') body(bodyEl, () => controller.requestClose());
  else if (body) bodyEl.append(body);

  document.getElementById('overlays').append(backdrop);
  openSheets.push(controller);
  lockBody();
  handle = openModal({ destroy: teardown });

  return controller;
}

export function confirmDialog({ title = 'Are you sure?', message = '', confirmText = 'Confirm', cancelText = 'Cancel', danger = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const sheet = openSheet({
      title,
      center: true,
      body(bodyEl, close) {
        bodyEl.classList.add('pad');
        bodyEl.append(el('p', { class: 'dim', style: { margin: '0 0 18px', fontSize: '14px' } }, message));
        const actions = el('div', { class: 'row', style: { gap: '10px' } });
        const cancel = el('button', { class: 'btn btn-ghost grow', onclick: () => finish(false, close) }, cancelText);
        const ok = el('button', { class: 'btn btn-primary grow' + (danger ? '' : ''), onclick: () => finish(true, close) }, confirmText);
        if (danger) ok.classList.add('btn-danger');
        actions.append(cancel, ok);
        bodyEl.append(actions);
        cancel.focus();
      },
    });
    function finish(value, close) {
      if (settled) return;
      settled = true;
      close();
      resolve(value);
    }
    const observer = new MutationObserver(() => {
      if (!document.body.contains(sheet.root) && !settled) {
        settled = true;
        observer.disconnect();
        resolve(false);
      }
    });
    observer.observe(document.getElementById('overlays'), { childList: true });
  });
}

export function promptDialog({ title = 'Enter a value', label = '', value = '', placeholder = '', confirmText = 'Save', multiline = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const input = multiline
      ? el('textarea', { placeholder, style: { minHeight: '90px' } })
      : el('input', { type: 'text', placeholder, value });
    if (multiline) input.value = value;
    const sheet = openSheet({
      title,
      center: true,
      body(bodyEl, close) {
        bodyEl.classList.add('pad');
        if (label) bodyEl.append(el('label', { class: 'dim', style: { display: 'block', marginBottom: '8px', fontSize: '13px' } }, label));
        bodyEl.append(el('div', { class: 'field', style: { paddingTop: '0' } }, input));
        const actions = el('div', { class: 'row', style: { gap: '10px' } });
        const cancel = el('button', { class: 'btn btn-ghost grow', onclick: () => finish(null, close) }, 'Cancel');
        const ok = el('button', { class: 'btn btn-primary grow', onclick: () => finish(input.value, close) }, confirmText);
        actions.append(cancel, ok);
        bodyEl.append(actions);
        setTimeout(() => input.focus(), 60);
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && !multiline) {
            event.preventDefault();
            finish(input.value, close);
          }
        });
      },
    });
    function finish(result, close) {
      if (settled) return;
      settled = true;
      close();
      resolve(result);
    }
    const observer = new MutationObserver(() => {
      if (!document.body.contains(sheet.root) && !settled) {
        settled = true;
        observer.disconnect();
        resolve(null);
      }
    });
    observer.observe(document.getElementById('overlays'), { childList: true });
  });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied to clipboard', 'success');
    return true;
  } catch {
    toast('Could not copy', 'error');
    return false;
  }
}
