import { EXPENSE_CATEGORIES, type CategorySource, type ExpenseCategory } from '../types';
import { normalizeSearch } from './activity';
import { expenseCategory } from './expenseFeed';
import { LABEL_ID_PATTERN } from './customLabels';
import type { CustomLabel } from '../types';

// ─── Remembering names and labels per place ──────────────────────────────────
//
// A receipt names the account holder ("RAMESH KUMAR"), not the place people
// know ("Chai – office canteen"). Per person, Splitr remembers the names and
// label they used for each place, and recommends them next time. Everything
// here is pure; lib/placeStore.ts keeps it in the user's own private data,
// under a key only they can compute (lib/receipts/key.ts hmacHex), so not even
// the database holds the stranger's UPI ID or name.

export const MAX_PLACE_NAMES = 8;
export const MAX_TYPED_NAMES = 50;
export const MAX_SUGGESTED_NAMES = 3;

/** One name used at a place */
export type PlaceName = {
  name: string;
  count: number;             // times it was used
  at: number;                // ms, last used
  amount: number;            // the amount of the last use
  label?: ExpenseCategory;   // the label it was last saved with (a custom label's base)
} & RememberedCustom;

/** A custom label chosen last time: only offered again in the group it belongs to */
export type RememberedCustom = { labelId?: string; labelGroup?: string };

/** What is remembered about one place */
export type Place = {
  names: PlaceName[];
  label?: ExpenseCategory;   // the label of the most recent use
  at: number;                // ms, last used
} & RememberedCustom;

/** A name typed on an expense, with its label */
export type TypedName = { name: string; label?: ExpenseCategory; at: number } & RememberedCustom;

/** The two fields kept next to `label` when it was a custom label; old documents have neither */
function parseCustom(d: { labelId?: unknown; labelGroup?: unknown }): RememberedCustom {
  return typeof d.labelId === 'string' && LABEL_ID_PATTERN.test(d.labelId)
    && typeof d.labelGroup === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(d.labelGroup)
    ? { labelId: d.labelId, labelGroup: d.labelGroup } : {};
}

const isCategory = (v: unknown): v is ExpenseCategory => EXPENSE_CATEGORIES.includes(v as ExpenseCategory);

/** Lower case, no accents or symbols, single spaces */
export const normalizeName = (s: string): string =>
  normalizeSearch(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** "RAMESH KUMAR" or "ramesh kumar" becomes "Ramesh Kumar"; a name with mixed case is left as it is */
export function tidyName(raw: string): string {
  const s = raw.replace(/\s+/g, ' ').trim();
  const hasLower = /\p{Ll}/u.test(s);
  const hasUpper = /\p{Lu}/u.test(s);
  if (!s || (hasLower && hasUpper)) return s;
  return s.replace(/\p{L}[\p{L}']*/gu, w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
}

// ─── Which place is it? ──────────────────────────────────────────────────────

export type PlaceId = {
  /** What is hashed: never stored */
  id: string;
  /** A UPI ID pins the place down. A look-alike name does not: it may only be offered as chips, never filled in. */
  strong: boolean;
};

/**
 * The place a receipt points to: its UPI ID when it shows one in full; a
 * masked ID ("*4821@ybl") together with the payee's name; else just the name.
 */
export function placeIdOf(r: { upiId?: string; payee?: string }): PlaceId | undefined {
  const name = r.payee ? normalizeName(r.payee) : '';
  const upi = r.upiId?.trim().toLowerCase();
  if (upi && /^[a-z0-9._-]{2,}@[a-z][a-z0-9.-]*$/.test(upi)) return { id: `upi:${upi}`, strong: true };
  if (upi && /^\*[a-z0-9]{3,}@[a-z][a-z0-9.-]*$/.test(upi) && name) return { id: `masked:${upi}|${name}`, strong: true };
  if (name) return { id: `name:${name}`, strong: false };
  return undefined;
}

// ─── Ranking ─────────────────────────────────────────────────────────────────

const DAY = 86_400_000;
const HALF_LIFE_DAYS = 45;

/** How recently and how often: each use counts, and halves in weight every 45 days */
export const frecency = (n: PlaceName, now: number): number =>
  n.count * 0.5 ** (Math.max(0, now - n.at) / DAY / HALF_LIFE_DAYS);

/** Best first: by frecency (in half-point steps, so near ties count as ties), then the amount closest to today's, then the most recent */
export function rankNames(names: PlaceName[], now: number, amount?: number): PlaceName[] {
  const gap = (n: PlaceName) => (amount && amount > 0 ? Math.abs(n.amount - amount) : 0);
  return [...names].sort((a, b) =>
    Math.round(frecency(b, now) * 2) - Math.round(frecency(a, now) * 2)
    || gap(a) - gap(b)
    || b.at - a.at);
}

export type Recommendation = {
  /** Fill the name and label in (only when the place is certain) */
  fill?: PlaceName;
  /** Other names to offer as chips */
  chips: PlaceName[];
};

export function recommend(place: Place | undefined, strong: boolean, now: number, amount?: number): Recommendation {
  const names = place?.names ?? [];
  if (names.length === 0) return { chips: [] };
  if (!strong) return { chips: rankNames(names, now, amount).slice(0, MAX_SUGGESTED_NAMES) };
  const fill = names.reduce((a, b) => (b.at > a.at ? b : a));
  return { fill, chips: rankNames(names.filter(n => n !== fill), now, amount).slice(0, MAX_SUGGESTED_NAMES) };
}

// ─── Learning ────────────────────────────────────────────────────────────────

/**
 * Remembers a name and label at a place. With `replacing`, an edit of an
 * earlier saved name: the old name loses the use, and a name that stays the
 * same only gets its label and amount updated, so editing never double counts.
 */
export function recordPlaceName(
  place: Place | undefined,
  use: { name: string; amount: number; label?: ExpenseCategory; now: number } & RememberedCustom,
  replacing?: string,
): Place {
  const key = normalizeName(use.name);
  let names = (place?.names ?? []).map(n => ({ ...n }));
  const same = replacing !== undefined && normalizeName(replacing) === key;
  if (replacing !== undefined && !same) {
    const old = names.find(n => normalizeName(n.name) === normalizeName(replacing));
    if (old) old.count -= 1;
    names = names.filter(n => n.count > 0);
  }
  const found = names.find(n => normalizeName(n.name) === key);
  if (found) {
    if (!same) found.count += 1;
    found.name = use.name; found.at = use.now; found.amount = use.amount;
    delete found.label; delete found.labelId; delete found.labelGroup;
    if (use.label) Object.assign(found, { label: use.label }, customOf(use));
  } else {
    names.push({ name: use.name, count: 1, at: use.now, amount: use.amount, ...(use.label ? { label: use.label, ...customOf(use) } : {}) });
  }
  if (names.length > MAX_PLACE_NAMES) {
    const keep = rankNames(names.filter(n => n.name !== use.name), use.now).slice(0, MAX_PLACE_NAMES - 1);
    names = [...keep, names.find(n => n.name === use.name)!];
  }
  return {
    names, at: use.now,
    ...(use.label ? { label: use.label, ...customOf(use) }
      : place?.label ? { label: place.label, ...customOf(place) } : {}),
  };
}

/** The custom-label fields to keep: both or neither */
const customOf = (c: RememberedCustom): RememberedCustom => (c.labelId && c.labelGroup ? { labelId: c.labelId, labelGroup: c.labelGroup } : {});

/** Your latest typed names, newest first, each name once */
export function rememberTyped(entries: TypedName[], name: string, label: ExpenseCategory | undefined, now: number, custom: RememberedCustom = {}): TypedName[] {
  const key = normalizeName(name);
  const rest = entries.filter(e => normalizeName(e.name) !== key);
  return [{ name, ...(label ? { label, ...customOf(custom) } : {}), at: now }, ...rest].slice(0, MAX_TYPED_NAMES);
}

/** Past names that start like what is being typed (any word of them), newest first, never the typed name itself */
export function suggestTyped(entries: TypedName[], typed: string, limit = MAX_SUGGESTED_NAMES): TypedName[] {
  const q = normalizeName(typed);
  if (q.length < 2) return [];
  return [...entries]
    .filter(e => {
      const n = normalizeName(e.name);
      return n !== q && (n.startsWith(q) || n.split(' ').some(w => w.startsWith(q)));
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, limit);
}

// ─── The label shown on the form ─────────────────────────────────────────────

/** `labelId`: the group's custom label chosen (`category` is then its base) */
export type LabelChoice = { category: ExpenseCategory; source: CategorySource; labelId?: string };

/**
 * A remembered label for this group: its custom label when it was one of THIS
 * group's and still exists; otherwise just the built-in label it was based on
 * (another group's custom label, or one since deleted).
 */
export function remembered(
  label: ExpenseCategory,
  custom: RememberedCustom,
  ctx: { groupId?: string; labels?: readonly CustomLabel[] },
): LabelChoice {
  const found = custom.labelId && ctx.groupId && custom.labelGroup === ctx.groupId
    ? ctx.labels?.find(l => l.id === custom.labelId) : undefined;
  return found
    ? { category: found.base, source: 'suggested', labelId: found.id }
    : { category: label, source: 'suggested' };
}

/**
 * The label for the form as it is now, worked out afresh on every change:
 * 1. one the person tapped (or the saved one, when editing);
 * 2. the label of a remembered name that the name matches exactly;
 * 3. a keyword guess from the name typed so far (so it follows the typing);
 * 4. the label last used at this place;
 * 5. a keyword guess from the payee (Zomato is Food);
 * 6. Other.
 * 2 and 4 are our recommendation ('suggested'); 3, 5 and 6 are guesses.
 */
export function chooseLabel(input: {
  picked?: LabelChoice;
  description: string;
  payee?: string;
  /** Names remembered at this place first, then typed names */
  known: ({ name: string; label?: ExpenseCategory } & RememberedCustom)[];
  placeLabel?: ExpenseCategory;
  /** What the place remembered beyond the built-in label */
  placeCustom?: RememberedCustom;
  /** The group being added to and its custom labels: so a remembered custom label can be used */
  groupId?: string;
  labels?: readonly CustomLabel[];
}): LabelChoice {
  const ctx = { groupId: input.groupId, labels: input.labels };
  if (input.picked) return input.picked;
  const key = normalizeName(input.description);
  if (key) {
    const hit = input.known.find(k => k.label && normalizeName(k.name) === key);
    if (hit?.label) return remembered(hit.label, hit, ctx);
    const guess = expenseCategory(input.description);
    if (guess !== 'other') return { category: guess, source: 'guessed' };
  }
  if (input.placeLabel) return remembered(input.placeLabel, input.placeCustom ?? {}, ctx);
  const fromPayee = input.payee ? expenseCategory(input.payee) : 'other';
  return { category: fromPayee, source: 'guessed' };
}

// ─── Reading what the database holds (never trust its shape) ─────────────────

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export function parsePlace(data: unknown): Place | undefined {
  const d = data as { names?: unknown; label?: unknown; at?: unknown; labelId?: unknown; labelGroup?: unknown } | undefined;
  if (!d || !Array.isArray(d.names)) return undefined;
  const names: PlaceName[] = [];
  for (const n of d.names.slice(0, MAX_PLACE_NAMES)) {
    if (!n || typeof n.name !== 'string' || !n.name) continue;
    names.push({
      name: n.name, count: Math.max(1, num(n.count, 1)), at: num(n.at), amount: num(n.amount),
      ...(isCategory(n.label) ? { label: n.label, ...parseCustom(n) } : {}),
    });
  }
  return { names, at: num(d.at), ...(isCategory(d.label) ? { label: d.label, ...parseCustom(d) } : {}) };
}

export function parseTypedNames(data: unknown): TypedName[] {
  const list = (data as { entries?: unknown } | undefined)?.entries;
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_TYPED_NAMES)
    .filter(e => e && typeof e.name === 'string' && e.name)
    .map(e => ({ name: e.name as string, at: num(e.at), ...(isCategory(e.label) ? { label: e.label, ...parseCustom(e) } : {}) }));
}
