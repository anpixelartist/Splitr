// Nightly: fold every finished day's raw events into `daily`, then drop raw
// events after 7 days and salts after a day.

import { aggregateSelects } from './aggregate';
import { utcDay } from './visitor';

const DAY = 86_400_000;

export async function rollup(db: D1Database, now = Date.now()): Promise<string[]> {
  const today = utcDay(now);
  const { results } = await db.prepare(
    'SELECT DISTINCT day FROM events WHERE day < ? AND day NOT IN (SELECT day FROM rolled) ORDER BY day',
  ).bind(today).all<{ day: string }>();
  const days = results.map((r) => r.day);
  for (const day of days) {
    await db.batch([
      db.prepare('DELETE FROM daily WHERE day = ?').bind(day),
      ...aggregateSelects('day = ?1').map((sel) =>
        db.prepare(`INSERT INTO daily (day, site, event, dim, key, n, visitors) ${sel}`).bind(day)),
      db.prepare('INSERT OR IGNORE INTO rolled (day) VALUES (?)').bind(day),
    ]);
  }
  await db.batch([
    db.prepare('DELETE FROM events WHERE day < ? AND day IN (SELECT day FROM rolled)').bind(utcDay(now - 7 * DAY)),
    db.prepare('DELETE FROM salts WHERE day < ?').bind(today),
  ]);
  return days;
}
