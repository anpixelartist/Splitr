import { describe, it, expect } from 'vitest';
import { isReceiptKey, newReceiptKey, receiptRefHash } from './key';
import { hashRef } from './index';
import { clearHandOff, handOffReceipt, receiptFor } from './handoff';

describe('receipt keys', () => {
  it('makes 32 random bytes as base64, different each time', () => {
    const a = newReceiptKey();
    expect(isReceiptKey(a)).toBe(true);
    expect(newReceiptKey()).not.toBe(a);
    expect(isReceiptKey('short')).toBe(false);
    expect(isReceiptKey(42)).toBe(false);
  });

  it('hashes a reference with the group key: same group same hash, other group or plain SHA-256 different', async () => {
    const k1 = newReceiptKey();
    const k2 = newReceiptKey();
    const h = await receiptRefHash(k1, '431209876543');
    expect(h).toMatch(/^[0-9a-f]{64}$/); // the stored shape the rules already accept
    expect(await receiptRefHash(k1, '431209876543')).toBe(h);
    expect(await receiptRefHash(k2, '431209876543')).not.toBe(h);
    expect(await hashRef('431209876543')).not.toBe(h);
  });
});

describe('receipt hand-off', () => {
  it('gives the receipt back only for its own token, until cleared', () => {
    const token = handOffReceipt({ app: 'phonepe', ref: '431209876543' });
    expect(receiptFor(token)).toEqual({ app: 'phonepe', ref: '431209876543' });
    expect(receiptFor('other')).toBeUndefined();
    expect(receiptFor(undefined)).toBeUndefined();
    const newer = handOffReceipt({ app: 'gpay', ref: '111122223333' });
    expect(receiptFor(token)).toBeUndefined(); // only the latest share waits
    clearHandOff();
    expect(receiptFor(newer)).toBeUndefined();
  });
});
