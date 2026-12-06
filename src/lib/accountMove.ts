// When a guest signs in with a Google account that already uses Splitr,
// Firebase can't merge the two accounts. Instead, this moves the guest's
// groups into the Google account, group by group (see moveOk in
// firestore.rules):
//   1. as the Google account: join the group if needed, and consent
//      ("this guest may move into me": pendingMoves.{guest} = me);
//   2. as the guest: hand its place over (claims.{guest} = Google account,
//      leave the members, pass on the admin role).
// Everything the guest paid, owes or recorded then counts as the Google
// account's. The guest's contacts are copied too. Safe to run again: groups
// already moved are skipped.

import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, initializeAuth, inMemoryPersistence, signInWithCredential, type AuthCredential } from 'firebase/auth';
import {
  arrayUnion, collection, connectFirestoreEmulator, deleteField, doc, FieldPath, getDoc, getDocs,
  initializeFirestore, memoryLocalCache, query, setDoc, updateDoc, where, type Firestore,
} from 'firebase/firestore';
import type { Contact, Group } from '../types';

const adminsOf = (g: Pick<Group, 'admins' | 'createdBy'>): string[] =>
  g.admins && g.admins.length > 0 ? g.admins : g.createdBy ? [g.createdBy] : [];

/** Contacts from both accounts, each name once */
export function mergeContacts(mine: Contact[], guest: Contact[]): Contact[] {
  const seen = new Set(mine.map(c => c.name.trim().toLowerCase()));
  return [...mine, ...guest.filter(c => !seen.has(c.name.trim().toLowerCase()))];
}

export type MoveResult = { googleUid: string; moved: number; failed: string[] };

/** What's happening, for the switching screen */
export type MoveProgress =
  | { type: 'groups'; names: string[] }
  | { type: 'moving' | 'moved' | 'failed'; index: number };

/**
 * Moves the guest's groups and contacts into the Google account behind
 * `credential`. `guestDb` is the app's Firestore, still signed in as the
 * guest. The app itself stays the guest until the caller switches.
 */
export async function moveGuestInto(
  credential: AuthCredential,
  guest: { uid: string; name: string; db: Firestore },
  onProgress: (p: MoveProgress) => void = () => {},
): Promise<MoveResult> {
  // A second, throwaway Firebase instance signed in as the Google account
  const { app, emulatorHost } = await import('../firebase/config');
  const second = initializeApp(app.options, `move-${Date.now()}`);
  try {
    const googleAuth = initializeAuth(second, { persistence: inMemoryPersistence });
    const googleDb = initializeFirestore(second, { localCache: memoryLocalCache() });
    if (emulatorHost) {
      connectAuthEmulator(googleAuth, `http://${emulatorHost}:9099`, { disableWarnings: true });
      connectFirestoreEmulator(googleDb, emulatorHost, 8080);
    }
    const google = (await signInWithCredential(googleAuth, credential)).user;
    const googleUid = google.uid;
    const googleProfile = (await getDoc(doc(googleDb, 'users', googleUid))).data();
    const googleName = (typeof googleProfile?.name === 'string' && googleProfile.name)
      || google.displayName || guest.name || 'Member';

    const guestGroups = await getDocs(query(collection(guest.db, 'groups'), where('members', 'array-contains', guest.uid)));
    let moved = 0;
    const failed: string[] = [];
    onProgress({ type: 'groups', names: guestGroups.docs.map(d => String(d.data().name ?? d.id)) });
    for (const [index, snap] of guestGroups.docs.entries()) {
      const gid = snap.id;
      const group = snap.data() as Group & { pendingMoves?: Record<string, string> };
      onProgress({ type: 'moving', index });
      try {
        // 1. The Google account consents (joining first if it isn't a member)
        if (group.pendingMoves?.[guest.uid] !== googleUid) {
          const ref = doc(googleDb, 'groups', gid);
          if (group.members.includes(googleUid)) {
            await updateDoc(ref, new FieldPath('pendingMoves', guest.uid), googleUid);
          } else {
            await updateDoc(ref,
              'members', arrayUnion(googleUid),
              new FieldPath('memberNames', googleUid), googleName.slice(0, 100),
              new FieldPath('pendingMoves', guest.uid), googleUid);
          }
        }
        // 2. The guest hands its place over
        const now = (await getDoc(doc(guest.db, 'groups', gid))).data() as Group;
        const wasAdmin = adminsOf(now).includes(guest.uid);
        const admins = [...new Set([...adminsOf(now).filter(a => a !== guest.uid), googleUid])];
        await updateDoc(doc(guest.db, 'groups', gid),
          'members', now.members.filter(m => m !== guest.uid),
          ...(wasAdmin ? ['admins', admins] : []),
          new FieldPath('claims', guest.uid), googleUid,
          new FieldPath('pendingMoves', guest.uid), deleteField());
        moved++;
        onProgress({ type: 'moved', index });
      } catch (err) {
        console.error(`[Splitr] couldn't move group ${gid}`, err);
        failed.push(group.name || gid);
        onProgress({ type: 'failed', index });
      }
    }

    // Contacts: the Google account's, plus any new ones from the guest
    try {
      const guestContacts = ((await getDoc(doc(guest.db, 'users', guest.uid))).data()?.contacts ?? []) as Contact[];
      if (guestContacts.length > 0) {
        const merged = mergeContacts((googleProfile?.contacts ?? []) as Contact[], guestContacts);
        await setDoc(doc(googleDb, 'users', googleUid), { contacts: merged }, { merge: true });
      }
    } catch (err) {
      console.error('[Splitr] couldn\'t copy contacts', err); // groups matter more: carry on
    }

    return { googleUid, moved, failed };
  } finally {
    await deleteApp(second).catch(() => {});
  }
}
