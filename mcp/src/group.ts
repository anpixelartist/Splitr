// Loads a group the way the web app does (src/context/GroupContext.tsx) and
// works out names, balances and the "who pays whom" plan with the app's own
// code, so the connector's numbers always match what people see in Splitr.

import type { Expense, Group, SettlementRecord } from '../../src/types';
import { calculateBalances, calculateSettlements, isSettled } from '../../src/lib/settlement';
import { applyClaims, resolveId, groupPeople } from '../../src/lib/claims';
import { ledger } from '../../src/lib/ledger';
import { DEFAULT_CURRENCY, currencyDigits, formatMoney } from '../../src/lib/money';
import type { Doc, Firestore } from './firestore';

export type GroupData = {
  group: Group;
  /** Claims already resolved, newest first (like the app's context) */
  expenses: Expense[];
  settlements: SettlementRecord[];
};

const byNewest = (a: { createdAt: string }, b: { createdAt: string }) =>
  new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();

/**
 * Text that group members typed (names, descriptions) goes to the assistant:
 * keep it to one line without control characters, and cap its length, so it
 * reads as data and can't pose as part of the tool's own answer.
 */
export const memberText = (s: unknown, max: number): string =>
  typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';

const cleanMap = (m: unknown) => Object.fromEntries(
  Object.entries((m ?? {}) as Record<string, unknown>).map(([k, v]) => [k, memberText(v, 80)]));

const asGroup = (d: Doc & { id: string }) => ({
  ...d,
  id: d.id,
  name: memberText(d.name, 80),
  memberNames: cleanMap(d.memberNames),
  participants: Array.isArray(d.participants)
    ? (d.participants as { id: string; name: unknown }[]).map(p => ({ ...p, name: memberText(p.name, 80) }))
    : d.participants,
}) as unknown as Group;

/** Groups I'm a member of (the only list query firestore.rules allows). */
export async function listMyGroups(db: Firestore, uid: string): Promise<Group[]> {
  const docs = await db.whereArrayContains('groups', 'members', uid);
  return docs.map(asGroup).sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadGroupData(db: Firestore, group: Group): Promise<GroupData> {
  const [exp, sett] = await Promise.all([
    db.list(`groups/${group.id}/expenses`),
    db.list(`groups/${group.id}/settlements`),
  ]);
  // Timestamps already arrive as milliseconds (see firestore.ts), matching
  // the app's readExpense/readSettlement.
  const expenses = (exp as unknown as Expense[])
    .map(e => ({ ...e, description: memberText(e.description, 200) }))
    .sort(byNewest);
  const settlements = (sett as unknown as SettlementRecord[]).sort(byNewest);
  const resolved = applyClaims(expenses, settlements, group.claims);
  return { group, ...resolved };
}

export const currencyOf = (g: Group) => g.currency ?? DEFAULT_CURRENCY;
export const digitsOf = (g: Group) => currencyDigits(currencyOf(g));
export const moneyIn = (g: Group) => (n: number) => formatMoney(n, currencyOf(g));

export const adminsOf = (g: Group): string[] =>
  g.admins && g.admins.length > 0 ? g.admins : g.createdBy ? [g.createdBy] : [];

/**
 * Everyone who can be part of an expense right now: members, plus
 * name-only participants nobody has claimed (same as getUsersInGroup).
 */
export function peopleIn(g: Group, uid: string, myName?: string): { id: string; name: string }[] {
  const { members: uids, unclaimed } = groupPeople(g);
  const members = uids.map(m => ({
    id: m,
    name: (m === uid && myName) || g.memberNames?.[m] || `Member ${m.substring(0, 4)}`,
  }));
  return [...members, ...unclaimed];
}

/** A display name for any id, including claimed placeholders and people who left. */
export function nameOf(g: Group, rawId: string, uid: string, myName?: string): string {
  const id = resolveId(g.claims, rawId);
  if (id === uid && myName) return myName;
  return g.memberNames?.[id]
    ?? g.participants?.find(p => p.id === id)?.name
    ?? 'Former member';
}

/** "you" for the signed-in user, their name for everyone else. */
export const namer = (g: Group, uid: string) => (id: string) =>
  resolveId(g.claims, id) === uid ? 'you' : nameOf(g, id, uid);

/**
 * Balances and the settle-up plan from what counts (src/lib/ledger.ts, the
 * same checks as the app): `status` says what each payment means now, and
 * `ignored` lists expenses Splitr couldn't have saved.
 */
export function summarize(data: GroupData, now = Date.now()) {
  const counted = ledger(data.group, data.expenses, data.settlements, now);
  const pending = data.settlements.filter(r => counted.status.get(r.id) === 'pending');
  const balances = calculateBalances(counted.expenses, counted.payments);
  const plan = calculateSettlements(balances);
  return { balances, plan, pending, status: counted.status, expenses: counted.expenses, ignored: counted.ignoredExpenses };
}

export const myNet = (balances: ReturnType<typeof calculateBalances>, uid: string) =>
  balances[uid]?.netBalance ?? 0;

export { isSettled };

// ─── Finding things by name ──────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Best matches for `query` among `items`: an exact id or name wins outright,
 * then names that contain the query (or the other way round), then names
 * sharing every word of the query. Returns all equally good matches.
 */
export function fuzzyFind<T>(items: T[], query: string, key: (t: T) => { id: string; name: string }): T[] {
  const q = norm(query);
  if (!q) return [];
  const exactId = items.filter(t => key(t).id.toLowerCase() === query.trim().toLowerCase());
  if (exactId.length) return exactId;
  const tiers: ((name: string) => boolean)[] = [
    n => n === q,
    n => n.startsWith(q),
    n => n.includes(q) || (n.length >= 3 && q.includes(n)),
    n => q.split(' ').every(w => n.split(' ').some(nw => nw.startsWith(w))),
  ];
  for (const test of tiers) {
    const hits = items.filter(t => test(norm(key(t).name)));
    if (hits.length) return hits;
  }
  return [];
}

export class UserFacingError extends Error {}

/** One group from a name or code, or a clear question back when it's ambiguous. */
export function pickGroup(groups: Group[], query: string): Group {
  if (groups.length === 0) throw new UserFacingError('You are not in any Splitr groups yet.');
  const hits = fuzzyFind(groups, query, g => ({ id: g.id, name: g.name }));
  if (hits.length === 1) return hits[0];
  const all = groups.map(g => `"${g.name}" (${g.id})`).join(', ');
  if (hits.length === 0) throw new UserFacingError(`No group matches "${query}". Your groups: ${all}.`);
  throw new UserFacingError(
    `"${query}" matches more than one group: ${hits.map(g => `"${g.name}" (${g.id})`).join(', ')}. Which one? You can pass the code.`,
  );
}

const ME = new Set(['me', 'i', 'myself', 'you', 'self']);

/** One person in the group from a name ("me" is the signed-in user), or a clear question back. */
export function pickPerson(people: { id: string; name: string }[], query: string, uid: string): { id: string; name: string } {
  const q = query.trim().toLowerCase();
  if (ME.has(q)) {
    const me = people.find(p => p.id === uid);
    if (me) return me;
  }
  const hits = fuzzyFind(people, query, p => p);
  if (hits.length === 1) return hits[0];
  const all = people.map(p => p.name).join(', ');
  if (hits.length === 0) throw new UserFacingError(`Nobody called "${query}" is in this group. People: ${all}.`);
  throw new UserFacingError(`"${query}" could be ${hits.map(p => p.name).join(' or ')}. Which one?`);
}
