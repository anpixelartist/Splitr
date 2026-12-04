import { describe, it, expect } from 'vitest';
import { sniffImage, storeShare, isShareId, shareKeys, MAX_SHARE_BYTES, MAX_SHARE_TEXT, type ShareMeta } from './shareInbox';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0];
const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50];

/** Just enough of the Cache API */
class MemoryCache {
  store = new Map<string, Response>();
  async keys() { return [...this.store.keys()].map(k => new Request(`https://x${k}`)); }
  async delete(r: Request | string) { return this.store.delete(typeof r === 'string' ? r : new URL(r.url).pathname); }
  async put(k: string, res: Response) { this.store.set(k, res); }
}

const ID = '123e4567-e89b-42d3-a456-426614174000';
const share = async (fields: Record<string, string | Blob>, cache = new MemoryCache()) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  await storeShare(form, cache as unknown as Cache, ID, 1000);
  const meta = (await cache.store.get(shareKeys(ID).meta)!.json()) as ShareMeta;
  return { meta, cache };
};

describe('sniffImage', () => {
  it('knows PNG, JPEG and WebP by their bytes', () => {
    expect(sniffImage(new Uint8Array(PNG))).toBe('png');
    expect(sniffImage(new Uint8Array(JPEG))).toBe('jpeg');
    expect(sniffImage(new Uint8Array(WEBP))).toBe('webp');
  });
  it('rejects everything else', () => {
    expect(sniffImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeUndefined();
    expect(sniffImage(new TextEncoder().encode('%PDF-1.7'))).toBeUndefined();
    expect(sniffImage(new Uint8Array([]))).toBeUndefined();
  });
});

describe('storeShare', () => {
  it('keeps an image by its bytes, whatever its label', async () => {
    // PhonePe labels a PNG as JPEG
    const { meta, cache } = await share({ receipt: new File([new Uint8Array(PNG)], 'r.jpg', { type: 'image/jpeg' }), text: 'promo' });
    expect(meta).toEqual({ text: 'promo', fileName: 'r.jpg', image: 'png', sharedAt: 1000 });
    expect(cache.store.get(shareKeys(ID).file)!.headers.get('Content-Type')).toBe('image/png');
  });

  it('drops files that are not images', async () => {
    const { meta, cache } = await share({ receipt: new File(['<svg onload=alert(1)>'], 'x.png', { type: 'image/png' }) });
    expect(meta.rejected).toBe('type');
    expect(meta.image).toBeUndefined();
    expect(cache.store.has(shareKeys(ID).file)).toBe(false);
  });

  it('drops files over 10 MB without reading them', async () => {
    const big = new File([new Uint8Array(PNG), new Uint8Array(MAX_SHARE_BYTES)], 'big.png');
    const { meta, cache } = await share({ receipt: big });
    expect(meta.rejected).toBe('size');
    expect(cache.store.has(shareKeys(ID).file)).toBe(false);
  });

  it('keeps only the latest share, and text-only shares work', async () => {
    const cache = new MemoryCache();
    await cache.put('/share-inbox/old/meta', new Response('{}'));
    const { meta } = await share({ text: 'Hey, I paid ₹200.00 to Shop using paytm.' }, cache);
    expect(meta.text).toContain('paytm');
    expect([...cache.store.keys()]).toEqual([shareKeys(ID).meta]);
  });

  it('cuts long text', async () => {
    const { meta } = await share({ text: 'x'.repeat(5000), title: '  ' });
    expect(meta.text).toHaveLength(MAX_SHARE_TEXT);
    expect(meta.title).toBeUndefined();
  });
});

describe('isShareId', () => {
  it('accepts only UUIDs', () => {
    expect(isShareId(ID)).toBe(true);
    expect(isShareId('../meta')).toBe(false);
    expect(isShareId(null)).toBe(false);
  });
});
