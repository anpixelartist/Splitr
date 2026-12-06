import { describe, it, expect } from 'vitest';
import { disableLock, lockFor, unlock, userVerified } from './appLock';

const memory = (): Storage => {
  const m = new Map<string, string>();
  return {
    getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: k => { m.delete(k); },
    clear: () => m.clear(), key: i => [...m.keys()][i] ?? null, get length() { return m.size; },
  };
};

describe('app lock', () => {
  it('reads the "user verified" flag from the authenticator data', () => {
    const data = new Uint8Array(37);
    data[32] = 0x01; // user present only (a tap, not a fingerprint or PIN)
    expect(userVerified(data.buffer)).toBe(false);
    data[32] = 0x05; // present + verified
    expect(userVerified(data.buffer)).toBe(true);
    expect(userVerified(new Uint8Array(10).buffer)).toBe(false);
  });

  it('is per account on this device, and off until turned on', async () => {
    const store = memory();
    expect(lockFor('bob', store)).toBeNull();
    expect(await unlock('bob', store)).toBe(true); // nothing to unlock
    store.setItem('splitr_applock_bob', 'abc');
    expect(lockFor('bob', store)).toBe('abc');
    expect(lockFor('alice', store)).toBeNull();
    disableLock('bob', store);
    expect(lockFor('bob', store)).toBeNull();
  });
});
