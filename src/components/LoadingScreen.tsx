import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { SpinEngine } from '../lib/spinMotion';

// ─── Full-screen wait: pure white (light) or pure black (dark) ───────────────
// In the middle, a coin of four slices that spins with the work: faster as
// work moves faster, its slices flung apart by the spin, closing as it slows
// (lib/spinMotion.ts). With progress, a ring fills around it. When the work
// is done the coin snaps shut and turns into a green check before fading.

const SHOW_AFTER_MS = 180;  // quick waits never flash it
const MIN_VISIBLE_MS = 650; // once shown, long enough to read, never a flicker
const FINISH_MS = 560;      // the snap shut and the check
const FADE_OUT_MS = 260;

type Phase = 'hidden' | 'shown' | 'finishing' | 'leaving';

/**
 * Shows after a short delay, stays a moment once shown, finishes, then fades.
 * `show` is the real state (e.g. "the receipt is being read").
 */
function usePresence(show: boolean): Phase {
  const [phase, setPhase] = useState<Phase>('hidden');
  const shownAt = useRef(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    if (show) {
      // Wanted again while finishing or fading: come straight back
      if (phase === 'finishing' || phase === 'leaving') timer = setTimeout(setPhaseShown, 0);
      else if (phase === 'hidden') timer = setTimeout(setPhaseShown, SHOW_AFTER_MS);
    } else if (phase === 'shown') {
      const wait = Math.max(0, MIN_VISIBLE_MS - (Date.now() - shownAt.current));
      timer = setTimeout(() => setPhase('finishing'), wait);
    } else if (phase === 'finishing') {
      // One step per timer: this effect re-runs on every phase change
      timer = setTimeout(() => setPhase('leaving'), FINISH_MS);
    } else if (phase === 'leaving') {
      timer = setTimeout(() => setPhase('hidden'), FADE_OUT_MS);
    }
    return () => clearTimeout(timer);

    function setPhaseShown() {
      shownAt.current = Date.now();
      setPhase('shown');
    }
  }, [show, phase]);

  return phase;
}

type Props = {
  show: boolean;
  label: string;
  /** A quieter second line, e.g. "Read on this phone. Nothing is uploaded." */
  detail?: string;
  /** 0..1 when the work reports how far along it is */
  progress?: number;
  /** Shows a Cancel button for waits the person may walk away from */
  onCancel?: () => void;
};

const LoadingScreen: React.FC<Props> = ({ show, label, detail, progress, onCancel }) => {
  const phase = usePresence(show);
  if (phase === 'hidden') return null;
  const done = phase === 'finishing' || phase === 'leaving';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-0 z-[70] flex flex-col items-center justify-center bg-white dark:bg-black px-8 text-center transition-opacity duration-[260ms] ease-out ${
        phase === 'leaving' ? 'opacity-0 pointer-events-none' : 'anim-fade-in'
      }`}
    >
      <SplitLoader progress={progress} done={done} />
      <p className={`mt-9 text-[1.0625rem] font-semibold tracking-tight ${done ? 'text-gray-900' : 'split-shimmer'}`}>
        {done ? 'Done' : label}
        {!done && progress !== undefined && (
          <span className="ml-1.5 tabular-nums text-gray-400 [-webkit-text-fill-color:currentColor]">{Math.round(progress * 100)}%</span>
        )}
      </p>
      {detail && !done && <p className="mt-2 max-w-xs text-sm text-gray-500 anim-fade-in-up">{detail}</p>}
      {onCancel && !done && (
        <button onClick={onCancel} className="mt-6 px-5 py-2 rounded-full text-sm font-semibold text-gray-600 hover:bg-gray-100 transition-colors">
          Cancel
        </button>
      )}
    </div>
  );
};

const RING_R = 42;
const RING_C = 2 * Math.PI * RING_R;
const SLICES = [
  { cls: 'tl', dx: -1, dy: -1 },
  { cls: 'tr', dx: 1, dy: -1 },
  { cls: 'bl', dx: -1, dy: 1 }, // grid order: top-left, top-right, bottom-left, bottom-right
  { cls: 'br', dx: 1, dy: 1 },
] as const;
const FLING_PX = 9; // how far a slice flies out at full speed

/** The coin on its own; driven frame by frame, writing styles directly (no re-renders) */
export const SplitLoader: React.FC<{ progress?: number; done?: boolean; className?: string }> = ({ progress, done = false, className = '' }) => {
  const coin = useRef<HTMLSpanElement>(null);
  const glow = useRef<HTMLSpanElement>(null);
  const slices = useRef<(HTMLSpanElement | null)[]>([]);
  const input = useRef({ progress, finishing: done });
  useEffect(() => { input.current = { progress, finishing: done }; }, [progress, done]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return; // stays whole and still
    const engine = new SpinEngine();
    let last = performance.now();
    let raf = requestAnimationFrame(function frame(now) {
      const f = engine.step((now - last) / 1000, now, input.current);
      last = now;
      if (coin.current) coin.current.style.transform = `rotate(${f.angle.toFixed(2)}deg)`;
      slices.current.forEach((el, i) => {
        if (el) el.style.transform = `translate(${(SLICES[i].dx * f.split * FLING_PX).toFixed(2)}px, ${(SLICES[i].dy * f.split * FLING_PX).toFixed(2)}px)`;
      });
      if (glow.current) {
        glow.current.style.opacity = (0.35 + 0.65 * f.energy).toFixed(3);
        glow.current.style.transform = `scale(${(0.8 + 0.35 * f.energy).toFixed(3)})`;
      }
      raf = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div aria-hidden="true" className={`split-loader ${done ? 'split-loader--done' : ''} ${className}`}>
      <span ref={glow} className="split-loader__glow" />
      {progress !== undefined && (
        <svg className="split-loader__ring" viewBox="0 0 96 96">
          <circle cx="48" cy="48" r={RING_R} className="split-loader__track" />
          <circle
            cx="48" cy="48" r={RING_R}
            className="split-loader__progress"
            strokeDasharray={RING_C}
            strokeDashoffset={RING_C * (1 - (done ? 1 : Math.min(1, Math.max(0, progress))))}
          />
        </svg>
      )}
      <span ref={coin} className="split-loader__coin">
        {SLICES.map((s, i) => (
          <span key={s.cls} ref={el => { slices.current[i] = el; }} className={`split-loader__slice split-loader__slice--${s.cls}`} />
        ))}
      </span>
      {/* "Settled": the coin turns green and a check draws itself */}
      <span className="split-loader__done">
        <svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9" /></svg>
      </span>
    </div>
  );
};

// ─── One screen for the whole app ────────────────────────────────────────────
// Screens ask for it with useLoadingScreen(); it lives at the root, so it can
// fade out even when the screen that asked has already been replaced (a group
// that finished loading, a join that went through).

type Request = { label: string; detail?: string; progress?: number; onCancel?: () => void };
const LoadingContext = createContext<(id: string, request: Request | null) => void>(() => {});

export const LoadingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [requests, setRequests] = useState<[string, Request][]>([]);
  // What it said last, kept while it fades out
  const [shown, setShown] = useState<Request>({ label: '' });

  const set = useCallback((id: string, request: Request | null) => {
    setRequests(prev => {
      const rest = prev.filter(([k]) => k !== id);
      return request ? [...rest, [id, request]] : rest;
    });
  }, []);

  const latest = requests.length > 0 ? requests[requests.length - 1][1] : null;
  if (latest && (latest.label !== shown.label || latest.detail !== shown.detail || latest.progress !== shown.progress || latest.onCancel !== shown.onCancel)) setShown(latest);

  return (
    <LoadingContext.Provider value={set}>
      {children}
      <LoadingScreen show={!!latest} label={shown.label} detail={shown.detail} progress={shown.progress} onCancel={latest ? shown.onCancel : undefined} />
    </LoadingContext.Provider>
  );
};

/**
 * Shows the full-screen loader while `active` (after a short delay, so quick
 * waits don't flash it). Pass `progress` (0..1) when the work reports it: the
 * coin then spins with the work and a ring fills.
 */
// eslint-disable-next-line react/only-export-components
export function useLoadingScreen(active: boolean, label: string, options: { detail?: string; progress?: number; onCancel?: () => void } = {}) {
  const set = useContext(LoadingContext);
  const id = useId();
  const { detail, progress } = options;
  // A stable function, so a new callback each render doesn't restart the request
  const cancelRef = useRef(options.onCancel);
  useEffect(() => { cancelRef.current = options.onCancel; });
  const cancel = useCallback(() => cancelRef.current?.(), []);
  const cancellable = !!options.onCancel;
  useEffect(() => {
    set(id, active ? { label, detail, progress, onCancel: cancellable ? cancel : undefined } : null);
  }, [set, id, active, label, detail, progress, cancellable, cancel]);
  useEffect(() => () => set(id, null), [set, id]);
}
