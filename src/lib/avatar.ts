// The Google profile picture, small. Google serves it at whatever size the
// address asks for ("…=s96-c" is 96 px, cropped square), so a small avatar
// costs a few KB: nothing is uploaded or stored by Splitr.

/** Big enough for a sharp 40 px circle on a phone, and only a few KB */
export const AVATAR_PX = 64;

const isGooglePhoto = (url: URL) => url.protocol === 'https:' && /(^|\.)googleusercontent\.com$/.test(url.hostname);

/**
 * The same picture at `px` pixels, square. Anything that isn't a Google
 * profile picture over https gives null, so the app shows the initial instead.
 */
export function smallPhotoUrl(photoURL: string | null | undefined, px = AVATAR_PX): string | null {
  if (!photoURL) return null;
  let url: URL;
  try { url = new URL(photoURL); } catch { return null; }
  if (!isGooglePhoto(url)) return null;
  const size = `s${px}-c`;
  // Newer addresses end in "=s96-c" (or another option list after "=")
  if (/=[^/]*$/.test(url.pathname)) url.pathname = url.pathname.replace(/=[^/]*$/, `=${size}`);
  // Older ones carry the size as a path segment: ".../s96-c/photo.jpg"
  else if (/\/s\d+(-c)?\//.test(url.pathname)) url.pathname = url.pathname.replace(/\/s\d+(-c)?\//, `/${size}/`);
  else url.pathname += `=${size}`;
  return url.toString();
}
