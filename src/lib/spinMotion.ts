// ─── How the loading coin moves (components/LoadingScreen.tsx) ───────────────
//
// The coin spins like a real object: it speeds up and slows down instead of
// ticking at one pace, and its four slices fly apart with speed, as if flung
// out, and close again as it slows. What drives the speed is the work:
//
// - With progress (0..1), the speed follows how fast progress is moving: a
//   burst of work whirls it, a stall lets it coast down. You can watch the
//   work happen.
// - Without progress, it works in irregular bursts and rests, like someone
//   busy, and calms down the longer the wait goes on.
// - Finishing brakes it hard and snaps the slices shut.
//
// Pure and frame-rate independent: step() takes the time since the last frame.

export type SpinInput = {
  /** 0..1 when the work reports progress */
  progress?: number;
  /** The work is done: brake and close */
  finishing?: boolean;
};

export type SpinFrame = {
  angle: number;  // degrees, 0..360
  speed: number;  // degrees per second
  split: number;  // 0 closed .. 1 fully apart
  energy: number; // 0..1, for the glow
};

const MIN_SPEED = 40;   // with progress: never quite stops while working
const MAX_SPEED = 560;
const WORK_TO_SPEED = 1100; // degrees/s per (progress per second)
const STALL_MS = 450;   // no new progress for this long: start coasting down

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
/** Exponential approach: frame-rate independent smoothing */
const approach = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));

export class SpinEngine {
  angle = 0;
  speed = 0;
  split = 0;
  private target = 0;

  // Progress tracking: how fast the work is moving
  private lastProgress: number | undefined;
  private lastProgressAt = 0;
  private workRate = 0; // progress per second, smoothed

  // Rhythm without progress
  private bursting = false;
  private phaseEndsAt = 0;
  private startedAt: number | undefined;

  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  private between(lo: number, hi: number) {
    return lo + this.random() * (hi - lo);
  }

  /** Advance by `dt` seconds; `now` in ms */
  step(dt: number, now: number, input: SpinInput): SpinFrame {
    dt = clamp(dt, 0, 0.05); // a dropped frame or a background tab doesn't jump
    this.startedAt ??= now;

    if (input.finishing) {
      this.target = 0;
    } else if (input.progress !== undefined) {
      this.target = this.speedForWork(clamp(input.progress, 0, 1), now, dt);
    } else {
      this.target = this.speedForRhythm(now);
    }

    // Spins up briskly, coasts down slowly, brakes hard when done
    const rate = input.finishing ? 9 : this.target > this.speed ? 6 : 2.4;
    this.speed = approach(this.speed, this.target, rate, dt);
    this.angle = (this.angle + this.speed * dt) % 360;

    // Flung apart by the spin; snapped shut when done
    const wantSplit = input.finishing ? 0 : clamp((this.speed - 60) / 380, 0, 1);
    this.split = approach(this.split, wantSplit, input.finishing ? 20 : 9, dt);

    return { angle: this.angle, speed: this.speed, split: this.split, energy: clamp(this.speed / MAX_SPEED, 0, 1) };
  }

  private speedForWork(progress: number, now: number, dt: number): number {
    if (this.lastProgress === undefined) {
      this.lastProgress = progress;
      this.lastProgressAt = now;
    } else if (progress > this.lastProgress) {
      // (a tiny floor only guards against two updates in the same millisecond)
      const seconds = Math.max(0.008, (now - this.lastProgressAt) / 1000);
      const instant = (progress - this.lastProgress) / seconds;
      this.workRate = this.workRate * 0.5 + instant * 0.5;
      this.lastProgress = progress;
      this.lastProgressAt = now;
    } else if (now - this.lastProgressAt > STALL_MS) {
      this.workRate *= Math.pow(0.15, dt); // stalled: the momentum fades
    }
    return clamp(MIN_SPEED + this.workRate * WORK_TO_SPEED, MIN_SPEED, MAX_SPEED);
  }

  private speedForRhythm(now: number): number {
    if (now >= this.phaseEndsAt) {
      // Longer rests as a wait drags on (up to twice as long after ~10 s)
      const patience = 1 + clamp((now - (this.startedAt ?? now)) / 10_000, 0, 1);
      this.bursting = !this.bursting;
      this.phaseEndsAt = now + (this.bursting ? this.between(240, 520) : this.between(260, 820) * patience);
      // A burst sometimes is a small nudge, sometimes a real whirl
      this.target = this.bursting ? this.between(260, MAX_SPEED) : this.between(10, 45);
    }
    return this.target;
  }
}
