import type { Expense, PaymentStatus, SettlementRecord, SettlementTransaction } from '../types';
import { AUTO_CONFIRM_MS } from './payments';
import { calculateBalances, calculateSettlements } from './settlement';

// What counts toward balances. The app and the connector both read through
// here, so a record written around their own checks (straight to Firestore)
// changes nothing anyone sees. firestore.rules can't add up a list, so this
// is where shares are checked against the total.
//
// Expects claims already resolved (lib/claims.ts applyClaims).

type Roster = {
  members: string[];
  memberNames?: Record<string, string>;
  participants?: { id: string }[];
  participantIds?: string[];
  claims?: Record<string, string>;
};

/** Everyone who belongs to the group: members, people who left, name-only participants. */
export function peopleOf(group: Roster): Set<string> {
  return new Set([
    ...group.members,
    ...Object.keys(group.memberNames ?? {}),
    ...(group.participantIds ?? []),
    ...(group.participants ?? []).map(p => p.id),
    ...Object.values(group.claims ?? {}),
  ]);
}

const cents = (n: number) => Math.round(n * 100);
const isAmount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/**
 * True when Splitr could have saved this expense: a positive total, paid by
 * and split between people in the group, and shares that add up. Older
 * expenses may be off by a rounding cent per share, so that much is allowed.
 */
export function expenseCounts(e: Expense, people: Set<string>): boolean {
  if (!isAmount(e.amount) || e.amount <= 0 || !people.has(e.paidBy)) return false;
  if (!Array.isArray(e.splits) || e.splits.length === 0) return false;
  let sum = 0;
  for (const s of e.splits) {
    if (!s || !people.has(s.userId) || !isAmount(s.amount) || s.amount < 0) return false;
    sum += cents(s.amount);
  }
  return Math.abs(sum - cents(e.amount)) <= e.splits.length;
}

export type Ledger = {
  /** Expenses that count toward balances */
  expenses: Expense[];
  /** Expenses Splitr couldn't have saved (shares don't add up, or someone outside the group) */
  ignoredExpenses: Expense[];
  /** Payments that count toward balances */
  payments: SettlementRecord[];
  /** What each payment means right now */
  status: Map<string, PaymentStatus>;
};

/**
 * Splits expenses and payments into what counts and what doesn't.
 *
 * A payment nobody confirmed or rejected within 7 days counts automatically,
 * but only up to what the payer still owed: nobody can wipe out more than
 * their own debt by waiting. A bigger one keeps waiting for the receiver.
 */
export function ledger(
  group: Roster,
  expenses: Expense[],
  settlements: SettlementRecord[],
  now = Date.now(),
): Ledger {
  const people = peopleOf(group);
  const counted: Expense[] = [];
  const ignoredExpenses: Expense[] = [];
  for (const e of expenses) (expenseCounts(e, people) ? counted : ignoredExpenses).push(e);

  const status = new Map<string, PaymentStatus>();
  const payments: SettlementRecord[] = [];
  const overdue: SettlementRecord[] = [];
  for (const r of settlements) {
    const s = r.status ?? 'confirmed';
    if (!people.has(r.from) || !people.has(r.to) || r.from === r.to || !isAmount(r.amount) || r.amount <= 0) {
      status.set(r.id, 'cancelled'); // not a payment between two people in the group
    } else if (s === 'confirmed') {
      payments.push(r);
      status.set(r.id, 'confirmed');
    } else if (s === 'pending' && r.recordedAt !== undefined && now - r.recordedAt >= AUTO_CONFIRM_MS) {
      overdue.push(r);
    } else {
      status.set(r.id, s);
    }
  }

  // Oldest first, each one reducing what's still owed
  const owed: Record<string, number> = {};
  for (const [id, b] of Object.entries(calculateBalances(counted, payments))) owed[id] = cents(b.netBalance);
  overdue.sort((a, b) => (a.recordedAt ?? 0) - (b.recordedAt ?? 0));
  for (const r of overdue) {
    const c = cents(r.amount);
    if (c <= -(owed[r.from] ?? 0)) {
      payments.push(r);
      status.set(r.id, 'confirmed');
      owed[r.from] = (owed[r.from] ?? 0) + c;
      owed[r.to] = (owed[r.to] ?? 0) - c;
    } else {
      status.set(r.id, 'pending');
    }
  }

  return { expenses: counted, ignoredExpenses, payments, status };
}

/** Payments still waiting for the receiver to confirm */
export const pendingOf = (l: Ledger, settlements: SettlementRecord[]): SettlementRecord[] =>
  settlements.filter(r => l.status.get(r.id) === 'pending');

/**
 * Who still has to pay whom. A payment waiting for confirmation was made, so
 * it's taken off here even though balances don't count it yet: otherwise the
 * same debt is offered again, gets paid or recorded twice, and once both are
 * confirmed the person who was paid ends up owing it back. A rejected payment
 * stops being pending, and the debt comes back.
 */
export function planAfterPending(l: Ledger, settlements: SettlementRecord[]): SettlementTransaction[] {
  return calculateSettlements(calculateBalances(l.expenses, [...l.payments, ...pendingOf(l, settlements)]));
}

/**
 * How much more than the payer still owes this payment would be, if it were
 * confirmed now (0 when it fits). More than 0 usually means it was recorded twice.
 */
export function overpayment(l: Ledger, r: SettlementRecord): number {
  const owed = Math.max(0, -cents(calculateBalances(l.expenses, l.payments)[r.from]?.netBalance ?? 0));
  return Math.max(0, cents(r.amount) - owed) / 100;
}
