import { collection, doc, getDoc, getDocs, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase/config';
import { hmacHex, isReceiptKey, newReceiptKey } from './receipts/key';
import {
  parsePlace, parseTypedNames, placeIdOf, recordPlaceName, rememberTyped,
  type Place, type RememberedCustom, type TypedName,
} from './places';
import type { ExpenseCategory } from '../types';

// The person's own remembered names and labels, in their private user data:
//   users/{uid}/private/keys       { key }      the secret that keys the places
//   users/{uid}/places/{placeKey}  Place        names used at one place
//   users/{uid}/private/names      { entries }  the last typed names with labels
// firestore.rules let only that person read or write any of it. Reads come
// from the offline cache when there is no network; callers never wait on them.

const keysDoc = (uid: string) => doc(db, 'users', uid, 'private', 'keys');
const namesDoc = (uid: string) => doc(db, 'users', uid, 'private', 'names');
const placeDoc = (uid: string, placeKey: string) => doc(db, 'users', uid, 'places', placeKey);

const secrets = new Map<string, Promise<string | undefined>>();

/** The person's place secret: read it, or make it on first use. Not cached when it couldn't be reached. */
export function placeSecret(uid: string): Promise<string | undefined> {
  if (!isFirebaseConfigured) return Promise.resolve(undefined);
  let p = secrets.get(uid);
  if (!p) {
    p = (async () => {
      const found = (await getDoc(keysDoc(uid))).data()?.key;
      if (isReceiptKey(found)) return found;
      const key = newReceiptKey();
      // The rules allow the first secret only. Offline, the write waits in the queue: carry on after a moment.
      const write = setDoc(keysDoc(uid), { key });
      try {
        await Promise.race([write, new Promise(resolve => setTimeout(resolve, 2500))]);
      } catch {
        const again = (await getDoc(keysDoc(uid))).data()?.key; // another device was first
        return isReceiptKey(again) ? again : undefined;
      }
      return key;
    })().catch(() => { secrets.delete(uid); return undefined; });
    secrets.set(uid, p);
  }
  return p;
}

/** The key one place is saved under: an HMAC of its id with the person's secret */
export async function placeKeyFor(uid: string, receipt: { upiId?: string; payee?: string }): Promise<{ placeKey: string; strong: boolean } | undefined> {
  const id = placeIdOf(receipt);
  if (!id) return undefined;
  const secret = await placeSecret(uid);
  if (!secret) return undefined;
  return { placeKey: await hmacHex(secret, `place:${id.id}`), strong: id.strong };
}

export async function loadPlace(uid: string, placeKey: string): Promise<Place | undefined> {
  try { return parsePlace((await getDoc(placeDoc(uid, placeKey))).data()); } catch { return undefined; }
}

export async function loadTypedNames(uid: string): Promise<TypedName[]> {
  if (!isFirebaseConfigured) return [];
  try { return parseTypedNames((await getDoc(namesDoc(uid))).data()); } catch { return []; }
}

export type Learned = {
  /** Set for expenses from a receipt */
  placeKey?: string;
  name: string;
  amount: number;
  label: ExpenseCategory;
  /** The label was one of the group's custom labels (`label` is its base) */
  custom?: RememberedCustom;
  /** Editing: the name the expense was saved with before */
  replacing?: string;
};

/** Remembers what was saved. Best effort and never awaited by the form: a failure only means nothing is remembered. */
export async function learn(uid: string, l: Learned): Promise<void> {
  if (!isFirebaseConfigured) return;
  const now = Date.now();
  try {
    if (l.placeKey) {
      const place = await loadPlace(uid, l.placeKey);
      const next = recordPlaceName(place, { name: l.name, amount: l.amount, label: l.label, now, ...l.custom }, l.replacing);
      await setDoc(placeDoc(uid, l.placeKey), next);
    }
    const entries = await loadTypedNames(uid);
    await setDoc(namesDoc(uid), { entries: rememberTyped(entries, l.name, l.label, now, l.custom) });
  } catch { /* offline with nothing cached, or signed out */ }
}

/** "Forget this place" */
export async function forgetPlace(uid: string, placeKey: string): Promise<void> {
  await deleteDoc(placeDoc(uid, placeKey));
}

/** "Clear name & label memory": every place and the typed names. The secret stays: it holds nothing. */
export async function clearMemory(uid: string): Promise<void> {
  const places = await getDocs(collection(db, 'users', uid, 'places'));
  for (let i = 0; i < places.docs.length; i += 400) {
    const batch = writeBatch(db);
    places.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
  await deleteDoc(namesDoc(uid));
}
