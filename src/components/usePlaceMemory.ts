import { useCallback, useEffect, useState } from 'react';
import { forgetPlace, loadPlace, loadTypedNames, placeKeyFor } from '../lib/placeStore';
import type { Place, TypedName } from '../lib/places';

type Memory = {
  /** Where this receipt's place is kept (undefined until known, or when there is no receipt) */
  placeKey?: string;
  strong: boolean;
  place?: Place;
  typed: TypedName[];
};

const none: Memory = { strong: false, typed: [] };

/**
 * What this person remembers for the place on a receipt, and their past
 * typed names. It loads in the background (from the offline cache when
 * offline): the form never waits for it, suggestions appear when they arrive.
 */
export function usePlaceMemory(uid: string | undefined, receipt: { upiId?: string; payee?: string } | undefined, enabled: boolean) {
  const [memory, setMemory] = useState<Memory>(none);
  const upiId = receipt?.upiId;
  const payee = receipt?.payee;

  useEffect(() => {
    if (!uid || !enabled) return;
    let live = true;
    void (async () => {
      const [typed, found] = await Promise.all([
        loadTypedNames(uid),
        upiId || payee ? placeKeyFor(uid, { upiId, payee }) : undefined,
      ]);
      if (live) setMemory(m => ({ ...m, typed, ...(found ? { placeKey: found.placeKey, strong: found.strong } : {}) }));
      if (!found) return;
      const place = await loadPlace(uid, found.placeKey);
      if (live) setMemory(m => ({ ...m, place }));
    })().catch(() => { /* nothing remembered */ });
    return () => { live = false; };
  }, [uid, enabled, upiId, payee]);

  /** "Forget this place" */
  const forget = useCallback(async () => {
    if (!uid || !memory.placeKey) return;
    await forgetPlace(uid, memory.placeKey);
    setMemory(m => ({ ...m, place: undefined }));
  }, [uid, memory.placeKey]);

  return { ...memory, forget };
}
