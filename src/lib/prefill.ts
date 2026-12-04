// Prefilling Add Expense from a link (/add?amount=450&desc=Swiggy) and
// remembering which groups were used last, so the group picker can list them first.

import type { ExpenseSource } from '../types';

export interface Prefill {
  /** A positive amount with at most two decimals, as typed text ("450", "12.5") */
  amount?: string;
  description?: string;
  /** Set only by the share page (never read from a link), to catch the same receipt twice */
  source?: ExpenseSource;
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

/** Sorts groups so recently used ones come first; the rest keep their order */
export function byRecent<T extends { id: string }>(groups: T[], recent: string[] = recentGroupIds()): T[] {
  const rank = new Map(recent.map((id, i) => [id, i]));
  return groups
    .map((g, i) => ({ g, i }))
    .sort((a, b) => (rank.get(a.g.id) ?? Infinity) - (rank.get(b.g.id) ?? Infinity) || a.i - b.i)
    .map(x => x.g);
}
