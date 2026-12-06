import { describe, expect, it } from 'vitest';
import { makeSession, same, signedIn } from '../src/auth';
import worker from '../src/index';
import type { Env } from '../src/env';
import { memoryD1 } from './d1';

const KEY = 'test-session-key';
const withCookie = (cookie: string) => new Request('https://stats/', { headers: { Cookie: cookie.split(';')[0] } });

describe('auth', () => {
  it('accepts its own cookie until it expires', async () => {
    const now = Date.UTC(2026, 11, 6);
    const c = await makeSession(KEY, now);
    expect(await signedIn(withCookie(c), KEY, now + 1000)).toBe(true);
    expect(await signedIn(withCookie(c), KEY, now + 31 * 86_400_000)).toBe(false);
    expect(await signedIn(withCookie(c), 'other-key', now)).toBe(false);
    expect(await signedIn(withCookie(c.replace(/\.(.)/, '.x')), KEY, now)).toBe(false);
  });
  it('compares passwords', async () => {
    expect(await same('pw', 'pw')).toBe(true);
    expect(await same('pw', 'pw2')).toBe(false);
  });
  it('keeps the numbers behind sign-in', async () => {
    const env: Env = { DB: memoryD1(), RATE_LIMITER: { limit: async () => ({ success: true }) } as unknown as RateLimit, ORIGINS: '', DASH_PASSWORD: 'pw', SESSION_KEY: KEY };
    expect((await worker.fetch(new Request('https://stats/api/summary'), env)).status).toBe(401);
    const login = (pw: string) => worker.fetch(new Request('https://stats/login', { method: 'POST', body: new URLSearchParams({ password: pw }) }), env);
    expect((await login('wrong')).status).toBe(401);
    const ok = await login('pw');
    expect(ok.status).toBe(303);
    const cookie = ok.headers.get('Set-Cookie')!;
    const res = await worker.fetch(new Request('https://stats/api/summary?range=7d&site=all', { headers: { Cookie: cookie.split(';')[0] } }), env);
    expect(res.status).toBe(200);
    expect((await res.json() as { totals: unknown }).totals).toEqual({ visitors: 0, views: 0, opens: 0, downloads: 0 });
  });
});
