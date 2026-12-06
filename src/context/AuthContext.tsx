import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged, signInAnonymously,
  signInWithPopup, signInWithRedirect, signInWithCredential,
  linkWithPopup, linkWithRedirect, getRedirectResult, reauthenticateWithPopup,
  GoogleAuthProvider,
  signOut as firebaseSignOut,
  type User, type AuthError,
} from 'firebase/auth';
import { isStoredPhoto, smallPhotoUrl } from '../lib/avatar';
import { auth, db, isFirebaseConfigured } from '../firebase/config';
import { doc, setDoc, getDoc, deleteField, serverTimestamp, Timestamp } from 'firebase/firestore';
import { lockFor, unlock } from '../lib/appLock';
import { moveGuestInto, type MoveProgress } from '../lib/accountMove';
import { v4 as uuidv4 } from 'uuid';
import type { Contact } from '../types';
import { useLoadingScreen } from '../components/LoadingScreen';

// ─── Persistence key ──────────────────────────────────────────────────────────
// 'google' | 'offline' | 'signed-out' | null (first time)
const AUTH_PREF_KEY = 'splitr_auth_choice';
// Set while the page is away at Google for a redirect sign-in, so we can tell
// "came back without a result" (a silent failure) from a normal page load.
const PENDING_REDIRECT_KEY = 'splitr_pending_google';
const MOCK_UID = 'mock-user-123';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isGoogleUser: boolean;
  /** Your avatar: the photo you chose, else your small Google picture, else null */
  photoURL: string | null;
  /** True when you chose your own photo (Remove then goes back to Google's) */
  hasOwnPhoto: boolean;
  /** Saves a photo from shrinkPhoto (lib/avatar.ts), or null to remove it */
  updatePhoto: (photo: string | null) => void;
  /** true when running without Firebase: data never leaves this browser */
  isLocalOnly: boolean;
  updateUserName: (name: string) => Promise<void>;
  userName: string;
  /** Still an auto-generated name like "User a1b2": ask the person for theirs. */
  hasDefaultName: boolean;
  contacts: Contact[];
  addContact: (name: string) => Promise<Contact>;
  updateContact: (id: string, name: string) => Promise<void>;
  removeContact: (id: string) => Promise<void>;
  /** My UPI ID for Pay & split: '' for none, null until the profile has loaded */
  upiId: string | null;
  /** When it last changed (server time); groups' copies must carry the same */
  upiIdChangedAt: Timestamp | null;
  /**
   * Save a normalised UPI ID, or '' to remove it. Adding or changing one asks
   * for the screen lock (if App lock is on) and a fresh Google sign-in; throws
   * an Error with a message for the person when it wasn't saved.
   */
  updateUpiId: (upiId: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  /** Moving a guest into an existing Google account, while it happens */
  accountSwitch: AccountSwitch | null;
  /** The person's answer to "bring your guest groups along?" */
  answerAccountSwitch: (ok: boolean) => void;
  /** The Google account has loaded: show "All set", then finish */
  endAccountSwitch: () => void;
  signOut: () => Promise<void>;
  continueOffline: () => Promise<void>;
  authError: string | null;
  clearAuthError: () => void;
}

/** Signing in as a Google account that already uses Splitr, step by step (AccountSwitchScene) */
export type SwitchGroup = { name: string; state: 'waiting' | 'moving' | 'moved' | 'failed' };
export interface AccountSwitch {
  phase: 'confirm' | 'moving' | 'loading' | 'done';
  guestName: string;
  google: { name: string; email?: string; photo?: string | null };
  groups: SwitchGroup[];
}

function withProgress(s: AccountSwitch, p: MoveProgress): AccountSwitch {
  if (p.type === 'groups') return { ...s, groups: p.names.map(name => ({ name, state: 'waiting' })) };
  return { ...s, groups: s.groups.map((g, i) => (i === p.index ? { ...g, state: p.type } : g)) };
}

const AuthContext = createContext<AuthContextType>({
  user: null, loading: true, isGoogleUser: false, photoURL: null, hasOwnPhoto: false, updatePhoto: () => {}, isLocalOnly: !isFirebaseConfigured,
  updateUserName: async () => {},
  userName: '', hasDefaultName: false, contacts: [],
  addContact: async () => ({ id: '', name: '' }),
  updateContact: async () => {},
  removeContact: async () => {},
  upiId: null, upiIdChangedAt: null, updateUpiId: async () => {},
  signInWithGoogle: async () => {},
  accountSwitch: null, answerAccountSwitch: () => {}, endAccountSwitch: () => {},
  signOut: async () => {},
  continueOffline: async () => {},
  authError: null,
  clearAuthError: () => {},
});

// eslint-disable-next-line react/only-export-components
export const useAuth = () => useContext(AuthContext);

// ─── localStorage helpers ─────────────────────────────────────────────────────
const lsContactsKey = (uid: string) => `splitr_contacts_${uid}`;

const lsGetContacts = (uid: string): Contact[] => {
  try { return JSON.parse(localStorage.getItem(lsContactsKey(uid)) || '[]'); } catch { return []; }
};

const lsSaveContacts = (uid: string, contacts: Contact[]) => {
  try { localStorage.setItem(lsContactsKey(uid), JSON.stringify(contacts)); } catch { /* storage full / blocked */ }
};

const lsPhotoKey = (uid: string) => `splitr_photo_${uid}`;
const lsGetPhoto = (uid: string): string | null => {
  try { const v = localStorage.getItem(lsPhotoKey(uid)); return isStoredPhoto(v) ? v : null; } catch { return null; }
};
const lsSetPhoto = (uid: string, photo: string | null) => {
  try { if (photo) localStorage.setItem(lsPhotoKey(uid), photo); else localStorage.removeItem(lsPhotoKey(uid)); } catch { /* storage full / blocked */ }
};
const lsGetPref = () => { try { return localStorage.getItem(AUTH_PREF_KEY); } catch { return null; } };
const lsSetPref = (v: string) => { try { localStorage.setItem(AUTH_PREF_KEY, v); } catch { /* ignore */ } };

const hasExistingLocalData = () => {
  try {
    return Object.keys(localStorage).some(k =>
      k.startsWith('splitr_') && k !== AUTH_PREF_KEY && k !== PENDING_REDIRECT_KEY && k !== 'splitr_theme');
  } catch { return false; }
};

const isDefaultName = (name: string) => !name || name === 'You' || /^User [\w-]{4}$/.test(name);

// Popups are blocked in some mobile browsers / installed PWAs — fall back to a
// full-page redirect there. The result is picked up by getRedirectResult on load.
const shouldFallBackToRedirect = (err: unknown) => {
  const code = (err as AuthError)?.code;
  return code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment';
};

const setPendingRedirect = (on: boolean) => {
  try {
    if (on) localStorage.setItem(PENDING_REDIRECT_KEY, '1'); else localStorage.removeItem(PENDING_REDIRECT_KEY);
  } catch { /* ignore */ }
};
const hadPendingRedirect = () => { try { return localStorage.getItem(PENDING_REDIRECT_KEY) === '1'; } catch { return false; } };

/** A message people can act on, with the Firebase code for whoever debugs it. */
export const describeAuthError = (err: unknown): string => {
  const code = (err as AuthError)?.code ?? '';
  switch (code) {
    case 'auth/network-request-failed':
      return 'No internet connection. Connect and try again.';
    case 'auth/unauthorized-domain':
      return `Google sign-in isn't enabled for ${window.location.hostname} yet (auth/unauthorized-domain).`;
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.';
    case 'auth/web-storage-unsupported':
      return 'This browser is blocking the storage Google sign-in needs. Try again in Chrome or Safari, outside private mode.';
    default:
      return `Google sign-in didn't finish${code ? ` (${code})` : ''}. Please try again.`;
  }
};

// ─── Provider ─────────────────────────────────────────────────────────────────
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [userName, setUserName] = useState('');
  const userNameRef = useRef('');
  useEffect(() => { userNameRef.current = userName; }, [userName]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [upiId, setUpiId] = useState<string | null>(null);
  const [upiIdChangedAt, setUpiIdChangedAt] = useState<Timestamp | null>(null);
  const [ownPhoto, setOwnPhoto] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  // Linking mutates the same User object in place, so bump this to re-render.
  const [, setAuthTick] = useState(0);

  const isGoogleUser = !!(user && !user.isAnonymous && user.providerData?.length > 0);
  // Like the name, a linked guest account only has the photo on the Google entry
  const googlePhoto = isGoogleUser
    ? smallPhotoUrl(user!.photoURL || user!.providerData.find(p => p.providerId === GoogleAuthProvider.PROVIDER_ID)?.photoURL)
    : null;
  const photoURL = ownPhoto ?? googlePhoto;

  // ── Load user profile from Firestore (or localStorage fallback) ────────────
  const loadProfile = async (u: User) => {
    setOwnPhoto(lsGetPhoto(u.uid)); // instant, then the saved one below
    try {
      const snap = await getDoc(doc(db, 'users', u.uid));
      if (snap.exists()) {
        setUserName(snap.data().name || u.displayName || 'You');
        setContacts(snap.data().contacts || lsGetContacts(u.uid));
        setUpiId(typeof snap.data().upiId === 'string' ? snap.data().upiId : '');
        setUpiIdChangedAt(snap.data().upiIdChangedAt instanceof Timestamp ? snap.data().upiIdChangedAt : null);
        const photo = isStoredPhoto(snap.data().photo) ? snap.data().photo as string : null;
        setOwnPhoto(photo);
        lsSetPhoto(u.uid, photo);
      } else {
        setUpiId('');
        const defaultName = u.displayName || `User ${u.uid.substring(0, 4)}`;
        // Don't await: offline writes only resolve once the server acknowledges them
        setDoc(doc(db, 'users', u.uid), { name: defaultName, contacts: lsGetContacts(u.uid) }, { merge: true })
          .catch(() => {});
        setUserName(defaultName);
        setContacts(lsGetContacts(u.uid));
      }
    } catch {
      setUserName(u.displayName || 'You');
      setContacts(lsGetContacts(u.uid));
    }
  };

  const startMockSession = () => {
    const mockUser = { uid: MOCK_UID, isAnonymous: true, providerData: [] } as unknown as User;
    setUser(mockUser);
    setUserName(localStorage.getItem('splitr_display_name') || 'You');
    setContacts(lsGetContacts(MOCK_UID));
    setOwnPhoto(lsGetPhoto(MOCK_UID));
    setLoading(false);
  };

  // After a Google account is linked to the anonymous one, adopt the Google name
  // unless the user already picked their own.
  const adoptGoogleProfile = (u: User) => {
    lsSetPref('google');
    setAuthTick(t => t + 1);
    setUser(u);
    // A linked anonymous account has no top-level displayName; the Google
    // name lives on the provider entry.
    const googleName = u.displayName
      || u.providerData.find(p => p.providerId === GoogleAuthProvider.PROVIDER_ID)?.displayName;
    if (googleName && isDefaultName(userNameRef.current)) {
      setUserName(googleName);
      setDoc(doc(db, 'users', u.uid), { name: googleName }, { merge: true }).catch(() => {});
    }
  };

  // The Google account already uses Splitr, so the guest can't simply become
  // it: move the guest's groups and contacts into it first (lib/accountMove.ts),
  // then switch. If any group couldn't be moved, stay the guest so nothing is
  // left behind, and say so; trying again picks up where it stopped.
  // AccountSwitchScene shows each step: the question, groups moving across,
  // then the account opening.
  const [accountSwitch, setAccountSwitch] = useState<AccountSwitch | null>(null);
  const answerRef = useRef<((ok: boolean) => void) | null>(null);
  const answerAccountSwitch = (ok: boolean) => { answerRef.current?.(ok); answerRef.current = null; };
  const endAccountSwitch = () => {
    setAccountSwitch(s => (s && s.phase !== 'done' ? { ...s, phase: 'done' } : s));
    setTimeout(() => setAccountSwitch(null), 1700); // let "All set" play
  };
  const handleLinkConflict = async (err: unknown) => {
    const credential = GoogleAuthProvider.credentialFromError(err as AuthError);
    if (!credential) throw new Error('Google sign-in didn’t finish. Please try again.');
    const guest = auth.currentUser;
    // Who the Google account is, as Google sent it back
    const t = ((err as AuthError).customData as { _tokenResponse?: Record<string, unknown> } | undefined)?._tokenResponse ?? {};
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
    setAccountSwitch({
      phase: 'confirm',
      guestName: userNameRef.current || 'Guest',
      google: {
        name: text(t.displayName) ?? text(t.fullName) ?? text(t.email) ?? 'Your Google account',
        email: text(t.email),
        photo: smallPhotoUrl(text(t.photoUrl)),
      },
      groups: [],
    });
    const ok = await new Promise<boolean>(resolve => { answerRef.current = resolve; });
    if (!ok) { setAccountSwitch(null); return; }
    setAccountSwitch(s => s && { ...s, phase: 'moving' });
    if (guest?.isAnonymous) {
      try {
        const result = await moveGuestInto(credential, { uid: guest.uid, name: userNameRef.current, db },
          p => setAccountSwitch(s => s && withProgress(s, p)));
        if (result.failed.length > 0) {
          setAccountSwitch(null);
          setAuthError(
            `${result.failed.length === 1 ? `“${result.failed[0]}” couldn’t` : `${result.failed.length} groups couldn’t`} be moved yet, ` +
            'so you’re still a guest and nothing was left behind. Check your connection and sign in with Google again.',
          );
          return;
        }
      } catch (moveErr) {
        console.error('[Splitr] moving guest data failed', moveErr);
        setAccountSwitch(null);
        setAuthError('Your guest groups couldn’t be moved, so you’re still a guest. Check your connection and sign in with Google again.');
        return;
      }
    }
    try {
      await signInWithCredential(auth, credential);
    } catch (signInErr) {
      setAccountSwitch(null);
      throw signInErr;
    }
    // AccountSwitchScene ends it once the account's groups have loaded
    setAccountSwitch(s => s && { ...s, phase: 'loading' });
  };

  // Development only (removed from production builds): lets an emulator test
  // replay a Google sign-in conflict, which the Auth emulator can't produce
  // with a usable credential
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __splitrDev?: object }).__splitrDev = { handleLinkConflict };
  });

  useEffect(() => {
    if (!isFirebaseConfigured) {
      // Local-only mode: never touch the network.
      if (lsGetPref() === 'offline' || hasExistingLocalData()) startMockSession();
      else setLoading(false);
      return;
    }

    // Finish a redirect-based sign-in / link (mobile popup fallback)
    const expectingResult = hadPendingRedirect();
    setPendingRedirect(false);
    getRedirectResult(auth)
      .then(result => {
        if (result?.user) { adoptGoogleProfile(result.user); return; }
        // We sent the user to Google but nothing came back, and they're still
        // a guest: say so instead of silently showing the same screen again.
        if (expectingResult && (!auth.currentUser || auth.currentUser.isAnonymous)) {
          setAuthError(describeAuthError(null) + ' Your data on this device is unchanged.');
        }
      })
      .catch(err => {
        console.error('[Splitr] Google redirect sign-in failed', err);
        if ((err as AuthError)?.code === 'auth/credential-already-in-use') {
          handleLinkConflict(err).catch(e => setAuthError(describeAuthError(e)));
        } else if (err) {
          setAuthError(describeAuthError(err));
        }
      });

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setUser(firebaseUser);
        if (!firebaseUser.isAnonymous) lsSetPref('google');
        else if (lsGetPref() !== 'google') lsSetPref('offline');
        await loadProfile(firebaseUser);
        setLoading(false);
        return;
      }

      // No Firebase user — decide what to do
      setUser(null);
      setUserName('');
      setContacts([]);
      const pref = lsGetPref();

      // First visit, or the user explicitly signed out → show the login page.
      // (Legacy installs without a pref but with data resume offline.)
      if (pref === 'signed-out' || pref === 'google' || (!pref && !hasExistingLocalData())) {
        setLoading(false);
        return;
      }

      try {
        await signInAnonymously(auth);
        // onAuthStateChanged will re-fire with the anonymous user
      } catch {
        setAuthError('Could not start a session. Check your internet connection — it is needed the first time.');
        setLoading(false);
      }
    });
    return unsubscribe;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Auth actions ──────────────────────────────────────────────────────────

  const signInWithGoogle = async () => {
    if (!isFirebaseConfigured) throw new Error('Firebase is not configured');
    setAuthError(null);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const current = auth.currentUser;

    try {
      if (current?.isAnonymous) {
        // Upgrade the anonymous account in place: same UID, so every group,
        // expense and contact created offline stays with the user.
        try {
          const result = await linkWithPopup(current, provider);
          adoptGoogleProfile(result.user);
        } catch (err) {
          if ((err as AuthError)?.code === 'auth/credential-already-in-use') {
            await handleLinkConflict(err);
          } else if (shouldFallBackToRedirect(err)) {
            setPendingRedirect(true);
            await linkWithRedirect(current, provider);
          } else {
            throw err;
          }
        }
      } else {
        try {
          await signInWithPopup(auth, provider);
        } catch (err) {
          if (shouldFallBackToRedirect(err)) {
            setPendingRedirect(true);
            await signInWithRedirect(auth, provider);
          } else throw err;
        }
      }
    } catch (err) {
      // The user closing the popup isn't an error worth showing
      if ((err as AuthError)?.code === 'auth/popup-closed-by-user'
        || (err as AuthError)?.code === 'auth/cancelled-popup-request') return;
      setPendingRedirect(false);
      console.error('[Splitr] Google sign-in failed', err);
      throw new Error(describeAuthError(err));
    }
  };

  const signOut = async () => {
    lsSetPref('signed-out');
    if (user?.uid === MOCK_UID) {
      setUser(null);
      setUserName('');
      setContacts([]);
      return;
    }
    try { await firebaseSignOut(auth); } catch { /* already signed out */ }
    // onAuthStateChanged(null) clears state and shows the login page
  };

  const continueOffline = async () => {
    lsSetPref('offline');
    setAuthError(null);
    if (!isFirebaseConfigured) { startMockSession(); return; }
    try {
      await signInAnonymously(auth);
      // onAuthStateChanged fires → sets user
    } catch {
      setAuthError('Could not start a session. Check your internet connection — it is needed the first time.');
    }
  };

  // ── Profile CRUD ──────────────────────────────────────────────────────────

  const updateUserName = async (name: string) => {
    const trimmed = name.trim();
    if (!user || !trimmed) return;
    setUserName(trimmed);
    if (user.uid === MOCK_UID) {
      localStorage.setItem('splitr_display_name', trimmed);
      return;
    }
    setDoc(doc(db, 'users', user.uid), { name: trimmed }, { merge: true }).catch(() => {});
  };

  const saveContacts = (updated: Contact[]) => {
    setContacts(updated);
    if (!user) return;
    lsSaveContacts(user.uid, updated);
    if (user.uid !== MOCK_UID) {
      setDoc(doc(db, 'users', user.uid), { contacts: updated }, { merge: true }).catch(() => {});
    }
  };

  const addContact = async (name: string): Promise<Contact> => {
    const contact: Contact = { id: uuidv4(), name: name.trim() };
    saveContacts([...contacts, contact]);
    return contact;
  };

  const updateContact = async (id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    saveContacts(contacts.map(c => c.id === id ? { ...c, name: trimmed } : c));
  };

  const removeContact = async (id: string) => {
    saveContacts(contacts.filter(c => c.id !== id));
  };

  useLoadingScreen(loading, 'Opening Splitr');

  // A Google sign-in in the last few minutes, as firestore.rules require for
  // a UPI ID change (they allow 5; asking at 4 leaves time to save)
  const confirmIdentity = async () => {
    const current = auth.currentUser;
    if (!current || current.isAnonymous) throw new Error('Sign in with Google to receive payments with a UPI ID.');
    const { authTime } = await current.getIdTokenResult();
    if (Date.now() - Date.parse(authTime) < 4 * 60_000) return;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account', ...(current.email ? { login_hint: current.email } : {}) });
    try {
      await reauthenticateWithPopup(current, provider);
    } catch (err) {
      const code = (err as AuthError)?.code;
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        throw new Error('Sign-in was closed, so your UPI ID wasn’t changed.');
      }
      if (code === 'auth/user-mismatch') throw new Error('That was a different Google account. Choose the one you use for Splitr.');
      if (code === 'auth/popup-blocked') throw new Error('Your browser blocked the sign-in window. Allow pop-ups for Splitr and try again.');
      throw new Error(describeAuthError(err));
    }
    await current.getIdToken(true);
  };

  // Kept in my own (private) profile; GroupContext shares it with each group I'm in
  const updateUpiId = async (next: string) => {
    if (!user || user.uid === MOCK_UID) return;
    const ref = doc(db, 'users', user.uid);
    if (!next) {
      // Removing can't send money anywhere: no extra checks
      await setDoc(ref, { upiId: deleteField(), upiIdChangedAt: deleteField() }, { merge: true });
      setUpiId('');
      setUpiIdChangedAt(null);
      return;
    }
    if (lockFor(user.uid) && !(await unlock(user.uid))) {
      throw new Error('Your screen lock wasn’t confirmed, so your UPI ID wasn’t changed.');
    }
    await confirmIdentity();
    try {
      await setDoc(ref, { upiId: next, upiIdChangedAt: serverTimestamp() }, { merge: true });
    } catch {
      throw new Error('Your UPI ID couldn’t be saved. Check your connection and try again.');
    }
    // The server's time, which each group's copy must carry
    const saved = (await getDoc(ref)).data();
    setUpiId(next);
    setUpiIdChangedAt(saved?.upiIdChangedAt instanceof Timestamp ? saved.upiIdChangedAt : null);
  };

  // Kept in my own (private) profile only: groups never see it
  const updatePhoto = (photo: string | null) => {
    if (!user || (photo !== null && !isStoredPhoto(photo))) return;
    setOwnPhoto(photo);
    lsSetPhoto(user.uid, photo);
    if (user.uid === MOCK_UID) return;
    setDoc(doc(db, 'users', user.uid), { photo: photo ?? deleteField() }, { merge: true }).catch(() => {});
  };

  return (
    <AuthContext.Provider value={{
      user, loading, isGoogleUser, photoURL, hasOwnPhoto: ownPhoto !== null, updatePhoto, isLocalOnly: !isFirebaseConfigured,
      updateUserName, userName, hasDefaultName: !!user && isDefaultName(userName),
      contacts, addContact, updateContact, removeContact,
      upiId, upiIdChangedAt, updateUpiId,
      signInWithGoogle, signOut, continueOffline, authError,
      accountSwitch, answerAccountSwitch, endAccountSwitch,
      clearAuthError: () => setAuthError(null),
    }}>
      {!loading && children}
    </AuthContext.Provider>
  );
};
