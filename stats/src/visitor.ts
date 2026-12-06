// A visitor id that can't follow anyone: SHA-256 of a random salt for the UTC
// day + IP + User-Agent. The salt changes every day and is deleted after it,
// so ids can't be linked across days or turned back into an IP.

export const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function visitorId(salt: string, ip: string, ua: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}|${ip}|${ua}`);
  return hex(await crypto.subtle.digest('SHA-256', data)).slice(0, 16);
}

let cached: { day: string; salt: string } | null = null;

/** Today's salt: made once by whichever request comes first, then shared through D1 */
export async function saltFor(db: D1Database, day: string): Promise<string> {
  if (cached?.day === day) return cached.salt;
  const fresh = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
  await db.prepare('INSERT OR IGNORE INTO salts (day, salt) VALUES (?, ?)').bind(day, fresh).run();
  const row = await db.prepare('SELECT salt FROM salts WHERE day = ?').bind(day).first<{ salt: string }>();
  const salt = row?.salt ?? fresh;
  cached = { day, salt };
  return salt;
}
