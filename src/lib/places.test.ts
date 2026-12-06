import { describe, expect, it } from 'vitest';
import {
  chooseLabel, normalizeName, parsePlace, parseTypedNames, placeIdOf, rankNames, recommend,
  recordPlaceName, rememberTyped, suggestTyped, tidyName, MAX_PLACE_NAMES, MAX_TYPED_NAMES,
  type Place, type PlaceName,
} from './places';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-01T10:00:00Z');
const n = (name: string, count: number, daysAgo: number, amount: number, label?: PlaceName['label']): PlaceName =>
  ({ name, count, at: NOW - daysAgo * DAY, amount, ...(label ? { label } : {}) });

describe('tidyName', () => {
  it('title-cases names that are all capitals or all lower case, leaves mixed case alone', () => {
    expect(tidyName('RAMESH  KUMAR')).toBe('Ramesh Kumar');
    expect(tidyName('sharma tea stall')).toBe('Sharma Tea Stall');
    expect(tidyName('McDonald’s India')).toBe('McDonald’s India');
    expect(tidyName('  ')).toBe('');
  });
});

describe('placeIdOf', () => {
  it('uses a full UPI ID, whatever its case', () => {
    expect(placeIdOf({ upiId: 'Shop.One@okaxis', payee: 'Shop' })).toEqual({ id: 'upi:shop.one@okaxis', strong: true });
  });
  it('joins a masked ID with the payee name', () => {
    expect(placeIdOf({ upiId: '*4821@ybl', payee: 'Ramesh  KUMAR' })).toEqual({ id: 'masked:*4821@ybl|ramesh kumar', strong: true });
    expect(placeIdOf({ upiId: '*4821@ybl' })).toBeUndefined();
  });
  it('falls back to the name alone, which is weak', () => {
    expect(placeIdOf({ payee: 'Ramesh Kumar' })).toEqual({ id: 'name:ramesh kumar', strong: false });
    expect(placeIdOf({})).toBeUndefined();
  });
  it('tells two people with one name apart when their IDs differ', () => {
    expect(placeIdOf({ upiId: '*4821@ybl', payee: 'Ramesh' })!.id).not.toBe(placeIdOf({ upiId: '*1100@ybl', payee: 'Ramesh' })!.id);
  });
});

describe('ranking', () => {
  it('prefers names used often and recently', () => {
    const ranked = rankNames([n('Old favourite', 4, 400, 100), n('Recent once', 1, 2, 100), n('Often', 6, 10, 100)], NOW);
    expect(ranked.map(x => x.name)).toEqual(['Often', 'Recent once', 'Old favourite']);
  });
  it('breaks a tie with the amount closest to today\'s', () => {
    const names = [n('Groceries', 2, 5, 2400), n('Recharge', 2, 5, 299)];
    expect(rankNames(names, NOW, 310)[0].name).toBe('Recharge');
    expect(rankNames(names, NOW, 2300)[0].name).toBe('Groceries');
  });
});

describe('recommend', () => {
  const place: Place = {
    at: NOW - DAY, label: 'bills',
    names: [n('Groceries', 5, 30, 2400, 'groceries'), n('Mobile recharge', 3, 1, 299, 'bills'), n('Milk', 1, 9, 60, 'groceries'),
      n('Snacks', 1, 20, 90, 'food'), n('Water can', 1, 40, 50)],
  };
  it('fills in the most recent name and offers at most 3 others', () => {
    const r = recommend(place, true, NOW, 300);
    expect(r.fill?.name).toBe('Mobile recharge');
    expect(r.chips).toHaveLength(3);
    expect(r.chips.map(c => c.name)).not.toContain('Mobile recharge');
    expect(r.chips[0].name).toBe('Groceries');
  });
  it('never fills in for a weak place, only offers chips', () => {
    const r = recommend(place, false, NOW);
    expect(r.fill).toBeUndefined();
    expect(r.chips.map(c => c.name)).toContain('Mobile recharge');
  });
  it('has nothing for an unknown place', () => {
    expect(recommend(undefined, true, NOW)).toEqual({ chips: [] });
  });
});

describe('recordPlaceName', () => {
  it('starts a place, then counts repeats case-insensitively and keeps the latest label', () => {
    let p = recordPlaceName(undefined, { name: 'Chai', amount: 20, label: 'coffee', now: NOW });
    p = recordPlaceName(p, { name: 'chai', amount: 30, label: 'food', now: NOW + 1000 });
    expect(p.names).toEqual([{ name: 'chai', count: 2, at: NOW + 1000, amount: 30, label: 'food' }]);
    expect(p.label).toBe('food');
  });
  it('an edit keeps the use count when the name stays, moves it when the name changes', () => {
    let p = recordPlaceName(undefined, { name: 'Chai', amount: 20, label: 'coffee', now: NOW });
    p = recordPlaceName(p, { name: 'Chai', amount: 20, label: 'drinks', now: NOW + 1 }, 'Chai');
    expect(p.names).toHaveLength(1);
    expect(p.names[0]).toMatchObject({ count: 1, label: 'drinks' });
    p = recordPlaceName(p, { name: 'Tea', amount: 20, label: 'coffee', now: NOW + 2 }, 'Chai');
    expect(p.names.map(x => x.name)).toEqual(['Tea']);
  });
  it('keeps at most 8 names, dropping the least used and oldest, never the new one', () => {
    let p: Place | undefined;
    for (let i = 0; i < 12; i++) p = recordPlaceName(p, { name: `Name ${i}`, amount: 1, now: NOW + i * DAY });
    expect(p!.names).toHaveLength(MAX_PLACE_NAMES);
    expect(p!.names.map(x => x.name)).toContain('Name 11');
    expect(p!.names.map(x => x.name)).not.toContain('Name 0');
  });
});

describe('typed names', () => {
  it('remembers each name once, newest first, up to 50', () => {
    let e = rememberTyped([], 'Dinner', 'food', NOW);
    e = rememberTyped(e, 'Taxi', 'transport', NOW + 1);
    e = rememberTyped(e, 'dinner', 'drinks', NOW + 2);
    expect(e.map(x => x.name)).toEqual(['dinner', 'Taxi']);
    for (let i = 0; i < 80; i++) e = rememberTyped(e, `Thing ${i}`, undefined, NOW + 10 + i);
    expect(e).toHaveLength(MAX_TYPED_NAMES);
  });
  it('suggests names that start like the typing, each with its label', () => {
    const e = rememberTyped(rememberTyped(rememberTyped([], 'Cab to airport', 'transport', 1), 'Cafe latte', 'coffee', 2), 'Dinner', 'food', 3);
    expect(suggestTyped(e, 'ca').map(x => x.name)).toEqual(['Cafe latte', 'Cab to airport']);
    expect(suggestTyped(e, 'airp').map(x => x.name)).toEqual(['Cab to airport']);
    expect(suggestTyped(e, 'd')).toEqual([]);          // too short
    expect(suggestTyped(e, 'dinner')).toEqual([]);     // already typed in full
  });
});

describe('chooseLabel', () => {
  const known = [{ name: 'Office chai', label: 'coffee' as const }, { name: 'Groceries' }];
  const base = { description: '', known, payee: undefined as string | undefined };
  it('a tapped label always wins', () => {
    expect(chooseLabel({ ...base, description: 'Office chai', picked: { category: 'gift', source: 'picked' } }))
      .toEqual({ category: 'gift', source: 'picked' });
  });
  it('a remembered name brings its label, as a suggestion', () => {
    expect(chooseLabel({ ...base, description: 'office  CHAI' })).toEqual({ category: 'coffee', source: 'suggested' });
  });
  it('follows the typing with a keyword guess', () => {
    expect(chooseLabel({ ...base, description: 'Pizza night' })).toEqual({ category: 'food', source: 'guessed' });
  });
  it('uses the place\'s last label when the name says nothing', () => {
    expect(chooseLabel({ ...base, description: 'Ramesh', placeLabel: 'bills' })).toEqual({ category: 'bills', source: 'suggested' });
    expect(chooseLabel({ ...base, description: '', placeLabel: 'bills' })).toEqual({ category: 'bills', source: 'suggested' });
  });
  it('guesses from the payee, then falls back to Other', () => {
    expect(chooseLabel({ ...base, payee: 'Zomato Ltd' })).toEqual({ category: 'food', source: 'guessed' });
    expect(chooseLabel({ ...base, description: 'Ramesh', payee: 'Ramesh Kumar' })).toEqual({ category: 'other', source: 'guessed' });
  });
  it('knows common Indian merchants', () => {
    for (const [name, cat] of [['IRCTC', 'train'], ['redBus', 'transport'], ['Jio recharge', 'bills'], ['BigBasket', 'groceries']] as const) {
      expect(chooseLabel({ ...base, description: name }).category).toBe(cat);
    }
  });
});

describe('reading stored data', () => {
  it('drops junk and unknown labels', () => {
    expect(parsePlace({ names: [{ name: 'A', count: 2, at: 5, amount: 9, label: 'food' }, { name: '' }, { name: 'B', label: 'bogus' }], label: 'nope', at: 1 }))
      .toEqual({ names: [{ name: 'A', count: 2, at: 5, amount: 9, label: 'food' }, { name: 'B', count: 1, at: 0, amount: 0 }], at: 1 });
    expect(parsePlace({})).toBeUndefined();
    expect(parseTypedNames({ entries: [{ name: 'x', label: 'fun', at: 3 }, 5, { name: 7 }] })).toEqual([{ name: 'x', label: 'fun', at: 3 }]);
    expect(parseTypedNames(undefined)).toEqual([]);
  });
  it('normalizes names', () => {
    expect(normalizeName('  Café—Au  Lait! ')).toBe('cafe au lait');
  });
});
