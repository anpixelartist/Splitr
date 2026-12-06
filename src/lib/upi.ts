// Pay & split: paying a group member through their UPI app (docs/upi-capture/vision.md §3).
// Splitr only builds the link the person taps; it gets nothing back from the
// UPI app, so the payee's "received" confirmation stays the proof.

/** A UPI ID (VPA) such as name@okbank: same shape as firestore.rules validUpiId */
const UPI_ID = /^[a-z0-9._-]{2,64}@[a-z][a-z0-9.-]{1,32}$/;

/** Trimmed and lowercased; undefined when it isn't a UPI ID */
export function normaliseUpiId(raw: string): string | undefined {
  const v = raw.trim().toLowerCase();
  return UPI_ID.test(v) ? v : undefined;
}

/**
 * upi://pay link for an amount in rupees. NPCI's link format: pa (payee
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

/** upi:// links only open an app on Android phones */
export const canOpenUpiLinks = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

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
