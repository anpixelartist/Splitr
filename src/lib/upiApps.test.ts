import { describe, it, expect } from 'vitest';
import { openUpiAppLink, preferredUpiApp, rememberUpiApp, searchUpiApps, UPI_APPS, UPI_CHOOSER_LINK } from './upiApps';

describe('UPI apps', () => {
  it('lists each app once', () => {
    expect(new Set(UPI_APPS.map(a => a.pkg)).size).toBe(UPI_APPS.length);
  });

  it('opens an app by package, with no payee or amount', () => {
    for (const app of UPI_APPS) {
      const link = openUpiAppLink(app);
      expect(link).toContain(`package=${app.pkg};`);
      expect(link).not.toMatch(/[?&](pa|am)=|:\/\/pay|scheme=upi/);
    }
    expect(openUpiAppLink({ name: 'PhonePe', pkg: 'com.phonepe.app', scheme: 'phonepe' }))
      .toBe('intent://#Intent;scheme=phonepe;package=com.phonepe.app;end');
  });

  it('asks Android for its UPI apps with no payee or amount', () => {
    expect(UPI_CHOOSER_LINK).toBe('upi://pay');
  });

  it('finds apps however the name is typed', () => {
    expect(searchUpiApps('supermoney').map(a => a.name)).toEqual(['super.money']);
    expect(searchUpiApps('sbi').map(a => a.name)).toEqual(['YONO SBI', 'BHIM SBI Pay']);
    expect(searchUpiApps('  ')).toHaveLength(UPI_APPS.length);
    expect(searchUpiApps('zzz')).toEqual([]);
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

  it('ignores an app it no longer lists', () => {
    const s = store();
    s.setItem('splitr_upi_app', 'com.example.gone');
    expect(preferredUpiApp(s)).toBeUndefined();
  });
});
