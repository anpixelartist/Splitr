import { describe, expect, it } from 'vitest';
import { decodeAppReceipt, MAX_FRAGMENT } from './appHandoff';
import { parseReceipt } from '.';

// What the Android app puts after the # (android/.../ReceiptHandoff.kt), made up here.

const b64url = (o: unknown) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(typeof o === 'string' ? o : JSON.stringify(o))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const frag = (o: unknown) => `#r=${b64url(o)}`;

const receipt = () => ({
  v: 1, w: 1080, h: 2400, s: Date.UTC(2026, 11, 6), t: 'Paid', f: 'receipt.png',
  l: [
    ['Paid to', [100, 300, 300, 340], [['Paid', [100, 300, 180, 340], 95], ['to', [190, 300, 230, 340], 95]]],
    ['SUNRISE CAFE', [100, 360, 500, 400], [['SUNRISE', [100, 360, 300, 400], 95], ['CAFE', [310, 360, 400, 400], 95]]],
    // "₹155" read as "7155": a doubtful first character, so it counts as a ₹
    ['7155', [100, 500, 340, 590], [['7155', [100, 500, 340, 590], 80, [['7', 12, [100, 500, 154, 590]], ['1', 90], ['5', 90], ['5', 90]]]]],
  ],
});

describe('decodeAppReceipt', () => {
  it('turns the app\'s compact result into a page the parser reads', () => {
    const r = decodeAppReceipt(frag(receipt()))!;
    expect(r.ocr.lines).toHaveLength(3);
    expect(r.ocr.lines[2].words[0].symbols[0]).toMatchObject({ text: '7', conf: 0.12 });
    expect(r.fileName).toBe('receipt.png');
    const parsed = parseReceipt({ text: r.text, fileName: r.fileName, sharedAt: r.sharedAt, ocr: r.ocr });
    expect(parsed.amount).toBe('155');
  });

  it('rejects what is not exactly the format', () => {
    const ok = receipt();
    expect(decodeAppReceipt(frag({ ...ok, v: 2 }))).toBeUndefined();
    expect(decodeAppReceipt(frag({ ...ok, w: 0 }))).toBeUndefined();
    expect(decodeAppReceipt(frag({ ...ok, l: 'x' }))).toBeUndefined();
    expect(decodeAppReceipt(frag({ ...ok, l: [['a', [1, 2, 3], []]] }))).toBeUndefined(); // 3-number box
    expect(decodeAppReceipt(frag({ ...ok, l: [['a', [1, 2, 3, 4], [['w', [1, 2, 3, 4], 500]]]] }))).toBeUndefined(); // confidence
    expect(decodeAppReceipt(frag({ ...ok, l: [['a', [1, 2, 3, 99999999], []]] }))).toBeUndefined(); // coordinate
    expect(decodeAppReceipt(frag({ ...ok, l: [['a', [1, 2, 3, 4], [['w', [1, 2, 3, 4], 5, 'z']]]] }))).toBeUndefined(); // symbols
    expect(decodeAppReceipt('#r=%%%')).toBeUndefined();
    expect(decodeAppReceipt('#x=' + b64url(ok))).toBeUndefined();
    expect(decodeAppReceipt(frag('not json'))).toBeUndefined();
    expect(decodeAppReceipt('')).toBeUndefined();
  });

  it('limits size: lines, words and the whole fragment', () => {
    const line = ['a', [1, 2, 3, 4], [['w', [1, 2, 3, 4], 50]]];
    expect(decodeAppReceipt(frag({ ...receipt(), l: Array(401).fill(line) }))).toBeUndefined();
    const wide = ['a', [1, 2, 3, 4], Array(80).fill(['w', [1, 2, 3, 4], 50])];
    expect(decodeAppReceipt(frag({ ...receipt(), l: Array(51).fill(wide) }))).toBeUndefined(); // > 4000 words
    expect(decodeAppReceipt('#r=' + 'A'.repeat(MAX_FRAGMENT + 1))).toBeUndefined();
  });

  it('drops oversized text and a time far in the future', () => {
    const r = decodeAppReceipt(frag({ ...receipt(), t: 'x'.repeat(1001), s: Date.now() + 1e12 }), new Date(2026, 11, 6))!;
    expect(r.text).toBeUndefined();
    expect(r.sharedAt.getFullYear()).toBe(2026);
  });
});
