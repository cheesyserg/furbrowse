// History-integrated overlay stack.
//
// Every overlay (viewer, sheet, dialog) pushes one browser history entry when
// it opens. That way the OS/browser back gesture — notably iOS Safari's edge
// swipe — closes the topmost overlay instead of leaving the app. Programmatic
// closes go through history.back() as well, so the stack never drifts.

const stack = [];

function readDepth() {
  const state = window.history.state;
  return state && typeof state.furbrowseModal === 'number' ? state.furbrowseModal : 0;
}

/**
 * Register an overlay. `entry.destroy` must tear down the DOM and must not
 * touch history (that is handled here).
 */
export function openModal(entry) {
  let resolveClosed;
  const closed = new Promise((resolve) => {
    resolveClosed = resolve;
  });

  const record = {
    destroy() {
      try {
        entry.destroy();
      } finally {
        resolveClosed();
      }
    },
    closed,
  };

  try {
    window.history.pushState({ ...(window.history.state || {}), furbrowseModal: stack.length + 1 }, '');
  } catch {
    // pushState can throw in exotic sandboxes; the overlay still works and
    // requestClose falls back to a direct teardown.
  }

  stack.push(record);

  return {
    close() {
      requestClose(record);
    },
    closed,
  };
}

/** @returns {'closed'|'pending'|'gone'} */
function requestClose(record) {
  const index = stack.indexOf(record);
  if (index === -1) return 'gone';

  if (index !== stack.length - 1) {
    // Out-of-order close: tear down without touching history.
    stack.splice(index, 1);
    record.destroy();
    return 'closed';
  }

  if (readDepth() > 0) {
    // Let the browser pop the entry it pushed; popstate finalizes the close.
    window.history.back();
    return 'pending';
  }

  stack.pop();
  record.destroy();
  return 'closed';
}

/**
 * Reconcile the overlay stack with the current history state. Called on every
 * popstate/hashchange so back gestures and the back button close overlays.
 */
export function syncModals() {
  const depth = readDepth();
  let closedAny = false;
  while (stack.length > depth) {
    const record = stack.pop();
    try {
      record.destroy();
    } catch {
      /* keep unwinding */
    }
    closedAny = true;
  }
  return closedAny;
}

export function modalCount() {
  return stack.length;
}

/**
 * Make sure the history stack still has one entry per open overlay.
 *
 * Entering fullscreen (or some WebView navigations) can consume a history
 * entry behind our back. When that happens the back gesture pops an entry that
 * is no longer ours, and the overlay never closes. Re-push to restore the
 * one-entry-per-overlay invariant.
 */
export function rearmModals() {
  if (!stack.length) return false;
  const depth = readDepth();
  if (depth >= stack.length) return false;
  try {
    window.history.pushState(
      { ...(window.history.state || {}), furbrowseModal: stack.length },
      ''
    );
    return true;
  } catch {
    return false;
  }
}

export function closeTopModal() {
  const record = stack[stack.length - 1];
  if (record) requestClose(record);
}

/** Close every overlay, newest first, waiting for each teardown. */
export async function closeAllModals() {
  while (stack.length) {
    const record = stack[stack.length - 1];
    const status = requestClose(record);
    if (status === 'pending') {
      await Promise.race([record.closed, new Promise((r) => setTimeout(r, 400))]);
      // Safety net: if history did not cooperate, force it closed.
      const still = stack.indexOf(record);
      if (still !== -1) {
        stack.splice(still, 1);
        record.destroy();
      }
    }
  }
}
