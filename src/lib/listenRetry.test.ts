import { describe, it, expect } from 'vitest';
import { ListenRetry, MAX_LISTEN_RETRIES } from './listenRetry';

describe('ListenRetry', () => {
  it('backs off 1 s, 2 s, 4 s… and then stops', () => {
    const r = new ListenRetry();
    expect(r.attemptFor('a')).toBe(0);
    const delays = Array.from({ length: MAX_LISTEN_RETRIES + 1 }, () => r.failed());
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, null]);
  });

  it('counts the re-run after a failure as a retry, not a fresh start', () => {
    const r = new ListenRetry();
    r.attemptFor('a');
    r.failed();
    expect(r.attemptFor('a')).toBe(1);
  });

  it('starts the backoff again after the server answers, so errors never add up over a long session', () => {
    const r = new ListenRetry();
    r.attemptFor('a');
    for (let day = 0; day < 10; day++) {
      expect(r.failed()).toBe(1000); // an occasional error
      r.answered(true);              // then the server answers again
    }
  });

  it('keeps backing off, and stops, when only the cache answers before each refusal', () => {
    const r = new ListenRetry();
    r.attemptFor('a');
    const delays: (number | null)[] = [];
    for (let i = 0; i <= MAX_LISTEN_RETRIES; i++) {
      r.answered(false);       // the cached groups show first…
      delays.push(r.failed()); // …then the server refuses the listen
      r.attemptFor('a');
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, null]);
  });

  it('starts again for a new account, even after the old one failed', () => {
    // Account A's listen fails once, then the person switches to B, whose
    // first listen is refused while Firestore catches up: B must retry
    const r = new ListenRetry();
    r.attemptFor('guest');
    expect(r.failed()).toBe(1000);
    expect(r.attemptFor('google')).toBe(0);
    expect(r.failed()).toBe(1000);
    expect(r.attemptFor('google')).toBe(1);
  });
});
