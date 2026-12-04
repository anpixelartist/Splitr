import { describe, it, expect } from 'vitest';
import { SpinEngine, type SpinInput } from './spinMotion';

const FRAME = 1000 / 60;

/** Runs the engine for `ms`, with input chosen per frame; returns the last frame */
function run(engine: SpinEngine, startMs: number, ms: number, input: (t: number) => SpinInput) {
  let frame = engine.step(0, startMs, input(startMs));
  for (let t = startMs + FRAME; t <= startMs + ms; t += FRAME) frame = engine.step(FRAME / 1000, t, input(t));
  return frame;
}

// A fixed sequence instead of Math.random, so tests are repeatable
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

describe('the coin with progress', () => {
  it('spins faster when the work goes faster', () => {
    const slow = run(new SpinEngine(), 0, 2000, t => ({ progress: t / 20_000 })); // 5% a second
    const fast = run(new SpinEngine(), 0, 2000, t => ({ progress: t / 4_000 }));  // 25% a second
    expect(fast.speed).toBeGreaterThan(slow.speed * 2);
    expect(fast.split).toBeGreaterThan(slow.split);
  });

  it('coasts down and closes when the work stalls', () => {
    const engine = new SpinEngine();
    const busy = run(engine, 0, 1500, t => ({ progress: t / 3_000 }));
    const stalled = run(engine, 1500, 2500, () => ({ progress: 0.5 }));
    expect(busy.speed).toBeGreaterThan(300);
    expect(stalled.speed).toBeLessThan(90);
    expect(stalled.split).toBeLessThan(0.1);
  });

  it('never runs backwards or past its top speed', () => {
    const engine = new SpinEngine();
    const f = run(engine, 0, 1000, t => ({ progress: t < 500 ? t / 100 : 0.2 })); // nonsense input
    expect(f.speed).toBeGreaterThanOrEqual(0);
    expect(f.speed).toBeLessThanOrEqual(560);
    expect(f.angle).toBeGreaterThanOrEqual(0);
    expect(f.angle).toBeLessThan(360);
  });
});

describe('the coin without progress', () => {
  it('moves in bursts and rests, not at one pace', () => {
    const engine = new SpinEngine(seeded(7));
    const speeds: number[] = [];
    run(engine, 0, 6000, () => ({}));
    for (let t = 6000; t < 12_000; t += FRAME) speeds.push(engine.step(FRAME / 1000, t, {}).speed);
    expect(Math.max(...speeds)).toBeGreaterThan(250);
    expect(Math.min(...speeds)).toBeLessThan(80);
  });

  it('rests longer as a wait drags on', () => {
    const restTime = (from: number) => {
      const engine = new SpinEngine(seeded(3));
      run(engine, 0, from, () => ({}));
      let slow = 0;
      for (let t = from; t < from + 8000; t += FRAME) if (engine.step(FRAME / 1000, t, {}).speed < 80) slow++;
      return slow;
    };
    expect(restTime(12_000)).toBeGreaterThan(restTime(0));
  });
});

describe('finishing', () => {
  it('brakes and snaps the slices shut within half a second', () => {
    const engine = new SpinEngine(seeded(5));
    run(engine, 0, 1500, t => ({ progress: t / 2_000 }));
    const done = run(engine, 1500, 500, () => ({ progress: 1, finishing: true }));
    expect(done.split).toBeLessThan(0.02);
    expect(done.speed).toBeLessThan(15);
  });
});

describe('frame timing', () => {
  it('does not jump after a long pause (background tab)', () => {
    const engine = new SpinEngine(seeded(2));
    run(engine, 0, 1000, () => ({}));
    const before = engine.angle;
    const after = engine.step(30, 31_000, {}).angle; // 30 s since the last frame
    const moved = Math.min(Math.abs(after - before), 360 - Math.abs(after - before));
    expect(moved).toBeLessThan(560 * 0.05 + 1);
  });
});
