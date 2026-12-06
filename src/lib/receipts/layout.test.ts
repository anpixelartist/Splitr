import { describe, expect, it } from 'vitest';
import {
  amountFromLayout, fromMlKit, fromTesseract, normalizeUpiId, payeeFromLayout, rupeeAmounts, tidyPayeeLine, upiIdFromLayout,
  type Box, type OcrLine, type OcrPage, type OcrWord,
} from './layout';
import { detectApp, findUpiRef, notPaidReason, parseReceipt } from '.';

// Made-up receipts, laid out the way the readers report them. Every name,
// UPI ID and reference here is invented.

/** A word whose characters are 0.6 × its height wide, each read with `conf` */
function word(text: string, x: number, y: number, h = 40, conf = 0.9): OcrWord {
  const w = h * 0.6;
  const symbols = [...text].map((c, i) => ({ text: c, box: [x + i * w, y, x + (i + 1) * w, y + h] as Box, conf }));
  return { text, box: [x, y, x + text.length * w, y + h], conf, symbols };
}

/** A line of words starting at x, spaced like text */
function line(text: string, x: number, y: number, h = 40): OcrLine {
  let at = x;
  const words = text.split(' ').map(t => { const w = word(t, at, y, h); at = w.box[2] + h * 0.3; return w; });
  return { text, box: [x, y, at, y + h], words };
}

const page = (...lines: OcrLine[]): OcrPage => ({ width: 1080, height: 2400, lines });

/** "₹" read as a doubtful look-alike in front of the digits */
function misreadRupee(lookalike: string, digits: string, x: number, y: number, h = 90): OcrLine {
  const w = word(lookalike + digits, x, y, h);
  w.symbols[0].conf = 0.12;
  return { text: w.text, box: w.box, words: [w] };
}

/** "₹" merged into the first digit: one symbol box wider than the word is tall */
function mergedRupee(digits: string, x: number, y: number, h = 90): OcrLine {
  const w = word(digits, x, y, h);
  w.symbols[0].box = [x, y, x + h * 1.6, y + h];
  return { text: w.text, box: w.box, words: [w] };
}

describe('rupeeAmounts: a ₹ needs proof', () => {
  it('drops a doubtful ₹ look-alike in front', () => {
    expect(rupeeAmounts(page(misreadRupee('7', '204.49', 300, 500)))).toEqual(['204.49']);
    expect(rupeeAmounts(page(misreadRupee('3', '448', 100, 400)))).toEqual(['448']);
  });

  it('keeps a confident first digit: 7204.49 stays unproven, not 204.49', () => {
    expect(rupeeAmounts(page(line('7204.49', 300, 500, 90)))).toEqual([]);
  });

  it('never drops a doubtful character that is not a ₹ look-alike (198 must not become 98)', () => {
    expect(rupeeAmounts(page(misreadRupee('1', '98', 800, 300, 40)))).toEqual([]);
  });

  it('takes a first digit that swallowed the ₹', () => {
    expect(rupeeAmounts(page(mergedRupee('269.00', 300, 500)))).toEqual(['269']);
  });

  it('reads a real ₹ sign', () => {
    expect(rupeeAmounts(page(line('₹1,250.50', 300, 500)))).toEqual(['1250.5']);
  });

  it('ignores masked accounts, UPI IDs and phone numbers', () => {
    const masked = word('•9305', 100, 300);
    masked.symbols[0].conf = 0.2;
    expect(rupeeAmounts(page(
      { text: '•9305@example', box: masked.box, words: [masked] },
      line('+91 oooo 8670', 100, 400),
      line('XXXXXX1234', 100, 500),
    ))).toEqual([]);
  });

  it('the amount only when every ₹ amount agrees', () => {
    expect(amountFromLayout(page(mergedRupee('190', 800, 300, 40), misreadRupee('7', '190', 800, 900, 40)))).toBe('190');
    expect(amountFromLayout(page(mergedRupee('190', 800, 300, 40), misreadRupee('7', '19', 800, 900, 40)))).toBeUndefined();
  });
});

/** A ₹ that a confident reader turned into a look-alike: sure, but less sure than the digits */
function sureMisread(lookalike: string, digits: string, x: number, y: number, h: number): OcrLine {
  const w = word(lookalike + digits, x, y, h, 0.99);
  w.symbols[0].conf = 0.92;
  return { text: w.text, box: w.box, words: [w] };
}

describe('rupeeAmounts: a confident reader (Tesseract)', () => {
  const body = () => [line('Paid to Some Shop', 80, 600), line('Date and time', 80, 700), line('Reference number', 80, 800)];

  it('takes a headline whose first character is a look-alike less sure than the digits', () => {
    expect(rupeeAmounts(page(sureMisread('3', '448', 300, 200, 90), ...body()))).toEqual(['448']);
    expect(rupeeAmounts(page(sureMisread('X', '70', 300, 200, 90), ...body()))).toEqual(['70']);
  });

  it('does not take the same shape in ordinary text', () => {
    expect(rupeeAmounts(page(sureMisread('3', '448', 300, 200, 40), ...body()))).toEqual([]);
  });

  it('takes ordinary-size text when two words elsewhere say the same', () => {
    expect(rupeeAmounts(page(sureMisread('¥', '198', 800, 300, 40), sureMisread('3', '198', 800, 900, 40), ...body()))).toEqual(['198', '198']);
  });

  it('does not take two that disagree', () => {
    expect(amountFromLayout(page(sureMisread('3', '198', 800, 300, 90), sureMisread('3', '189', 800, 900, 90), ...body()))).toBeUndefined();
  });

  it('never makes a year into money (2026 → 26)', () => {
    expect(rupeeAmounts(page(sureMisread('2', '026', 300, 200, 90), ...body()))).toEqual([]);
  });

  it('leaves a merged ₹ and digit to its own rule', () => {
    const merged = mergedRupee('29.00', 300, 500);
    merged.words[0].symbols[0].conf = 0.9;
    for (const s of merged.words[0].symbols.slice(1)) s.conf = 0.99;
    expect(rupeeAmounts(page(merged, ...body()))).toEqual(['29']);
  });
});

describe('tidyPayeeLine', () => {
  it('drops an avatar in front and an amount behind', () => {
    expect(tidyPayeeLine('mA MORNING STAR 155')).toBe('MORNING STAR');
    expect(tidyPayeeLine('e TEA POINT 3198')).toBe('TEA POINT');
    expect(tidyPayeeLine('rg ASHA NAIR 297')).toBe('ASHA NAIR');
    expect(tidyPayeeLine('PB PRIYA BOSE 1')).toBe('PRIYA BOSE');
    expect(tidyPayeeLine('3) RAVI STORES ₹250')).toBe('RAVI STORES');
  });

  it('keeps a real short first word', () => {
    expect(tidyPayeeLine('Al Noor Bakery')).toBe('Al Noor Bakery');
    expect(tidyPayeeLine('Asha Tea Stall')).toBe('Asha Tea Stall');
  });

  it('gives nothing when no name is left', () => {
    expect(tidyPayeeLine('MA 155')).toBe('MA');
    expect(tidyPayeeLine('2155')).toBeUndefined();
  });
});

describe('payeeFromLayout', () => {
  it('PhonePe: the name under "Paid to", not the avatar beside it', () => {
    expect(payeeFromLayout(page(
      line('Paid to', 60, 200),
      line('AN', 60, 300),
      line('ASHA NAIR', 200, 300),
      line('*1234@example', 200, 360),
    ))).toBe('ASHA NAIR');
  });

  it('BHIM: a name wrapped onto a second line is joined back', () => {
    expect(payeeFromLayout(page(
      line('Banking Name', 110, 800, 30),
      line('SUNRISE TRADERS PRIVATE', 110, 860, 30),
      line('LIMITED', 110, 915, 30),
      line('Transaction ID', 110, 1000, 30),
    ))).toBe('SUNRISE TRADERS PRIVATE LIMITED');
  });

  it('super.money, Paytm, GPay: after "To:"', () => {
    expect(payeeFromLayout(page(line('To: MEENA STORES', 100, 500)))).toBe('MEENA STORES');
  });
});

describe('upiIdFromLayout', () => {
  it('puts back an ID wrapped under the "To UPI ID" label', () => {
    expect(upiIdFromLayout(page(
      line('To UPI ID', 110, 1230, 30),
      line('sunrisetrade', 110, 1300),
      line('rsprivate12', 110, 1349),
      line('.pg@examplebank', 110, 1406),
    ))).toBe('sunrisetradersprivate12.pg@examplebank');
  });

  it('never glues a one-word payee onto its ID', () => {
    expect(upiIdFromLayout(page(line('Paid to', 60, 200), line('MEENA', 200, 300), line('meena@example', 200, 345)))).toBe('meena@example');
  });

  it('joins a handle cut in two', () => {
    expect(upiIdFromLayout(page(line('To UPI ID', 110, 1185, 24), line('payfood@exam', 110, 1240), line('plebank', 110, 1290)))).toBe('payfood@examplebank');
  });

  it('removes spaces the reader added and the icon in front', () => {
    expect(upiIdFromLayout(page(line('shop.s31 7kq @pty', 200, 360)))).toBe('shop.s317kq@pty');
    expect(upiIdFromLayout(page(line('D shop.s4abc@pty', 200, 360)))).toBe('shop.s4abc@pty');
  });

  it("takes the payee's ID, never the payer's", () => {
    expect(upiIdFromLayout(page(line('From: ME', 100, 600), line('xxxxxx7712@example', 100, 650)))).toBeUndefined();
    expect(upiIdFromLayout(page(line('To: MEENA', 100, 300), line('meena@example', 100, 350), line('From: ME', 100, 600), line('me@example', 100, 650))))
      .toBe('meena@example');
  });
});

describe('upiIdFromLayout: doubted words', () => {
  it('leaves out an ID whose @ word the reader doubts', () => {
    const l = line('ooxxxx2030@ybl', 100, 300);
    l.words[0].conf = 0.02;
    expect(upiIdFromLayout(page(l))).toBeUndefined();
    l.words[0].conf = 0.8;
    expect(upiIdFromLayout(page(l))).toBeDefined();
  });
});

describe('normalizeUpiId', () => {
  it('keeps the last 4 visible characters of masked IDs', () => {
    expect(normalizeUpiId('xxxxxx4821@ybl')).toBe('*4821@ybl');
    expect(normalizeUpiId('••••••3390@axl')).toBe('*3390@axl');
    expect(normalizeUpiId('•o3390@axl')).toBe('*3390@axl');
    expect(normalizeUpiId('****kart@examplebank')).toBe('*kart@examplebank');
  });

  it('lowercases full IDs and rejects junk', () => {
    expect(normalizeUpiId('Q7720155@YBL')).toBe('q7720155@ybl');
    expect(normalizeUpiId('@ybl')).toBeUndefined();
  });
});

describe('adapters', () => {
  it('Tesseract blocks: confidence 0..100 becomes 0..1', () => {
    const bbox = { x0: 1, y0: 2, x1: 30, y1: 40 };
    const p = fromTesseract([{ paragraphs: [{ lines: [{ text: '₹5', bbox, words: [{ text: '₹5', confidence: 80, bbox, symbols: [{ text: '₹', confidence: 50, bbox }] }] }] }] }], { width: 100, height: 100 });
    expect(p.lines[0].words[0].conf).toBe(0.8);
    expect(p.lines[0].words[0].symbols[0]).toEqual({ text: '₹', conf: 0.5, box: [1, 2, 30, 40] });
  });

  it('ML Kit lines and elements', () => {
    const p = fromMlKit({ width: 10, height: 10, lines: [{ text: 'a', box: [0, 0, 5, 5], elements: [{ text: 'a', box: [0, 0, 5, 5], conf: 0.7, symbols: [] }] }] });
    expect(p.lines[0].words[0]).toEqual({ text: 'a', box: [0, 0, 5, 5], conf: 0.7, symbols: [] });
  });
});

describe('receipts that are not an expense', () => {
  it('failed, pending and received', () => {
    expect(notPaidReason('Payment failed\nTo Shop\n₹495')).toBe('failed');
    expect(notPaidReason('Transaction Pending\n₹50')).toBe('pending');
    expect(notPaidReason('Transaction Successful\nReceived from\nASHA')).toBe('received');
  });

  it('a successful payment mentioning "received by" is still paid', () => {
    expect(notPaidReason('Paid\n₹204.49\nPayment received by SHOP')).toBeUndefined();
  });

  it('fills nothing in from a failed payment, even when the file name has the amount', () => {
    const r = parseReceipt({ fileName: '1 - 495.00 To SHOP on Google Pay.png', ocrText: 'Payment failed\nTo SHOP\n₹495 not debited' });
    expect(r.amount).toBeUndefined();
    expect(r.notPaid).toBe('failed');
  });
});

describe('text-level fixes', () => {
  it('a gateway UPI ID does not make it a Paytm receipt', () => {
    expect(detectApp({ text: 'Paid using PhonePe UPI.', ocrText: 'Paid to\nRAVI\nshop.s2@paytm' })).toBe('phonepe');
    expect(detectApp({ ocrText: 'Paid to\nRAVI\npaytm.s212@pty\nPhonePe Transaction ID' })).toBe('phonepe');
  });

  it('reads "UTR" misread as "UR", and skips digits inside a UPI ID', () => {
    expect(findUpiRef('UR 600000000011')).toBe('600000000011');
    expect(findUpiRef('shop.600000000012@examplebank\n600000000013')).toBe('600000000013');
  });

  it('a layout amount and a text amount that disagree leave it empty', () => {
    const p = page(line('Paid to', 60, 200), line('ASHA', 200, 300), mergedRupee('60', 800, 300, 40));
    expect(parseReceipt({ ocr: p, ocrText: 'Paid to\nASHA\n₹50' }).amount).toBeUndefined();
    expect(parseReceipt({ ocr: p }).amount).toBe('60');
  });
});
