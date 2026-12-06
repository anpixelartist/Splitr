// "Help improve suggestions": the person's own opt-in, off unless they turn it
// on. Kept in their private user data (users/{uid}/private/consent) with the
// server's time and the version of the notice they saw, so the choice can be
// shown later. Nothing is copied for training while it is off; see the privacy
// policy's "Improving suggestions" section for what is used and how.

import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase/config';

/** Bump when the notice's substance changes: an older "on" is then asked again */
export const CONSENT_VERSION = 1;
export const IMPROVE_POLICY_URL = 'https://www.splitr.workers.dev/privacy.html#improving-suggestions';

const consentDoc = (uid: string) => doc(db, 'users', uid, 'private', 'consent');

/** On only when the person said yes to the current notice */
export async function readImproveConsent(uid: string): Promise<boolean> {
  if (!isFirebaseConfigured) return false;
  const d = (await getDoc(consentDoc(uid))).data();
  return d?.improveSuggestions === true && d?.version === CONSENT_VERSION;
}

/** Records the choice; turning it off is the withdrawal */
export async function setImproveConsent(uid: string, on: boolean): Promise<void> {
  await setDoc(consentDoc(uid), { improveSuggestions: on, version: CONSENT_VERSION, at: serverTimestamp() });
}
