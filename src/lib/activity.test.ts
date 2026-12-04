import { describe, it, expect } from 'vitest';
import {
  readActivity, readGroup, unreadCount, seenUpdates, badgeText, activityLine,
  formatWhen, arrangeGroups, matchesSearch, normalizeSearch,
} from './activity';
import type { Group, GroupActivity } from '../types';

const act = (n: number, by: string, at = 1000, kind: GroupActivity['kind'] = 'expense'): GroupActivity => ({ n, at, by, kind });

const group = (id: string, extra: Partial<Group> = {}): Group => ({
  id, name: id, members: ['me'], createdAt: '2026-01-01T00:00:00.000Z', ...extra,
});

describe('reading the activity field', () => {
  it('accepts a Firestore timestamp or plain milliseconds', () => {
    expect(readActivity({ n: 3, by: 'u', kind: 'payment', at: { toMillis: () => 42 } })).toEqual(act(3, 'u', 42, 'payment'));
    expect(readActivity({ n: 0, by: 'u', kind: 'expense', at: 7 })).toEqual(act(0, 'u', 7));
  });

  it('drops anything malformed rather than trusting it', () => {
    expect(readActivity(undefined)).toBeUndefined();
    expect(readActivity('x')).toBeUndefined();
    expect(readActivity({ n: 1.5, by: 'u', kind: 'expense', at: 1 })).toBeUndefined();
    expect(readActivity({ n: -1, by: 'u', kind: 'expense', at: 1 })).toBeUndefined();
    expect(readActivity({ n: 1, by: 2, kind: 'expense', at: 1 })).toBeUndefined();
    expect(readActivity({ n: 1, by: 'u', kind: 'chat', at: 1 })).toBeUndefined();
    // A pending server timestamp with no estimate
    expect(readActivity({ n: 1, by: 'u', kind: 'expense', at: null })).toBeUndefined();
  });

  it('keeps the rest of the group doc and leaves out a bad activity', () => {
    const g = readGroup({ name: 'Trip', members: ['a'], createdAt: 'x', activity: { n: 'bad' } }, 'ABC123');
    expect(g).toEqual({ id: 'ABC123', name: 'Trip', members: ['a'], createdAt: 'x' });
    expect('activity' in g).toBe(false);
    expect(readGroup({ name: 'T', members: [], createdAt: 'x', activity: act(2, 'a') }, 'G').activity).toEqual(act(2, 'a'));
  });
});

describe('unread badges', () => {
  it('counts what others added since I last looked', () => {
    expect(unreadCount(group('G', { activity: act(7, 'aman') }), 'me', { G: 4 })).toBe(3);
  });

  it('is zero when the latest is mine, nothing happened, or nobody is signed in', () => {
    expect(unreadCount(group('G', { activity: act(7, 'me') }), 'me', { G: 4 })).toBe(0);
    expect(unreadCount(group('G'), 'me', {})).toBe(0);
    expect(unreadCount(group('G', { activity: act(7, 'aman') }), undefined, { G: 4 })).toBe(0);
  });

  it('starts a group I have never seen as read', () => {
    expect(unreadCount(group('G', { activity: act(30, 'aman') }), 'me', {})).toBe(0);
  });

  it('never goes negative', () => {
    expect(unreadCount(group('G', { activity: act(2, 'aman') }), 'me', { G: 9 })).toBe(0);
  });

  it('caps the badge text at 99+', () => {
    expect(badgeText(5)).toBe('5');
    expect(badgeText(99)).toBe('99');
    expect(badgeText(100)).toBe('99+');
  });
});

describe('seen entries written in the background', () => {
  it('marks new groups as read and my own activity as seen, nothing else', () => {
    const groups = [
      group('NEW', { activity: act(5, 'aman') }),
      group('MINE', { activity: act(9, 'me') }),
      group('THEIRS', { activity: act(9, 'aman') }),
      group('UPTODATE', { activity: act(3, 'me') }),
      group('QUIET'),
    ];
    expect(seenUpdates(groups, 'me', { MINE: 6, THEIRS: 6, UPTODATE: 3, QUIET: 0 })).toEqual({ NEW: 5, MINE: 9 });
  });

  it('starts a quiet group at 0, so its first expense shows as new', () => {
    const quiet = group('QUIET');
    const seen = seenUpdates([quiet], 'me', {});
    expect(seen).toEqual({ QUIET: 0 });
    expect(unreadCount({ ...quiet, activity: act(1, 'aman') }, 'me', seen)).toBe(1);
  });
});

describe('the line under a group name', () => {
  const memberNames = { me: 'Pratyush M', aman: 'Aman Gupta' };
  it('says who did what, with first names only', () => {
    expect(activityLine({ memberNames, activity: act(1, 'aman') }, 'me')).toBe('Aman added an expense');
    expect(activityLine({ memberNames, activity: act(1, 'aman', 1, 'payment') }, 'me')).toBe('Aman recorded a payment');
    expect(activityLine({ memberNames, activity: act(1, 'me') }, 'me')).toBe('You added an expense');
  });
  it('copes with someone it has no name for, and with no activity', () => {
    expect(activityLine({ memberNames, activity: act(1, 'gone') }, 'me')).toBe('Someone added an expense');
    expect(activityLine({ memberNames: { x: '   ' }, activity: act(1, 'x') }, 'me')).toBe('Someone added an expense');
    expect(activityLine({ memberNames }, 'me')).toBeNull();
  });
});

describe('when it happened', () => {
  const now = new Date(2026, 11, 5, 18, 0).getTime(); // Sat 5 Dec 2026, 6 pm
  const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m, d, h, min).getTime();
  it('shows the time today, then Yesterday, a weekday, a date', () => {
    const time = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' });
    expect(formatWhen(at(2026, 11, 5, 0, 5), now, 'en-GB')).toBe(time(at(2026, 11, 5, 0, 5)));
    expect(formatWhen(at(2026, 11, 4, 23, 59), now, 'en-GB')).toBe('Yesterday');
    expect(formatWhen(at(2026, 11, 1), now, 'en-GB')).toBe('Tue');
    expect(formatWhen(at(2026, 10, 28), now, 'en-GB')).toBe('28 Nov');
    expect(formatWhen(at(2025, 10, 28), now, 'en-GB')).toBe('28 Nov 25');
  });
  it('treats a clock slightly ahead of ours as today', () => {
    expect(formatWhen(now + 60_000, now, 'en-GB')).toMatch(/18:01/);
  });
});

describe('the order of the home list', () => {
  const a = group('A', { name: 'Alpha', createdAt: '2026-01-01T00:00:00Z' });
  const b = group('B', { name: 'Beta', createdAt: '2026-02-01T00:00:00Z' });
  const c = group('C', { name: 'Gamma', createdAt: '2026-01-01T00:00:00Z', activity: act(1, 'x', Date.parse('2026-03-01T00:00:00Z')) });
  const d = group('D', { name: 'Delta', createdAt: '2026-01-01T00:00:00Z' });

  it('puts pinned groups first, newest pin on top, skipping groups I left', () => {
    const { pinned, rest } = arrangeGroups([a, b, c, d], ['D', 'GONE', 'A', 'D'], {});
    expect(pinned.map(g => g.id)).toEqual(['D', 'A']);
    expect(rest.map(g => g.id)).toEqual(['C', 'B']);
  });

  it('orders the rest by use, then latest activity or creation, then name', () => {
    const { rest } = arrangeGroups([a, b, c, d], [], { D: 3, A: 0.5 });
    expect(rest.map(g => g.id)).toEqual(['D', 'A', 'C', 'B']);
    const { rest: tie } = arrangeGroups([d, a], [], {});
    expect(tie.map(g => g.id)).toEqual(['A', 'D']); // same date: by name
  });

  it('does not reorder the array it was given', () => {
    const input = [a, b, c, d];
    arrangeGroups(input, ['C'], { D: 1 });
    expect(input.map(g => g.id)).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('searching groups', () => {
  const g = { id: 'GOA24A', name: 'Goa Trip — Café nights' };
  it('finds by the start of words in the name, ignoring case and accents', () => {
    expect(matchesSearch(g, [], 'goa')).toBe(true);
    expect(matchesSearch(g, [], 'CAFE')).toBe(true);
    expect(matchesSearch(g, [], '  tri  ')).toBe(true);
    expect(matchesSearch(g, [], 'flat')).toBe(false);
    expect(matchesSearch(g, [], 'rip')).toBe(false); // middle of a word
  });
  it('finds by anyone in it, by the start of their names', () => {
    expect(matchesSearch(g, ['Riya Sharma'], 'riya')).toBe(true);
    expect(matchesSearch(g, ['Riya Sharma'], 'sha')).toBe(true);
    expect(matchesSearch(g, ['Sneha'], 'neha')).toBe(false);
  });
  it('needs every word typed, across the name and the people', () => {
    expect(matchesSearch(g, ['Riya'], 'riy goa')).toBe(true);
    expect(matchesSearch(g, ['Riya'], 'riy flat')).toBe(false);
  });
  it('finds by the exact code, with or without the dash', () => {
    expect(matchesSearch(g, [], 'goa-24a')).toBe(true);
    expect(matchesSearch(g, [], 'GOA 24A')).toBe(true);
    expect(matchesSearch({ id: 'FLAT7B', name: 'Flat 7B' }, [], '7b')).toBe(true);
  });
  it('matches everything for an empty query, and ignores stray punctuation', () => {
    expect(matchesSearch(g, [], '   ')).toBe(true);
    expect(matchesSearch(g, [], '—')).toBe(true);
  });
  it('normalises spaces and marks', () => {
    expect(normalizeSearch('  Ánn   Marie ')).toBe('ann marie');
  });
});
