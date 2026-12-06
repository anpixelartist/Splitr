// The same breakdowns serve the nightly roll-up and today's live numbers.
// One SELECT (D1 allows only a few UNION terms per query) yielding
// (day, site, event, dim, key, n, visitors) for:
//   - every event's total, and the total over all events ('*')
//   - referrer, country, device, OS and browser over all events
//   - pages, over views only

export const DIMS = ['ref', 'country', 'device', 'os', 'browser'] as const;

const PLAN = JSON.stringify([
  { ev: 'each', dim: 'total' },
  { ev: '*', dim: 'total' },
  ...DIMS.map((dim) => ({ ev: '*', dim })),
  { ev: 'view', dim: 'path' },
]);

/** One SELECT over `events` limited by `where` (SQL using events' columns) */
export function aggregateSelect(where: string): string {
  const ev = "json_extract(j.value, '$.ev')";
  const dim = "json_extract(j.value, '$.dim')";
  const keyCase = `CASE ${dim} ${[...DIMS, 'path'].map((d) => `WHEN '${d}' THEN e.${d}`).join(' ')} ELSE '' END`;
  return `SELECT e.day, e.site, CASE ${ev} WHEN 'each' THEN e.event ELSE ${ev} END AS event, ${dim} AS dim, ${keyCase} AS key,
    COUNT(*) AS n, COUNT(DISTINCT e.visitor) AS visitors
    FROM events e, json_each('${PLAN}') j
    WHERE (${where}) AND (${ev} <> 'view' OR e.event = 'view')
    GROUP BY e.day, e.site, 3, 4, 5`;
}
