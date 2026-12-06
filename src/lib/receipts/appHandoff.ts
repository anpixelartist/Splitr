// The Android app reads a shared receipt with ML Kit and opens /share with the
// result in the address's fragment (the part after #): browsers never send it
// to a server, so the receipt stays on the phone. See android/README.md.
//
// Anyone can open a link like that, so it is treated as untrusted input: size
// limited, shape checked, and the worst a forged one can do is fill in a form
// the person still has to check.

import { fromMlKit, type OcrPage } from './layout';

/** Fragment key: /share?from=app#r=<base64url JSON> */
export const APP_FRAGMENT_KEY = 'r';
export const APP_FORMAT = 1;
/** The longest fragment accepted. A long receipt is about 20 KB. */
export const MAX_FRAGMENT = 200_000;

const MAX_COORD = 40_000;
const MAX_LINES = 400;
const MAX_WORDS_PER_LINE = 80;
const MAX_WORDS = 4000;
const MAX_SYMBOLS = 40;

export interface AppReceipt {
  ocr: OcrPage;
  /** Text that came with the share */
  text?: string;
  fileName?: string;
  sharedAt: Date;
}

type Box = [number, number, number, number];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.length <= max ? v : undefined);
const num = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined;

function box(v: unknown): Box | undefined {
  if (!Array.isArray(v) || v.length !== 4) return undefined;
  const b = v.map(n => num(n, -MAX_COORD, MAX_COORD));
  return b.every(n => n !== undefined) ? (b as Box) : undefined;
}

/**
 * Format 1 (compact on purpose):
 *   { v:1, w, h, t?, f?, s?, l:[ [lineText, box, [ [wordText, box, conf0to100, symbols?] ]] ] }
 * symbols (only for words with a digit): [ [char, conf0to100, box?] ], box on the first only.
 * Returns undefined for anything that doesn't fit.
 */
export function decodeAppReceipt(fragment: string, now: Date = new Date()): AppReceipt | undefined {
  try {
    const m = fragment.replace(/^#/, '').match(new RegExp(`(?:^|&)${APP_FRAGMENT_KEY}=([A-Za-z0-9_-]+)$`));
    if (!m || m[1].length > MAX_FRAGMENT) return undefined;
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const json: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
    if (!isObj(json) || json.v !== APP_FORMAT || !Array.isArray(json.l) || json.l.length > MAX_LINES) return undefined;
    const width = num(json.w, 1, MAX_COORD);
    const height = num(json.h, 1, MAX_COORD);
    if (!width || !height) return undefined;

    let words = 0;
    const lines = [];
    for (const l of json.l) {
      if (!Array.isArray(l)) return undefined;
      const [text, lb, ws] = l;
      if (str(text, 300) === undefined || !box(lb) || !Array.isArray(ws) || ws.length > MAX_WORDS_PER_LINE) return undefined;
      words += ws.length;
      if (words > MAX_WORDS) return undefined;
      const elements = [];
      for (const w of ws) {
        if (!Array.isArray(w)) return undefined;
        const [wt, wb, wc, ss] = w;
        const conf = num(wc, 0, 100);
        if (str(wt, 100) === undefined || !box(wb) || conf === undefined) return undefined;
        let symbols;
        if (ss !== undefined) {
          if (!Array.isArray(ss) || ss.length > MAX_SYMBOLS) return undefined;
          symbols = [];
          for (const [i, s] of ss.entries()) {
            if (!Array.isArray(s)) return undefined;
            const sc = num(s[1], 0, 100);
            const sb = i === 0 ? box(s[2]) : box(wb);
            if (str(s[0], 8) === undefined || sc === undefined || !sb) return undefined;
            symbols.push({ text: s[0] as string, box: sb, conf: sc / 100 });
          }
        }
        elements.push({ text: wt as string, box: box(wb)!, conf: conf / 100, symbols });
      }
      lines.push({ text: text as string, box: box(lb)!, elements });
    }
    const s = num(json.s, 0, now.getTime() + 24 * 3600_000);
    return {
      ocr: fromMlKit({ width, height, lines }),
      text: str(json.t, 1000),
      fileName: str(json.f, 200),
      sharedAt: new Date(s ?? now.getTime()),
    };
  } catch {
    return undefined;
  }
}

let taken: string | undefined;

/**
 * The app's hand-off, read once from the address and wiped from it (and from
 * the history entry) right away. Kept in memory, so it survives the sign-in
 * screen re-rendering the page.
 */
export function takeAppFragment(): string | undefined {
  const hash = window.location.hash;
  if (hash.length > 1) {
    taken = hash;
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }
  return taken;
}

/** Forget it once the receipt has been read */
export const clearAppFragment = () => { taken = undefined; };
