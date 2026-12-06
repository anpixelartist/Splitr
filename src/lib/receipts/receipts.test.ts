// All samples here are MADE UP. They copy each app's labels and layout, never a
// real receipt: this repo is public. Names, amounts and references are invented.
import { describe, it, expect } from 'vitest';
import { parseReceipt, findRupeeAmount, findMisreadRupee, findUpiRef, findDate, cleanAmount, cleanPayee, detectApp, hashRef } from './index';

const SHARED = new Date(2026, 11, 5, 12, 0); // 5 Dec 2026

const PHONEPE = `Transaction Successful
10:37 pm on 04 Dec 2026
Paid to
Asha Tea Stall
₹500
Bank Of Example
Transfer Details
PhonePe Transaction ID
T2612042237000000000001
UTR: 600000000001
Debited from
XXXXXXXX1234 ₹500`;

const BHIM = `Paid
₹931.00
22nd Nov 26, 08:33 pm
Banking Name
RAVI KUMAR
To UPI ID
ravi@example
Transaction ID
600000000002
Powered by BHIM`;

const SUPERMONEY = `Payment Successful
₹10
To: Meena Stores
meena@example
Example Bank
UPI reference ID: 600000000003
December 3 at 9:16 PM
super.money`;

const PAYTM_OCR = `Paid Successfully
₹200
Rupees Two Hundred Only
To: Reliance Retail Limited
UPI ID: retail@example
UPI Ref No: 600000000004
09:21 AM, 04 Dec 2026`;

const GPAY_OCR = `₹15
To KIRAN
Completed
15 Sept 2026, 10:42 pm
UPI transaction ID
600000000005
To: KIRAN ••••@oksbi
Google transaction ID
CICAgABCDEFGHIJ`;

describe('parseReceipt per app', () => {
  it('PhonePe', () => {
    expect(parseReceipt({ ocrText: PHONEPE, sharedAt: SHARED })).toEqual({
      app: 'phonepe', amount: '500', payee: 'Asha Tea Stall', ref: '600000000001', date: '2026-12-04',
    });
  });

  it('BHIM', () => {
    expect(parseReceipt({ ocrText: BHIM, sharedAt: SHARED })).toEqual({
      app: 'bhim', amount: '931', payee: 'RAVI KUMAR', ref: '600000000002', date: '2026-11-22', upiId: 'ravi@example',
    });
  });

  it('super.money (date without a year)', () => {
    expect(parseReceipt({ ocrText: SUPERMONEY, sharedAt: SHARED })).toEqual({
      app: 'supermoney', amount: '10', payee: 'Meena Stores', ref: '600000000003', date: '2026-12-03', upiId: 'meena@example',
    });
  });

  it('Paytm from the share text alone, no OCR', () => {
    expect(parseReceipt({ text: 'Hey, I paid ₹200.00 to Reliance Retail Limited using paytm.' })).toEqual({
      app: 'paytm', amount: '200', payee: 'Reliance Retail Limited',
    });
  });

  it('Paytm with the image read too', () => {
    expect(parseReceipt({
      text: 'Hey, I paid ₹200.00 to Reliance Retail Limited using paytm.', ocrText: PAYTM_OCR, sharedAt: SHARED,
    })).toEqual({ app: 'paytm', amount: '200', payee: 'Reliance Retail Limited', ref: '600000000004', date: '2026-12-04', upiId: 'retail@example' });
  });

  it('Google Pay from the file name alone', () => {
    expect(parseReceipt({ fileName: '1733400000000 - 15.00 To KIRAN on Google Pay.png' })).toEqual({
      app: 'gpay', amount: '15', payee: 'KIRAN',
    });
  });

  it('Google Pay with the image read too', () => {
    expect(parseReceipt({ fileName: '1 - 15.00 To KIRAN on Google Pay.png', ocrText: GPAY_OCR, sharedAt: SHARED }))
      .toEqual({ app: 'gpay', amount: '15', payee: 'KIRAN', ref: '600000000005', date: '2026-09-15' });
  });

  it('leaves the amount empty when two sources disagree', () => {
    const r = parseReceipt({ fileName: '1 - 15.00 To KIRAN on Google Pay.png', ocrText: GPAY_OCR.replace('₹15', '₹16') });
    expect(r.amount).toBeUndefined();
  });

  it('promo-only share text and an unknown app give only what is certain', () => {
    expect(parseReceipt({ text: 'Pay bills and earn rewards! Download now', ocrText: 'Paid ₹75\nRef 600000000009' }))
      .toEqual({ amount: '75', ref: '600000000009' });
    expect(parseReceipt({})).toEqual({});
  });
});

describe('findRupeeAmount', () => {
  it('needs a ₹ sign', () => {
    expect(findRupeeAmount('Paid 500')).toBeUndefined();
    expect(findRupeeAmount('₹ 1,23,456.50')).toBe('123456.5');
    expect(findRupeeAmount('₹1,234')).toBe('1234');
  });

  it('gives up when ₹ figures disagree (cashback, balance)', () => {
    expect(findRupeeAmount('₹500\nCashback ₹5')).toBeUndefined();
    expect(findRupeeAmount('₹500\nDebited ₹500.00')).toBe('500');
  });

  it('rejects zero and over-precise amounts', () => {
    expect(findRupeeAmount('₹0')).toBeUndefined();
    expect(findRupeeAmount('₹1.234')).toBeUndefined();
    expect(findRupeeAmount('You paid ₹200.')).toBe('200');
  });
});

describe('findMisreadRupee (OCR lost the ₹ sign)', () => {
  // Real Tesseract output for a made-up dark PhonePe-style receipt
  const OCR = 'Paid to\n\nAsha Tea Stall\n\n3500\n\nTransfer Details\nUTR: 600000000001\nDebited from\nXXXXXXXX1234 500\n';

  it('takes N when "N" and a misread "₹N" both appear', () => {
    expect(findMisreadRupee(OCR)).toBe('500');
    expect(findMisreadRupee('%931.00\nPaid 931.00')).toBe('931');
    expect(findMisreadRupee('23500\n3500')).toBe('3500');
  });

  it('never trusts a single sighting', () => {
    expect(findMisreadRupee('3500')).toBeUndefined();
    expect(findMisreadRupee('Paid to\nShop\n2500\nUTR: 600000000001')).toBeUndefined();
  });

  it('ignores figures in times and dates', () => {
    expect(findMisreadRupee('10:37 pm\n7 items')).toBeUndefined();
    expect(findMisreadRupee('22nd Nov 26, 08:33 pm\n6')).toBeUndefined();
    expect(findMisreadRupee('December 23 at 9:16 PM\n3')).toBeUndefined();
  });

  it('gives up when more than one amount qualifies', () => {
    expect(findMisreadRupee('3500\n500\n2120\n120')).toBeUndefined();
  });

  it('ignores digits inside longer numbers and references', () => {
    expect(findMisreadRupee('XXXXXXXX1234\n234')).toBeUndefined();
    expect(findMisreadRupee('600000000001\n00000000001')).toBeUndefined();
  });

  it('is used by parseReceipt only when no ₹ was read', () => {
    expect(parseReceipt({ ocrText: `PhonePe\n${OCR}` }).amount).toBe('500');
    expect(parseReceipt({ ocrText: `PhonePe\n₹500\n${OCR}` }).amount).toBe('500');
  });
});

describe('findUpiRef', () => {
  it('prefers the labelled reference', () => {
    expect(findUpiRef('Order 123456789012\nUTR: 600000000001')).toBe('600000000001');
  });
  it('uses a lone unlabelled 12-digit number, never one of several', () => {
    expect(findUpiRef('ref\n600000000001')).toBe('600000000001');
    expect(findUpiRef('111111111111 222222222222')).toBeUndefined();
    expect(findUpiRef('T2612042237000000000001')).toBeUndefined();
  });
});

describe('findDate', () => {
  it('reads each app format', () => {
    expect(findDate('10:37 pm on 04 Dec 2026')).toBe('2026-12-04');
    expect(findDate('22nd Nov 26, 08:33 pm')).toBe('2026-11-22');
    expect(findDate('09:21 AM, 04 Dec 2026')).toBe('2026-12-04');
    expect(findDate('15 Sept 2026, 10:42 pm')).toBe('2026-09-15');
  });
  it('gives a missing year from the share time', () => {
    expect(findDate('December 3 at 9:16 PM', SHARED)).toBe('2026-12-03');
    // Shared in early January about a late-December payment: last year
    expect(findDate('December 30 at 9:16 PM', new Date(2027, 0, 2))).toBe('2026-12-30');
  });
  it('rejects impossible dates', () => {
    expect(findDate('31 Feb 2026')).toBeUndefined();
  });
});

describe('helpers', () => {
  it('cleanAmount', () => {
    expect(cleanAmount('200.00')).toBe('200');
    expect(cleanAmount('931.50')).toBe('931.5');
    expect(cleanAmount('0.00')).toBeUndefined();
  });
  it('cleanPayee strips markup and rejects bare numbers', () => {
    expect(cleanPayee('<b>Asha</b> Stall')).not.toMatch(/[<>]/);
    expect(cleanPayee('9876543210')).toBeUndefined();
    expect(cleanPayee('  ')).toBeUndefined();
  });
  it('detectApp', () => {
    expect(detectApp({ ocrText: 'Powered by BHIM' })).toBe('bhim');
    expect(detectApp({ ocrText: 'nothing' })).toBeUndefined();
  });
  it('hashRef is a stable 64-character hex string', async () => {
    const h = await hashRef('600000000001');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashRef('600000000001')).toBe(h);
    expect(await hashRef('600000000002')).not.toBe(h);
  });
});
