// ─── How often I open each group ("frecency"), for the home list's order ─────
//
// Every visit adds 1 to a group's score, and scores halve every two weeks, so
// a group used daily this month outranks one used a lot last year. Kept per
// account on this device: it's only a sort order.

const HALF_LIFE_MS = 14 * 86_400_000;
const MAX_GROUPS = 200; // the least-used are dropped past this

/** Score `s` as of time `t` (ms); decays from there */
export type GroupUse = { s: number; t: number };
export type GroupUseMap = Record<string, GroupUse>;

const storeKey = (uid: string) => `splitr_group_use_${uid}`;

const decayed = (u: GroupUse, now: number) =>
  u.s * 0.5 ** (Math.max(0, now - u.t) / HALF_LIFE_MS);

const valid = (u: unknown): u is GroupUse =>
  !!u && typeof u === 'object'
  && Number.isFinite((u as GroupUse).s) && (u as GroupUse).s > 0
  && Number.isFinite((u as GroupUse).t);

const storage = (): Storage | null => {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
};

export function loadGroupUse(uid: string, store: Storage | null = storage()): GroupUseMap {
  try {
    const raw = JSON.parse(store?.getItem(storeKey(uid)) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, u]) => valid(u))) as GroupUseMap;
  } catch {
    return {};
  }
}

/** One more visit to `groupId` at `now` */
export function bumpGroupUse(map: GroupUseMap, groupId: string, now: number): GroupUseMap {
  const prev = map[groupId];
  const next = { ...map, [groupId]: { s: (prev ? decayed(prev, now) : 0) + 1, t: now } };
  const ids = Object.keys(next);
  if (ids.length <= MAX_GROUPS) return next;
  const keep = ids
    .sort((a, b) => decayed(next[b], now) - decayed(next[a], now))
    .slice(0, MAX_GROUPS);
  return Object.fromEntries(keep.map(id => [id, next[id]]));
}

export function recordGroupUse(uid: string, groupId: string, now = Date.now(), store: Storage | null = storage()) {
  if (!store) return;
  try {
    store.setItem(storeKey(uid), JSON.stringify(bumpGroupUse(loadGroupUse(uid, store), groupId, now)));
  } catch { /* storage full or blocked: only the order suffers */ }
}

/** Current scores, for sorting (lib/activity.ts arrangeGroups) */
export function groupUseScores(map: GroupUseMap, now: number): Record<string, number> {
  return Object.fromEntries(Object.entries(map).map(([id, u]) => [id, decayed(u, now)]));
}
