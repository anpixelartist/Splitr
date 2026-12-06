import { clearSession, makeSession, same, signedIn } from './auth';
import { collect, corsHeaders } from './collect';
import { dashboardPage, loginPage } from './dashboard';
import type { Env } from './env';
import { rollup } from './rollup';
import { RANGES, SITE_FILTERS, summary } from './summary';

const html = (body: string, status = 200, extra: Record<string, string> = {}) => new Response(body, {
  status,
  headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extra,
  },
});

const redirect = (to: string, cookie?: string) => new Response(null, {
  status: 303, headers: { Location: to, ...(cookie ? { 'Set-Cookie': cookie } : {}) },
});

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/e') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request.headers.get('Origin'), env) });
      if (request.method === 'POST') return collect(request, env);
      return new Response(null, { status: 405 });
    }

    if (pathname === '/login' && request.method === 'POST') {
      const ip = request.headers.get('CF-Connecting-IP') ?? '';
      const { success } = await env.RATE_LIMITER.limit({ key: `login:${ip}` });
      if (!success) return html(loginPage('Too many tries. Wait a minute.'), 429);
      if (!env.DASH_PASSWORD || !env.SESSION_KEY) return html(loginPage('The dashboard password isn’t set up yet.'), 503);
      const form = await request.formData();
      const ok = await same(String(form.get('password') ?? ''), env.DASH_PASSWORD);
      if (!ok) return html(loginPage('Wrong password.'), 401);
      return redirect('/', await makeSession(env.SESSION_KEY));
    }
    if (pathname === '/logout' && request.method === 'POST') return redirect('/', clearSession);

    const authed = await signedIn(request, env.SESSION_KEY);

    if (pathname === '/api/summary') {
      if (!authed) return Response.json({ error: 'sign in' }, { status: 401 });
      const range = url.searchParams.get('range') ?? '7d';
      const site = url.searchParams.get('site') ?? 'all';
      if (!(range in RANGES) || !SITE_FILTERS.includes(site)) return Response.json({ error: 'bad range or site' }, { status: 400 });
      return Response.json(await summary(env.DB, range, site), { headers: { 'Cache-Control': 'no-store' } });
    }

    if (pathname === '/') return html(authed ? dashboardPage() : loginPage());
    if (pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n');
    return new Response('Not found', { status: 404 });
  },

  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(rollup(env.DB));
  },
} satisfies ExportedHandler<Env>;
