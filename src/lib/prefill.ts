// Prefilling Add Expense from a link (/add?amount=450&desc=Swiggy) and
// remembering which groups were used last, so the group picker can list them first.

import type { SharedReceipt } from './receipts/handoff';

export interface Prefill {
  /** A positive amount with at most two decimals, as typed text ("450", "12.5") */
  amount?: string;
  description?: string;
  /** Set only by the share page (never read from a link), to catch the same receipt twice */
  receipt?: SharedReceipt;
}

/** Longest description the database accepts (firestore.rules validName) */
export const MAX_DESCRIPTION = 200;

// Money must be right or empty: anything that isn't a plain positive number is dropped
const AMOUNT = /^\d{1,9}(\.\d{1,2})?$/;

/** Reads amount and desc from a link. Anything doubtful is left out, never guessed. */
export function readPrefill(params: URLSearchParams): Prefill {
  const out: Prefill = {};
  const amount = params.get('amount')?.trim();
  if (amount && AMOUNT.test(amount) && Number(amount) > 0) out.amount = amount;
  const desc = params.get('desc')
    // eslint-disable-next-line no-control-regex
    ?.replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_DESCRIPTION);
  if (desc) out.description = desc;
  return out;
}

/** The prefill as query parameters, to pass it on to a group page */
export function prefillParams(p: Prefill): URLSearchParams {
  const q = new URLSearchParams({ add: '1' });
  if (p.amount) q.set('amount', p.amount);
  if (p.description) q.set('desc', p.description);
  return q;
}

const RECENT_KEY = 'splitr_recent_groups';
const RECENT_MAX = 20;

const storage = (): Storage | null => {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
};

/** Group ids, most recently opened first */
export function recentGroupIds(store: Storage | null = storage()): string[] {
  try {
    const list = JSON.parse(store?.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}

export function markGroupUsed(id: string, store: Storage | null = storage()): void {
  if (!store) return;
  const list = [id, ...recentGroupIds(store).filter(x => x !== id)].slice(0, RECENT_MAX);
  try { store.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* storage full or blocked: not worth failing over */ }
}

const USE_KEY = 'splitr_group_use';
/** A group's score halves every 30 days, so last month's trip fades behind this month's flat */
const HALF_LIFE = 30 * 24 * 60 * 60 * 1000;

type Use = Record<string, { score: number; at: number }>;

function readUse(store: Storage | null): Use {
  try {
    const raw = JSON.parse(store?.getItem(USE_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Use = {};
    for (const [id, v] of Object.entries(raw as Record<string, { score?: unknown; at?: unknown }>)) {
      if (typeof v?.score === 'number' && typeof v.at === 'number' && v.score > 0) out[id] = { score: v.score, at: v.at };
    }
    return out;
  } catch { return {}; }
}

const decayed = (u: { score: number; at: number }, now: number) => u.score * 0.5 ** (Math.max(0, now - u.at) / HALF_LIFE);

/** Counts an expense added to a group on this phone, for "most used" ordering */
export function markExpenseAdded(id: string, store: Storage | null = storage(), now = Date.now()): void {
  if (!store) return;
  const use = readUse(store);
  use[id] = { score: (use[id] ? decayed(use[id], now) : 0) + 1, at: now };
  // Keep the 20 highest, so the list can't grow forever
  const kept = Object.entries(use).sort((a, b) => decayed(b[1], now) - decayed(a[1], now)).slice(0, RECENT_MAX);
  try { store.setItem(USE_KEY, JSON.stringify(Object.fromEntries(kept))); } catch { /* not worth failing over */ }
}

/** How much each group has been used lately (expenses added on this phone, recent ones weigh more) */
export function groupUseScores(store: Storage | null = storage(), now = Date.now()): Map<string, number> {
  return new Map(Object.entries(readUse(store)).map(([id, u]) => [id, decayed(u, now)]));
}

/**
 * Sorts groups by use: the ones you add expenses to most (lately) first, then
 * the ones you opened most recently, then the rest in their usual order.
 */
export function byRecent<T extends { id: string }>(
  groups: T[],
  recent: string[] = recentGroupIds(),
  scores: Map<string, number> = groupUseScores(),
): T[] {
  const rank = new Map(recent.map((id, i) => [id, i]));
  return groups
    .map((g, i) => ({ g, i }))
    .sort((a, b) =>
      (scores.get(b.g.id) ?? 0) - (scores.get(a.g.id) ?? 0)
      || (rank.get(a.g.id) ?? Infinity) - (rank.get(b.g.id) ?? Infinity)
      || a.i - b.i)
    .map(x => x.g);
}

/**
 * The group a shared UPI receipt goes to unless the person picks another: the
 * most used rupee group, since the amount is in rupees. Falls back to the most
 * used group of any currency.
 */
export function defaultGroupFor<T extends { id: string; currency?: string }>(sorted: T[], defaultCurrency: string): T | undefined {
  return sorted.find(g => (g.currency ?? defaultCurrency) === 'INR') ?? sorted[0];
}
