import { EXPENSE_CATEGORIES, LABEL_COLOR_IDS, type CustomLabel, type Expense, type ExpenseCategory, type LabelColor } from '../types';
import { expenseCategory } from './expenseFeed';

// ─── Labels a group made up ──────────────────────────────────────────────────
// groups/{gid}/labels/{id}, members only. An expense keeps its built-in
// `category` (the label's `base`) and adds `labelId`, so totals and older
// clients keep working; this file is the pure logic around them.

export const MAX_CUSTOM_LABELS = 30;
export const LABEL_NAME_MAX = 24;
/** Same limit in firestore.rules (a ZWJ family emoji is 11 UTF-16 units) */
export const EMOJI_MAX_UNITS = 16;
export const LABEL_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** A short list to pick from; any other emoji can be typed */
export const EMOJI_CHOICES = [
  '🍕', '🍻', '🎂', '☕', '🛒', '🚕', '⛽', '✈️', '🏨', '🏠', '💡', '🛍️',
  '🎬', '💊', '🎁', '🏖️', '🎉', '🐶', '👶', '📚', '💻', '🏋️', '🧾', '🔧',
] as const;

const isCategory = (v: unknown): v is ExpenseCategory => EXPENSE_CATEGORIES.includes(v as ExpenseCategory);
const isColor = (v: unknown): v is LabelColor => LABEL_COLOR_IDS.includes(v as LabelColor);

/** The name as it will be saved, or why it can't be */
export function checkLabelName(raw: string, others: { id: string; name: string }[], selfId?: string): { name: string } | { error: string } {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) return { error: 'Give the label a name.' };
  if ([...name].length > LABEL_NAME_MAX) return { error: `Names are at most ${LABEL_NAME_MAX} characters.` };
  const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;
  if (others.some(o => o.id !== selfId && same(o.name, name))) return { error: 'This group already has a label with that name.' };
  return { name };
}

/** The first emoji of what was typed, or undefined when it holds none */
export function firstEmoji(raw: string): string | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  const Seg = (Intl as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  let first = [...s][0];
  if (Seg) {
    for (const part of new Seg(undefined, { granularity: 'grapheme' }).segment(s)) { first = part.segment; break; }
  }
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|[#*0-9]️?⃣/u.test(first) && first.length <= EMOJI_MAX_UNITS
    ? first : undefined;
}

/** Where the "closest built-in label" starts: a keyword guess from the name */
export const defaultBase = (name: string): ExpenseCategory => expenseCategory(name);

/** The creator and the group's admins can rename, recolour and delete */
export const canManageLabel = (label: Pick<CustomLabel, 'createdBy'>, uid: string | undefined, isAdmin: boolean): boolean =>
  !!uid && (label.createdBy === uid || isAdmin);

/** What an expense shows: its custom label when that still exists in the group, else its built-in label as stored */
export type ShownLabel = { custom: CustomLabel; category: ExpenseCategory } | { custom?: undefined; category: ExpenseCategory };

export function resolveLabel(
  expense: Pick<Expense, 'category' | 'labelId' | 'description'>,
  labels: ReadonlyMap<string, CustomLabel> | undefined,
): ShownLabel {
  const custom = expense.labelId ? labels?.get(expense.labelId) : undefined;
  if (custom) return { custom, category: custom.base };
  return { category: expense.category ?? expenseCategory(expense.description) };
}

export const labelMap = (labels: CustomLabel[]): Map<string, CustomLabel> => new Map(labels.map(l => [l.id, l]));

/** Reading what the database holds (never trust its shape); undefined when it isn't a label */
export function parseCustomLabel(data: Record<string, unknown>, id: string, createdAt?: number): CustomLabel | undefined {
  const { name, emoji, color, base, createdBy } = data;
  if (typeof name !== 'string' || !name || typeof emoji !== 'string' || !emoji || typeof createdBy !== 'string') return undefined;
  return {
    id, name, emoji,
    color: isColor(color) ? color : 'gray',
    base: isCategory(base) ? base : 'other',
    createdBy,
    createdAt: createdAt ?? 0,
  };
}

/** Oldest first, so chips don't move around when others add labels */
export const byCreated = (a: CustomLabel, b: CustomLabel) => a.createdAt - b.createdAt || a.name.localeCompare(b.name);
