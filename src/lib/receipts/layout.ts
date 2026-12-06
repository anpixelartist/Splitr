// Reading a receipt from where its words sit, not just their text.
//
// Both on-phone readers give the same shape: lines of words, each with a box
// and a confidence (Tesseract.js on the web, ML Kit in the Android app). Pure
// functions, like the rest of lib/receipts: anything unsure is left out.

/** [left, top, right, bottom] in image pixels */
export type Box = [number, number, number, number];

export interface OcrSymbol { text: string; box: Box; /** 0..1 */ conf: number }
export interface OcrWord { text: string; box: Box; conf: number; symbols: OcrSymbol[] }
export interface OcrLine { text: string; box: Box; words: OcrWord[] }
export interface OcrPage { width: number; height: number; lines: OcrLine[] }

const height = (b: Box) => b[3] - b[1];
const width = (b: Box) => b[2] - b[0];

/** The page's text, one line per line, in reading order */
export function pageText(page: OcrPage): string {
  return page.lines.map(l => l.text).join('\n');
}

// ── Adapters ────────────────────────────────────────────────────────────────

interface TessBox { x0: number; y0: number; x1: number; y1: number }
interface TessSymbol { text: string; confidence: number; bbox: TessBox }
interface TessWord { text: string; confidence: number; bbox: TessBox; symbols?: TessSymbol[] }
interface TessLine { text: string; bbox: TessBox; words: TessWord[] }
interface TessBlock { paragraphs: { lines: TessLine[] }[] }

const tessBox = (b: TessBox): Box => [b.x0, b.y0, b.x1, b.y1];

/** Tesseract.js `data.blocks` (recognize with `{ blocks: true }`) */
export function fromTesseract(blocks: TessBlock[] | null | undefined, size: { width: number; height: number }): OcrPage {
  const lines: OcrLine[] = [];
  for (const block of blocks ?? []) for (const para of block.paragraphs) for (const line of para.lines) {
    const words = line.words.map(w => ({
      text: w.text,
      box: tessBox(w.bbox),
      conf: w.confidence / 100,
      symbols: (w.symbols ?? []).map(s => ({ text: s.text, box: tessBox(s.bbox), conf: s.confidence / 100 })),
    }));
    if (words.length) lines.push({ text: words.map(w => w.text).join(' '), box: tessBox(line.bbox), words });
  }
  return { ...size, lines };
}

interface KitNode { text: string; box: number[]; conf?: number }
interface KitLine extends KitNode { elements: (KitNode & { symbols?: KitNode[] })[] }

/** ML Kit text recognition, as the Android app passes it on (lines → elements → symbols) */
export function fromMlKit(result: { width: number; height: number; lines: KitLine[] }): OcrPage {
  const box = (b: number[]): Box => [b[0] ?? 0, b[1] ?? 0, b[2] ?? 0, b[3] ?? 0];
  return {
    width: result.width,
    height: result.height,
    lines: result.lines.map(l => ({
      text: l.text,
      box: box(l.box),
      words: l.elements.map(e => ({
        text: e.text,
        box: box(e.box),
        conf: e.conf ?? 1,
        symbols: (e.symbols ?? []).map(s => ({ text: s.text, box: box(s.box), conf: s.conf ?? 1 })),
      })),
    })),
  };
}

// ── The amount ──────────────────────────────────────────────────────────────

/** "1,234.50" → "1234.5"; undefined unless a positive amount */
function plainAmount(raw: string): string | undefined {
  const s = raw.replace(/,/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s) || Number(s) <= 0) return undefined;
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

const AMOUNT = /^(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?$/;
// What the readers turn a ₹ into when it comes out as its own character
const RUPEE_LOOKALIKES = '₹7237%zZfF&¥?TR=X';
// Below this the reader itself doubts the character
const DOUBTFUL = 0.3;

// Tesseract is often sure of a ₹ it misreads ("3448" with the 3 at 0.92 and the
// digits at 0.99). Its ₹ look-alike then needs a different proof: the character
// is less sure than every digit after it, and the word is a headline (much
// taller than the page's text) or a second word elsewhere says the same.
const WEAKER = 0.015;
const HEADLINE = 1.6;

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

/** [amount, is a headline] for a word led by a look-alike its reader is less sure of than the digits after it */
function weakLead(word: OcrWord, textHeight: number): [string, boolean] | undefined {
  const [first, ...rest] = word.symbols;
  // A first digit too wide for a digit is the merged ₹ and digit (below), not a look-alike
  if (!first || rest.length < 1 || !RUPEE_LOOKALIKES.includes(first.text) || width(first.box) > height(word.box)) return undefined;
  const tail = word.text.slice(first.text.length);
  // "2026" read as a look-alike and "026" must not become 26
  if (!AMOUNT.test(tail) || /^0\d/.test(tail) || !rest.every(s => /[\d.,]/.test(s.text) && s.conf >= first.conf + WEAKER)) return undefined;
  const a = plainAmount(tail);
  return a ? [a, height(word.box) >= textHeight * HEADLINE] : undefined;
}

/**
 * Amounts printed after a ₹, with proof that the ₹ is there. Neither reader
 * knows the ₹ glyph, so it shows up one of three ways:
 *  - as "₹" (a reader that does know it),
 *  - as a look-alike first character ("7204.49", "3448") the reader is unsure of,
 *  - merged into the first digit, whose box is then far wider than a digit's.
 * A number without any of these is not taken as money.
 */
export function rupeeAmounts(page: OcrPage): string[] {
  const out: string[] = [];
  const textHeight = median(page.lines.flatMap(l => l.words.map(w => height(w.box))));
  const weak: [string, boolean][] = [];
  for (const line of page.lines) {
    // UPI IDs and phone numbers are full of figures that are not money
    if (/@|\+91|x{4}|•/i.test(line.text)) continue;
    for (const word of line.words) {
      const t = word.text;
      if (t.startsWith('₹')) {
        const a = AMOUNT.test(t.slice(1)) ? plainAmount(t.slice(1)) : undefined;
        if (a) out.push(a);
        continue;
      }
      const lead = weakLead(word, textHeight);
      if (lead) weak.push(lead);
      const [first, ...rest] = word.symbols;
      if (!first || !rest.some(s => /\d/.test(s.text))) continue;
      if (first.conf < DOUBTFUL && RUPEE_LOOKALIKES.includes(first.text) && AMOUNT.test(t.slice(1))) {
        const a = plainAmount(t.slice(1));
        if (a) out.push(a);
      } else if (/\d/.test(first.text) && width(first.box) > height(word.box) && AMOUNT.test(t)) {
        // ₹ and the first digit read as one, too wide for a digit alone
        const a = plainAmount(t);
        if (a) out.push(a);
      }
    }
  }
  // Counted only with proof: a headline, or the same figure twice
  for (const [a, headline] of weak) if (headline || weak.filter(([b]) => b === a).length > 1) out.push(a);
  return out;
}

/** The amount, only when every ₹ amount found agrees */
export function amountFromLayout(page: OcrPage): string | undefined {
  const found = new Set(rupeeAmounts(page));
  return found.size === 1 ? [...found][0] : undefined;
}

// ── The payee ───────────────────────────────────────────────────────────────

/**
 * A payee line as read, tidied: drops an avatar's initials in front ("MA",
 * "mA", "e", "3)") and an amount or stray symbols at the end ("₹155" read as
 * "2155"). Only what is clearly not part of the name goes.
 */
export function tidyPayeeLine(line: string): string | undefined {
  let words = line.trim().split(/\s+/).filter(Boolean);
  // Trailing amounts, ₹ look-alikes and symbols
  while (words.length > 1 && !/\p{L}{2}/u.test(words[words.length - 1]) && /[\d₹%&¥?]|^\W+$/u.test(words[words.length - 1])) words.pop();
  // Leading avatar: 1-2 letters (with optional bracket/symbol), or symbols only, before a real name
  while (words.length > 1 && (/^[\p{L}]{1,2}\)?$/u.test(words[0]) || /^[^\p{L}\p{N}]+\)?$/u.test(words[0]) || /^\d\)$/.test(words[0]))) {
    const initials = words[0].replace(/\W/g, '');
    const restInitials = words.slice(1).map(w => w[0]).join('').toUpperCase();
    // Keep a real short first word ("Al Baik") unless it looks like the avatar
    const avatar = !/\p{L}/u.test(initials) || initials.length === 1 || initials !== initials[0].toUpperCase() + initials.slice(1).toLowerCase()
      || restInitials.startsWith(initials.toUpperCase());
    if (!avatar) break;
    words = words.slice(1);
  }
  const s = words.join(' ');
  return /\p{L}{2}/u.test(s) ? s : undefined;
}

const LABEL = /^(Paid to|To UPI ID|Banking Name|Transaction ID|Transfer Details|Payment Details|Debited from|Date & Time|Remarks|Message|From|Sent to|To)\b/i;

/** Line i's next line in the same column, directly below it */
function below(page: OcrPage, i: number, maxGapRatio = 0.8): number | undefined {
  const a = page.lines[i];
  const tol = Math.max(12, page.width * 0.02);
  let best: number | undefined;
  for (let j = 0; j < page.lines.length; j++) {
    const b = page.lines[j];
    if (j === i || Math.abs(b.box[0] - a.box[0]) > tol) continue;
    // Measured against the taller line: a small label sits over larger text
    const h = Math.max(height(a.box), height(b.box));
    const gap = b.box[1] - a.box[3];
    if (gap < -h * 0.3 || gap > h * maxGapRatio) continue;
    if (best === undefined || b.box[1] < page.lines[best].box[1]) best = j;
  }
  return best;
}

const isInitials = (t: string) => /^[A-Z]{1,2}$/.test(t.trim());

/**
 * The payee from where it sits: the first name-like line under "Paid to"
 * (PhonePe) or "Banking Name" (BHIM), or after "To:" (super.money, Paytm, GPay).
 * A name that wraps onto a second line in the same column is joined back.
 */
export function payeeFromLayout(page: OcrPage): string | undefined {
  const lines = page.lines;
  for (const l of lines) {
    const m = l.text.match(/^To\s*:\s*(.+)$/i);
    if (m) return tidyPayeeLine(m[1]);
  }
  const labelAt = lines.findIndex(l => /^(Paid to|Banking Name)$/i.test(l.text.trim()));
  if (labelAt < 0) return undefined;
  const label = lines[labelAt];
  const reach = height(label.box) * 6;
  const candidates = lines
    .map((l, j) => ({ l, j }))
    .filter(({ l }) => l.box[1] >= label.box[3] - height(label.box) * 0.3 && l.box[1] <= label.box[3] + reach)
    .filter(({ l }) => l.box[0] < page.width * 0.6 && !isInitials(l.text) && !/@|^\W*\d/.test(l.text) && !LABEL.test(l.text.trim()) && /\p{L}{2}/u.test(l.text))
    .sort((a, b) => a.l.box[1] - b.l.box[1]);
  if (!candidates.length) return undefined;
  const { l, j } = candidates[0];
  let name = tidyPayeeLine(l.text);
  // "ZEPTO MARKETPLACE PRIVATE" / "LIMITED": same column, close below, capitals, not a label
  const next = below(page, j, 1);
  if (name && next !== undefined) {
    const t = lines[next].text.trim();
    if (/^[\p{Lu}\s.&'-]+$/u.test(t) && !LABEL.test(t) && name === name.toUpperCase()) name = `${name} ${t}`;
  }
  return name;
}

// ── The payee's UPI ID ──────────────────────────────────────────────────────

const VPA = /([A-Za-z0-9.\-_•*x]+@[A-Za-z][A-Za-z0-9.]*)/;
// An ID word read with less confidence than this is not trusted
const DOUBTFUL_ID = 0.3;
const VPA_PIECE = /^[A-Za-z0-9.\-_]+$/;

/** "xxxxxx4821@ybl", "••••••3390@axl", "****kart@examplebank" → "*4821@ybl" style; full IDs lowercased as they are */
export function normalizeUpiId(raw: string): string | undefined {
  const s = raw.replace(/\s+/g, '').toLowerCase();
  const m = s.match(/^(.*)@([a-z][a-z0-9.]*)$/);
  if (!m) return undefined;
  const [, user, handle] = m;
  // Masked: the visible tail after the mask characters
  // Masked ("xxxxxx4821", "••••••3390", "****kart"): the apps show the last 4
  // characters; readers add noise before them ("•o3390")
  if (/^[x•*]{2}|^[•*]/.test(user)) {
    const tail = user.replace(/^[^a-z0-9]*(?:x{2,})?/, '').slice(-4);
    return tail.length >= 3 ? `*${tail}@${handle}` : undefined;
  }
  if (!/^[a-z0-9.\-_]{2,}$/.test(user)) return undefined;
  return `${user}@${handle}`;
}

/**
 * The payee's UPI ID: the first one after the payee and before the payer
 * ("From:", "Debited from"). Long IDs that the reader wrapped over several
 * lines in one column ("zeptomarket" / "placeprivat39" / ".rzp@hdfcbank",
 * "payzomato@hdf" / "cbank") are put back together.
 */
export function upiIdFromLayout(page: OcrPage): string | undefined {
  const lines = page.lines;
  const stop = lines.findIndex(l => /^(From\s*:|Debited from|Debited account)/i.test(l.text.trim()));
  // A reader may put spaces inside an ID ("paytm.s212 psm @pty")
  // (a bank or app icon in front reads as one character: "D paytm.s1abc@pty")
  const idOf = (raw: string) => {
    const t = raw.trim().replace(/^\S\s+/, '');
    return (/^[^\s@]+(\s+[^\s@]+)*\s*@\s*\S+$/.test(t) && VPA.test(t.replace(/\s+/g, '')) ? t.replace(/\s+/g, '') : t).match(VPA)?.[1];
  };
  const at = lines.findIndex((l, i) => (stop < 0 || i < stop || l.box[1] < lines[stop].box[1]) && idOf(l.text));
  if (at < 0) return undefined;
  // A word with the @ that the reader itself doubts (masked IDs come out as noise)
  if (lines[at].words.some(w => w.text.includes('@') && w.conf < DOUBTFUL_ID)) return undefined;
  const line = { ...lines[at], text: lines[at].text.replace(/\s+(?=\S*@)|(?<=@\S*)\s+/g, '') };
  let id = idOf(lines[at].text)!;
  const above = (i: number) => lines.findIndex((_, j) => j !== i && below(page, j, 1.2) === i);
  // Pieces above in the same column, each alone on its line. Only trusted
  // when the chain starts right under a "UPI ID" label, so a one-word payee
  // name ("ZOMATO") over its ID is never glued on.
  if (line.text.trim() === id) {
    const pieces: string[] = [];
    let i = at;
    for (let k = 0; k < 3; k++) {
      const up = above(i);
      if (up < 0) break;
      const t = lines[up].text.trim();
      if (/UPI ID$/i.test(t)) { id = pieces.join('') + id; break; }
      if (!VPA_PIECE.test(t)) break;
      pieces.unshift(t);
      i = up;
    }
  }
  // The handle's continuation below ("payzomato@hdf" / "cbank")
  const next = below(page, at);
  if (next !== undefined && line.text.trim().endsWith(id) && /^[a-z]{2,}$/.test(lines[next].text.trim())) id += lines[next].text.trim();
  return normalizeUpiId(id);
}
