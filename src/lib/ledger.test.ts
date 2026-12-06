import { describe, it, expect } from 'vitest';
import { ledger, expenseCounts, peopleOf, planAfterPending, overpayment } from './ledger';
import { AUTO_CONFIRM_MS } from './payments';
import { calculateBalances } from './settlement';
import type { Expense, SettlementRecord } from '../types';

const group = {
  members: ['alice', 'bob'],
  memberNames: { alice: 'Alice', bob: 'Bob', dev: 'Dev (left)' },
  participants: [{ id: 'p1', name: 'Carol' }],
  participantIds: ['p1'],
};
const people = peopleOf(group);

const expense = (over: Partial<Expense> = {}): Expense => ({
  id: 'e1', groupId: 'g', description: 'Dinner', amount: 300, paidBy: 'alice', createdBy: 'alice', createdAt: '',
  splits: [{ userId: 'alice', amount: 150 }, { userId: 'bob', amount: 150 }], ...over,
});
const pay = (over: Partial<SettlementRecord> = {}): SettlementRecord => ({
  id: 's1', groupId: 'g', from: 'bob', to: 'alice', amount: 150, recordedBy: 'bob', createdAt: '',
  status: 'pending', recordedAt: 1_000_000, ...over,
});
const WEEK_LATER = 1_000_000 + AUTO_CONFIRM_MS;

describe('expenses that count', () => {
  it('counts a normal expense, and the people who left or have no app', () => {
    expect(expenseCounts(expense(), people)).toBe(true);
    expect(expenseCounts(expense({ paidBy: 'dev', splits: [{ userId: 'p1', amount: 300 }] }), people)).toBe(true);
  });

  it('allows an old rounding cent per share', () => {
    expect(expenseCounts(expense({ amount: 100, splits: [
      { userId: 'alice', amount: 33.33 }, { userId: 'bob', amount: 33.33 }, { userId: 'p1', amount: 33.33 },
    ] }), people)).toBe(true);
  });

  it('ignores shares that do not add up to the total', () => {
    expect(expenseCounts(expense({ amount: 1, splits: [{ userId: 'alice', amount: 5000 }] }), people)).toBe(false);
    expect(expenseCounts(expense({ splits: [{ userId: 'bob', amount: 150 }] }), people)).toBe(false);
  });

  it('ignores anyone outside the group, and amounts that are not numbers', () => {
    expect(expenseCounts(expense({ paidBy: 'ghost' }), people)).toBe(false);
    expect(expenseCounts(expense({ splits: [{ userId: 'ghost', amount: 300 }] }), people)).toBe(false);
    expect(expenseCounts(expense({ splits: [{ userId: 'alice', amount: -150 }, { userId: 'bob', amount: 450 }] }), people)).toBe(false);
    expect(expenseCounts(expense({ amount: 'x' as unknown as number }), people)).toBe(false);
  });

  it('leaves ignored expenses out of balances', () => {
    const l = ledger(group, [expense(), expense({ id: 'bad', amount: 1, splits: [{ userId: 'bob', amount: 5000 }] })], []);
    expect(l.ignoredExpenses.map(e => e.id)).toEqual(['bad']);
    expect(calculateBalances(l.expenses, l.payments).bob.netBalance).toBe(-150);
  });
});

describe('payments that count', () => {
  it('counts confirmed payments, not pending, rejected or cancelled ones', () => {
    const l = ledger(group, [expense()], [
      pay({ id: 'c', status: 'confirmed' }), pay({ id: 'p' }), pay({ id: 'r', status: 'rejected' }), pay({ id: 'x', status: 'cancelled' }),
    ], 1_000_001);
    expect(l.payments.map(r => r.id)).toEqual(['c']);
    expect([...l.status]).toEqual([['c', 'confirmed'], ['p', 'pending'], ['r', 'rejected'], ['x', 'cancelled']]);
  });

  it('ignores payments with someone outside the group', () => {
    const l = ledger(group, [expense()], [pay({ to: 'ghost', status: 'confirmed' })]);
    expect(l.payments).toEqual([]);
    expect(l.status.get('s1')).toBe('cancelled');
  });

  it('auto-confirms after 7 days up to what was owed', () => {
    expect(ledger(group, [expense()], [pay()], WEEK_LATER - 1).status.get('s1')).toBe('pending');
    const l = ledger(group, [expense()], [pay()], WEEK_LATER);
    expect(l.status.get('s1')).toBe('confirmed');
    expect(calculateBalances(l.expenses, l.payments).bob.netBalance).toBe(0);
  });

  it('auto-confirms a real payment to someone who is not owed overall', () => {
    const l = ledger(group, [expense()], [pay({ to: 'p1', amount: 100 })], WEEK_LATER);
    expect(l.status.get('s1')).toBe('confirmed');
  });

  it('keeps a payment bigger than the payer\'s debt waiting for the receiver', () => {
    const l = ledger(group, [expense()], [pay({ amount: 99_999_999 })], WEEK_LATER * 2);
    expect(l.status.get('s1')).toBe('pending');
    expect(l.payments).toEqual([]);
  });

  it('counts overdue payments oldest first, each reducing what is still owed', () => {
    const l = ledger(group, [expense()], [
      pay({ id: 'second', amount: 100, recordedAt: 2_000_000 }),
      pay({ id: 'first', amount: 100, recordedAt: 1_000_000 }),
    ], WEEK_LATER * 2);
    expect(l.status.get('first')).toBe('confirmed');
    expect(l.status.get('second')).toBe('pending'); // only 50 was left
  });
});

describe('paying the same debt twice', () => {
  // Alice paid 300, split with Bob: Bob owes Alice 150
  const dinner = [expense()];

  it('stops offering a debt once its payment is waiting for confirmation', () => {
    const settlements = [pay()];
    expect(planAfterPending(ledger(group, dinner, settlements, 0), settlements)).toEqual([]);
  });

  it('offers only what is left after a partial payment', () => {
    const settlements = [pay({ amount: 100 })];
    expect(planAfterPending(ledger(group, dinner, settlements, 0), settlements)).toEqual([{ from: 'bob', to: 'alice', amount: 50 }]);
  });

  it('offers the debt again when the payment is rejected', () => {
    const settlements = [pay({ status: 'rejected' })];
    expect(planAfterPending(ledger(group, dinner, settlements, 0), settlements)).toEqual([{ from: 'bob', to: 'alice', amount: 150 }]);
  });

  it('flags confirming a second payment for a debt already paid', () => {
    const first = pay({ id: 's1', status: 'confirmed' });
    const again = pay({ id: 's2' });
    const l = ledger(group, dinner, [first, again], 0);
    expect(overpayment(l, again)).toBe(150);
    // Confirming it anyway would leave Alice, who was paid, owing Bob
    expect(calculateBalances(dinner, [first, { ...again, status: 'confirmed' }]).alice.netBalance).toBe(-150);
  });

  it("doesn't flag a payment that fits what's owed", () => {
    const l = ledger(group, dinner, [pay({ amount: 100, status: 'confirmed' }), pay({ id: 's2', amount: 50 })], 0);
    expect(overpayment(l, pay({ id: 's2', amount: 50 }))).toBe(0);
    expect(overpayment(ledger(group, dinner, [pay()], 0), pay())).toBe(0);
  });
});
