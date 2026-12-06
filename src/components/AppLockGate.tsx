import React, { useCallback, useEffect, useState } from 'react';
import { Fingerprint, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { APP_LOCK_CHANGED, RELOCK_AFTER_MS, lockFor, unlock } from '../lib/appLock';

// Kept for the whole tab, so moving between screens doesn't lock again
let unlockedFor: string | null = null;
let hiddenSince: number | null = null;

/**
 * App lock (lib/appLock.ts): covers Splitr until this device's screen lock
 * confirms it's you, on opening and after a minute in the background. What's
 * underneath stays loaded (made inert), so coming back from a UPI app doesn't
 * lose a half-finished payment.
 */
export const AppLockGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [, rerender] = useState(0);
  const lockOn = !!uid && !!lockFor(uid);
  const locked = lockOn && unlockedFor !== uid;
  const [trying, setTrying] = useState(false);
  const [failed, setFailed] = useState(false);

  const tryUnlock = useCallback(async () => {
    if (!uid || trying) return;
    setTrying(true);
    setFailed(false);
    const ok = await unlock(uid);
    if (ok) unlockedFor = uid;
    setFailed(!ok);
    setTrying(false);
    rerender(n => n + 1);
  }, [uid, trying]);

  // Turned on or off in Profile: being there already proves it's you
  useEffect(() => {
    const changed = () => { if (uid) unlockedFor = uid; rerender(n => n + 1); };
    window.addEventListener(APP_LOCK_CHANGED, changed);
    return () => window.removeEventListener(APP_LOCK_CHANGED, changed);
  }, [uid]);

  // Lock again after a while in the background
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') { hiddenSince = Date.now(); return; }
      if (hiddenSince !== null && Date.now() - hiddenSince > RELOCK_AFTER_MS) {
        unlockedFor = null;
        setFailed(false);
        rerender(n => n + 1);
      }
      hiddenSince = null;
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Ask straight away when it locks (the button is there if the browser wants a tap)
  useEffect(() => {
    if (locked && document.visibilityState === 'visible') void tryUnlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);

  return (
    <>
      <div style={{ display: 'contents' }} inert={locked} aria-hidden={locked || undefined}>{children}</div>
      {locked && (
        <div role="dialog" aria-modal="true" aria-label="Splitr is locked"
          className="fixed inset-0 z-[100] bg-[rgb(var(--page))] flex flex-col items-center justify-center gap-5 p-8 text-center">
          <span className="w-16 h-16 rounded-2xl bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-600/30">
            <Lock className="w-8 h-8 text-white" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Splitr is locked</h1>
            <p className="text-sm text-gray-500 mt-1">Use your fingerprint, face or phone PIN to open it.</p>
          </div>
          <button
            type="button"
            onClick={() => void tryUnlock()}
            disabled={trying}
            className="flex items-center gap-2 px-6 py-3 rounded-2xl bg-blue-600 text-white font-semibold disabled:opacity-60"
          >
            <Fingerprint className="w-5 h-5" aria-hidden="true" /> {trying ? 'Waiting…' : 'Unlock'}
          </button>
          {failed && <p role="alert" className="text-sm text-red-600">That didn’t unlock it. Try again.</p>}
        </div>
      )}
    </>
  );
};
