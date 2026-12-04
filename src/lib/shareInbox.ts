// Receipts shared to Splitr from another app (Web Share Target). The service
// worker (src/sw.ts) puts the share here and the /share page reads it once and
// deletes it. It stays in this phone's Cache Storage only; nothing is uploaded.
// See docs/upi-capture/vision.md §6–7.

/** Build-time feature flag: VITE_UPI_SHARE=1 */
export const SHARE_ENABLED = import.meta.env.VITE_UPI_SHARE === '1';

export const SHARE_CACHE = 'share-inbox-v1';
/** Shared receipts bigger than this are dropped */
export const MAX_SHARE_BYTES = 10 * 1024 * 1024;
export const MAX_SHARE_TEXT = 1000;

export type ImageKind = 'png' | 'jpeg' | 'webp';

/** The image type from the file's first bytes. Apps mislabel it, so the label is ignored. */
export function sniffImage(head: Uint8Array): ImageKind | undefined {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => head[i + k] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'jpeg';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'webp'; // RIFF....WEBP
  return undefined;
}

export interface ShareMeta {
  title?: string;
  text?: string;
  fileName?: string;
  /** Set when an image was kept */
  image?: ImageKind;
  /** Why a shared file was not kept */
  rejected?: 'type' | 'size';
  /** ms */
  sharedAt: number;
}

/** A share id is a UUID made by the service worker; nothing else is accepted */
export const isShareId = (id: string | null): id is string =>
  !!id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);

export const shareKeys = (id: string) => ({ meta: `/share-inbox/${id}/meta`, file: `/share-inbox/${id}/file` });

const clip = (v: FormDataEntryValue | null) =>
  typeof v === 'string' && v.trim() ? v.slice(0, MAX_SHARE_TEXT) : undefined;

/**
 * Service worker side: keep one share (dropping any older one) and return its id.
 * The image is kept only if its bytes say PNG, JPEG or WebP and it's at most 10 MB.
 */
export async function storeShare(form: FormData, cache: Cache, id: string, now: number): Promise<void> {
  for (const old of await cache.keys()) await cache.delete(old);

  const meta: ShareMeta = { title: clip(form.get('title')), text: clip(form.get('text')), sharedAt: now };
  const file = form.get('receipt');
  if (file instanceof Blob && file.size > 0) {
    meta.fileName = 'name' in file && typeof file.name === 'string' ? file.name.slice(0, 200) : undefined;
    if (file.size > MAX_SHARE_BYTES) meta.rejected = 'size';
    else {
      const kind = sniffImage(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
      if (!kind) meta.rejected = 'type';
      else {
        meta.image = kind;
        await cache.put(shareKeys(id).file, new Response(file, { headers: { 'Content-Type': `image/${kind}` } }));
      }
    }
  }
  await cache.put(shareKeys(id).meta, new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }));
}

/** Page side: the share and its image (if any). Returns undefined when it's gone. */
export async function readShare(id: string): Promise<{ meta: ShareMeta; image?: Blob } | undefined> {
  if (!isShareId(id) || typeof caches === 'undefined') return undefined;
  const cache = await caches.open(SHARE_CACHE);
  const metaRes = await cache.match(shareKeys(id).meta);
  if (!metaRes) return undefined;
  const meta = (await metaRes.json()) as ShareMeta;
  const imageRes = meta.image ? await cache.match(shareKeys(id).file) : undefined;
  return { meta, image: imageRes ? await imageRes.blob() : undefined };
}

/** Delete everything that was shared. Called as soon as the receipt has been read. */
export async function clearShares(): Promise<void> {
  if (typeof caches !== 'undefined') await caches.delete(SHARE_CACHE);
}
