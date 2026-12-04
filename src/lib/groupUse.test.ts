import { describe, it, expect } from 'vitest';
import { bumpGroupUse, groupUseScores, loadGroupUse, recordGroupUse } from './groupUse';

const DAY = 86_400_000;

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

describe('how often I open a group', () => {
  it('adds one per visit', () => {
    let m = bumpGroupUse({}, 'A', 0);
    m = bumpGroupUse(m, 'A', 0);
    expect(groupUseScores(m, 0).A).toBeCloseTo(2);
  });

  it('halves every two weeks, so recent use beats old use', () => {
    let m = {};
    for (let i = 0; i < 4; i++) m = bumpGroupUse(m, 'OLD', 0);           // 4 visits, two months ago
    m = bumpGroupUse(m, 'NEW', 60 * DAY);                                 // 1 visit today
    const s = groupUseScores(m, 60 * DAY);
    expect(s.OLD).toBeCloseTo(4 * 0.5 ** (60 / 14));
    expect(s.NEW).toBeGreaterThan(s.OLD);
    expect(groupUseScores(m, 74 * DAY).NEW).toBeCloseTo(0.5);
  });

  it('keeps only the 200 most-used groups', () => {
    let m = bumpGroupUse({}, 'KEEP', 0);
    m = bumpGroupUse(m, 'KEEP', 0);
    for (let i = 0; i < 205; i++) m = bumpGroupUse(m, `G${i}`, 0);
    expect(Object.keys(m)).toHaveLength(200);
    expect(m.KEEP).toBeDefined();
  });

  it('is stored per account and survives bad data', () => {
    const store = memoryStore();
    recordGroupUse('u1', 'A', 0, store);
    recordGroupUse('u1', 'A', 0, store);
    expect(loadGroupUse('u1', store).A.s).toBeCloseTo(2);
    expect(loadGroupUse('u2', store)).toEqual({});

    store.setItem('splitr_group_use_u3', 'not json');
    expect(loadGroupUse('u3', store)).toEqual({});
    store.setItem('splitr_group_use_u4', JSON.stringify({ A: { s: 1, t: 0 }, B: { s: 'x', t: 0 }, C: { s: -1, t: 0 }, D: null }));
    expect(Object.keys(loadGroupUse('u4', store))).toEqual(['A']);
    store.setItem('splitr_group_use_u5', '[1,2]');
    expect(loadGroupUse('u5', store)).toEqual({});
  });

  it('does nothing without storage', () => {
    expect(() => recordGroupUse('u', 'A', 0, null)).not.toThrow();
    expect(loadGroupUse('u', null)).toEqual({});
  });
});
