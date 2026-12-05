const PLATFORM_KEY = 'furbrowse:platform';

/** iPhone/iPad/iPod, including iPadOS reporting a desktop Mac UA. */
export function isIOS() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
}

export function isAndroid() {
  return /Android/i.test(navigator.userAgent || '');
}

/**
 * True when running as an installed app rather than a browser tab.
 * Installed iOS web apps run without Safari's toolbars, which is the only
 * way to get a true fullscreen experience on iPhone.
 */
export function isStandalone() {
  if (navigator.standalone === true) return true; // iOS Safari
  return window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches;
}

/**
 * Whether the standard Fullscreen API can put an arbitrary element on screen.
 *
 * iPhone Safari does NOT support this. Only <video> can go fullscreen there,
 * via the non-standard webkitEnterFullscreen(). This has been an open WebKit
 * request for years and is still unresolved as of iOS 27.
 * See https://bugs.webkit.org/show_bug.cgi?id=206854
 */
export function canElementFullscreen() {
  if (typeof document === 'undefined') return false;
  if (document.fullscreenEnabled === false) return false;
  if (typeof Element === 'undefined' || typeof Element.prototype.requestFullscreen !== 'function') {
    return false;
  }
  return true;
}

/**
 * Heuristic desktop detection. Touch-first devices (including iPads in
 * "desktop" mode and touch laptops) are treated as mobile so we never nag
 * someone who is already using a touch screen.
 */
export function detectDesktop() {
  const ua = navigator.userAgent || '';
  const uaDataMobile = navigator.userAgentData && navigator.userAgentData.mobile;
  const isMobileUa =
    /Android|iPhone|iPad|iPod|Mobile|Windows Phone|BlackBerry|Opera Mini|IEMobile/i.test(ua);
  const isIPadOSDesktop = /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;

  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const noHover = window.matchMedia('(hover: none)').matches;
  const touchCapable = navigator.maxTouchPoints > 0;

  if (uaDataMobile === true) return false;
  if (isMobileUa || isIPadOSDesktop) return false;
  // A fine pointer with hover and no touch is a mouse-and-keyboard desktop.
  if (touchCapable || coarsePointer || noHover) return false;
  return true;
}

/** Remember the user's choice so the notice appears at most once. */
export function hasAcknowledgedDesktop() {
  try {
    return localStorage.getItem(PLATFORM_KEY) === 'ack';
  } catch {
    return false;
  }
}

export function acknowledgeDesktop() {
  try {
    localStorage.setItem(PLATFORM_KEY, 'ack');
  } catch {
    /* storage may be blocked; the notice simply reappears next visit */
  }
}
