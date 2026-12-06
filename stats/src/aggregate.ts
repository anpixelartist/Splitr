// The same breakdowns serve the nightly roll-up and today's live numbers.
// Each SELECT yields (day, site, event, dim, key, n, visitors).

export const DIMS = ['ref', 'country', 'device', 'os', 'browser'] as const;

/** SELECTs over `events` limited by `where` (SQL using events' columns) */
export function aggregateSelects(where: string): string[] {
  const cols = 'COUNT(*), COUNT(DISTINCT visitor)';
  return [
    `SELECT day, site, event, 'total', '', ${cols} FROM events WHERE ${where} GROUP BY day, site, event`,
    `SELECT day, site, '*', 'total', '', ${cols} FROM events WHERE ${where} GROUP BY day, site`,
    ...DIMS.map((d) => `SELECT day, site, '*', '${d}', ${d}, ${cols} FROM events WHERE ${where} GROUP BY day, site, ${d}`),
    `SELECT day, site, 'view', 'path', path, ${cols} FROM events WHERE (${where}) AND event = 'view' GROUP BY day, site, path`,
  ];
}
