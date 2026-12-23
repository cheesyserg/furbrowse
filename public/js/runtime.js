// Shared runtime hooks. app.js fills these in after importing views, which
// avoids circular imports between the shell and the views.
export const app = {
  navigate() {},
  setHeader() {},
  refresh() {},
  openViewer() {},
  openPost() {},
  openSinglePost() {},
  deferredPrompt: null,
};
