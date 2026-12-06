// Security-rules tests. They need the Firestore emulator (and Java):
//   npm run test:rules
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails, assertSucceeds, initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  arrayRemove, arrayUnion, collection, deleteDoc, deleteField, doc, getDoc, getDocs, increment, query,
  serverTimestamp, setDoc, updateDoc, where, writeBatch, type Firestore,
} from 'firebase/firestore';

let env: RulesTestEnvironment;

const GID = 'ABC234';
const baseGroup = {
  id: GID,
  name: 'Trip',
  members: ['alice', 'bob'],
  admins: ['alice'],
  createdBy: 'alice',
  memberNames: { alice: 'Alice', bob: 'Bob' },
  participants: [{ id: 'p1', name: 'Carol' }],
  createdAt: '2026-01-01T00:00:00.000Z',
};

const expense = (id: string, by: string) => ({
  id, groupId: GID, description: 'Dinner', amount: 30, paidBy: by,
  splits: [{ userId: 'alice', amount: 15 }, { userId: 'bob', amount: 15 }],
  createdBy: by, createdAt: '2026-01-02T00:00:00.000Z',
});

const settlement = (id: string, by: string) => ({
  id, groupId: GID, from: 'bob', to: 'alice', amount: 15,
  recordedBy: by, createdAt: '2026-01-03T00:00:00.000Z',
});

// A payment as the app writes it now: with a status and the server's time
const recorded = (id: string, by: string, status: 'pending' | 'confirmed', to = 'alice') => ({
  ...settlement(id, by), to, status, recordedAt: serverTimestamp(),
});

const as = (uid: string): Firestore => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const anon = (): Firestore => env.unauthenticatedContext().firestore() as unknown as Firestore;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-splitr',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(async () => { await env?.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'groups', GID), baseGroup);
    await setDoc(doc(db, 'groups', GID, 'expenses', 'e1'), expense('e1', 'alice'));
    await setDoc(doc(db, 'groups', GID, 'settlements', 's1'), settlement('s1', 'bob'));
    await setDoc(doc(db, 'users', 'alice'), { name: 'Alice', contacts: [] });
  });
});

describe('users', () => {
  it('lets you read and write only your own profile', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'users', 'alice')));
    await assertSucceeds(setDoc(doc(as('alice'), 'users', 'alice'), { name: 'Al' }, { merge: true }));
    await assertFails(getDoc(doc(as('bob'), 'users', 'alice')));
    await assertFails(setDoc(doc(as('bob'), 'users', 'alice'), { name: 'hacked' }));
    await assertFails(getDoc(doc(anon(), 'users', 'alice')));
  });
});

describe('groups', () => {
  it('creates a new group for yourself', async () => {
    await assertSucceeds(setDoc(doc(as('dave'), 'groups', 'NEW234'), {
      ...baseGroup, id: 'NEW234', members: ['dave'], admins: ['dave'], createdBy: 'dave',
      memberNames: { dave: 'Dave' }, participants: [], participantIds: [],
    }));
  });

  it('lists the participants\' ids with a new group, and adds no one else\'s name', async () => {
    const g = { ...baseGroup, id: 'NEW345', members: ['dave'], admins: ['dave'], createdBy: 'dave', memberNames: { dave: 'Dave' } };
    await assertSucceeds(setDoc(doc(as('dave'), 'groups', 'NEW345'), { ...g, participantIds: ['p1'] }));
    await assertFails(setDoc(doc(as('dave'), 'groups', 'NEW456'), { ...g, id: 'NEW456' }));
    await assertFails(setDoc(doc(as('dave'), 'groups', 'NEW567'), { ...g, id: 'NEW567', participantIds: [] }));
    await assertFails(setDoc(doc(as('dave'), 'groups', 'NEW678'),
      { ...g, id: 'NEW678', participantIds: ['p1'], memberNames: { dave: 'Dave', alice: 'Alice' } }));
  });

  it('stores a currency code with a new group, and never changes it', async () => {
    const g = (id: string, currency: string) => ({
      id, name: 'G', members: ['carl'], admins: ['carl'], createdBy: 'carl',
      memberNames: {}, participants: [], participantIds: [], createdAt: '', currency,
    });
    await assertSucceeds(setDoc(doc(as('carl'), 'groups', 'CUR234'), g('CUR234', 'INR')));
    await assertFails(setDoc(doc(as('carl'), 'groups', 'CUR345'), g('CUR345', 'rupees')));
    await assertFails(updateDoc(doc(as('carl'), 'groups', 'CUR234'), { currency: 'USD' }));
  });

  it('cannot overwrite an existing group (code collision)', async () => {
    await assertFails(setDoc(doc(as('dave'), 'groups', GID), {
      ...baseGroup, members: ['dave'], admins: ['dave'], createdBy: 'dave',
    }));
  });

  it('cannot create a group on behalf of others', async () => {
    await assertFails(setDoc(doc(as('dave'), 'groups', 'NEW234'), {
      ...baseGroup, id: 'NEW234', members: ['dave', 'alice'], admins: ['dave'], createdBy: 'dave',
    }));
  });

  it('requires sign-in for everything', async () => {
    await assertFails(getDoc(doc(anon(), 'groups', GID)));
  });

  it('lets any signed-in user look up a group by code', async () => {
    await assertSucceeds(getDoc(doc(as('dave'), 'groups', GID)));
  });

  it('lists only groups you are a member of', async () => {
    await assertSucceeds(getDocs(query(collection(as('bob'), 'groups'), where('members', 'array-contains', 'bob'))));
    await assertFails(getDocs(collection(as('dave'), 'groups')));
  });

  it('lets you join by adding only yourself', async () => {
    await assertSucceeds(updateDoc(doc(as('dave'), 'groups', GID), {
      members: arrayUnion('dave'), 'memberNames.dave': 'Dave',
    }));
  });

  it('does not let a joiner add others, rename others or grab admin', async () => {
    await assertFails(updateDoc(doc(as('dave'), 'groups', GID), { members: arrayUnion('dave', 'eve') }));
    await assertFails(updateDoc(doc(as('dave'), 'groups', GID), {
      members: arrayUnion('dave'), 'memberNames.alice': 'Mallory',
    }));
    await assertFails(updateDoc(doc(as('dave'), 'groups', GID), { members: arrayUnion('dave'), admins: ['dave'] }));
  });

  it('lets a member leave (remove only themselves)', async () => {
    await assertSucceeds(updateDoc(doc(as('bob'), 'groups', GID), { members: ['alice'] }));
  });

  it('does not let a non-admin remove others or change admins', async () => {
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { members: ['bob'] }));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { admins: ['bob'] }));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { name: 'Renamed' }));
  });

  it('lets a member update only their own display name', async () => {
    await assertSucceeds(updateDoc(doc(as('bob'), 'groups', GID), { 'memberNames.bob': 'Robert' }));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { 'memberNames.alice': 'Nope' }));
  });

  it('lets an admin manage admins and leave with succession', async () => {
    await assertSucceeds(updateDoc(doc(as('alice'), 'groups', GID), { admins: ['alice', 'bob'] }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'groups', GID), { members: ['bob'], admins: ['bob'] }));
  });

  it('keeps at least one admin, and admins must be members', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'groups', GID), { admins: [] }));
    await assertFails(updateDoc(doc(as('alice'), 'groups', GID), { admins: ['alice', 'stranger'] }));
  });

  it('treats the creator as admin on legacy groups without an admins field', async () => {
    await env.withSecurityRulesDisabled(async ctx => {
      const { admins: _ignored, ...legacy } = baseGroup;
      await setDoc(doc(ctx.firestore(), 'groups', 'OLD234'), { ...legacy, id: 'OLD234' });
    });
    await assertSucceeds(updateDoc(doc(as('alice'), 'groups', 'OLD234'), { admins: ['alice', 'bob'] }));
  });

  it('only admins (or the last member) can delete a group', async () => {
    await assertFails(deleteDoc(doc(as('bob'), 'groups', GID)));
    await assertSucceeds(deleteDoc(doc(as('alice'), 'groups', GID)));
  });

  it('lets the last remaining member delete the group', async () => {
    await env.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'groups', 'SOLO23'), { ...baseGroup, id: 'SOLO23', members: ['bob'], admins: ['alice'] });
    });
    await assertSucceeds(deleteDoc(doc(as('bob'), 'groups', 'SOLO23')));
  });
});

describe('group activity (unread badges)', () => {
  // What the app writes after adding an expense or payment
  const bump = (uid: string, step = 1, kind = 'expense') => ({
    'activity.n': increment(step), 'activity.at': serverTimestamp(), 'activity.by': uid, 'activity.kind': kind,
  });

  it('lets a member bump the counter as themselves', async () => {
    await assertSucceeds(updateDoc(doc(as('bob'), 'groups', GID), bump('bob')));
    await assertSucceeds(updateDoc(doc(as('alice'), 'groups', GID), bump('alice', 3, 'payment')));
  });

  it('does not let outsiders bump it, even with the code', async () => {
    await assertFails(updateDoc(doc(as('mallory'), 'groups', GID), bump('mallory')));
    await assertFails(updateDoc(doc(anon(), 'groups', GID), bump('mallory')));
  });

  it('stamps the real author and the server time', async () => {
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), bump('alice')));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { ...bump('bob'), 'activity.at': 123 }));
  });

  it('only moves forward, by at most 50, and only for known kinds', async () => {
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), bump('bob', 0)));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), bump('bob', -1)));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), bump('bob', 51)));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), bump('bob', 1.5)));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), bump('bob', 1, 'chat')));
    await assertSucceeds(updateDoc(doc(as('bob'), 'groups', GID), bump('bob', 50)));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { ...bump('bob'), 'activity.n': 1 })); // back from 50
  });

  it('carries no expense details and changes nothing else', async () => {
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { ...bump('bob'), 'activity.text': 'Dinner ₹3,200' }));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { ...bump('bob'), name: 'Renamed' }));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { activity: 'x' }));
  });
});

describe('claiming a name-only placeholder', () => {
  const seedClaims = (claims: Record<string, string>) => env.withSecurityRulesDisabled(async ctx => {
    await updateDoc(doc(ctx.firestore(), 'groups', GID), { claims, participants: [
      { id: 'p1', name: 'Carol' }, { id: 'p2', name: 'Erin' },
    ] });
  });

  it('lets a joiner claim a placeholder as themselves', async () => {
    await assertSucceeds(updateDoc(doc(as('dave'), 'groups', GID), {
      members: arrayUnion('dave'), 'memberNames.dave': 'Carol', 'claims.p1': 'dave',
    }));
  });

  it('does not let anyone claim on behalf of someone else', async () => {
    await assertFails(updateDoc(doc(as('dave'), 'groups', GID), {
      members: arrayUnion('dave'), 'claims.p1': 'bob',
    }));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { 'claims.p1': 'alice' }));
  });

  it('lets a member who joined as a duplicate claim later', async () => {
    await assertSucceeds(updateDoc(doc(as('bob'), 'groups', GID), { 'claims.p1': 'bob' }));
  });

  it('never takes over a placeholder someone already claimed', async () => {
    await seedClaims({ p1: 'alice' });
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { 'claims.p1': 'bob' }));
  });

  it('allows one claim per member', async () => {
    await seedClaims({ p1: 'bob' });
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { 'claims.p2': 'bob' }));
  });

  it('cannot claim another member\'s account', async () => {
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { 'claims.alice': 'bob' }));
  });

  it('only admins can undo a claim', async () => {
    await seedClaims({ p1: 'bob' });
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { 'claims.p1': deleteField() }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'groups', GID), { 'claims.p1': deleteField() }));
  });
});

describe('expenses', () => {
  it('are readable by members only', async () => {
    await assertSucceeds(getDocs(collection(as('bob'), 'groups', GID, 'expenses')));
    await assertFails(getDocs(collection(as('dave'), 'groups', GID, 'expenses')));
    await assertFails(getDoc(doc(as('dave'), 'groups', GID, 'expenses', 'e1')));
  });

  it('can be added by members as themselves', async () => {
    await assertSucceeds(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'e2'), expense('e2', 'bob')));
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'e3'), expense('e3', 'alice')));
    await assertFails(setDoc(doc(as('dave'), 'groups', GID, 'expenses', 'e4'), expense('e4', 'dave')));
  });

  it('rejects invalid amounts', async () => {
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'e5'), { ...expense('e5', 'bob'), amount: -5 }));
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'e6'), { ...expense('e6', 'bob'), amount: '30' }));
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'e7'), { ...expense('e7', 'bob'), amount: 30.005 }));
    await assertSucceeds(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'e8'), { ...expense('e8', 'bob'), amount: 0.29 }));
    await assertSucceeds(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'e9'), { ...expense('e9', 'bob'), amount: 99999999.99 }));
  });

  it('rejects unknown or missing fields', async () => {
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'x1'), { ...expense('x1', 'bob'), junk: 'x'.repeat(1000) }));
    const { createdAt: _omit, ...noDate } = expense('x2', 'bob');
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'x2'), noDate));
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'settlements', 'x3'), { ...recorded('x3', 'bob', 'pending'), junk: 1 }));
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'settlements', 'x4'), { ...recorded('x4', 'bob', 'pending'), amount: 0.001 }));
    await assertFails(setDoc(doc(as('carl'), 'groups', 'NEW234'), {
      id: 'NEW234', name: 'G', members: ['carl'], admins: ['carl'], createdBy: 'carl',
      memberNames: {}, participants: [], createdAt: '', junk: true,
    }));
  });

  it('can keep how they were split, but only the known fields', async () => {
    const split = { method: 'shares', people: ['alice', 'bob'], shares: { alice: 1, bob: 1 } };
    await assertSucceeds(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 's1'), { ...expense('s1', 'bob'), split }));
    await assertSucceeds(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 's2'), {
      ...expense('s2', 'bob'),
      split: { method: 'itemized', people: ['alice', 'bob'], items: [{ name: 'Tea', price: 30, qty: 1, portions: { alice: 1, bob: 1 } }], charges: [] },
    }));
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 's3'), { ...expense('s3', 'bob'), split: { ...split, junk: 'x' } }));
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 's4'), { ...expense('s4', 'bob'), split: { ...split, method: 'magic' } }));
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 's5'), { ...expense('s5', 'bob'), split: 'shares' }));
  });

  it('can say they came from a UPI receipt, by app and reference hash only', async () => {
    const source = { kind: 'upi', app: 'phonepe', refHash: 'a'.repeat(64) };
    const add = (id: string, src: unknown) =>
      setDoc(doc(as('bob'), 'groups', GID, 'expenses', id), { ...expense(id, 'bob'), source: src });
    await assertSucceeds(add('u1', source));
    await assertSucceeds(add('u2', { ...source, app: 'other' }));
    await assertFails(add('u3', { ...source, ref: '600000000001' }));          // the reference itself
    await assertFails(add('u4', { ...source, refHash: '600000000001' }));      // not a hash
    await assertFails(add('u5', { ...source, refHash: 'A'.repeat(64) }));      // not lowercase hex
    await assertFails(add('u6', { ...source, app: 'evilpay' }));
    await assertFails(add('u7', { ...source, kind: 'sms' }));
    await assertFails(add('u8', { kind: 'upi', app: 'phonepe' }));
    await assertFails(add('u9', 'phonepe'));
  });

  it('keep where they came from when edited', async () => {
    const source = { kind: 'upi', app: 'bhim', refHash: 'b'.repeat(64) };
    await assertSucceeds(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'u1'), { ...expense('u1', 'bob'), source }));
    await assertSucceeds(edit('bob', 'u1', { description: 'Tea' }));
    await assertFails(edit('bob', 'u1', { source: { ...source, refHash: 'c'.repeat(64) } }));
    await assertFails(edit('bob', 'u1', { source: deleteField() }));
    await assertFails(edit('alice', 'e1', { source }));
  });

  it('can carry a label from the 16, and how it was set', async () => {
    const add = (id: string, extra: Record<string, unknown>) =>
      setDoc(doc(as('bob'), 'groups', GID, 'expenses', id), { ...expense(id, 'bob'), ...extra });
    await assertSucceeds(add('c1', {}));                                                       // older clients: none
    await assertSucceeds(add('c2', { category: 'coffee', categorySource: 'picked' }));
    await assertSucceeds(add('c3', { category: 'other', categorySource: 'guessed' }));
    await assertSucceeds(add('c4', { category: 'train', categorySource: 'suggested' }));
    await assertSucceeds(add('c5', { category: 'gift' }));
    await assertFails(add('c6', { category: 'crypto', categorySource: 'picked' }));
    await assertFails(add('c7', { category: 'Food' }));                                        // case matters
    await assertFails(add('c8', { category: 7 }));
    await assertFails(add('c9', { category: 'food', categorySource: 'robot' }));
    await assertFails(add('c10', { category: 'food', categorySource: 'Picked' }));
    await assertFails(add('c11', { category: 'food', label: 'food' }));                        // no other fields
  });

  it('can be relabelled by the person who added them', async () => {
    await assertSucceeds(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'c1'), { ...expense('c1', 'bob'), category: 'food', categorySource: 'guessed' }));
    await assertSucceeds(edit('bob', 'c1', { category: 'drinks', categorySource: 'picked' }));
    await assertFails(edit('bob', 'c1', { category: 'nope' }));
    await assertFails(edit('bob', 'c1', { categorySource: 'nope' }));
    await assertFails(edit('alice', 'e1', { category: 'nope', categorySource: 'picked' }));
    await assertSucceeds(edit('alice', 'e1', { category: 'rent', categorySource: 'picked' }));
  });

  it('can carry a place key (a 64-hex HMAC) that cannot be changed later', async () => {
    const add = (id: string, placeKey: unknown) =>
      setDoc(doc(as('bob'), 'groups', GID, 'expenses', id), { ...expense(id, 'bob'), placeKey });
    await assertSucceeds(add('k1', 'a'.repeat(64)));
    await assertFails(add('k2', 'a'.repeat(63)));
    await assertFails(add('k3', 'A'.repeat(64)));
    await assertFails(add('k4', 'upi:ramesh@ybl'));
    await assertFails(add('k5', 42));
    await assertSucceeds(edit('bob', 'k1', { description: 'Tea' }));
    await assertFails(edit('bob', 'k1', { placeKey: 'b'.repeat(64) }));
    await assertFails(edit('bob', 'k1', { placeKey: deleteField() }));
    await assertFails(edit('bob', 'e1', { placeKey: 'b'.repeat(64) }));
  });

  it('only admins can delete them', async () => {
    await assertFails(deleteDoc(doc(as('bob'), 'groups', GID, 'expenses', 'e1')));
    await assertSucceeds(deleteDoc(doc(as('alice'), 'groups', GID, 'expenses', 'e1')));
  });

  const edit = (uid: string, id: string, changes: Record<string, unknown>) =>
    updateDoc(doc(as(uid), 'groups', GID, 'expenses', id), { ...changes, editedBy: uid, editedAt: serverTimestamp() });

  it('can be edited by whoever added them, or an admin', async () => {
    // e1 was added by alice (admin); bob adds e2
    await assertSucceeds(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'e2'), expense('e2', 'bob')));
    await assertSucceeds(edit('bob', 'e2', { amount: 40, splits: [{ userId: 'bob', amount: 40 }] }));
    await assertSucceeds(edit('alice', 'e2', { description: 'Fixed by admin' }));
    await assertFails(edit('bob', 'e1', { amount: 1 }));
  });

  it('keeps who added it and when, and stamps the real editor', async () => {
    await assertFails(edit('alice', 'e1', { createdBy: 'bob' }));
    await assertFails(edit('alice', 'e1', { createdAt: '2030-01-01T00:00:00.000Z' }));
    await assertFails(updateDoc(doc(as('alice'), 'groups', GID, 'expenses', 'e1'),
      { amount: 20, editedBy: 'bob', editedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('alice'), 'groups', GID, 'expenses', 'e1'), { amount: 20 }));
  });

  it('applies the same checks to edits as to new expenses', async () => {
    await assertFails(edit('alice', 'e1', { amount: -5 }));
    await assertFails(edit('alice', 'e1', { amount: 30.005 }));
    await assertFails(edit('alice', 'e1', { junk: 'x' }));
  });
});

describe('settlements', () => {
  it('are readable by members only', async () => {
    await assertSucceeds(getDocs(collection(as('alice'), 'groups', GID, 'settlements')));
    await assertFails(getDocs(collection(as('dave'), 'groups', GID, 'settlements')));
  });

  it('can be recorded by members as themselves', async () => {
    await assertSucceeds(setDoc(doc(as('alice'), 'groups', GID, 'settlements', 's2'), recorded('s2', 'alice', 'confirmed')));
    await assertFails(setDoc(doc(as('alice'), 'groups', GID, 'settlements', 's3'), recorded('s3', 'bob', 'confirmed')));
    await assertFails(setDoc(doc(as('dave'), 'groups', GID, 'settlements', 's4'), recorded('s4', 'dave', 'pending')));
  });

  it('cannot be deleted by non-admins (deleting an expense must not erase payments)', async () => {
    await assertFails(deleteDoc(doc(as('bob'), 'groups', GID, 'settlements', 's1')));
  });
});

describe('payment confirmation', () => {
  const pay = (id: string) => doc(as('alice'), 'groups', GID, 'settlements', id);
  const seed = (id: string, data: Record<string, unknown>) => env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'groups', GID, 'settlements', id), { ...settlement(id, 'bob'), ...data });
  });
  const decide = (uid: string, id: string, status: string) =>
    updateDoc(doc(as(uid), 'groups', GID, 'settlements', id), { status, decidedBy: uid, decidedAt: serverTimestamp() });

  it('confirms at once only when the receiver records it', async () => {
    await assertSucceeds(setDoc(pay('c1'), recorded('c1', 'alice', 'confirmed')));
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'settlements', 'c2'), recorded('c2', 'bob', 'confirmed')));
    await assertSucceeds(setDoc(doc(as('bob'), 'groups', GID, 'settlements', 'c3'), recorded('c3', 'bob', 'pending')));
  });

  it('confirms at once a payment to a name-only member, who cannot confirm', async () => {
    await assertSucceeds(setDoc(doc(as('bob'), 'groups', GID, 'settlements', 'n1'), recorded('n1', 'bob', 'confirmed', 'p1')));
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'settlements', 'n2'), recorded('n2', 'bob', 'pending', 'p1')));
  });

  it('takes the time from the server, so auto-confirm cannot be backdated', async () => {
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'settlements', 'b1'),
      { ...recorded('b1', 'bob', 'pending'), recordedAt: new Date('2020-01-01') }));
  });

  it('lets only the receiver confirm or reject', async () => {
    await seed('d1', { status: 'pending' });
    await seed('d2', { status: 'pending' });
    await assertFails(decide('bob', 'd1', 'confirmed'));
    await assertSucceeds(decide('alice', 'd1', 'confirmed'));
    await assertSucceeds(decide('alice', 'd2', 'rejected'));
  });

  it('lets the recorder cancel while pending, and the receiver undo once confirmed', async () => {
    await seed('u1', { status: 'pending' });
    await assertSucceeds(decide('bob', 'u1', 'cancelled'));
    // s1 is an older record without a status: it counts as confirmed
    await assertFails(decide('bob', 's1', 'cancelled'));
    await assertSucceeds(decide('alice', 's1', 'cancelled'));
  });

  it('changes nothing but the status, stamped with the real decider', async () => {
    await seed('m1', { status: 'pending' });
    await assertFails(updateDoc(doc(as('alice'), 'groups', GID, 'settlements', 'm1'),
      { status: 'confirmed', decidedBy: 'alice', decidedAt: serverTimestamp(), amount: 1 }));
    await assertFails(updateDoc(doc(as('alice'), 'groups', GID, 'settlements', 'm1'),
      { status: 'confirmed', decidedBy: 'bob', decidedAt: serverTimestamp() }));
  });

  it('lets whoever claimed the receiving placeholder confirm', async () => {
    await env.withSecurityRulesDisabled(async ctx => {
      await updateDoc(doc(ctx.firestore(), 'groups', GID), { claims: { p1: 'bob' } });
    });
    await seed('k1', { status: 'pending', from: 'alice', to: 'p1', recordedBy: 'alice' });
    await assertSucceeds(decide('bob', 'k1', 'confirmed'));
  });
});

describe('deleting a whole group', () => {
  it('lets an admin delete the group and all its data in one batch', async () => {
    const db = as('alice');
    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', GID, 'expenses', 'e1'));
    batch.delete(doc(db, 'groups', GID, 'settlements', 's1'));
    batch.delete(doc(db, 'groups', GID));
    await assertSucceeds(batch.commit());
  });
});

// Each of these was possible before (see the private security advisories).
describe('UPI IDs for Pay & split', () => {
  const payId = (db: Firestore, uid: string) => doc(db, 'groups', GID, 'payIds', uid);

  // A profile with this UPI ID, as the app saves it (rules disabled, so time is fixed)
  const CHANGED = new Date('2026-12-01T10:00:00Z');
  const profile = (uid: string, upiId: string) => env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'users', uid), { name: uid, upiId, upiIdChangedAt: CHANGED });
  });

  it('a member shares only the UPI ID in their own profile, with when it changed', async () => {
    await profile('bob', 'bob.k@okaxis');
    await assertSucceeds(setDoc(payId(as('bob'), 'bob'), { upiId: 'bob.k@okaxis', changedAt: CHANGED }));
    await assertFails(setDoc(payId(as('bob'), 'bob'), { upiId: 'mallory@okaxis', changedAt: CHANGED })); // not in the profile
    await assertFails(setDoc(payId(as('bob'), 'bob'), { upiId: 'bob.k@okaxis' }));                      // hides the change time
    await assertFails(setDoc(payId(as('bob'), 'bob'), { upiId: 'bob.k@okaxis', changedAt: new Date('2020-01-01') }));
    await assertFails(setDoc(payId(as('bob'), 'bob'), { upiId: 'bob.k@okaxis', changedAt: CHANGED, phone: '98' }));
    await assertFails(setDoc(payId(as('bob'), 'alice'), { upiId: 'bob.k@okaxis', changedAt: CHANGED })); // someone else's
    await profile('dave', 'dave@okaxis');
    await assertFails(setDoc(payId(as('dave'), 'dave'), { upiId: 'dave@okaxis', changedAt: CHANGED })); // not a member
  });

  it('only members can read them', async () => {
    await env.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'groups', GID, 'payIds', 'alice'), { upiId: 'alice@okaxis' });
    });
    await assertSucceeds(getDoc(payId(as('bob'), 'alice')));
    await assertSucceeds(getDocs(collection(as('bob'), 'groups', GID, 'payIds')));
    await assertFails(getDoc(payId(as('dave'), 'alice')));
    await assertFails(getDocs(collection(as('dave'), 'groups', GID, 'payIds')));
    await assertFails(getDoc(payId(anon(), 'alice')));
  });

  it('can be removed by their owner or when the group is purged', async () => {
    await env.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'groups', GID, 'payIds', 'alice'), { upiId: 'alice@okaxis' });
      await setDoc(doc(ctx.firestore(), 'groups', GID, 'payIds', 'bob'), { upiId: 'bob@okaxis' });
    });
    await assertFails(deleteDoc(payId(as('bob'), 'alice')));
    await assertSucceeds(deleteDoc(payId(as('bob'), 'bob')));
    await assertSucceeds(deleteDoc(payId(as('alice'), 'alice')));
  });
});

describe('only people in the group', () => {
  // A group that lists its placeholders, as the app now writes them
  const listPlaceholders = () => env.withSecurityRulesDisabled(async ctx => {
    await updateDoc(doc(ctx.firestore(), 'groups', GID), { participantIds: ['p1'] });
  });
  const someoneLeft = () => env.withSecurityRulesDisabled(async ctx => {
    await updateDoc(doc(ctx.firestore(), 'groups', GID), { 'memberNames.dave': 'Dave' });
  });
  const pay = (uid: string, id: string, data: Record<string, unknown>) =>
    setDoc(doc(as(uid), 'groups', GID, 'settlements', id), { ...recorded(id, uid, 'confirmed'), ...data });

  it('refuses a payment to or from an id outside the group', async () => {
    await listPlaceholders();
    await assertFails(pay('bob', 'g1', { to: 'ghost', status: 'confirmed' }));
    await assertFails(pay('bob', 'g2', { to: 'ghost', status: 'pending' }));
    await assertFails(pay('alice', 'g3', { from: 'ghost', to: 'alice' }));
    await assertSucceeds(pay('bob', 'g4', { to: 'p1', status: 'confirmed' }));
  });

  it('never confirms at once a payment to someone who left', async () => {
    await someoneLeft();
    await assertFails(pay('bob', 'l1', { to: 'dave', status: 'confirmed' }));
    await assertSucceeds(pay('bob', 'l2', { to: 'dave', status: 'pending' }));
    await listPlaceholders();
    await assertFails(pay('bob', 'l3', { to: 'dave', status: 'confirmed' }));
  });

  it('only lets placeholders be claimed, never someone who left', async () => {
    await someoneLeft();
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { 'claims.dave': 'bob' }));
    await assertFails(updateDoc(doc(as('eve'), 'groups', GID), {
      members: arrayUnion('eve'), 'memberNames.eve': 'Eve', 'claims.dave': 'eve',
    }));
    await listPlaceholders();
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { 'claims.ghost': 'bob' }));
    await assertSucceeds(updateDoc(doc(as('bob'), 'groups', GID), { 'claims.p1': 'bob' }));
  });

  it('does not let an admin add anyone: people join themselves', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'groups', GID), { members: arrayUnion('victim') }));
    await assertFails(updateDoc(doc(as('alice'), 'groups', GID), { members: ['alice', 'victim'] }));
  });

  it('lets an admin list an older group\'s placeholders', async () => {
    await assertSucceeds(updateDoc(doc(as('alice'), 'groups', GID), { participantIds: ['p1'] }));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { participantIds: ['p1', 'ghost'] }));
  });

  it('accepts only a short text as a display name', async () => {
    await assertFails(updateDoc(doc(as('mallory'), 'groups', GID),
      { members: arrayUnion('mallory'), 'memberNames.mallory': { not: 'a name' } }));
    await assertFails(updateDoc(doc(as('mallory'), 'groups', GID),
      { members: arrayUnion('mallory'), 'memberNames.mallory': 'x'.repeat(101) }));
    await assertFails(updateDoc(doc(as('bob'), 'groups', GID), { 'memberNames.bob': 'x'.repeat(101) }));
    await assertSucceeds(updateDoc(doc(as('bob'), 'groups', GID), { 'memberNames.bob': 'x'.repeat(100) }));
  });

  it('makes an admin hand the role on when leaving', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'groups', GID), { members: ['bob'] }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'groups', GID), { members: ['bob'], admins: ['bob'] }));
  });
});

describe('expense payer and group codes', () => {
  it('refuses an expense paid by someone outside the group', async () => {
    await env.withSecurityRulesDisabled(async ctx => {
      await updateDoc(doc(ctx.firestore(), 'groups', GID), { participantIds: ['p1'] });
    });
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'x1'), { ...expense('x1', 'bob'), paidBy: 'ghost' }));
    await assertSucceeds(setDoc(doc(as('bob'), 'groups', GID, 'expenses', 'x2'), { ...expense('x2', 'bob'), paidBy: 'p1' }));
    await assertFails(updateDoc(doc(as('alice'), 'groups', GID, 'expenses', 'e1'),
      { paidBy: 'ghost', editedBy: 'alice', editedAt: serverTimestamp() }));
  });

  it('only creates groups whose code uses the app\'s alphabet', async () => {
    const g = (id: string) => ({
      id, name: 'G', members: ['carl'], admins: ['carl'], createdBy: 'carl',
      memberNames: { carl: 'Carl' }, participants: [], participantIds: [], createdAt: '',
    });
    await assertSucceeds(setDoc(doc(as('carl'), 'groups', 'ABC234XY'), g('ABC234XY')));
    await assertFails(setDoc(doc(as('carl'), 'groups', 'AB#?Z2'), g('AB#?Z2')));
    await assertFails(setDoc(doc(as('carl'), 'groups', 'ABCD'), g('ABCD')));
    await assertFails(setDoc(doc(as('carl'), 'groups', 'ABCOL1'), g('ABCOL1')));
  });
});

describe('profile photo', () => {
  const save = (uid: string, photo: unknown) => setDoc(doc(as(uid), 'users', uid), { photo }, { merge: true });

  it('stores a small WebP or JPEG photo in your own profile', async () => {
    await assertSucceeds(save('alice', 'data:image/webp;base64,UklGRiQAAABXRUJQ'));
    await assertSucceeds(save('alice', 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='));
    await assertSucceeds(updateDoc(doc(as('alice'), 'users', 'alice'), { photo: deleteField() }));
  });

  it('refuses links, other file types and big photos', async () => {
    await assertFails(save('alice', 'https://evil.example/a.png'));
    await assertFails(save('alice', 'data:image/svg+xml;base64,PHN2Zz4='));
    await assertFails(save('alice', 'data:text/html;base64,PGgxPg=='));
    await assertFails(save('alice', 'data:image/webp;base64,' + 'A'.repeat(30000)));
    await assertFails(save('alice', { not: 'a photo' }));
  });

  it('keeps it private: nobody else can read or change it', async () => {
    await assertFails(getDoc(doc(as('bob'), 'users', 'alice')));
    await assertFails(setDoc(doc(as('bob'), 'users', 'alice'), { photo: 'data:image/webp;base64,UklGRiQA' }, { merge: true }));
  });
});

describe('group receipt key', () => {
  const KEY = 'A'.repeat(43) + '=';
  const keyDoc = (uid: string) => doc(as(uid), 'groups', GID, 'keys', 'receipts');

  it('can be made once by a member and read by members only', async () => {
    await assertSucceeds(setDoc(keyDoc('bob'), { key: KEY }));
    await assertSucceeds(getDoc(keyDoc('alice')));
    await assertFails(getDoc(keyDoc('stranger')));
  });

  it('is never replaced, and only a real key is accepted', async () => {
    await assertFails(setDoc(keyDoc('stranger'), { key: KEY }));
    await assertFails(setDoc(keyDoc('bob'), { key: 'short' }));
    await assertFails(setDoc(keyDoc('bob'), { key: KEY, extra: 1 }));
    await assertFails(setDoc(doc(as('bob'), 'groups', GID, 'keys', 'other'), { key: KEY }));
    await assertSucceeds(setDoc(keyDoc('bob'), { key: KEY }));
    await assertFails(setDoc(keyDoc('alice'), { key: 'B'.repeat(43) + '=' }));
    await assertFails(deleteDoc(keyDoc('bob')));
    await assertSucceeds(deleteDoc(keyDoc('alice'))); // admin, deleting the group
  });
});

describe('changing your UPI ID', () => {
  const now = Math.floor(Date.now() / 1000);
  // A token as Firebase issues it: who signed in, how, and when
  const signedIn = (uid: string, provider: string, secondsAgo: number): Firestore =>
    env.authenticatedContext(uid, { auth_time: now - secondsAgo, firebase: { sign_in_provider: provider } })
      .firestore() as unknown as Firestore;
  const me = (db: Firestore) => doc(db, 'users', 'bob');
  const setUpi = (db: Firestore, upiId: string) =>
    setDoc(me(db), { upiId, upiIdChangedAt: serverTimestamp() }, { merge: true });

  it('needs a Google sign-in in the last 5 minutes', async () => {
    await assertSucceeds(setUpi(signedIn('bob', 'google.com', 60), 'bob@okaxis'));
    await assertSucceeds(setUpi(signedIn('bob', 'google.com', 60), 'bob.new@okicici'));
    await assertFails(setUpi(signedIn('bob', 'google.com', 10 * 60), 'mallory@okaxis'));   // an old session
    await assertFails(setUpi(signedIn('bob', 'anonymous', 10), 'bob@okaxis'));             // a guest
  });

  it('is stamped with the server time, never one the app picks, and the time is never changed alone or dropped', async () => {
    await assertFails(setDoc(me(signedIn('bob', 'google.com', 60)), { upiId: 'bob@okaxis' }, { merge: true }));
    await assertFails(setDoc(me(signedIn('bob', 'google.com', 60)),
      { upiId: 'bob@okaxis', upiIdChangedAt: new Date('2020-01-01') }, { merge: true }));
    await assertSucceeds(setUpi(signedIn('bob', 'google.com', 60), 'bob@okaxis'));
    await assertFails(updateDoc(me(signedIn('bob', 'google.com', 60)), { upiIdChangedAt: deleteField() }));
    await assertFails(updateDoc(me(signedIn('bob', 'google.com', 60)), { upiIdChangedAt: new Date('2020-01-01') }));
  });

  it('only accepts a real UPI ID', async () => {
    await assertFails(setUpi(signedIn('bob', 'google.com', 60), 'Bob@OkAxis'));
    await assertFails(setUpi(signedIn('bob', 'google.com', 60), 'javascript:alert(1)'));
  });

  it('can always be removed, and other profile changes need no fresh sign-in', async () => {
    await assertSucceeds(setUpi(signedIn('bob', 'google.com', 60), 'bob@okaxis'));
    const later = signedIn('bob', 'google.com', 3 * 3600);
    await assertSucceeds(updateDoc(me(later), { name: 'Robert' }));
    await assertSucceeds(updateDoc(me(later), { upiId: deleteField(), upiIdChangedAt: deleteField() }));
  });
});

describe('moving a guest into a Google account', () => {
  const MID = 'MVGRP234';
  const guestDb = () => env.authenticatedContext('guest', { firebase: { sign_in_provider: 'anonymous' } }).firestore() as unknown as Firestore;
  const googleDb = (uid = 'goog') => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'google.com' } }).firestore() as unknown as Firestore;
  const group = (db: Firestore) => doc(db, 'groups', MID);
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'groups', MID), {
        id: MID, name: 'Trip', members: ['guest', 'alice'], admins: ['guest'], createdBy: 'guest',
        memberNames: { guest: 'Pupun', alice: 'Alice' }, participants: [], participantIds: [], createdAt: '',
      });
      await setDoc(doc(db, 'groups', MID, 'expenses', 'x1'), {
        id: 'x1', groupId: MID, description: 'Taxi', amount: 30, paidBy: 'guest',
        splits: [{ userId: 'guest', amount: 15 }, { userId: 'alice', amount: 15 }], createdBy: 'guest', createdAt: '',
      });
    });
  });
  const consent = (db: Firestore, extra: Record<string, unknown> = {}) =>
    updateDoc(group(db), { members: arrayUnion('goog'), 'memberNames.goog': 'Pupun', 'pendingMoves.guest': 'goog', ...extra });
  const move = (db: Firestore, over: Record<string, unknown> = {}) =>
    updateDoc(group(db), { members: ['alice', 'goog'], admins: ['goog'], 'claims.guest': 'goog', 'pendingMoves.guest': deleteField(), ...over });

  it('lets the Google account consent, then the guest hand its place over', async () => {
    await assertSucceeds(consent(googleDb()));
    await assertSucceeds(move(guestDb()));
    // The moved account can edit what the guest added; another member can't
    await assertSucceeds(updateDoc(doc(googleDb(), 'groups', MID, 'expenses', 'x1'),
      { description: 'Taxi home', editedBy: 'goog', editedAt: serverTimestamp() }));
  });

  it('only accepts consent for oneself, for a member', async () => {
    await assertFails(updateDoc(group(googleDb()), { members: arrayUnion('goog'), 'memberNames.goog': 'P', 'pendingMoves.guest': 'alice' }));
    await assertFails(updateDoc(group(googleDb()), { members: arrayUnion('goog'), 'memberNames.goog': 'P', 'pendingMoves.nobody': 'goog' }));
    await assertSucceeds(updateDoc(group(googleDb('alice')), { 'pendingMoves.guest': 'alice' })); // a member already in the group
  });

  it('never moves a guest into someone who did not consent', async () => {
    await assertFails(move(guestDb(), { members: ['alice'], admins: ['alice'], 'claims.guest': 'alice' }));
    await assertSucceeds(consent(googleDb()));
    await assertFails(move(guestDb(), { members: ['goog'], admins: ['alice'], 'claims.guest': 'alice' }));
  });

  it('is only for guests, and hands the admin role on', async () => {
    await assertSucceeds(consent(googleDb()));
    // A Google account can't use it to give away its own place
    await env.withSecurityRulesDisabled(async ctx => {
      await updateDoc(doc(ctx.firestore(), 'groups', MID), { 'pendingMoves.alice': 'goog' });
    });
    await assertFails(updateDoc(group(googleDb('alice')),
      { members: ['guest', 'goog'], 'claims.alice': 'goog', 'pendingMoves.alice': deleteField() }));
    // The guest admin must hand the role to the account it moves into
    await assertFails(move(guestDb(), { admins: ['guest'] }));
    await assertFails(move(guestDb(), { admins: ['alice'] }));
    await assertSucceeds(move(guestDb()));
  });

  it('never lets an admin claim a member identity for someone else', async () => {
    // The guest is this group's admin: the admin path must not do a move without consent
    await assertFails(updateDoc(group(guestDb()), { members: ['alice'], admins: ['alice'], 'claims.guest': 'alice' }));
    await assertFails(updateDoc(group(guestDb()), { 'claims.alice': 'guest' }));
  });

  it('keeps the old rules for everyone else', async () => {
    await assertFails(updateDoc(doc(googleDb('bob'), 'groups', MID, 'expenses', 'x1'),
      { description: 'Mine now', editedBy: 'bob', editedAt: serverTimestamp() }));
  });
});


describe('custom labels', () => {
  const lab = (by: string, extra: Record<string, unknown> = {}) => ({
    name: 'Pets', emoji: '🐶', color: 'orange', base: 'health', createdBy: by, createdAt: serverTimestamp(), ...extra,
  });
  const ref = (uid: string, id = 'l1') => doc(as(uid), 'groups', GID, 'labels', id);
  const seed = () => env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'groups', GID, 'labels', 'l1'), { ...lab('bob'), createdAt: new Date() });
  });

  it('is readable by members only', async () => {
    await seed();
    await assertSucceeds(getDoc(ref('bob')));
    await assertSucceeds(getDocs(collection(as('alice'), 'groups', GID, 'labels')));
    await assertFails(getDoc(ref('dave')));
    await assertFails(getDocs(collection(as('dave'), 'groups', GID, 'labels')));
    await assertFails(getDoc(doc(anon(), 'groups', GID, 'labels', 'l1')));
  });

  it('lets any member add one, stamped with themselves and the server time', async () => {
    await assertSucceeds(setDoc(ref('bob'), lab('bob')));
    await assertSucceeds(setDoc(ref('alice', 'l2'), lab('alice', { name: 'Party', emoji: '🎉', color: 'gray', base: 'other' })));
    await assertFails(setDoc(ref('dave', 'l3'), lab('dave')));                        // not a member
    await assertFails(setDoc(ref('bob', 'l4'), lab('alice')));                        // not by someone else
    await assertFails(setDoc(ref('bob', 'l5'), lab('bob', { createdAt: new Date() })));  // the server's time only
  });

  it('checks every field', async () => {
    const add = (extra: Record<string, unknown>, id = 'x1') => setDoc(ref('bob', id), lab('bob', extra));
    await assertSucceeds(add({ name: 'x'.repeat(24) }));
    await assertFails(add({ name: '' }, 'x2'));
    await assertFails(add({ name: '   ' }, 'x3'));
    await assertFails(add({ name: ' Pets' }, 'x4'));                                  // trimmed
    await assertFails(add({ name: 'x'.repeat(25) }, 'x5'));
    await assertFails(add({ name: 7 }, 'x6'));
    await assertFails(add({ emoji: '' }, 'x7'));
    await assertFails(add({ emoji: '🐶'.repeat(9) }, 'x8'));
    await assertFails(add({ color: 'mauve' }, 'x9'));
    await assertFails(add({ color: '#ff0000' }, 'x10'));
    await assertFails(add({ base: 'crypto' }, 'x11'));
    await assertFails(add({ base: 'Food' }, 'x12'));
    await assertFails(add({ junk: 1 }, 'x13'));                                       // no other fields
    await assertFails(setDoc(ref('bob', 'bad id'), lab('bob')));
    await assertFails(setDoc(ref('bob', 'x'.repeat(65)), lab('bob')));
    const { base: _b, ...noBase } = lab('bob');
    void _b;
    await assertFails(setDoc(ref('bob', 'x14'), noBase));
  });

  it('can be changed by its creator or an admin only, and only name, emoji and colour', async () => {
    await seed();
    await assertSucceeds(updateDoc(ref('bob'), { name: 'Pet stuff', color: 'blue', emoji: '🐱' }));
    await assertSucceeds(updateDoc(ref('alice'), { name: 'Animals' }));               // admin
    await assertFails(updateDoc(ref('dave'), { name: 'Hacked' }));
    await env.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'groups', GID), { ...baseGroup, members: ['alice', 'bob', 'carl'] });
    });
    await assertFails(updateDoc(ref('carl'), { name: 'Mine now' }));                  // a member, not the creator
    await assertFails(updateDoc(ref('bob'), { base: 'food' }));
    await assertFails(updateDoc(ref('bob'), { createdBy: 'alice' }));
    await assertFails(updateDoc(ref('bob'), { createdAt: serverTimestamp() }));
    await assertFails(updateDoc(ref('bob'), { color: 'mauve' }));
    await assertFails(updateDoc(ref('bob'), { name: '' }));
    await assertFails(updateDoc(ref('bob'), { extra: 1 }));
  });

  it('can be deleted by its creator or an admin only', async () => {
    await seed();
    await env.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), 'groups', GID), { ...baseGroup, members: ['alice', 'bob', 'carl'] });
    });
    await assertFails(deleteDoc(ref('carl')));
    await assertFails(deleteDoc(ref('dave')));
    await assertSucceeds(deleteDoc(ref('bob')));
    await seed();
    await assertSucceeds(deleteDoc(ref('alice')));
  });

  describe('on expenses', () => {
    const add = (id: string, extra: Record<string, unknown>) =>
      setDoc(doc(as('bob'), 'groups', GID, 'expenses', id), { ...expense(id, 'bob'), ...extra });
    const edit = (uid: string, id: string, changes: Record<string, unknown>) =>
      updateDoc(doc(as(uid), 'groups', GID, 'expenses', id), { ...changes, editedBy: uid, editedAt: serverTimestamp() });

    it('needs the label to exist in this group', async () => {
      await seed();
      await assertSucceeds(add('k1', { category: 'health', categorySource: 'picked', labelId: 'l1' }));
      await assertSucceeds(add('k2', { category: 'health' }));                        // without one, as before
      await assertFails(add('k3', { category: 'health', labelId: 'nope' }));
      await assertFails(add('k4', { category: 'health', labelId: '../x' }));
      await assertFails(add('k5', { category: 'health', labelId: 5 }));
      await assertFails(add('k6', { category: 'health', labelId: '' }));
      // a label of another group does not count
      await env.withSecurityRulesDisabled(async ctx => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'groups', 'OTHER1'), { ...baseGroup, id: 'OTHER1' });
        await setDoc(doc(db, 'groups', 'OTHER1', 'labels', 'o1'), { ...lab('bob'), createdAt: new Date() });
      });
      await assertFails(add('k7', { category: 'health', labelId: 'o1' }));
    });

    it('can be changed on an edit, to a label that exists', async () => {
      await seed();
      await add('k1', { category: 'health', labelId: 'l1' });
      await assertSucceeds(edit('bob', 'k1', { category: 'food', labelId: deleteField() }));
      await assertSucceeds(edit('bob', 'k1', { category: 'health', labelId: 'l1' }));
      await assertFails(edit('bob', 'k1', { labelId: 'nope' }));
    });

    it('keeps an expense editable after its label was deleted, until another is chosen', async () => {
      await seed();
      await add('k1', { category: 'health', labelId: 'l1' });
      await deleteDoc(ref('bob'));
      await assertSucceeds(edit('bob', 'k1', { amount: 31 }));                        // untouched label
      await assertSucceeds(edit('alice', 'k1', { description: 'Vet' }));
      await assertFails(edit('bob', 'k1', { labelId: 'l2' }));                        // another one must exist
    });
  });
});

describe('remembered names and labels', () => {
  const KEY = 'c'.repeat(64);
  const place = { names: [{ name: 'Chai', count: 2, at: 1, amount: 20, label: 'coffee' }], label: 'coffee', at: 1 };
  const placeDoc = (uid: string, key = KEY) => doc(as(uid), 'users', uid, 'places', key);

  it('keeps places to their owner', async () => {
    await assertSucceeds(setDoc(placeDoc('alice'), place));
    await assertSucceeds(getDoc(placeDoc('alice')));
    await assertSucceeds(getDocs(collection(as('alice'), 'users', 'alice', 'places')));
    await assertFails(getDoc(doc(as('bob'), 'users', 'alice', 'places', KEY)));
    await assertFails(getDocs(collection(as('bob'), 'users', 'alice', 'places')));
    await assertFails(setDoc(doc(as('bob'), 'users', 'alice', 'places', KEY), place));
    await assertFails(getDoc(doc(anon(), 'users', 'alice', 'places', KEY)));
    await assertFails(deleteDoc(doc(as('bob'), 'users', 'alice', 'places', KEY)));
    await assertSucceeds(deleteDoc(placeDoc('alice')));
  });

  it('accepts only a hashed place key and a small, known shape', async () => {
    await assertFails(setDoc(placeDoc('alice', 'ramesh@ybl'), place));                    // a UPI ID is never a key
    await assertFails(setDoc(placeDoc('alice', 'C'.repeat(64)), place));
    await assertFails(setDoc(placeDoc('alice'), { ...place, junk: 1 }));
    await assertFails(setDoc(placeDoc('alice'), { ...place, label: 'crypto' }));
    await assertFails(setDoc(placeDoc('alice'), { ...place, names: 'Chai' }));
    await assertFails(setDoc(placeDoc('alice'), { ...place, names: Array.from({ length: 9 }, (_, i) => ({ name: `n${i}` })) }));
    await assertFails(setDoc(placeDoc('alice'), { names: place.names }));                 // time is required
    await assertSucceeds(setDoc(placeDoc('alice'), { names: [], at: 5 }));
    await assertSucceeds(setDoc(placeDoc('alice'), { ...place, names: Array.from({ length: 8 }, (_, i) => ({ name: `n${i}` })) }));
  });

  it('can keep a custom label of one group next to its built-in base', async () => {
    const custom = { ...place, labelId: 'l1', labelGroup: GID };
    await assertSucceeds(setDoc(placeDoc('alice'), custom));
    await assertSucceeds(setDoc(placeDoc('alice'), place));                               // older shape
    await assertFails(setDoc(placeDoc('alice'), { ...place, labelId: 'l1' }));            // both or neither
    await assertFails(setDoc(placeDoc('alice'), { ...place, labelGroup: GID }));
    await assertFails(setDoc(placeDoc('alice'), { names: [], at: 1, labelId: 'l1', labelGroup: GID })); // needs the base
    await assertFails(setDoc(placeDoc('alice'), { ...custom, labelId: 'bad id!' }));
    await assertFails(setDoc(placeDoc('alice'), { ...custom, labelGroup: 7 }));
    await assertFails(setDoc(placeDoc('alice'), { ...custom, labelId: 'x'.repeat(65) }));
  });

  it('merges pins from two devices instead of one list replacing the other', async () => {
    const me = doc(as('alice'), 'users', 'alice');
    // An older app's list, then one device pins B while another pins C and unpins A
    await assertSucceeds(setDoc(me, { pinned: ['A'] }, { merge: true }));
    await assertSucceeds(setDoc(me, { pins: { B: 1 } }, { merge: true }));
    await assertSucceeds(setDoc(me, { pins: { C: 2 } }, { merge: true }));
    await assertSucceeds(setDoc(me, { pins: { A: deleteField() }, pinned: arrayRemove('A') }, { merge: true }));
    const data = (await getDoc(me)).data();
    expect(data?.pins).toEqual({ B: 1, C: 2 });
    expect(data?.pinned).toEqual([]);
  });

  it('lets a person make their place secret once, and never change it', async () => {
    const keys = (uid: string) => doc(as(uid), 'users', uid, 'private', 'keys');
    const key = 'A'.repeat(43) + '=';
    await assertFails(setDoc(keys('alice'), { key: 'short' }));
    await assertFails(setDoc(keys('alice'), { key, extra: 1 }));
    await assertFails(setDoc(doc(as('bob'), 'users', 'alice', 'private', 'keys'), { key }));
    await assertSucceeds(setDoc(keys('alice'), { key }));
    await assertSucceeds(getDoc(keys('alice')));
    await assertFails(getDoc(doc(as('bob'), 'users', 'alice', 'private', 'keys')));
    await assertFails(setDoc(keys('alice'), { key: 'B'.repeat(43) + '=' }));              // no replacing it
    await assertFails(deleteDoc(keys('alice')));
  });

  it('keeps the last typed names to their owner, at most 50', async () => {
    const names = (uid: string) => doc(as(uid), 'users', uid, 'private', 'names');
    const entries = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Thing ${i}`, label: 'food', at: i }));
    await assertSucceeds(setDoc(names('alice'), { entries: entries(50) }));
    await assertSucceeds(setDoc(names('alice'), { entries: entries(3) }));
    await assertFails(setDoc(names('alice'), { entries: entries(51) }));
    await assertFails(setDoc(names('alice'), { entries: 'x' }));
    await assertFails(setDoc(names('alice'), { entries: [], extra: 1 }));
    await assertFails(getDoc(doc(as('bob'), 'users', 'alice', 'private', 'names')));
    await assertFails(setDoc(doc(as('bob'), 'users', 'alice', 'private', 'names'), { entries: [] }));
    await assertFails(setDoc(doc(as('alice'), 'users', 'alice', 'private', 'other'), { entries: [] }));
    await assertSucceeds(deleteDoc(names('alice')));
  });

  it('records only the owner’s own opt-in, with the server’s time', async () => {
    const consent = (uid: string) => doc(as(uid), 'users', uid, 'private', 'consent');
    await assertSucceeds(setDoc(consent('alice'), { improveSuggestions: true, version: 1, at: serverTimestamp() }));
    await assertSucceeds(setDoc(consent('alice'), { improveSuggestions: false, version: 1, at: serverTimestamp() }));
    await assertSucceeds(getDoc(consent('alice')));
    await assertFails(setDoc(consent('alice'), { improveSuggestions: true, version: 1, at: 5 }));             // a made-up time
    await assertFails(setDoc(consent('alice'), { improveSuggestions: 'yes', version: 1, at: serverTimestamp() }));
    await assertFails(setDoc(consent('alice'), { improveSuggestions: true, version: 0, at: serverTimestamp() }));
    await assertFails(setDoc(consent('alice'), { improveSuggestions: true, version: 1, at: serverTimestamp(), extra: 1 }));
    await assertFails(getDoc(doc(as('bob'), 'users', 'alice', 'private', 'consent')));
    await assertFails(setDoc(doc(as('bob'), 'users', 'alice', 'private', 'consent'), { improveSuggestions: true, version: 1, at: serverTimestamp() }));
  });
});
