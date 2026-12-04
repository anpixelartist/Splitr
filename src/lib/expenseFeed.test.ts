import { describe, it, expect } from 'vitest';
import { myImpact, groupForFeed, dayLabel, expenseCategory } from './expenseFeed';

const exp = (paidBy: string, amount: number, splits: [string, number][]) => ({
  paidBy, amount, splits: splits.map(([userId, a]) => ({ userId, amount: a })),
});

describe('what an expense means for me', () => {
  it('is what others owe me when I paid', () => {
    expect(myImpact(exp('me', 300, [['me', 100], ['a', 100], ['b', 100]]), 'me')).toEqual({ kind: 'lent', amount: 200 });
    expect(myImpact(exp('me', 300, [['a', 150], ['b', 150]]), 'me')).toEqual({ kind: 'lent', amount: 300 });
  });
  it('is my share when someone else paid', () => {
    expect(myImpact(exp('a', 300, [['me', 100], ['a', 200]]), 'me')).toEqual({ kind: 'borrowed', amount: 100 });
  });
  it('says when I paid only for myself, or am not part of it', () => {
    expect(myImpact(exp('me', 50, [['me', 50]]), 'me')).toEqual({ kind: 'self' });
    expect(myImpact(exp('a', 50, [['a', 25], ['b', 25]]), 'me')).toEqual({ kind: 'none' });
    expect(myImpact(exp('a', 50, [['a', 50]]), undefined)).toEqual({ kind: 'none' });
  });
  it('never shows float noise like 0.0000001 lent', () => {
    expect(myImpact(exp('me', 0.3, [['me', 0.1], ['me', 0.2]]), 'me')).toEqual({ kind: 'self' });
    expect(myImpact(exp('me', 100, [['me', 33.33], ['a', 33.33], ['b', 33.34]]), 'me')).toEqual({ kind: 'lent', amount: 66.67 });
  });
});

describe('days and months in the expense list', () => {
  const now = new Date(2026, 11, 5, 18, 0).getTime(); // Sat 5 Dec 2026
  const at = (m: number, d: number, h = 12, y = 2026) => new Date(y, m, d, h).toISOString();

  it('labels days the way people say them', () => {
    expect(dayLabel(new Date(2026, 11, 5, 0, 1).getTime(), now, 'en-GB')).toBe('Today');
    expect(dayLabel(new Date(2026, 11, 4, 23).getTime(), now, 'en-GB')).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 11, 1).getTime(), now, 'en-GB')).toBe('Tuesday');
    expect(dayLabel(new Date(2026, 10, 28).getTime(), now, 'en-GB')).toBe('28 Nov');
    expect(dayLabel(new Date(2025, 10, 28).getTime(), now, 'en-GB')).toBe('28 Nov 2025');
  });

  it('groups this week by day and older expenses by month, keeping the order', () => {
    const items = [
      { id: 'a', createdAt: at(11, 5, 17) },
      { id: 'b', createdAt: at(11, 5, 9) },
      { id: 'c', createdAt: at(11, 4, 20) },
      { id: 'd', createdAt: 'not a date' },
      { id: 'e', createdAt: at(10, 28) },  // 7 days ago: a month group
      { id: 'f', createdAt: at(10, 2) },
      { id: 'g', createdAt: at(9, 30) },
      { id: 'h', createdAt: at(11, 20, 12, 2025) },
    ];
    const groups = groupForFeed(items, now, 'en-GB');
    expect(groups.map(g => [g.label, g.showDates, g.items.map(i => i.id)])).toEqual([
      ['Today', false, ['a', 'b']],
      ['Yesterday', false, ['c']],
      ['November', true, ['e', 'f']],
      ['October', true, ['g']],
      ['December 2025', true, ['h']],
      ['Earlier', false, ['d']],
    ]);
  });

  it('handles an empty list', () => {
    expect(groupForFeed([], now)).toEqual([]);
  });

  it('puts an expense dated in the future (a clock running ahead) under Today', () => {
    const groups = groupForFeed([{ id: 'x', createdAt: at(11, 6, 1) }, { id: 'y', createdAt: at(11, 5, 9) }], now, 'en-GB');
    expect(groups.map(g => [g.label, g.items.map(i => i.id)])).toEqual([['Today', ['x', 'y']]]);
  });
});

describe('a picture for each expense', () => {
  it('guesses from the start of words in the description', () => {
    expect(expenseCategory('Beach shack dinner')).toBe('food');
    expect(expenseCategory('Cab from airport')).toBe('transport');
    expect(expenseCategory('Petrol')).toBe('fuel');
    expect(expenseCategory('Villa deposit')).toBe('stay');
    expect(expenseCategory('Flat rent - Dec')).toBe('rent');
    expect(expenseCategory('CAFÉ visit')).toBe('coffee');
    expect(expenseCategory('Train tickets back')).toBe('train');
    expect(expenseCategory('Whey protein')).toBe('health');
  });
  it('falls back to a generic icon', () => {
    expect(expenseCategory('Misc')).toBe('other');
    expect(expenseCategory('')).toBe('other');
    expect(expenseCategory('Scabbard')).toBe('other'); // not "cab"
  });
});
