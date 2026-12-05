import { describe, it, expect } from 'vitest';
import { maskUpiId, normaliseUpiId, upiPayLink } from './upi';

describe('normaliseUpiId', () => {
  it('accepts UPI IDs, trimmed and lowercased', () => {
    expect(normaliseUpiId('  Priya.S@OkAxis ')).toBe('priya.s@okaxis');
    expect(normaliseUpiId('9876543210@ybl')).toBe('9876543210@ybl');
  });
  it('rejects anything else', () => {
    for (const bad of ['', 'priya', '@okaxis', 'a@b', 'priya@', 'pri ya@okaxis', 'x@1bank', 'javascript:alert(1)@x', `${'a'.repeat(65)}@ybl`]) {
      expect(normaliseUpiId(bad)).toBeUndefined();
    }
  });
});

describe('upiPayLink', () => {
  it('builds an NPCI pay link with the amount in rupees', () => {
    const link = upiPayLink({ upiId: 'priya@okaxis', name: 'Priya S', amount: 450, note: 'Splitr · Goa Trip' })!;
    expect(link.startsWith('upi://pay?')).toBe(true);
    const q = new URLSearchParams(link.slice('upi://pay?'.length));
    expect(Object.fromEntries(q)).toEqual({ pa: 'priya@okaxis', pn: 'Priya S', am: '450.00', cu: 'INR', tn: 'Splitr  Goa Trip' });
    expect(link).not.toContain('+');
  });
  it('refuses bad IDs and amounts', () => {
    expect(upiPayLink({ upiId: 'nope', name: 'A', amount: 10, note: '' })).toBeUndefined();
    expect(upiPayLink({ upiId: 'a@ybl', name: 'A', amount: 0, note: '' })).toBeUndefined();
    expect(upiPayLink({ upiId: 'a@ybl', name: 'A', amount: 100001, note: '' })).toBeUndefined();
  });
  it('keeps link-breaking characters out of the name and note', () => {
    const q = new URLSearchParams(upiPayLink({ upiId: 'ab@ybl', name: 'A&pa=evil@ybl', amount: 1, note: '?x=1#y' })!.slice(10));
    expect(q.get('pa')).toBe('ab@ybl');
    expect(q.getAll('pa')).toHaveLength(1);
  });
});

describe('maskUpiId', () => {
  it('shows only the start and the bank handle', () => {
    expect(maskUpiId('ravi.kumar@okaxis')).toBe('ra•••@okaxis');
    expect(maskUpiId(' 9876543210@YBL ')).toBe('98•••@ybl');
    expect(maskUpiId('not an id')).toBe('•••');
  });
});
