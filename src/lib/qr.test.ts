import { describe, it, expect } from 'vitest';
import { qrModules, qrPath } from './qr';
import { upiPayLink } from './upi';

describe('payment QR', () => {
  const link = upiPayLink({ upiId: 'ab@okaxis', name: 'Asha', amount: 500, note: 'Splitr Goa' })!;

  it('makes a square QR with the three corner markers', () => {
    const m = qrModules(link);
    const n = m.length;
    expect(n).toBeGreaterThanOrEqual(21);
    expect(m.every(row => row.length === n)).toBe(true);
    // Finder patterns: solid 7×7 outlines in three corners
    for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
      expect(m[r][c] && m[r][c + 6] && m[r + 6][c] && m[r + 6][c + 6] && m[r + 3][c + 3]).toBe(true);
      expect(m[r + 1][c + 1]).toBe(false);
    }
  });

  it('draws one square per dark module', () => {
    const m = qrModules(link);
    const dark = m.flat().filter(Boolean).length;
    expect(qrPath(m).match(/M/g)?.length).toBe(dark);
  });

  it('is the same QR for the same payment', () => {
    expect(qrModules(link)).toEqual(qrModules(link));
  });
});
