// Reading a shared UPI receipt (see docs/upi-capture/vision.md §6).
//
// Pure functions: they get the text that came with the share, the file name and
// (when needed) text read from the image on the phone, and return what they are
// sure of. Anything unsure is left out; the person fills it in. Money is only
// taken from text with a ₹ sign (or, with word positions, proof of one: layout.ts).

import { amountFromLayout, pageText, payeeFromLayout, tidyPayeeLine, upiIdFromLayout, normalizeUpiId, type OcrPage } from './layout';

export type { OcrPage } from './layout';

export type ReceiptApp = 'phonepe' | 'bhim' | 'supermoney' | 'paytm' | 'gpay';

export interface ReceiptInput {
  /** Text the UPI app shared along with the image */
  text?: string;
  /** The shared file's name */
  fileName?: string;
  /** Text read from the receipt image on the phone */
  ocrText?: string;
  /** The same reading with word positions and confidence, when the reader gives them */
  ocr?: OcrPage;
  /** When it was shared, to give a year to dates printed without one */
  sharedAt?: Date;
}

export interface ParsedReceipt {
  app?: ReceiptApp;
  /** Plain decimal text, e.g. "200" or "931.50" */
  amount?: string;
  payee?: string;
  /** YYYY-MM-DD */
  date?: string;
  /** The 12-digit UPI reference (RRN/UTR). Only its hash is ever stored. */
  ref?: string;
  /** The payee's UPI ID as shown, masked ones as "*4821@ybl". Kept on the phone. */
  upiId?: string;
  /** Set when the receipt is not a finished payment out: nothing is filled in then */
  notPaid?: 'failed' | 'pending' | 'received';
}

// ── Pieces ──────────────────────────────────────────────────────────────────

/** "1,234.50" → "1234.5"-style plain text, or undefined if not a positive amount */
export function cleanAmount(raw: string): string | undefined {
  const s = raw.replace(/,/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s) || Number(s) <= 0) return undefined;
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

// "₹ 1,234.50", "₹931.00". Indian grouping (1,23,456) is allowed.
const RUPEE = /₹\s?(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d,]|\.\d)/g;

/** The amount, only when every ₹ figure on the receipt agrees */
export function findRupeeAmount(text: string): string | undefined {
  const found = new Set<string>();
  for (const m of text.matchAll(RUPEE)) {
    const a = cleanAmount(m[1]);
    if (a) found.add(a);
  }
  return found.size === 1 ? [...found][0] : undefined;
}

// Tesseract has no ₹ glyph: it reads "₹500" as "3500", "2500", "%500" and so on.
const RUPEE_MISREADS = '23%zZfF&¥?';
const FIGURE = /(?<![\w.,])(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\w,]|\.\d)/g;

/**
 * When OCR lost the ₹ sign: N is the amount only if it is printed on its own
 * somewhere AND once more with one extra leading character that is a known ₹
 * misread ("3500" next to "500"). Two sightings must agree, and only one N may
 * qualify; anything else stays empty.
 */
export function findMisreadRupee(text: string): string | undefined {
  const tokens = new Set<string>();
  // Times and dates are full of figures that pair up by chance ("10:37" and "7")
  const cleaned = text
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?/gi, ' ')
    .replace(new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH_RE}\\.?,?(?:\\s+\\d{2,4})?`, 'gi'), ' ')
    .replace(new RegExp(`\\b${MONTH_RE}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?`, 'gi'), ' ');
  for (const line of cleaned.split(/\r?\n/)) {
    for (const m of line.matchAll(FIGURE)) tokens.add(m[1].replace(/,/g, ''));
    // A misread sign glued to the figure: "%500", "z500", "₹500" lost to "3500"
    for (const m of line.matchAll(/(?<![\w.,])([^\s\d])(\d[\d,]*(?:\.\d{1,2})?)(?![\w,]|\.\d)/g)) {
      if (RUPEE_MISREADS.includes(m[1])) tokens.add(`${m[1]}${m[2].replace(/,/g, '')}`);
    }
  }
  const found = new Set<string>();
  for (const t of tokens) {
    if (!RUPEE_MISREADS.includes(t[0])) continue;
    const rest = t.slice(1);
    if (tokens.has(rest)) {
      const a = cleanAmount(rest);
      if (a) found.add(a);
    }
  }
  return found.size === 1 ? [...found][0] : undefined;
}

// "UR" and "UTF" are how Tesseract sometimes reads "UTR"
const REF_LABEL = /(?:\bUTR|\bUTF|\bUR|UPI\s*(?:Ref(?:erence)?|transaction)\s*(?:No\.?|ID|Number)?|Transaction\s*ID)\s*[:-]?\s*(\d{12})(?!\d)/i;

/** The 12-digit UPI reference: a labelled one first, else the only 12-digit number present */
export function findUpiRef(text: string): string | undefined {
  const labelled = text.match(REF_LABEL);
  if (labelled) return labelled[1];
  // A merchant's UPI ID can hold 12 digits too ("shop.100000000001@examplebank")
  const bare = text.replace(/[\w.-]+@[A-Za-z][\w.]*/g, ' ');
  const all = new Set([...bare.matchAll(/(?<![\d.])(\d{12})(?!\d)/g)].map(m => m[1]));
  return all.size === 1 ? [...all][0] : undefined;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthIndex = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());
const pad = (n: number) => String(n).padStart(2, '0');

const isoDate = (y: number, m: number, d: number): string | undefined => {
  const dt = new Date(Date.UTC(y, m, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m || dt.getUTCDate() !== d) return undefined;
  return `${y}-${pad(m + 1)}-${pad(d)}`;
};

const MONTH_RE = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';

/**
 * The payment date. Handles "04 Dec 2026", "22nd Nov 26", "15 Sept 2026" and
 * "December 3" (no year: the year it was shared, or the one before if that
 * date would be in the future).
 */
export function findDate(text: string, sharedAt: Date = new Date()): string | undefined {
  const dmy = text.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_RE}\\.?,?\\s+(\\d{4}|\\d{2})\\b`, 'i'));
  if (dmy) {
    const y = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    return isoDate(y, monthIndex(dmy[2]), Number(dmy[1]));
  }
  const md = text.match(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*,?\\s*\\d{4})`, 'i'));
  if (md) {
    const m = monthIndex(md[1]);
    const d = Number(md[2]);
    let y = sharedAt.getFullYear();
    const candidate = isoDate(y, m, d);
    const today = `${y}-${pad(sharedAt.getMonth() + 1)}-${pad(sharedAt.getDate())}`;
    if (candidate && candidate > today) y -= 1;
    return isoDate(y, m, d);
  }
  return undefined;
}

/** The payee's UPI ID from plain text: the first one, before the payer's ("From:") */
export function findUpiId(text: string): string | undefined {
  const payerAt = text.search(/^\s*(From\s*:|Debited from)/im);
  const before = payerAt >= 0 ? text.slice(0, payerAt) : text;
  const m = before.match(/([A-Za-z0-9.\-_•*]+@[A-Za-z][A-Za-z0-9.]*)/);
  return m ? normalizeUpiId(m[1]) : undefined;
}

/** A payee name as shown: one line, no stray symbols, not just digits */
export function cleanPayee(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const s = raw.replace(/[^\p{L}\p{N} .&'()\-/]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return s && /\p{L}/u.test(s) ? s : undefined;
}

/** The text after a label, on the same line or else the next non-empty one */
function after(lines: string[], label: RegExp): string | undefined {
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(label);
    if (!m) continue;
    const rest = lines[i].slice((m.index ?? 0) + m[0].length).replace(/^\s*[:-]?\s*/, '');
    if (rest) return rest;
    const next = lines.slice(i + 1).find(l => l.trim());
    if (next) return next.trim();
  }
  return undefined;
}

// ── Per app ─────────────────────────────────────────────────────────────────

function appIn(text: string): ReceiptApp | undefined {
  // UPI IDs name banks and gateways ("paytm.s1abc@pty", "x@superyes"), not the app used
  const t = text.replace(/[\w.\-•*]+@[A-Za-z][\w.]*/g, ' ');
  if (/on Google Pay|Google transaction ID|\bG\s?Pay\b/i.test(t)) return 'gpay';
  if (/using paytm|\bpaytm\b/i.test(t)) return 'paytm';
  if (/PhonePe/i.test(t)) return 'phonepe';
  if (/super\.?\s?money/i.test(t)) return 'supermoney';
  if (/\bBHIM\b/i.test(t)) return 'bhim';
  return undefined;
}

/** The app: what it says about itself in the share first, then the receipt */
export function detectApp(input: ReceiptInput): ReceiptApp | undefined {
  return appIn(`${input.text ?? ''}\n${input.fileName ?? ''}`) ?? appIn(input.ocrText ?? (input.ocr ? pageText(input.ocr) : ''));
}

/** Failed, pending or money received: a receipt that is not an expense yet */
export function notPaidReason(text: string): ParsedReceipt['notPaid'] {
  const head = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 6).join('\n');
  if (/\b(failed|declined|unsuccessful)\b/i.test(head)) return 'failed';
  if (/\b(pending|processing|in progress)\b/i.test(head)) return 'pending';
  if (/\bReceived from\b|\bMoney received\b|\bYou received\b/i.test(text)) return 'received';
  return undefined;
}

// Paytm's share text: "Hey, I paid ₹200.00 to Reliance Retail Limited using paytm."
const PAYTM_TEXT = /paid\s+₹\s?([\d,]+(?:\.\d{1,2})?)\s+to\s+(.+?)\s+using\s+paytm/i;
// Google Pay's file name: "<n> - 15.00 To NAME on Google Pay.png"
const GPAY_FILE = /-\s*([\d,]+(?:\.\d{1,2})?)\s+To\s+(.+?)\s+on Google Pay/i;

const PAYEE_LABELS: Record<ReceiptApp, RegExp> = {
  phonepe: /^\s*Paid to\b/i,
  bhim: /^\s*Banking Name\b/i,
  supermoney: /^\s*To\s*:/i,
  paytm: /^\s*To\s*:/i,
  gpay: /^\s*To\b(?!\s*:)/i,
};

/** Everything we can be sure of from a shared receipt; the cheapest sources first */
export function parseReceipt(input: ReceiptInput): ParsedReceipt {
  const app = detectApp(input);
  const out: ParsedReceipt = {};
  if (app) out.app = app;

  // 1. No reading of the image needed
  const pt = input.text?.match(PAYTM_TEXT);
  if (pt) {
    const a = cleanAmount(pt[1]);
    if (a) out.amount = a;
    out.payee = cleanPayee(pt[2]);
  }
  const gf = input.fileName?.match(GPAY_FILE);
  if (gf) {
    const a = cleanAmount(gf[1]);
    if (a) out.amount = a;
    out.payee = cleanPayee(gf[2]);
  }

  // 2. Text read from the image, and where its words sit when we have that
  const page = input.ocr;
  const ocr = input.ocrText ?? (page ? pageText(page) : '');
  if (ocr.trim()) {
    const lines = ocr.split(/\r?\n/);
    // With positions: proof of a ₹ per figure. Without: ₹ signs in the text.
    const fromLayout = page ? amountFromLayout(page) : undefined;
    const fromText = findRupeeAmount(ocr) ?? (page ? undefined : findMisreadRupee(ocr));
    const amount = fromLayout && fromText && fromLayout !== fromText ? null : fromLayout ?? fromText;
    // Two sources that disagree: leave it to the person
    if (amount === null || (out.amount && amount && out.amount !== amount)) delete out.amount;
    else if (!out.amount && amount) out.amount = amount;
    if (!out.payee) {
      const raw = (page && payeeFromLayout(page)) || (app ? after(lines, PAYEE_LABELS[app]) : undefined);
      out.payee = cleanPayee(raw && tidyPayeeLine(raw));
    }
    const upiId = page ? upiIdFromLayout(page) : findUpiId(ocr);
    if (upiId) out.upiId = upiId;
    const ref = findUpiRef(ocr);
    if (ref) out.ref = ref;
    const date = findDate(ocr, input.sharedAt);
    if (date) out.date = date;
    const notPaid = notPaidReason(ocr);
    if (notPaid) {
      // Not an expense: keep only what helps the person see which receipt it was
      out.notPaid = notPaid;
      delete out.amount;
    }
  }

  if (!out.payee) delete out.payee;
  return out;
}

/** SHA-256 of the reference, hex. The only form of it that is ever saved. */
export async function hashRef(ref: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`upi:${ref}`));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}
