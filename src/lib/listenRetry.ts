// Retrying a Firestore listen that failed, with backoff (1 s, 2 s, 4 s…),
// counted per account. Right after an account switch the first listen can be
// refused while Firestore catches up with the new sign-in.
//
// The effect that listens re-runs when a trigger state changes. That trigger
// must change on every retry (n => n + 1): reusing an attempt number as the
// state could hand React the same value as before, which it ignores, so the
// retry would never happen. The attempt count lives here instead, and starts
// again at 0 for each account and after every good answer, so occasional
// errors over a long session never add up to giving up.

export const MAX_LISTEN_RETRIES = 5;

export class ListenRetry {
  private key: string | null = null;
  private attempt = 0;

  /** This listen's attempt for `key` (0 = the first; a new key starts again) */
  attemptFor(key: string | null): number {
    if (key !== this.key) {
      this.key = key;
      this.attempt = 0;
    }
    return this.attempt;
  }

  /** A good answer: the next failure backs off from the start again */
  succeeded(): void {
    this.attempt = 0;
  }

  /** After a failure: wait this long, then listen again; null = stop trying */
  failed(): number | null {
    if (this.attempt >= MAX_LISTEN_RETRIES) return null;
    const delay = 1000 * 2 ** this.attempt;
    this.attempt++;
    return delay;
  }
}
