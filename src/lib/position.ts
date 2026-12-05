import type { Group } from '../types';
import { DEFAULT_CURRENCY } from './money';

// ─── Where I stand across all my groups, for the home screen ────────────────
//
// Expenses and payments are read per group, and only for the group that's
// open, so Home can't add them up without reading every group. Instead, each
// time a group is open, its result is kept here: my balance in it and how many
// payments wait for my OK, stamped with the group's activity counter (`n`).
// Home then reads nothing extra: a group whose counter still matches is
// counted; one that has moved on since (a friend added an expense) is left out
// and said so, rather than shown with an out-of-date amount.
//
// Kept per account on this device. Amounts never cross currencies.

/** What I knew about one group the last time I had it open */
export type GroupPosition = {
  /** My net balance, in the group's currency: positive = I am owed */
  b: number;
  /** Payments to me waiting for my OK */
  p: number;
  /** The group's activity counter when this was worked out */
  n: number;
};
export type PositionMap = Record<string, GroupPosition>;

/** Fired after a save, so an open Home page can refresh */
export const POSITIONS_CHANGED = 'splitr:positions';

const MAX_GROUPS = 200;
const storeKey = (uid: string) => `splitr_position_${uid}`;
const storage = (): Storage | null => {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
};

const valid = (p: unknown): p is GroupPosition =>
  !!p && typeof p === 'object'
  && Number.isFinite((p as GroupPosition).b)
  && Number.isInteger((p as GroupPosition).p) && (p as GroupPosition).p >= 0
  && Number.isInteger((p as GroupPosition).n) && (p as GroupPosition).n >= 0;

export function loadPositions(uid: string, store: Storage | null = storage()): PositionMap {
  try {
    const raw = JSON.parse(store?.getItem(storeKey(uid)) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, p]) => valid(p))) as PositionMap;
  } catch {
    return {};
  }
}

/** Keep (or, with null, forget) what I know about a group */
export function savePosition(uid: string, groupId: string, position: GroupPosition | null, store: Storage | null = storage()) {
  if (!store) return;
  try {
    const map = loadPositions(uid, store);
    const prev = map[groupId];
    if (position === null) {
      if (!prev) return;
      delete map[groupId];
    } else {
      if (prev && prev.b === position.b && prev.p === position.p && prev.n === position.n) return;
      map[groupId] = position;
    }
    const ids = Object.keys(map);
    if (ids.length > MAX_GROUPS) for (const id of ids.slice(0, ids.length - MAX_GROUPS)) delete map[id];
    store.setItem(storeKey(uid), JSON.stringify(map));
    window.dispatchEvent(new Event(POSITIONS_CHANGED));
  } catch { /* storage full or blocked: Home just shows less */ }
}

// ─── Adding up ───────────────────────────────────────────────────────────────

const cents = (n: number) => Math.round(n * 100);

export type CurrencyTotal = {
  currency: string;
  /** Net across groups in this currency: positive = owed to me */
  net: number;
  groups: number;
};

export type Glance = {
  /** One entry per currency that has any groups, the main one first. Never summed across currencies. */
  totals: CurrencyTotal[];
  /** Groups whose amounts are known and current */
  counted: number;
  /** Groups left out: never opened here, or changed since I last had them open */
  unknown: number;
  /** Groups with payments waiting for my OK */
  toConfirm: { id: string; name: string; count: number }[];
};

export const groupCurrency = (g: Pick<Group, 'currency'>) => g.currency || DEFAULT_CURRENCY;

export function glance(groups: Group[], positions: PositionMap): Glance {
  const byCurrency = new Map<string, { cents: number; groups: number }>();
  const toConfirm: Glance['toConfirm'] = [];
  let counted = 0;
  for (const g of groups) {
    const p = positions[g.id];
    if (!p || p.n !== (g.activity?.n ?? 0)) continue;
    counted++;
    const cur = groupCurrency(g);
    const t = byCurrency.get(cur) ?? { cents: 0, groups: 0 };
    t.cents += cents(p.b);
    t.groups++;
    byCurrency.set(cur, t);
    if (p.p > 0) toConfirm.push({ id: g.id, name: g.name, count: p.p });
  }
  // Currencies with something to settle come first, then the one with most
  // groups, then the larger amount
  const totals = [...byCurrency]
    .map(([currency, t]) => ({ currency, net: t.cents / 100, groups: t.groups }))
    .sort((a, b) => Number(a.net === 0) - Number(b.net === 0) || b.groups - a.groups || Math.abs(b.net) - Math.abs(a.net) || a.currency.localeCompare(b.currency));
  return { totals, counted, unknown: groups.length - counted, toConfirm };
}

// ─── Greeting ────────────────────────────────────────────────────────────────

export function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 22) return 'Good evening';
  return 'Hello';
}

/** "Asha Rao" → "Asha"; empty when there's nothing sensible to say */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';
