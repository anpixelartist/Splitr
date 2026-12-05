// The share page reads a receipt before anyone picks a group, but its
// reference can only be hashed with the chosen group's key. Until then it
// waits here, in this tab's memory only: never in storage, links or history.

import type { RECEIPT_APPS } from '../../types';

export type SharedReceipt = { app: (typeof RECEIPT_APPS)[number]; ref: string };

let pending: { token: string; receipt: SharedReceipt } | null = null;

/** Keeps the receipt and returns a token for the navigation state */
export function handOffReceipt(receipt: SharedReceipt): string {
  const token = crypto.randomUUID();
  pending = { token, receipt };
  return token;
}

/** The receipt for this token, if it's still the one waiting */
export const receiptFor = (token: unknown): SharedReceipt | undefined =>
  pending && typeof token === 'string' && pending.token === token ? pending.receipt : undefined;

/** Forget it, once the expense is saved or the form is closed */
export const clearHandOff = () => { pending = null; };
