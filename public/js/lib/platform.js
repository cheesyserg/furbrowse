const PLATFORM_KEY = 'furbrowse:platform';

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
