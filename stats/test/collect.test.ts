import { beforeEach, describe, expect, it } from 'vitest';
import { cleanPath, collect, parseEvent, refHost } from '../src/collect';
import type { Env } from '../src/env';
import { visitorId } from '../src/visitor';
import { memoryD1 } from './d1';

const OWN = ['https://www.splitr.workers.dev', 'https://splitr-bills.web.app'];
const PHONE = 'Mozilla/5.0 (Linux; Android 14; moto g54 5G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
let env: Env;
let limited = false;

beforeEach(() => {
  limited = false;
  env = { DB: memoryD1(), RATE_LIMITER: { limit: async () => ({ success: !limited }) } as unknown as RateLimit, ORIGINS: OWN.join(',') };
});

const post = (body: unknown, origin = OWN[0], ua = PHONE, ip = '1.2.3.4') => {
  const req = new Request('https://stats/e', { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'User-Agent': ua, 'CF-Connecting-IP': ip } });
  Object.defineProperty(req, 'cf', { value: { country: 'IN' } });
  return req;
};
const rows = async () => (await env.DB.prepare('SELECT * FROM events').all<Record<string, string>>()).results;

describe('parsing', () => {
  it('keeps only the path', () => {
    expect(cleanPath('/support.html?x=1#faq')).toBe('/support.html');
    expect(cleanPath('https://evil/x')).toBe('/');
    expect(cleanPath(42)).toBe('/');
  });
  it('keeps the referring host, not our own', () => {
    expect(refHost('https://www.google.com/search?q=splitr', OWN)).toBe('google.com');
    expect(refHost('https://splitr-bills.web.app/group/abc', OWN)).toBe('');
    expect(refHost('android-app://com.google.android.gm/', OWN)).toBe('android-app');
    expect(refHost('not a url', OWN)).toBe('');
  });
  it('rejects unknown sites and events', () => {
    expect(parseEvent('{"s":"web","e":"view","p":"/"}', OWN)).toEqual({ site: 'web', event: 'view', path: '/', ref: '' });
    expect(parseEvent('{"s":"evil","e":"view"}', OWN)).toBeNull();
    expect(parseEvent('{"s":"web","e":"purchase"}', OWN)).toBeNull();
    expect(parseEvent('nope', OWN)).toBeNull();
  });
});

describe('collect', () => {
  it('stores an event with country, device and a hashed visitor, never the IP', async () => {
    const res = await collect(post({ s: 'web', e: 'view', p: '/', r: 'https://t.co/x' }), env);
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(OWN[0]);
    const [r] = await rows();
    expect(r).toMatchObject({ site: 'web', event: 'view', path: '/', ref: 't.co', country: 'IN', device: 'mobile', os: 'Android', browser: 'Chrome' });
    expect(r.visitor).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(r)).not.toContain('1.2.3.4');
  });
  it('refuses other sites', async () => {
    expect((await collect(post({ s: 'web', e: 'view' }, 'https://evil.example'), env)).status).toBe(403);
    expect(await rows()).toHaveLength(0);
  });
  it('ignores bots and rate-limited senders', async () => {
    expect((await collect(post({ s: 'web', e: 'view' }, OWN[0], 'Googlebot/2.1'), env)).status).toBe(204);
    limited = true;
    expect((await collect(post({ s: 'web', e: 'view' }), env)).status).toBe(429);
    expect(await rows()).toHaveLength(0);
  });
  it('gives the same person the same id all day, and a new one the next day', async () => {
    const day1 = Date.UTC(2026, 11, 6, 9);
    await collect(post({ s: 'web', e: 'view' }), env, day1);
    await collect(post({ s: 'web', e: 'view' }), env, day1 + 3_600_000);
    await collect(post({ s: 'web', e: 'view' }), env, day1 + 86_400_000);
    const ids = (await rows()).map((r) => r.visitor);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[0]);
  });
  it('hashes differ by salt', async () => {
    expect(await visitorId('a', 'ip', 'ua')).not.toBe(await visitorId('b', 'ip', 'ua'));
  });
});
