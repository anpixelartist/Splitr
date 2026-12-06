// Pay & split: paying a group member through their UPI app (docs/upi-capture/vision.md §3).
// The payment details go in a QR that the payer's own UPI app scans: NPCI
// doesn't let another app open a person-to-person payment (OC 76A). Splitr gets
// nothing back from the UPI app, so the payee's "received" confirmation stays the proof.

/** A UPI ID (VPA) such as name@okbank: same shape as firestore.rules validUpiId */
const UPI_ID = /^[a-z0-9._-]{2,64}@[a-z][a-z0-9.-]{1,32}$/;

/** Trimmed and lowercased; undefined when it isn't a UPI ID */
export function normaliseUpiId(raw: string): string | undefined {
  const v = raw.trim().toLowerCase();
  return UPI_ID.test(v) ? v : undefined;
}

/**
 * upi://pay details for an amount in rupees, put in a QR (not opened as a link). NPCI's link format: pa (payee
 * address), pn (payee name), am (amount, 2 decimals), cu (currency), tn (note).
 */
export function upiPayLink(p: { upiId: string; name: string; amount: number; note: string }): string | undefined {
  const pa = normaliseUpiId(p.upiId);
  if (!pa || !(p.amount > 0) || p.amount > 100000) return undefined; // UPI's usual per-payment cap
  const q = new URLSearchParams({
    pa,
    pn: p.name.replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 50) || 'Splitr member',
    am: p.amount.toFixed(2),
    cu: 'INR',
    tn: p.note.replace(/[^\p{L}\p{N} .,'-]/gu, '').slice(0, 50),
  });
  return `upi://pay?${q.toString().replace(/\+/g, '%20')}`;
}

/**
 * A UPI ID for showing to other people: the first two characters, then dots,
 * then the bank handle ("ra•••@okaxis"). Many UPI IDs are phone numbers.
 */
export function maskUpiId(upiId: string): string {
  const id = normaliseUpiId(upiId);
  if (!id) return '•••';
  const [name, bank] = id.split('@');
  return `${name.slice(0, 2)}•••@${bank}`;
}

/** How long payers are warned after someone changes their UPI ID */
export const UPI_CHANGE_WARNING_MS = 48 * 60 * 60 * 1000;

/**
 * "today", "yesterday" or "2 days ago" when the UPI ID changed within the
 * warning window, else undefined (also for a time in the future).
 */
export function recentUpiChange(changedAt: number | undefined, now = Date.now()): string | undefined {
  if (changedAt === undefined || !Number.isFinite(changedAt)) return undefined;
  const age = now - changedAt;
  if (age < 0 || age >= UPI_CHANGE_WARNING_MS) return undefined;
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
  const days = Math.ceil((startOfToday.getTime() - changedAt) / (24 * 60 * 60 * 1000));
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

/** UPI apps Splitr can open, with nothing filled in (Android only) */
export const UPI_APPS = [
  { name: 'GPay', pkg: 'com.google.android.apps.nbu.paisa.user', scheme: 'tez' },
  { name: 'PhonePe', pkg: 'com.phonepe.app', scheme: 'phonepe' },
  { name: 'Paytm', pkg: 'net.one97.paytm', scheme: 'paytmmp' },
] as const;

/**
 * A link that opens a UPI app on its home screen: no payee, no amount, so it
 * isn't a payment request (NPCI only bars opening a person-to-person payment).
 * Chrome on Android opens the app, or its Play Store page if it isn't installed.
 */
export const openUpiAppLink = (app: (typeof UPI_APPS)[number]) =>
  `intent://#Intent;scheme=${app.scheme};package=${app.pkg};end`;

/** intent:// links only work in Chrome-based browsers on Android */
export const isAndroid = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

const APP_KEY = 'splitr_upi_app';
type UpiApp = (typeof UPI_APPS)[number];

/** The UPI app this person opened last from Splitr, so the pay sheet shows just that one */
export function preferredUpiApp(store: Storage | null = typeof localStorage === 'undefined' ? null : localStorage): UpiApp | undefined {
  try { return UPI_APPS.find(a => a.pkg === store?.getItem(APP_KEY)); } catch { return undefined; }
}

export function rememberUpiApp(app: UpiApp, store: Storage | null = typeof localStorage === 'undefined' ? null : localStorage): void {
  try { store?.setItem(APP_KEY, app.pkg); } catch { /* storage blocked: they'll pick again */ }
}
