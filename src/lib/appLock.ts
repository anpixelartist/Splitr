// App lock: your phone's screen lock (fingerprint, face or PIN) before
// Splitr opens, and before your UPI ID changes, like UPI apps.
//
// It uses a passkey (WebAuthn) that lives on this device and is checked
// only here, with "user verification required": the phone must confirm
// it's you, not just that someone tapped. It stops someone who picks up
// your unlocked phone. It isn't a server check: the database rules are what
// stop a stolen session (changing a UPI ID needs a fresh Google sign-in).

const KEY = (uid: string) => `splitr_applock_${uid}`;

const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), c => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** This device's lock for this account: the passkey's id, or null when off */
export function lockFor(uid: string, store: Storage | null = storage()): string | null {
  try { return store?.getItem(KEY(uid)) ?? null; } catch { return null; }
}

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** True when this phone or computer can check its owner (fingerprint, face or PIN) */
export async function canLock(): Promise<boolean> {
  try {
    return typeof PublicKeyCredential !== 'undefined'
      && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/**
 * Whether the device says it checked its owner: the "user verified" flag
 * (bit 2) in byte 32 of the authenticator data.
 */
export function userVerified(authenticatorData: ArrayBuffer): boolean {
  const bytes = new Uint8Array(authenticatorData);
  return bytes.length > 32 && (bytes[32] & 0x04) !== 0;
}

/** Turns the lock on: makes a passkey on this device. Throws if it couldn't. */
export async function enableLock(uid: string, name: string, store: Storage | null = storage()): Promise<void> {
  const credential = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Splitr', id: location.hostname },
      user: { id: random(16), name: name || 'Splitr', displayName: name || 'Splitr' },
      challenge: random(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60_000,
    },
  }) as PublicKeyCredential | null;
  if (!credential) throw new Error('No passkey was made');
  store?.setItem(KEY(uid), b64url(credential.rawId));
}

/**
 * Asks for the screen lock. True only when the device confirmed it's its
 * owner; false when it was cancelled or failed.
 */
export async function unlock(uid: string, store: Storage | null = storage()): Promise<boolean> {
  const id = lockFor(uid, store);
  if (!id) return true; // no lock on this device
  try {
    const credential = await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        allowCredentials: [{ type: 'public-key', id: fromB64url(id) }],
        userVerification: 'required',
        timeout: 60_000,
      },
    }) as PublicKeyCredential | null;
    const response = credential?.response as AuthenticatorAssertionResponse | undefined;
    return !!response && userVerified(response.authenticatorData);
  } catch {
    return false;
  }
}

/** Turns the lock off on this device (after unlocking) */
export const disableLock = (uid: string, store: Storage | null = storage()) => {
  try { store?.removeItem(KEY(uid)); } catch { /* blocked */ }
};

/** Lock again when Splitr has been in the background longer than this */
export const RELOCK_AFTER_MS = 60_000;

/** Fired on window when App lock is turned on or off on this device */
export const APP_LOCK_CHANGED = 'splitr-app-lock-changed';
