import { describe, it, expect } from 'vitest';
import { mergeContacts } from './accountMove';
import { applyClaims } from './claims';
import type { Expense, SettlementRecord } from '../types';

describe('moving a guest into a Google account', () => {
  it('keeps the Google contacts and adds new ones from the guest, each name once', () => {
    const mine = [{ id: '1', name: 'Priya' }, { id: '2', name: 'Amit' }];
    const guest = [{ id: 'a', name: ' priya ' }, { id: 'b', name: 'Rahul' }];
    expect(mergeContacts(mine, guest).map(c => c.name)).toEqual(['Priya', 'Amit', 'Rahul']);
  });

  it('counts what the guest paid, owes, added and recorded as the Google account', () => {
    const e = { id: 'e', groupId: 'g', description: 'Taxi', amount: 30, paidBy: 'guest', createdBy: 'guest', createdAt: '',
      splits: [{ userId: 'guest', amount: 15 }, { userId: 'alice', amount: 15 }] } as Expense;
    const s = { id: 's', groupId: 'g', from: 'guest', to: 'alice', amount: 15, recordedBy: 'guest', createdAt: '' } as SettlementRecord;
    const { expenses, settlements } = applyClaims([e], [s], { guest: 'goog' });
    expect(expenses[0]).toMatchObject({ paidBy: 'goog', createdBy: 'goog', splits: [{ userId: 'goog' }, { userId: 'alice' }] });
    expect(settlements[0]).toMatchObject({ from: 'goog', to: 'alice', recordedBy: 'goog' });
  });
});
