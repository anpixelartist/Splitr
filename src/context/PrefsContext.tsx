import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { arrayRemove, deleteField, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase/config';
import { useAuth } from './AuthContext';
import { useGroup } from './GroupContext';
import { seenUpdates } from '../lib/activity';
import { pinnedOrder } from '../lib/pins';
import type { Group } from '../types';

// ─── My home-screen preferences: pinned groups and what I've already seen ────
// Kept on my own users/{uid} doc so they follow me across devices (in
// localStorage in local-only mode). Only `pinned` and `seen` are touched here;
// AuthContext owns the rest of that doc.

type Prefs = {
  pinned: string[];              // group ids, newest pin first
  seen: Record<string, number>;  // group id → activity.n I last saw (lib/activity.ts)
};



interface PrefsContextType extends Prefs {
  togglePin: (groupId: string) => void;
  /** Records that I've seen a group up to activity count `n` (never goes back) */
  markSeen: (groupId: string, n: number) => void;
}

const PrefsContext = createContext<PrefsContextType>({
  pinned: [], seen: {}, togglePin: () => {}, markSeen: () => {},
});

// eslint-disable-next-line react/only-export-components
export const usePrefs = () => useContext(PrefsContext);

const EMPTY: Prefs = { pinned: [], seen: {} };
const localKey = (uid: string) => `splitr_prefs_${uid}`;

/** Only well-formed values: the doc is mine, but older apps or bugs could leave anything */
const readPrefs = (data: Record<string, unknown> | undefined): Prefs => {
  const legacy = Array.isArray(data?.pinned) ? data.pinned.filter((x): x is string => typeof x === 'string') : [];
  const rawPins = data?.pins && typeof data.pins === 'object' && !Array.isArray(data.pins) ? data.pins as Record<string, unknown> : {};
  const pins = Object.fromEntries(
    Object.entries(rawPins).filter(([, t]) => typeof t === 'number' && Number.isFinite(t)),
  ) as Record<string, number>;
  const pinned = pinnedOrder({ pins, legacy });
  const rawSeen = data?.seen && typeof data.seen === 'object' && !Array.isArray(data.seen) ? data.seen as Record<string, unknown> : {};
  const seen = Object.fromEntries(
    Object.entries(rawSeen).filter(([, n]) => typeof n === 'number' && Number.isInteger(n) && n >= 0),
  ) as Record<string, number>;
  return { pinned, seen };
};

const loadLocal = (uid: string): Prefs => {
  try { return readPrefs(JSON.parse(localStorage.getItem(localKey(uid)) ?? '{}')); } catch { return EMPTY; }
};
const saveLocal = (uid: string, prefs: Prefs) => {
  try { localStorage.setItem(localKey(uid), JSON.stringify(prefs)); } catch { /* storage full or blocked */ }
};

export const PrefsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { groups } = useGroup();
  const uid = user?.uid;

  const [prefs, setPrefs] = useState<Prefs>(EMPTY);
  // True once the server has answered: before that, `seen` may be missing
  // entries another device wrote, and background marking would overwrite them.
  const [synced, setSynced] = useState(false);
  const prefsRef = useRef(prefs);
  useEffect(() => { prefsRef.current = prefs; }, [prefs]);

  useEffect(() => {
    setSynced(false);
    if (!uid) { setPrefs(EMPTY); return; }
    if (!isFirebaseConfigured) {
      setPrefs(loadLocal(uid));
      setSynced(true);
      return;
    }
    // Seed from the last copy so pins show at once, then follow the server
    setPrefs(loadLocal(uid));
    return onSnapshot(
      doc(db, 'users', uid),
      { includeMetadataChanges: true },
      snap => {
        const next = readPrefs(snap.data());
        setPrefs(next);
        saveLocal(uid, next);
        if (!snap.metadata.fromCache) setSynced(true);
      },
      err => console.error('[Splitr] prefs listener failed', err),
    );
  }, [uid]);

  // Optimistic: update here at once, then write just the changed fields
  const write = useCallback((change: Record<string, unknown>, next: Prefs) => {
    if (!uid) return;
    prefsRef.current = next;
    setPrefs(next);
    saveLocal(uid, next);
    if (!isFirebaseConfigured) return;
    setDoc(doc(db, 'users', uid), change, { merge: true })
      .catch(err => console.error('[Splitr] Could not save preferences', err));
  }, [uid]);

  const togglePin = useCallback((groupId: string) => {
    const cur = prefsRef.current;
    const unpin = cur.pinned.includes(groupId);
    const pinned = unpin ? cur.pinned.filter(id => id !== groupId) : [groupId, ...cur.pinned];
    // Only this group's entry changes on the server (and it leaves the old list)
    write(
      unpin
        ? { pins: { [groupId]: deleteField() }, pinned: arrayRemove(groupId) }
        : { pins: { [groupId]: Date.now() } },
      { ...cur, pinned },
    );
  }, [write]);

  const markSeenMany = useCallback((updates: Record<string, number>) => {
    const cur = prefsRef.current;
    const fresh = Object.fromEntries(
      Object.entries(updates).filter(([id, n]) => n > (cur.seen[id] ?? -1)),
    );
    if (Object.keys(fresh).length === 0) return;
    // A merge write merges maps key by key, so only these entries change
    write({ seen: fresh }, { ...cur, seen: { ...cur.seen, ...fresh } });
  }, [write]);

  const markSeen = useCallback((groupId: string, n: number) => markSeenMany({ [groupId]: n }), [markSeenMany]);

  // New groups start as read, and my own latest activity counts as seen
  useEffect(() => {
    if (!uid || !synced) return;
    markSeenMany(seenUpdates(groups, uid, prefsRef.current.seen));
  }, [groups, uid, synced, prefs.seen, markSeenMany]);

  return (
    <PrefsContext.Provider value={{ ...prefs, togglePin, markSeen }}>
      {children}
    </PrefsContext.Provider>
  );
};

/** While a group is open and on screen, everything in it counts as seen */
// eslint-disable-next-line react/only-export-components
export function useMarkSeenWhileOpen(group: Pick<Group, 'id' | 'activity'> | null, isMember: boolean) {
  const { markSeen } = usePrefs();
  const n = group?.activity?.n;
  const id = group?.id;
  useEffect(() => {
    if (!id || n === undefined || !isMember) return;
    const mark = () => { if (document.visibilityState === 'visible') markSeen(id, n); };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [id, n, isMember, markSeen]);
}
