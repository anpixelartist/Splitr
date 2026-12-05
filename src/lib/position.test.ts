import { describe, it, expect } from 'vitest';
import { firstName, glance, greeting, loadPositions, savePosition, type PositionMap } from './position';
import type { Group } from '../types';

const group = (id: string, currency: string | undefined, n?: number): Group => ({
  id, name: `Group ${id}`, members: ['me'], createdAt: '2026-01-01', ...(currency ? { currency } : {}),
  ...(n === undefined ? {} : { activity: { n, at: 0, by: 'x', kind: 'expense' as const } }),
});

const memoryStore = (): Storage => {
  const m = new Map<string, string>();
  return {
    getItem: k => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); },
    clear: () => m.clear(),
    key: i => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
};

describe('adding up my groups', () => {
  it('sums within a currency and never across currencies', () => {
    const groups = [group('A', 'INR', 1), group('B', 'INR', 2), group('C', 'USD', 1)];
    const positions: PositionMap = {
      A: { b: 1000.1, p: 0, n: 1 }, B: { b: -400.2, p: 0, n: 2 }, C: { b: 40, p: 0, n: 1 },
    };
    const g = glance(groups, positions);
    expect(g.totals).toEqual([
      { currency: 'INR', net: 599.9, groups: 2 },
      { currency: 'USD', net: 40, groups: 1 },
    ]);
    expect(g.counted).toBe(3);
    expect(g.unknown).toBe(0);
  });

  it('adds in whole cents, so 0.1 + 0.2 is 0.30', () => {
    const g = glance([group('A', 'USD', 1), group('B', 'USD', 1)], { A: { b: 0.1, p: 0, n: 1 }, B: { b: 0.2, p: 0, n: 1 } });
    expect(g.totals[0].net).toBe(0.3);
  });

  it('puts what needs settling before settled currencies', () => {
    const groups = [group('A', 'INR', 1), group('B', 'INR', 1), group('C', 'USD', 1)];
    const g = glance(groups, { A: { b: 5, p: 0, n: 1 }, B: { b: -5, p: 0, n: 1 }, C: { b: -12, p: 0, n: 1 } });
    expect(g.totals.map(t => t.currency)).toEqual(['USD', 'INR']);
  });

  it('leaves out groups that changed since they were last open, or never were', () => {
    const groups = [group('A', 'INR', 3), group('B', 'INR', 1), group('C', 'INR')];
    const g = glance(groups, { A: { b: 50, p: 0, n: 2 }, B: { b: 10, p: 0, n: 1 } });
    expect(g.totals).toEqual([{ currency: 'INR', net: 10, groups: 1 }]);
    expect(g.counted).toBe(1);
    expect(g.unknown).toBe(2);
  });

  it('counts a group with no activity yet only once it has been opened (counter 0)', () => {
    const g = glance([group('A', 'INR')], { A: { b: 0, p: 0, n: 0 } });
    expect(g.counted).toBe(1);
  });

  it('ignores positions of groups I am no longer in', () => {
    const g = glance([group('A', 'INR', 1)], { A: { b: 5, p: 0, n: 1 }, GONE: { b: 999, p: 2, n: 1 } });
    expect(g.totals[0].net).toBe(5);
    expect(g.toConfirm).toEqual([]);
  });

  it('lists the groups with payments waiting for my OK', () => {
    const g = glance([group('A', 'INR', 1), group('B', 'INR', 1)], { A: { b: 0, p: 2, n: 1 }, B: { b: 0, p: 0, n: 1 } });
    expect(g.toConfirm).toEqual([{ id: 'A', name: 'Group A', count: 2 }]);
  });

  it('uses USD for older groups without a currency', () => {
    expect(glance([group('A', undefined, 0)], { A: { b: 3, p: 0, n: 0 } }).totals[0].currency).toBe('USD');
  });

  it('has nothing to say without groups', () => {
    expect(glance([], {})).toEqual({ totals: [], counted: 0, unknown: 0, toConfirm: [] });
  });
});

describe('remembering positions', () => {
  it('saves, reloads and forgets, per account', () => {
    const store = memoryStore();
    savePosition('u1', 'A', { b: 5, p: 1, n: 2 }, store);
    expect(loadPositions('u1', store)).toEqual({ A: { b: 5, p: 1, n: 2 } });
    expect(loadPositions('u2', store)).toEqual({});
    savePosition('u1', 'A', null, store);
    expect(loadPositions('u1', store)).toEqual({});
  });

  it('survives junk in storage', () => {
    const store = memoryStore();
    store.setItem('splitr_position_u1', JSON.stringify({ A: { b: 'x' }, B: { b: 1, p: 0, n: 1 }, C: null }));
    expect(loadPositions('u1', store)).toEqual({ B: { b: 1, p: 0, n: 1 } });
    store.setItem('splitr_position_u1', '{nope');
    expect(loadPositions('u1', store)).toEqual({});
  });
});

describe('greeting', () => {
  it('follows the time of day', () => {
    expect(greeting(7)).toBe('Good morning');
    expect(greeting(13)).toBe('Good afternoon');
    expect(greeting(19)).toBe('Good evening');
    expect(greeting(2)).toBe('Hello');
  });
  it('takes the first name', () => {
    expect(firstName('  Asha  Rao ')).toBe('Asha');
    expect(firstName('')).toBe('');
  });
});
