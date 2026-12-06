// Hashing a receipt's UPI reference for the duplicate check (#29).
//
// A UTR/RRN is only 12 digits, so a plain SHA-256 of it can be reversed by
// trying all 10^12 values. Each group instead has its own random key
// (groups/{gid}/keys/receipts, readable by members only), and the reference
// is saved as HMAC-SHA256(key, ref). Members could still work it out with the
// key, but nobody else can, and the same receipt can't be matched across groups.

/** A receipt key: 32 random bytes, base64 */
export const isReceiptKey = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(v);

export function newReceiptKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes));
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

/** HMAC-SHA256 of a message with a base64 key, as hex */
export async function hmacHex(key: string, message: string): Promise<string> {
  const raw = Uint8Array.from(atob(key), c => c.charCodeAt(0));
  const hmacKey = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', hmacKey, new TextEncoder().encode(message)));
}

/** What is saved on the expense: HMAC-SHA256 of the reference with the group's key, hex */
export const receiptRefHash = (key: string, ref: string): Promise<string> => hmacHex(key, `upi:${ref}`);
