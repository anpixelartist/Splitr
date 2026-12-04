import type { Group, GroupActivity } from '../types';

// ─── Group activity: unread badges, the home list's order and its search ─────
//
// Each new expense or payment bumps `group.activity.n` (see GroupContext). My
// profile keeps `seen[groupId]`: the `n` I last saw. The difference is the
// badge, as in a chat app. What I added myself is never unread.

export const ACTIVITY_KINDS = ['expense', 'payment'] as const;

/** The most one write may add to the counter (firestore.rules allow the same) */
export const MAX_ACTIVITY_STEP = 50;

/** Firestore Timestamps (or numbers from the local cache) as milliseconds */
const toMillis = (v: unknown): number | undefined =>
  v && typeof (v as { toMillis?: unknown }).toMillis === 'function'
    ? (v as { toMillis: () => number }).toMillis()
    : typeof v === 'number' && Number.isFinite(v) ? v : undefined;

/** The activity field as stored, or undefined when it's missing or malformed */
export function readActivity(raw: unknown): GroupActivity | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const a = raw as Record<string, unknown>;
  const at = toMillis(a.at);
  if (typeof a.n !== 'number' || !Number.isInteger(a.n) || a.n < 0) return undefined;
  if (typeof a.by !== 'string' || at === undefined) return undefined;
  if (!(ACTIVITY_KINDS as readonly unknown[]).includes(a.kind)) return undefined;
  return { n: a.n, at, by: a.by, kind: a.kind as GroupActivity['kind'] };
}

/** A group doc's data as the app keeps it: activity read, timestamps as ms */
export function readGroup(data: Record<string, unknown>, id: string): Group {
  const { activity, ...rest } = data;
  const a = readActivity(activity);
  return { ...(rest as unknown as Group), id, ...(a ? { activity: a } : {}) };
}

/** How many expenses and payments others added since I last looked */
export function unreadCount(group: Pick<Group, 'id' | 'activity'>, uid: string | undefined, seen: Record<string, number>): number {
  const a = group.activity;
  if (!a || !uid || a.by === uid) return 0;
  const last = seen[group.id];
  if (last === undefined) return 0; // a group I haven't seen yet starts read (see seenUpdates)
  return Math.max(0, a.n - last);
}

/**
 * `seen` entries to write without opening anything:
 * - a group with no entry yet starts as read (at its current count, or 0 when
 *   nothing was added yet), so joining a busy group or updating the app
 *   doesn't light up every badge at once, while the first expense in a quiet
 *   group still shows as new;
 * - when the latest activity is my own, I've clearly seen the group.
 */
export function seenUpdates(groups: Pick<Group, 'id' | 'activity'>[], uid: string, seen: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const g of groups) {
    const a = g.activity;
    const last = seen[g.id];
    if (!a) {
      if (last === undefined) out[g.id] = 0;
      continue;
    }
    if (last === undefined || (a.by === uid && last < a.n)) out[g.id] = a.n;
  }
  return out;
}

/** Badge text: chat apps stop counting at 99 */
export const badgeText = (n: number) => (n > 99 ? '99+' : String(n));

/** The short line under a group's name: who did what, never the details */
export function activityLine(group: Pick<Group, 'activity' | 'memberNames'>, uid: string | undefined): string | null {
  const a = group.activity;
  if (!a) return null;
  const what = a.kind === 'payment' ? 'recorded a payment' : 'added an expense';
  if (a.by === uid) return `You ${what}`;
  const first = group.memberNames?.[a.by]?.trim().split(/\s+/)[0];
  return `${first || 'Someone'} ${what}`;
}

/** "2:14 pm" today, "Yesterday", "Mon" this week, then "12 Nov", "12 Nov 24" */
export function formatWhen(at: number, now: number, locale?: string): string {
  const d = new Date(at);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const dayStart = new Date(d);
  dayStart.setHours(0, 0, 0, 0);
  // Calendar days, not 24h periods (rounding absorbs daylight-saving shifts)
  const daysAgo = Math.round((today.getTime() - dayStart.getTime()) / 86_400_000);
  if (daysAgo <= 0) return d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  if (daysAgo === 1) return 'Yesterday';
  if (daysAgo < 7) return d.toLocaleDateString(locale, { weekday: 'short' });
  if (d.getFullYear() === today.getFullYear()) return d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: '2-digit' });
}

// ─── Order: pinned first, then the groups I use most ─────────────────────────

const createdMs = (g: Pick<Group, 'createdAt'>) => {
  const t = Date.parse(g.createdAt);
  return Number.isNaN(t) ? 0 : t;
};

/**
 * Pinned groups in pin order (newest pin first), then the rest by how much I
 * use them (`scores`, see lib/groupUse.ts), then by latest activity, then newest.
 */
export function arrangeGroups<G extends Pick<Group, 'id' | 'name' | 'createdAt' | 'activity'>>(
  groups: G[],
  pinned: string[],
  scores: Record<string, number>,
): { pinned: G[]; rest: G[] } {
  const byId = new Map(groups.map(g => [g.id, g]));
  const pinnedGroups = [...new Set(pinned)].map(id => byId.get(id)).filter((g): g is G => !!g);
  const pinnedIds = new Set(pinnedGroups.map(g => g.id));
  const lastTouched = (g: G) => Math.max(g.activity?.at ?? 0, createdMs(g));
  const rest = groups
    .filter(g => !pinnedIds.has(g.id))
    .sort((a, b) =>
      (scores[b.id] ?? 0) - (scores[a.id] ?? 0)
      || lastTouched(b) - lastTouched(a)
      || a.name.localeCompare(b.name));
  return { pinned: pinnedGroups, rest };
}

// ─── Search ──────────────────────────────────────────────────────────────────

/** Lower case, accents and extra spaces dropped: "Café  Crew" → "cafe crew" */
export const normalizeSearch = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Matches the start of words, as chat apps do: every word typed must begin a
 * word of the group's name or of someone in it ("riy goa" finds Riya's Goa
 * trip, "neha" doesn't find Sneha). The exact group code matches too.
 */
export function matchesSearch(group: Pick<Group, 'id' | 'name'>, people: string[], query: string): boolean {
  const q = normalizeSearch(query);
  if (!q) return true;
  if (group.id.toLowerCase() === q.replace(/[\s-]/g, '')) return true;
  const words = [group.name, ...people].flatMap(s => normalizeSearch(s).split(/[^\p{L}\p{N}]+/u)).filter(Boolean);
  return q.split(/[^\p{L}\p{N}]+/u).filter(Boolean).every(t => words.some(w => w.startsWith(t)));
}
