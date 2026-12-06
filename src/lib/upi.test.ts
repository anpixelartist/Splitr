import { describe, it, expect } from 'vitest';
import { maskUpiId, normaliseUpiId, openUpiAppLink, preferredUpiApp, recentUpiChange, rememberUpiApp, UPI_APPS, upiPayLink } from './upi';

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

describe('recentUpiChange', () => {
  const now = new Date('2026-12-06T15:00:00').getTime();
  const hours = (h: number) => now - h * 3600_000;
  it('says when the UPI ID changed in the last 48 hours', () => {
    expect(recentUpiChange(hours(1), now)).toBe('today');
    expect(recentUpiChange(hours(20), now)).toBe('yesterday');
    expect(recentUpiChange(hours(47), now)).toBe('2 days ago');
  });
  it('says nothing after 48 hours, for no time, or a time in the future', () => {
    expect(recentUpiChange(hours(49), now)).toBeUndefined();
    expect(recentUpiChange(undefined, now)).toBeUndefined();
    expect(recentUpiChange(now + 60_000, now)).toBeUndefined();
  });
});

describe('opening a UPI app', () => {
  it('opens each app by package with no payee or amount', () => {
    for (const app of UPI_APPS) {
      const link = openUpiAppLink(app);
      expect(link).toBe(`intent://#Intent;scheme=${app.scheme};package=${app.pkg};end`);
      expect(link).not.toMatch(/[?&](pa|am)=|:\/\/pay/);
    }
  });
});

describe('remembering the UPI app', () => {
  const store = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } } as unknown as Storage;
  };

  it('remembers the app picked last', () => {
    const s = store();
    expect(preferredUpiApp(s)).toBeUndefined();
    rememberUpiApp(UPI_APPS[1], s);
    expect(preferredUpiApp(s)?.name).toBe('PhonePe');
  });

  it('ignores an app it no longer knows', () => {
    const s = store();
    s.setItem('splitr_upi_app', 'com.example.gone');
    expect(preferredUpiApp(s)).toBeUndefined();
  });
});
