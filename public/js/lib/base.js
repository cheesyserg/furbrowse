// All state is namespaced per deployment path so that multiple GitHub Pages
// projects on the same `username.github.io` origin do not share storage.
const BASE = new URL('.', document.baseURI).pathname || '/';

export function scopeKey(key) {
  return `furbrowse:${BASE}:${key}`;
}

export function scopeUrl(relative) {
  return new URL(relative, document.baseURI).href;
}
