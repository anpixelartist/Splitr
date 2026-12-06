// Visit counts for Splitr Stats (stats/): which screen, which platform, and
// the referring site. Ids are stripped from paths, so no group id leaves the
// phone. Off in local-only mode, in development and in tests, and whenever
// VITE_STATS_URL isn't set (forks send nothing).

import { inAndroidApp } from './platform';

const URL_ = import.meta.env.VITE_STATS_URL as string | undefined;
const ON = Boolean(URL_)
  && Boolean(import.meta.env.VITE_FIREBASE_API_KEY && import.meta.env.VITE_FIREBASE_PROJECT_ID)
  && import.meta.env.PROD;

export type StatsEvent = 'open' | 'view';

/** /group/AbC123 → /group; anything after the first segment goes */
export const statsPath = (pathname: string): string => {
  const first = pathname.split('/').filter(Boolean)[0];
  return first ? `/${first}` : '/';
};

let referrerSent = false;

export function track(event: StatsEvent, pathname = window.location.pathname): void {
  if (!ON) return;
  try {
    // The referring site only matters for the first event of a visit
    const r = referrerSent ? '' : document.referrer;
    referrerSent = true;
    const body = JSON.stringify({ s: inAndroidApp() ? 'android' : 'app', e: event, p: statsPath(pathname), r });
    navigator.sendBeacon?.(`${URL_}/e`, body);
  } catch { /* never let counting break the app */ }
}
