// Where Splitr is running, for the pay sheet: the Splitr Android app (a
// Trusted Web Activity around this site, android/), Android's browser, an
// iPhone, or a computer.

/** The Android app's package (android/app/build.gradle.kts applicationId) */
export const ANDROID_APP_ID = 'money.splitr.app';
const KEY = 'splitr_android_app';

/**
 * Call once at start-up. The app opens the site with ?source=android-app and
 * Chrome reports it as the referrer; either way this tab remembers it. Chrome
 * shares storage with the app, so it's kept per tab, not in localStorage.
 */
export function noteAndroidApp(): void {
  try {
    const url = new URL(window.location.href);
    const fromApp = url.searchParams.get('source') === 'android-app'
      || document.referrer.startsWith(`android-app://${ANDROID_APP_ID}`);
    if (fromApp) sessionStorage.setItem(KEY, '1');
    if (url.searchParams.has('source')) {
      url.searchParams.delete('source');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
  } catch { /* storage blocked: the browser flow still works */ }
}

export const inAndroidApp = (): boolean => {
  try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; }
};

const ua = () => (typeof navigator === 'undefined' ? '' : navigator.userAgent);
export const isAndroid = (): boolean => /Android/i.test(ua());
/** iPhone or iPad (iPads report themselves as a Mac with a touch screen) */
export const isIOS = (): boolean =>
  /iPad|iPhone|iPod/.test(ua()) || (/Macintosh/.test(ua()) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);

/**
 * Hands a payment to the Android app's pay screen (PayActivity), which saves
 * the QR to Photos and lists the UPI apps on the phone. The UPI app itself is
 * opened with nothing filled in.
 */
export const androidAppPayLink = (upiLink: string): string =>
  `intent://pay?upi=${encodeURIComponent(upiLink)}#Intent;scheme=splitr-pay;package=${ANDROID_APP_ID};end`;
