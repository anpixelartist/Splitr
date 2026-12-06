import { describe, expect, it } from 'vitest';
import { callTool, fakeBackend } from '../helpers';
import type { Doc } from '../../src/firestore';
import { NOW, docs, me } from '../fixture';

// Runs a write tool and returns its text plus the Firestore writes it sent.
// The group's activity bump (always its own commit, after) comes separately.
async function write(name: string, args: Record<string, unknown>, from: Record<string, Doc> = docs) {
  const backend = fakeBackend(from, 'u1');
  const result = await callTool(backend.fetch, me, name, args, NOW);
  const all = backend.calls
    .filter(c => c.url.endsWith(':commit'))
    .flatMap(c => (c.body as { writes: Record<string, any>[] }).writes);
  const isBump = (w: Record<string, any>) => /\/documents\/groups\/[^/]+$/.test(w.update.name);
  return { ...result, writes: all.filter(w => !isBump(w)), bumps: all.filter(isBump) };
}

// What the app's firestore.rules accept: +1, by me, at the server's time, nothing else
const expectBump = (bumps: Record<string, any>[], gid: string, kind: string) => {
  expect(bumps).toHaveLength(1);
  const b = bumps[0];
  expect(b.update.name).toMatch(new RegExp(`/documents/groups/${gid}$`));
  expect(b.updateMask).toEqual({ fieldPaths: ['activity.by', 'activity.kind'] });
  expect(b.currentDocument).toEqual({ exists: true });
  expect(b.update.fields.activity.mapValue.fields).toEqual({ by: { stringValue: 'u1' }, kind: { stringValue: kind } });
  expect(b.updateTransforms).toEqual([
    { fieldPath: 'activity.at', setToServerValue: 'REQUEST_TIME' },
    { fieldPath: 'activity.n', increment: { integerValue: '1' } },
  ]);
};

const fieldsOf = (w: Record<string, any>) =>
  Object.fromEntries(Object.entries(w.update.fields as Record<string, any>).map(([k, v]) => [k, Object.values(v)[0]]));

describe('add_expense', () => {
  it('saves exactly the app\'s fields: I paid, split equally between everyone', async () => {
    const { text, isError, writes, bumps } = await write('add_expense', { group: 'GOA111', description: ' Boat ride ', amount: 1000 });
    expect(isError).toBe(false);
    expect(writes).toHaveLength(1);
    expectBump(bumps, 'GOA111', 'expense');
    const w = writes[0];
    expect(w.currentDocument).toEqual({ exists: false });
    const f = fieldsOf(w);
    expect(Object.keys(f).sort()).toEqual(['amount', 'category', 'categorySource', 'createdAt', 'createdBy', 'description', 'groupId', 'id', 'paidBy', 'splits']);
    expect(w.update.name).toMatch(new RegExp(`/documents/groups/GOA111/expenses/${f.id}$`));
    expect(f).toMatchObject({ groupId: 'GOA111', description: 'Boat ride', amount: '1000', paidBy: 'u1', createdBy: 'u1' });
    // Members plus Rahul (unclaimed), not Amit's claimed placeholder
    const splits = (f.splits as any).values.map((v: any) => v.mapValue.fields.userId.stringValue);
    expect(splits).toEqual(['u1', 'u2', 'u3', 'p1']);
    expect(f).toMatchObject({ category: 'other', categorySource: 'guessed' });
    expect(text).toContain('Saved in Goa Trip: "Boat ride", ₹1,000.00, paid by you.');
    expect(text).toContain('- Rahul: ₹250.00');
  });

  it('stores a label the user gave as picked, and guesses one otherwise like the app', async () => {
    const given = await write('add_expense', { group: 'GOA111', description: 'Boat ride', amount: 1000, label: 'fun' });
    expect(fieldsOf(given.writes[0])).toMatchObject({ category: 'fun', categorySource: 'picked' });
    const guessed = await write('add_expense', { group: 'GOA111', description: 'Cab to airport', amount: 500 });
    expect(fieldsOf(guessed.writes[0])).toMatchObject({ category: 'transport', categorySource: 'guessed' });
    const bad = await write('add_expense', { group: 'GOA111', description: 'Tea', amount: 10, label: 'crypto' });
    expect(bad.isError).toBe(true);
    expect(bad.writes).toHaveLength(0);
  });

  it('splits between named people without losing a yen', async () => {
    const { text, writes } = await write('add_expense', {
      group: 'flat', description: 'Rice', amount: 1001, paid_by: 'priya', split_between: ['me', 'Priya'],
    });
    expect(writes).toHaveLength(1);
    expect(text).toContain('paid by Priya');
    expect(text).toContain('- you: ¥501');
    expect(text).toContain('- Priya: ¥500');
  });

  it('takes exact shares, and refuses ones that don\'t add up', async () => {
    const ok = await write('add_expense', {
      group: 'GOA111', description: 'Snacks', amount: 90,
      exact_shares: [{ person: 'me', amount: 60 }, { person: 'Rahul', amount: 30 }],
    });
    expect(ok.isError).toBe(false);
    expect(ok.text).toContain('- Rahul: ₹30.00');

    const bad = await write('add_expense', {
      group: 'GOA111', description: 'Snacks', amount: 90,
      exact_shares: [{ person: 'me', amount: 60 }, { person: 'Rahul', amount: 20 }],
    });
    expect(bad).toMatchObject({ isError: true, writes: [], bumps: [] });
    expect(bad.text).toContain("don't add up");
  });

  it('refuses decimals in a currency without them, and unknown people', async () => {
    const yen = await write('add_expense', { group: 'flat', description: 'Tea', amount: 10.5 });
    expect(yen).toMatchObject({ isError: true, writes: [], bumps: [] });
    expect(yen.text).toContain('JPY amounts are whole numbers');

    const who = await write('add_expense', { group: 'GOA111', description: 'Tea', amount: 10, paid_by: 'Zed' });
    expect(who).toMatchObject({ isError: true, writes: [], bumps: [] });
    expect(who.text).toContain('Nobody called "Zed"');
  });

  it("can't add to a group I'm not in", async () => {
    const r = await write('add_expense', { group: 'SECRET', description: 'Tea', amount: 10 });
    expect(r).toMatchObject({ isError: true, writes: [], bumps: [] });
  });
});

describe('the group activity bump', () => {
  it('never fails a saved expense, e.g. before the new rules are deployed', async () => {
    const backend = fakeBackend(docs, 'u1');
    const denyBumps = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const bump = String(input).endsWith(':commit') && /\/documents\/groups\/[^/]+$/.test(body.writes[0].update.name);
      if (bump) return new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED', message: 'no' } }), { status: 403 });
      return backend.fetch(input, init);
    }) as typeof fetch;
    const warn = console.warn;
    console.warn = () => {};
    try {
      const r = await callTool(denyBumps, me, 'add_expense', { group: 'GOA111', description: 'Boat', amount: 100 }, NOW);
      expect(r.isError).toBe(false);
      expect(r.text).toContain('Saved in Goa Trip');
    } finally {
      console.warn = warn;
    }
  });
});

describe('record_payment', () => {
  it('records my payment to someone on the app as pending, with the server\'s time', async () => {
    const { text, writes, bumps } = await write('record_payment', { group: 'flat', to: 'Priya', amount: 500 });
    expect(writes).toHaveLength(1);
    expectBump(bumps, 'FLAT22', 'payment');
    const w = writes[0];
    expect(w.updateTransforms).toEqual([{ fieldPath: 'recordedAt', setToServerValue: 'REQUEST_TIME' }]);
    const f = fieldsOf(w);
    expect(Object.keys(f).sort()).toEqual(['amount', 'createdAt', 'from', 'groupId', 'id', 'recordedBy', 'status', 'to']);
    expect(f).toMatchObject({ from: 'u1', to: 'u2', amount: '500', recordedBy: 'u1', status: 'pending', groupId: 'FLAT22' });
    expect(text).toContain('You paid Priya ¥500 (part of ¥1,500 owed)');
    expect(text).toContain('pending');
  });

  it('records the full amount owed to me as confirmed', async () => {
    const { 'groups/GOA111/settlements/s2': _pending, ...noPending } = docs;
    const { text, writes } = await write('record_payment', { group: 'GOA111', from: 'Priya', to: 'me' }, noPending);
    expect(fieldsOf(writes[0])).toMatchObject({ from: 'u2', to: 'u1', amount: '200', status: 'confirmed' });
    expect(text).toContain('Priya paid you ₹200.00');
  });

  it('only allows payments from the settle-up plan, up to what is owed', async () => {
    const wrongWay = await write('record_payment', { group: 'GOA111', to: 'Priya' });
    expect(wrongWay).toMatchObject({ isError: true, writes: [], bumps: [] });
    expect(wrongWay.text).toContain("You don't owe Priya anything");

    const tooMuch = await write('record_payment', { group: 'flat', to: 'Priya', amount: 2000 });
    expect(tooMuch).toMatchObject({ isError: true, writes: [], bumps: [] });
    expect(tooMuch.text).toContain('more than the ¥1,500 owed');
  });
});

describe('confirm_payment / reject_payment', () => {
  it('confirms a payment waiting for me, changing only the status', async () => {
    const { text, writes } = await write('confirm_payment', { group: 'GOA111', payment_id: 's2' });
    expect(writes).toHaveLength(1);
    const w = writes[0];
    expect(w.update.name).toMatch(/groups\/GOA111\/settlements\/s2$/);
    expect(w.updateMask).toEqual({ fieldPaths: ['status', 'decidedBy'] });
    expect(w.currentDocument).toEqual({ exists: true });
    expect(w.updateTransforms).toEqual([{ fieldPath: 'decidedAt', setToServerValue: 'REQUEST_TIME' }]);
    expect(fieldsOf(w)).toEqual({ status: 'confirmed', decidedBy: 'u1' });
    expect(text).toBe('Confirmed in Goa Trip: Priya paid you ₹500.00. It now counts toward balances.');
  });

  it('rejects a payment waiting for me', async () => {
    const { text, writes } = await write('reject_payment', { group: 'GOA111', payment_id: 's2' });
    expect(fieldsOf(writes[0])).toEqual({ status: 'rejected', decidedBy: 'u1' });
    expect(text).toContain('Rejected in Goa Trip');
  });

  it("won't decide payments that aren't mine to decide or are already settled", async () => {
    // s3: Amit paid Priya, and it auto-confirmed after 7 days
    const notMine = await write('confirm_payment', { group: 'GOA111', payment_id: 's3' });
    expect(notMine).toMatchObject({ isError: true, writes: [], bumps: [] });
    expect(notMine.text).toContain('already confirmed');
    // s1: an older confirmed record
    const done = await write('reject_payment', { group: 'GOA111', payment_id: 's1' });
    expect(done).toMatchObject({ isError: true, writes: [], bumps: [] });
    const missing = await write('confirm_payment', { group: 'GOA111', payment_id: 'nope' });
    expect(missing.text).toContain("There's no payment nope");
  });
});

describe('saving once', () => {
  const run = (backend: ReturnType<typeof fakeBackend>, name: string, args: Record<string, unknown>) =>
    callTool(backend.fetch, me, name, args, NOW);
  const saved = (backend: ReturnType<typeof fakeBackend>, kind: string) =>
    Object.keys(backend.docs).filter(p => p.startsWith(`groups/GOA111/${kind}/`) && !(p in docs));

  it('saves the same expense once when the call comes twice', async () => {
    const backend = fakeBackend(docs, 'u1', { persist: true });
    const args = { group: 'GOA111', description: 'Boat ride', amount: 1000 };
    expect((await run(backend, 'add_expense', args)).text).toContain('Saved in Goa Trip');
    const again = await run(backend, 'add_expense', { ...args, description: ' boat ride ' });
    expect(again.isError).toBe(false);
    expect(again.text).toContain('Already saved in Goa Trip at 12:00 UTC');
    expect(again.text).toContain('Not saved again');
    expect(saved(backend, 'expenses')).toHaveLength(1);
    // Other members' unread badge moves once, for the one expense saved
    const bumps = backend.calls.filter(c => c.url.endsWith(':commit'))
      .flatMap(c => (c.body as { writes: { update: { name: string } }[] }).writes)
      .filter(w => /\/documents\/groups\/GOA111$/.test(w.update.name));
    expect(bumps).toHaveLength(1);
  });

  it('saves one expense when two identical calls arrive at once', async () => {
    const backend = fakeBackend(docs, 'u1', { persist: true });
    const args = { group: 'GOA111', description: 'Boat ride', amount: 1000 };
    const both = await Promise.all([run(backend, 'add_expense', args), run(backend, 'add_expense', args)]);
    expect(both.map(r => r.isError)).toEqual([false, false]);
    expect(saved(backend, 'expenses')).toHaveLength(1);
  });

  it('saves a second identical expense when the user says so', async () => {
    const backend = fakeBackend(docs, 'u1', { persist: true });
    const args = { group: 'GOA111', description: 'Boat ride', amount: 1000 };
    await run(backend, 'add_expense', args);
    expect((await run(backend, 'add_expense', { ...args, allow_duplicate: true })).text).toContain('Saved in Goa Trip');
    expect(saved(backend, 'expenses')).toHaveLength(2);
  });

  it('does not record a payment again while the first is waiting to be confirmed', async () => {
    const backend = fakeBackend(docs, 'u1', { persist: true });
    const first = await run(backend, 'record_payment', { group: 'flat', to: 'Priya' });
    expect(first.text).toContain('Recorded in Flat');
    const again = await run(backend, 'record_payment', { group: 'flat', to: 'Priya' });
    expect(again.isError).toBe(true);
    expect(again.text).toContain('Already recorded');
    expect(Object.keys(backend.docs).filter(p => p.startsWith('groups/FLAT22/settlements/') && !(p in docs))).toHaveLength(1);
  });

  it('points the receiver to confirm_payment instead of recording again', async () => {
    const { text, isError } = await run(fakeBackend(docs, 'u1'), 'record_payment', { group: 'GOA111', from: 'Priya', to: 'me' });
    expect(isError).toBe(true);
    expect(text).toContain('confirm it with confirm_payment');
  });
});
