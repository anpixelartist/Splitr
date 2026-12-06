import { describe, expect, it } from 'vitest';
import { LABEL_COLOR_IDS, type CustomLabel } from '../types';
import { LABEL_COLORS } from './categoryLook';
import {
  canManageLabel, checkLabelName, defaultBase, firstEmoji, labelMap, parseCustomLabel, resolveLabel,
} from './customLabels';
import { chooseLabel, parsePlace, parseTypedNames, recordPlaceName, rememberTyped, remembered } from './places';

const label = (over: Partial<CustomLabel> = {}): CustomLabel => ({
  id: 'l1', name: 'Pets', emoji: '🐶', color: 'orange', base: 'health', createdBy: 'alice', createdAt: 1, ...over,
});

describe('palette', () => {
  it('has a look for every colour the rules accept', () => {
    expect(Object.keys(LABEL_COLORS).sort()).toEqual([...LABEL_COLOR_IDS].sort());
  });
});

describe('checkLabelName', () => {
  it('trims and collapses spaces', () => {
    expect(checkLabelName('  Pet   food ', [])).toEqual({ name: 'Pet food' });
  });
  it('refuses empty and over-long names', () => {
    expect(checkLabelName('   ', [])).toHaveProperty('error');
    expect(checkLabelName('x'.repeat(24), [])).toEqual({ name: 'x'.repeat(24) });
    expect(checkLabelName('x'.repeat(25), [])).toHaveProperty('error');
  });
  it('counts emoji as one character each', () => {
    expect(checkLabelName('🐶'.repeat(24), [])).toHaveProperty('name');
  });
  it('refuses a name the group already has, ignoring case, but not for the label itself', () => {
    expect(checkLabelName('pets', [label()])).toHaveProperty('error');
    expect(checkLabelName('pets', [label()], 'l1')).toEqual({ name: 'pets' });
  });
});

describe('firstEmoji', () => {
  it('takes the first emoji of what was typed', () => {
    expect(firstEmoji('🐶')).toBe('🐶');
    expect(firstEmoji(' 🍕abc')).toBe('🍕');
    expect(firstEmoji('🏖️')).toBe('🏖️');
    expect(firstEmoji('👨‍👩‍👧')).toBe('👨‍👩‍👧');
  });
  it('refuses text', () => {
    expect(firstEmoji('')).toBeUndefined();
    expect(firstEmoji('abc')).toBeUndefined();
  });
});

describe('defaultBase', () => {
  it('guesses from the name, else other', () => {
    expect(defaultBase('Pizza night')).toBe('food');
    expect(defaultBase('Zzz')).toBe('other');
  });
});

describe('resolveLabel', () => {
  const labels = labelMap([label()]);
  it('shows the custom label when it exists in the group', () => {
    const r = resolveLabel({ description: 'Vet', category: 'health', labelId: 'l1' }, labels);
    expect(r.custom?.name).toBe('Pets');
    expect(r.category).toBe('health');
  });
  it('falls back to the stored built-in label when it was deleted or is unknown', () => {
    expect(resolveLabel({ description: 'Vet', category: 'health', labelId: 'gone' }, labels)).toEqual({ category: 'health' });
    expect(resolveLabel({ description: 'Vet', category: 'health', labelId: 'l1' }, undefined)).toEqual({ category: 'health' });
  });
  it('guesses for older expenses with no label', () => {
    expect(resolveLabel({ description: 'Pizza' }, labels)).toEqual({ category: 'food' });
  });
});

describe('canManageLabel', () => {
  it('lets the creator and admins, nobody else', () => {
    expect(canManageLabel(label(), 'alice', false)).toBe(true);
    expect(canManageLabel(label(), 'bob', true)).toBe(true);
    expect(canManageLabel(label(), 'bob', false)).toBe(false);
    expect(canManageLabel(label(), undefined, true)).toBe(false);
  });
});

describe('parseCustomLabel', () => {
  it('reads a label and repairs unknown colour and base', () => {
    expect(parseCustomLabel({ name: 'A', emoji: '🐶', color: 'mauve', base: 'crypto', createdBy: 'u' }, 'x', 5))
      .toEqual({ id: 'x', name: 'A', emoji: '🐶', color: 'gray', base: 'other', createdBy: 'u', createdAt: 5 });
  });
  it('refuses junk', () => {
    expect(parseCustomLabel({ name: '', emoji: '🐶', createdBy: 'u' }, 'x')).toBeUndefined();
    expect(parseCustomLabel({ name: 'A', emoji: 3, createdBy: 'u' }, 'x')).toBeUndefined();
  });
});

describe('remembered custom labels', () => {
  const labels = [label()];
  const ctx = { groupId: 'G1', labels };
  it('preselects the custom label in the group it belongs to', () => {
    expect(remembered('health', { labelId: 'l1', labelGroup: 'G1' }, ctx))
      .toEqual({ category: 'health', source: 'suggested', labelId: 'l1' });
  });
  it('falls back to its base in another group, or once deleted', () => {
    expect(remembered('health', { labelId: 'l1', labelGroup: 'G1' }, { groupId: 'G2', labels }))
      .toEqual({ category: 'health', source: 'suggested' });
    expect(remembered('health', { labelId: 'l1', labelGroup: 'G1' }, { groupId: 'G1', labels: [] }))
      .toEqual({ category: 'health', source: 'suggested' });
    expect(remembered('health', {}, ctx)).toEqual({ category: 'health', source: 'suggested' });
  });
  it('is used by chooseLabel for a place, a known name, and not over a tapped label', () => {
    const base = { description: '', known: [], groupId: 'G1', labels };
    expect(chooseLabel({ ...base, placeLabel: 'health', placeCustom: { labelId: 'l1', labelGroup: 'G1' } }).labelId).toBe('l1');
    expect(chooseLabel({
      ...base, description: 'Vet', known: [{ name: 'vet', label: 'health', labelId: 'l1', labelGroup: 'G1' }],
    })).toEqual({ category: 'health', source: 'suggested', labelId: 'l1' });
    expect(chooseLabel({ ...base, placeLabel: 'health', placeCustom: { labelId: 'l1', labelGroup: 'G2' } }).labelId).toBeUndefined();
    expect(chooseLabel({ ...base, picked: { category: 'food', source: 'picked' }, placeLabel: 'health', placeCustom: { labelId: 'l1', labelGroup: 'G1' } }))
      .toEqual({ category: 'food', source: 'picked' });
  });
  it('is stored beside the built-in label and read back, old documents still reading', () => {
    const place = recordPlaceName(undefined, { name: 'Vet', amount: 10, label: 'health', now: 5, labelId: 'l1', labelGroup: 'G1' });
    expect(place).toMatchObject({ label: 'health', labelId: 'l1', labelGroup: 'G1' });
    expect(place.names[0]).toMatchObject({ labelId: 'l1', labelGroup: 'G1' });
    expect(parsePlace(JSON.parse(JSON.stringify(place)))).toEqual(place);
    // a later use with a built-in label clears it
    const next = recordPlaceName(place, { name: 'Vet', amount: 10, label: 'food', now: 6 }, 'Vet');
    expect(next.labelId).toBeUndefined();
    expect(next.names[0].labelId).toBeUndefined();
    // old document
    expect(parsePlace({ names: [{ name: 'Chai', count: 1, at: 1, amount: 2, label: 'coffee' }], label: 'coffee', at: 1 }))
      .toEqual({ names: [{ name: 'Chai', count: 1, at: 1, amount: 2, label: 'coffee' }], label: 'coffee', at: 1 });
    // junk ids are ignored
    expect(parsePlace({ names: [], at: 1, label: 'food', labelId: 'bad id!', labelGroup: 'G' })).toEqual({ names: [], at: 1, label: 'food' });
  });
  it('is kept on typed names', () => {
    const e = rememberTyped([], 'Vet', 'health', 1, { labelId: 'l1', labelGroup: 'G1' });
    expect(e[0]).toMatchObject({ labelId: 'l1', labelGroup: 'G1' });
    expect(parseTypedNames({ entries: e })).toEqual(e);
    expect(rememberTyped([], 'Vet', undefined, 1, { labelId: 'l1', labelGroup: 'G1' })[0]).not.toHaveProperty('labelId');
  });
});
