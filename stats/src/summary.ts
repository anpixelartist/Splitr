// GET /api/summary?range=today|7d|30d|90d&site=all|web|app|android

import { aggregateSelects, DIMS } from './aggregate';
import { utcDay } from './visitor';

const DAY = 86_400_000;
export const RANGES: Record<string, number> = { today: 1, '7d': 7, '30d': 30, '90d': 90 };
export const SITE_FILTERS = ['all', 'web', 'app', 'android'];

export interface Window { from: string; to: string }

/** The last `days` UTC days up to today, and the same length just before it */
export function windows(days: number, now = Date.now()): { cur: Window; prev: Window } {
  const to = utcDay(now);
  const from = utcDay(now - (days - 1) * DAY);
  return {
    cur: { from, to },
    prev: { from: utcDay(now - (2 * days - 1) * DAY), to: utcDay(now - days * DAY) },
  };
}

// Rolled-up days from `daily`, plus not-yet-rolled days computed from `events`.
// ?1 from, ?2 to, ?3 site filter.
const D = `WITH d AS (
  SELECT day, site, event, dim, key, n, visitors FROM daily
    WHERE day BETWEEN ?1 AND ?2 AND (?3 = 'all' OR site = ?3)
  UNION ALL
  ${aggregateSelects(`day BETWEEN ?1 AND ?2 AND (?3 = 'all' OR site = ?3) AND day NOT IN (SELECT day FROM rolled)`).join('\n  UNION ALL\n  ')}
)`;

interface TotalRow { event: string; n: number; v: number }
export interface Totals { visitors: number; views: number; opens: number; downloads: number }

export const toTotals = (rows: TotalRow[]): Totals => {
  const get = (e: string) => rows.find((r) => r.event === e);
  return { visitors: get('*')?.v ?? 0, views: get('view')?.n ?? 0, opens: get('open')?.n ?? 0, downloads: get('download')?.n ?? 0 };
};

export interface Row { key: string; n: number; v: number }

export async function summary(db: D1Database, range: string, site: string, now = Date.now()) {
  const days = RANGES[range] ?? 7;
  const { cur, prev } = windows(days, now);
  const totalsSql = `${D} SELECT event, SUM(n) AS n, SUM(visitors) AS v FROM d WHERE dim = 'total' GROUP BY event`;
  const [curT, prevT, series, dims, sites, live] = await db.batch([
    db.prepare(totalsSql).bind(cur.from, cur.to, site),
    db.prepare(totalsSql).bind(prev.from, prev.to, site),
    db.prepare(`${D} SELECT day, event, SUM(n) AS n, SUM(visitors) AS v FROM d WHERE dim = 'total' GROUP BY day, event ORDER BY day`).bind(cur.from, cur.to, site),
    db.prepare(`${D} SELECT dim, key, SUM(n) AS n, SUM(visitors) AS v FROM d
      WHERE (event = '*' AND dim IN (${DIMS.map((d) => `'${d}'`).join(', ')})) OR (event = 'view' AND dim = 'path')
      GROUP BY dim, key ORDER BY n DESC`).bind(cur.from, cur.to, site),
    db.prepare(`${D} SELECT site AS key, SUM(n) AS n, SUM(visitors) AS v FROM d WHERE dim = 'total' AND event = '*' GROUP BY site ORDER BY v DESC`).bind(cur.from, cur.to, site),
    db.prepare(`SELECT COUNT(DISTINCT visitor) AS v FROM events WHERE ts > ? AND (? = 'all' OR site = ?)`).bind(now - 5 * 60_000, site, site),
  ]);

  // Every day in the window, zeros included, for the chart
  const byDay = new Map<string, { day: string; visitors: number; views: number; opens: number }>();
  for (let i = days - 1; i >= 0; i--) {
    const day = utcDay(now - i * DAY);
    byDay.set(day, { day, visitors: 0, views: 0, opens: 0 });
  }
  for (const r of series.results as { day: string; event: string; n: number; v: number }[]) {
    const p = byDay.get(r.day);
    if (!p) continue;
    if (r.event === '*') p.visitors = r.v;
    if (r.event === 'view') p.views = r.n;
    if (r.event === 'open') p.opens = r.n;
  }

  const breakdown: Record<string, Row[]> = { path: [], ...Object.fromEntries(DIMS.map((d) => [d, []])) };
  for (const r of dims.results as { dim: string; key: string; n: number; v: number }[]) {
    const list = breakdown[r.dim];
    if (list && list.length < 15) list.push({ key: r.key, n: r.n, v: r.v });
  }

  return {
    range: days > 1 ? range : 'today', site, from: cur.from, to: cur.to,
    totals: toTotals(curT.results as TotalRow[]),
    previous: toTotals(prevT.results as TotalRow[]),
    live: (live.results[0] as { v: number } | undefined)?.v ?? 0,
    series: [...byDay.values()],
    breakdown,
    sites: sites.results as Row[],
  };
}
