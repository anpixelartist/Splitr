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

// ─── A photo you choose ──────────────────────────────────────────────────────
// Shrunk on the phone to a small square and kept in your own profile
// (users/{uid}.photo, which only you can read or write), so there's no
// upload service and nothing to pay for. firestore.rules check the same shape.

/** Side of a chosen photo, in pixels: sharp in a 56 px circle, a few KB */
export const PHOTO_PX = 96;
/** Largest stored photo (characters of its data URL); firestore.rules allow the same */
export const MAX_PHOTO_CHARS = 30_000;

const STORED_PHOTO = /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

/** A photo as Splitr stores it: a small WebP or JPEG data URL */
export const isStoredPhoto = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= MAX_PHOTO_CHARS && STORED_PHOTO.test(v);

/**
 * The picture, cropped to a centred square and shrunk to PHOTO_PX, at low
 * quality. Decoded only through canvas, so only real images get through.
 */
export async function shrinkPhoto(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PHOTO_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, PHOTO_PX, PHOTO_PX);
  bitmap.close();
  // WebP where the browser can make it, else JPEG; lower the quality until it fits
  for (const quality of [0.6, 0.45, 0.3]) {
    let url = canvas.toDataURL('image/webp', quality);
    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', quality);
    if (isStoredPhoto(url)) return url;
  }
  throw new Error('Photo too large');
}
