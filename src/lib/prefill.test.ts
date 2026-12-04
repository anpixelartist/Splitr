import { describe, it, expect } from 'vitest';
import { readPrefill, prefillParams, recentGroupIds, markGroupUsed, byRecent, markExpenseAdded, groupUseScores, defaultGroupFor, MAX_DESCRIPTION } from './prefill';

const q = (s: string) => new URLSearchParams(s);

class MemoryStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

describe('readPrefill', () => {
  it('reads a plain amount and description', () => {
    expect(readPrefill(q('amount=450&desc=Swiggy'))).toEqual({ amount: '450', description: 'Swiggy' });
    expect(readPrefill(q('amount=12.5'))).toEqual({ amount: '12.5' });
  });

  it('drops amounts that are not plain positive numbers', () => {
    for (const bad of ['0', '-5', '1e3', '12.345', 'abc', '1,000', '', ' ', 'Infinity', '0.00', '1234567890']) {
      expect(readPrefill(q(`amount=${encodeURIComponent(bad)}`)).amount).toBeUndefined();
    }
  });

  it('cleans the description', () => {
    expect(readPrefill(q(`desc=${encodeURIComponent('  Dinner\n\tat  home ')}`)).description).toBe('Dinner at home');
    expect(readPrefill(q(`desc=${'x'.repeat(500)}`)).description).toHaveLength(MAX_DESCRIPTION);
    expect(readPrefill(q('desc=%20%20'))).toEqual({});
  });

  it('round-trips through prefillParams', () => {
    const p = { amount: '99.9', description: 'Cab & tip' };
    const params = prefillParams(p);
    expect(params.get('add')).toBe('1');
    expect(readPrefill(params)).toEqual(p);
    expect(prefillParams({}).toString()).toBe('add=1');
  });
});

describe('recent groups', () => {
  it('keeps the most recent first, without repeats', () => {
    const s = new MemoryStorage();
    markGroupUsed('a', s); markGroupUsed('b', s); markGroupUsed('a', s);
    expect(recentGroupIds(s)).toEqual(['a', 'b']);
  });

  it('survives bad stored data', () => {
    const s = new MemoryStorage();
    s.setItem('splitr_recent_groups', '{oops');
    expect(recentGroupIds(s)).toEqual([]);
    s.setItem('splitr_recent_groups', '[1,"x"]');
    expect(recentGroupIds(s)).toEqual(['x']);
  });

  it('sorts groups by recent use, keeping the rest in order', () => {
    const groups = ['a', 'b', 'c', 'd'].map(id => ({ id }));
    expect(byRecent(groups, ['c', 'a'], new Map()).map(g => g.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(byRecent(groups, [], new Map()).map(g => g.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('most used groups', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const groups = ['a', 'b', 'c', 'd'].map(id => ({ id }));

  it('puts the group with the most expenses added first, ahead of one just opened', () => {
    const s = new MemoryStorage();
    markExpenseAdded('b', s, 0); markExpenseAdded('b', s, 0); markExpenseAdded('c', s, 0);
    expect(byRecent(groups, ['d', 'c'], groupUseScores(s, 0)).map(g => g.id)).toEqual(['b', 'c', 'd', 'a']);
  });

  it('lets old use fade, so this month beats an old trip', () => {
    const s = new MemoryStorage();
    for (let i = 0; i < 4; i++) markExpenseAdded('trip', s, 0);
    markExpenseAdded('flat', s, 90 * DAY); markExpenseAdded('flat', s, 90 * DAY);
    const scores = groupUseScores(s, 90 * DAY);
    expect(scores.get('flat')!).toBeGreaterThan(scores.get('trip')!);
  });

  it('survives bad stored data', () => {
    const s = new MemoryStorage();
    s.setItem('splitr_group_use', '[1]');
    expect(groupUseScores(s).size).toBe(0);
    s.setItem('splitr_group_use', '{"x":{"score":"9","at":0},"y":{"score":2,"at":0}}');
    expect([...groupUseScores(s, 0).keys()]).toEqual(['y']);
  });

  it('suggests the most used rupee group for a receipt', () => {
    const sorted = [{ id: 'gbp', currency: 'GBP' }, { id: 'old' }, { id: 'inr', currency: 'INR' }];
    expect(defaultGroupFor(sorted, 'INR')?.id).toBe('old');
    expect(defaultGroupFor([{ id: 'gbp', currency: 'GBP' }], 'INR')?.id).toBe('gbp');
    expect(defaultGroupFor([], 'INR')).toBeUndefined();
  });
});
