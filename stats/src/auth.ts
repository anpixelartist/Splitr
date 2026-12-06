// Dashboard sign-in: one password (secret DASH_PASSWORD), then a signed cookie
// (HMAC-SHA256 with secret SESSION_KEY) that lasts 30 days.

const COOKIE = 'splitr_stats';
const TTL = 30 * 86_400_000;

const enc = new TextEncoder();
const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function sign(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}

/** Equal-time comparison of two strings (hashes both first so lengths don't leak) */
export async function same(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))));
  const ax = new Uint8Array(x), by = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < ax.length; i++) diff |= ax[i] ^ by[i];
  return diff === 0;
}

export async function makeSession(key: string, now = Date.now()): Promise<string> {
  const exp = String(now + TTL);
  return `${COOKIE}=${exp}.${await sign(key, exp)}; Path=/; Max-Age=${TTL / 1000}; HttpOnly; Secure; SameSite=Strict`;
}

export const clearSession = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

export async function signedIn(request: Request, key: string | undefined, now = Date.now()): Promise<boolean> {
  if (!key) return false;
  const raw = (request.headers.get('Cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  const [exp, mac] = (raw?.slice(COOKIE.length + 1) ?? '').split('.');
  if (!exp || !mac || !(Number(exp) > now)) return false;
  return same(mac, await sign(key, exp));
}
