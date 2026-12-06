import { describe, expect, it } from 'vitest';
import { rollup } from '../src/rollup';
import { summary, windows } from '../src/summary';
import { utcDay } from '../src/visitor';
import { memoryD1 } from './d1';

const NOW = Date.UTC(2026, 11, 6, 12);
const DAY = 86_400_000;

async function seed(db: D1Database) {
  const add = (ago: number, site: string, event: string, path: string, visitor: string, extra: Partial<Record<string, string>> = {}) =>
    db.prepare('INSERT INTO events (ts, day, site, event, path, ref, country, device, os, browser, visitor) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(NOW - ago * DAY, utcDay(NOW - ago * DAY), site, event, path, extra.ref ?? '', extra.country ?? 'IN', extra.device ?? 'mobile', 'Android', 'Chrome', visitor).run();
  // Two days ago: 2 visitors on the website, one downloads the APK
  await add(2, 'web', 'view', '/', 'a', { ref: 'google.com' });
  await add(2, 'web', 'view', '/support', 'a', { ref: 'google.com' });
  await add(2, 'web', 'view', '/', 'b', { country: 'US', device: 'desktop' });
  await add(2, 'web', 'download', '/download/splitr.apk', 'a');
  // Today: one app user, one website visitor
  await add(0, 'app', 'open', '/', 'c');
  await add(0, 'app', 'view', '/group', 'c');
  await add(0, 'web', 'view', '/', 'd');
  // 10 days ago, for the previous 7-day window
  await add(10, 'web', 'view', '/', 'z');
}

describe('windows', () => {
  it('covers the last N days and the N before', () => {
    expect(windows(7, NOW)).toEqual({ cur: { from: '2026-11-30', to: '2026-12-06' }, prev: { from: '2026-11-23', to: '2026-11-29' } });
    expect(windows(1, NOW)).toEqual({ cur: { from: '2026-12-06', to: '2026-12-06' }, prev: { from: '2026-12-05', to: '2026-12-05' } });
  });
});

describe('summary', () => {
  it('adds rolled-up days and today live, with the same answer before and after the roll-up', async () => {
    const db = memoryD1();
    await seed(db);
    const before = await summary(db, '7d', 'all', NOW);
    expect(await rollup(db, NOW)).toEqual(['2026-11-26', '2026-12-04']);
    const after = await summary(db, '7d', 'all', NOW);
    expect(after.totals).toEqual(before.totals);
    expect(after.breakdown).toEqual(before.breakdown);

    expect(after.totals).toEqual({ visitors: 4, views: 5, opens: 1, downloads: 1 });
    expect(after.previous).toEqual({ visitors: 1, views: 1, opens: 0, downloads: 0 });
    expect(after.series).toHaveLength(7);
    expect(after.series.find((p) => p.day === '2026-12-04')).toEqual({ day: '2026-12-04', visitors: 2, views: 3, opens: 0 });
    expect(after.breakdown.path[0]).toEqual({ key: '/', n: 3, v: 3 });
    expect(after.breakdown.ref.find((r) => r.key === 'google.com')).toEqual({ key: 'google.com', n: 2, v: 1 });
    expect(after.breakdown.country.map((r) => r.key).sort()).toEqual(['IN', 'US']);
    expect(after.sites.map((r) => r.key).sort()).toEqual(['app', 'web']);
  });

  it('filters by site and counts who is online now', async () => {
    const db = memoryD1();
    await seed(db);
    const app = await summary(db, 'today', 'app', NOW);
    expect(app.totals).toEqual({ visitors: 1, views: 1, opens: 1, downloads: 0 });
    expect(app.live).toBe(1);
  });

  it('deletes old raw events and salts but keeps the totals', async () => {
    const db = memoryD1();
    await seed(db);
    await db.prepare("INSERT INTO salts (day, salt) VALUES ('2026-12-01', 'x')").run();
    await rollup(db, NOW);
    const left = (await db.prepare('SELECT day FROM events').all<{ day: string }>()).results.map((r) => r.day);
    expect(left).not.toContain('2026-11-26');
    expect((await db.prepare('SELECT * FROM salts').all()).results).toHaveLength(0);
    expect((await summary(db, '30d', 'all', NOW)).totals.visitors).toBe(5);
  });
});
