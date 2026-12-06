import { describe, it, expect } from 'vitest';
import { IOS_UPI_APPS, UPI_CHOOSER_LINK } from './upiApps';
import { androidAppPayLink } from './platform';

describe('opening UPI apps', () => {
  it('asks Android for its UPI apps with no payee or amount', () => {
    expect(UPI_CHOOSER_LINK).toBe('upi://pay');
  });

  it('opens iPhone UPI apps with nothing filled in', () => {
    for (const app of IOS_UPI_APPS) expect(app.url).toMatch(/^[a-z]+:\/\/$/);
  });

  it('hands the payment to the Android app, not to a UPI app', () => {
    const link = 'upi://pay?pa=ab%40okaxis&pn=Asha&am=500.00&cu=INR&tn=Splitr%20Goa';
    const intent = androidAppPayLink(link);
    expect(intent).toBe(`intent://pay?upi=${encodeURIComponent(link)}#Intent;scheme=splitr-pay;package=money.splitr.app;end`);
    // The payment details stay inside the upi= value, so Chrome can't read them as the intent's own fields
    expect(intent.split('#')[1]).not.toContain('pa=');
  });
});
