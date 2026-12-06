import { describe, expect, it } from 'vitest';
import { pinnedOrder } from './pins';

describe('pinnedOrder', () => {
  it('puts the newest pin first', () => {
    expect(pinnedOrder({ pins: { A: 100, B: 300, C: 200 }, legacy: [] })).toEqual(['B', 'C', 'A']);
  });

  it('keeps old-style pins, after the new ones, without repeats', () => {
    expect(pinnedOrder({ pins: { B: 5 }, legacy: ['A', 'B'] })).toEqual(['B', 'A']);
    expect(pinnedOrder({ pins: {}, legacy: ['X', 'Y'] })).toEqual(['X', 'Y']);
  });
});
