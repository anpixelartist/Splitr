// POST /e: one event from the website or the app.
// Body (text/plain JSON, so sendBeacon needs no CORS preflight):
//   { s: 'web'|'app'|'android', e: 'view'|'open'|'download', p: '/path', r: 'https://referrer/…' }

import type { Env } from './env';
import { isBot, parseAgent } from './ua';
import { saltFor, utcDay, visitorId } from './visitor';

export const SITES = ['web', 'app', 'android'] as const;
export const EVENTS = ['view', 'open', 'download'] as const;

export interface Event {
  site: string; event: string; path: string; ref: string;
}

/** Path only (no query or fragment), ids left to the sender, at most 100 chars */
export const cleanPath = (p: unknown): string => {
  if (typeof p !== 'string' || !p.startsWith('/')) return '/';
  return p.split(/[?#]/)[0].slice(0, 100) || '/';
};

/** Referring site's host; '' for none, for our own pages, or anything unreadable */
export function refHost(r: unknown, own: string[]): string {
  if (typeof r !== 'string' || !r) return '';
  if (r.startsWith('android-app://')) return 'android-app';
  try {
    const host = new URL(r).hostname.replace(/^www\./, '');
    if (own.some((o) => new URL(o).hostname.replace(/^www\./, '') === host)) return '';
    return host.slice(0, 80);
  } catch { return ''; }
}

export function parseEvent(body: string, own: string[]): Event | null {
  let j: Record<string, unknown>;
  try { j = JSON.parse(body); } catch { return null; }
  if (!j || typeof j !== 'object') return null;
  if (!SITES.includes(j.s as never) || !EVENTS.includes(j.e as never)) return null;
  return { site: j.s as string, event: j.e as string, path: cleanPath(j.p), ref: refHost(j.r, own) };
}

export const origins = (env: Env): string[] => env.ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);

export function corsHeaders(origin: string | null, env: Env): Record<string, string> {
  if (!origin || !origins(env).includes(origin)) return {};
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
}

export async function collect(request: Request, env: Env, now = Date.now()): Promise<Response> {
  const origin = request.headers.get('Origin');
  const cors = corsHeaders(origin, env);
  if (!cors['Access-Control-Allow-Origin']) return new Response(null, { status: 403 });
  const ua = request.headers.get('User-Agent') ?? '';
  const ip = request.headers.get('CF-Connecting-IP') ?? '';
  if (isBot(ua)) return new Response(null, { status: 204, headers: cors });
  const { success } = await env.RATE_LIMITER.limit({ key: `e:${ip}` });
  if (!success) return new Response(null, { status: 429, headers: cors });

  const body = (await request.text()).slice(0, 2000);
  const ev = parseEvent(body, origins(env));
  if (!ev) return new Response(null, { status: 400, headers: cors });

  const day = utcDay(now);
  const visitor = await visitorId(await saltFor(env.DB, day), ip, ua);
  const { device, os, browser } = parseAgent(ua);
  const country = ((request as Request & { cf?: { country?: string } }).cf?.country ?? 'XX').slice(0, 2);
  await env.DB.prepare(
    'INSERT INTO events (ts, day, site, event, path, ref, country, device, os, browser, visitor) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(now, day, ev.site, ev.event, ev.path, ev.ref, country, device, os, browser, visitor).run();
  return new Response(null, { status: 204, headers: cors });
}
