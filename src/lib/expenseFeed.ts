import type { Expense, ExpenseCategory } from '../types';
export type { ExpenseCategory } from '../types';
import { normalizeSearch } from './activity';

// ─── How the group screen lists expenses ─────────────────────────────────────

/**
 * What an expense means for me, as in "you lent ₹1,500" or "you borrowed
 * ₹300": the one number people look for in a long list.
 */
export type Impact =
  | { kind: 'lent'; amount: number }      // I paid, others owe me this much of it
  | { kind: 'borrowed'; amount: number }  // someone else paid my share
  | { kind: 'self' }                      // I paid only for myself
  | { kind: 'none' };                     // not part of it

/** Rounded to the cent so float noise never shows "you lent ₹0.00" */
const cents = (n: number) => Math.round(n * 100) / 100;

export function myImpact(expense: Pick<Expense, 'amount' | 'paidBy' | 'splits'>, uid: string | undefined): Impact {
  if (!uid) return { kind: 'none' };
  const mine = cents(expense.splits.filter(s => s.userId === uid).reduce((sum, s) => sum + s.amount, 0));
  if (expense.paidBy === uid) {
    const lent = cents(expense.amount - mine);
    return lent > 0 ? { kind: 'lent', amount: lent } : { kind: 'self' };
  }
  return mine > 0 ? { kind: 'borrowed', amount: mine } : { kind: 'none' };
}

// ─── Days and months ─────────────────────────────────────────────────────────
// The last week reads best day by day ("Today", "Tuesday"). Older expenses
// are grouped by month, each row showing its own date, so a group with one
// expense a day doesn't turn into a header per row.

export type FeedGroup<E> = {
  key: string;
  label: string;
  /** Month groups: each row shows its own date */
  showDates: boolean;
  items: E[];
};

const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };
const daysBetween = (at: number, now: number) =>
  Math.round((startOfDay(now).getTime() - startOfDay(at).getTime()) / 86_400_000);

/** "Today", "Yesterday", "Tuesday", "28 Nov", "28 Nov 2025" */
export function dayLabel(at: number, now: number, locale?: string): string {
  const d = new Date(at);
  const daysAgo = daysBetween(at, now);
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  if (daysAgo < 7) return d.toLocaleDateString(locale, { weekday: 'long' });
  if (d.getFullYear() === new Date(now).getFullYear()) return d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "November", or "November 2025" for another year */
export function monthLabel(at: number, now: number, locale?: string): string {
  const d = new Date(at);
  return d.toLocaleDateString(locale, d.getFullYear() === new Date(now).getFullYear()
    ? { month: 'long' }
    : { month: 'long', year: 'numeric' });
}

/**
 * Splits a newest-first list into days (this week) and months (older),
 * keeping the order. A date that can't be read lands in "Earlier", last.
 */
export function groupForFeed<E extends { createdAt: string }>(items: E[], now: number, locale?: string): FeedGroup<E>[] {
  const groups: FeedGroup<E>[] = [];
  const byKey = new Map<string, FeedGroup<E>>();
  for (const item of items) {
    // A phone whose clock runs ahead can date an expense tomorrow: it's today
    const parsed = Date.parse(item.createdAt);
    const at = Number.isNaN(parsed) ? parsed : Math.min(parsed, now);
    let key: string, label: string, showDates: boolean;
    if (Number.isNaN(at)) {
      key = 'unknown'; label = 'Earlier'; showDates = false;
    } else if (daysBetween(at, now) < 7) {
      const d = new Date(at);
      key = `d-${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; label = dayLabel(at, now, locale); showDates = false;
    } else {
      const d = new Date(at);
      key = `m-${d.getFullYear()}-${d.getMonth()}`; label = monthLabel(at, now, locale); showDates = true;
    }
    let g = byKey.get(key);
    if (!g) {
      g = { key, label, showDates, items: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    g.items.push(item);
  }
  const unknown = byKey.get('unknown');
  return unknown ? [...groups.filter(g => g !== unknown), unknown] : groups;
}

// ─── A small picture for each expense, guessed from its description ──────────

// Checked in order: the first category with a word that starts a word of the
// description wins ("cab" matches "Cab from airport", not "Scabbard").
const CATEGORY_WORDS: [ExpenseCategory, string[]][] = [
  ['flight', ['flight', 'airline', 'plane', 'indigo', 'vistara', 'akasa', 'airindia', 'spicejet', 'makemytrip', 'goibibo', 'cleartrip']],
  ['train', ['train', 'metro', 'irctc', 'rail', 'railway', 'railways']],
  ['fuel', ['petrol', 'diesel', 'fuel', 'gas station', 'cng', 'hpcl', 'bpcl', 'iocl', 'indian oil']],
  ['transport', ['cab', 'taxi', 'uber', 'ola', 'auto', 'rickshaw', 'bus', 'scooter', 'bike', 'car', 'toll', 'parking', 'ferry', 'airport', 'drop', 'pickup', 'rapido', 'abhibus', 'redbus', 'fastag', 'blusmart', 'namma yatri', 'bmtc', 'ksrtc', 'msrtc']],
  ['coffee', ['coffee', 'cafe', 'café', 'chai', 'tea', 'starbucks', 'chaayos', 'ccd', 'blue tokai', 'third wave']],
  ['drinks', ['beer', 'bar', 'pub', 'drinks', 'wine', 'feni', 'club', 'cocktail', 'whisky', 'vodka', 'alcohol', 'wines', 'brewery', 'liquor']],
  ['groceries', ['grocery', 'groceries', 'supermarket', 'vegetables', 'fruits', 'milk', 'blinkit', 'zepto', 'bigbasket', 'instamart', 'water', 'dmart', 'jiomart', 'reliance fresh', 'more retail', 'nature basket', 'licious', 'kirana']],
  ['food', ['dinner', 'lunch', 'breakfast', 'brunch', 'food', 'pizza', 'burger', 'thali', 'biryani', 'restaurant', 'snacks', 'maggi', 'ice cream', 'dessert', 'swiggy', 'zomato', 'meal', 'shack', 'dosa', 'momos', 'sushi', 'bbq', 'cake', 'dominos', 'mcdonalds', 'kfc', 'subway', 'haldiram', 'eatfit', 'faasos', 'behrouz', 'barbeque nation', 'eatsure']],
  ['stay', ['hotel', 'villa', 'airbnb', 'hostel', 'stay', 'resort', 'room', 'oyo', 'treebo', 'fabhotels', 'agoda']],
  ['rent', ['rent', 'deposit', 'maintenance', 'society']],
  ['bills', ['electricity', 'wifi', 'internet', 'bill', 'recharge', 'gas', 'laundry', 'netflix', 'spotify', 'subscription', 'maid', 'cook', 'jio', 'airtel', 'vodafone', 'bsnl', 'tata play', 'dth', 'bescom', 'tneb', 'mseb', 'broadband', 'hotstar', 'prime video']],
  ['shopping', ['shopping', 'amazon', 'flipkart', 'clothes', 'souvenir', 'souvenirs', 'shoes', 'myntra', 'ajio', 'nykaa', 'meesho', 'decathlon']],
  ['fun', ['movie', 'movies', 'tickets', 'concert', 'entry', 'party', 'cruise', 'parasailing', 'trek', 'game', 'bowling', 'show', 'tour', 'diving', 'spa', 'bookmyshow', 'pvr', 'inox']],
  ['health', ['medicine', 'pharmacy', 'doctor', 'hospital', 'gym', 'protein', 'whey', 'apollo', 'pharmeasy', 'netmeds', 'medplus', '1mg', 'practo']],
  ['gift', ['gift', 'birthday', 'present']],
];

export function expenseCategory(description: string): ExpenseCategory {
  const text = ` ${normalizeSearch(description).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  for (const [cat, words] of CATEGORY_WORDS) {
    if (words.some(w => text.includes(` ${normalizeSearch(w)}`))) return cat;
  }
  return 'other';
}
