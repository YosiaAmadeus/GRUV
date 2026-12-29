/** Browser-only helpers to tell how the app is being run (installed window, iPhone, ...). */

export const noopSubscribe = () => () => {};

export function subscribeDisplayMode(onChange: () => void) {
  const query = window.matchMedia("(display-mode: standalone)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** True when GRUV runs as an installed app (its own window), not in a browser tab. */
export const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const isIosDevice = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * Android browsers that add GRUV as a plain shortcut (a small framed icon, the name under the logo on the splash) where Chrome
 * installs a full app. Samsung Internet can also darken GRUV's colors with its own dark mode.
 */
export const isAndroidShortcutBrowser = () => /Android/.test(navigator.userAgent) && /SamsungBrowser|Firefox\//.test(navigator.userAgent);

/** A link that opens this page in Chrome on Android. Without Chrome, Android offers it in the Play Store. */
export const openInChromeUrl = () => `intent://${location.host}${location.pathname}#Intent;scheme=https;package=com.android.chrome;end`;
