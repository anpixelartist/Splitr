import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';

// ─── Full-screen wait: pure white (light) or pure black (dark) ───────────────
// In the middle, a coin splits into four slices, turns a quarter and closes
// again: splitting, on a loop. Plain CSS (index.css, "Split loader"), so it
// works before anything else has loaded, e.g. while signing in.

const SHOW_AFTER_MS = 180; // quick waits never flash it
const MIN_VISIBLE_MS = 650; // once shown, long enough to read, never a flicker
const FADE_OUT_MS = 260;

type Phase = 'hidden' | 'shown' | 'leaving';

/**
 * Shows after a short delay, stays a moment once shown, then fades out.
 * `show` is the real state (e.g. "the receipt is being read").
 */
function usePresence(show: boolean): Phase {
  const [phase, setPhase] = useState<Phase>('hidden');
  const shownAt = useRef(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    if (show) {
      // Wanted again while fading out: come straight back
      if (phase === 'leaving') timer = setTimeout(setPhaseShown, 0);
      else if (phase === 'hidden') timer = setTimeout(setPhaseShown, SHOW_AFTER_MS);
    } else if (phase === 'shown') {
      const wait = Math.max(0, MIN_VISIBLE_MS - (Date.now() - shownAt.current));
      timer = setTimeout(() => setPhase('leaving'), wait);
    } else if (phase === 'leaving') {
      // Its own step: this effect re-runs on every phase change, so one timer each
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
};

const LoadingScreen: React.FC<Props> = ({ show, label, detail }) => {
  const phase = usePresence(show);
  if (phase === 'hidden') return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-0 z-[70] flex flex-col items-center justify-center bg-white dark:bg-black px-8 text-center transition-opacity duration-[260ms] ease-out ${
        phase === 'leaving' ? 'opacity-0 pointer-events-none' : 'anim-fade-in'
      }`}
    >
      <SplitLoader />
      <p className="split-shimmer mt-9 text-[1.0625rem] font-semibold tracking-tight">{label}</p>
      {detail && <p className="mt-2 max-w-xs text-sm text-gray-500 anim-fade-in-up">{detail}</p>}
    </div>
  );
};

/** The animation on its own, for places that wait inside a card */
export const SplitLoader: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden="true" className={`split-loader ${className}`}>
    <span className="split-loader__glow" />
    <span className="split-loader__coin">
      <span className="split-loader__slice split-loader__slice--tl" />
      <span className="split-loader__slice split-loader__slice--tr" />
      {/* Grid order: top-left, top-right, bottom-left, bottom-right */}
      <span className="split-loader__slice split-loader__slice--bl" />
      <span className="split-loader__slice split-loader__slice--br" />
    </span>
  </div>
);

// ─── One screen for the whole app ────────────────────────────────────────────
// Screens ask for it with useLoadingScreen(); it lives at the root, so it can
// fade out even when the screen that asked has already been replaced (a group
// that finished loading, a join that went through).

type Request = { label: string; detail?: string };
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
  if (latest && (latest.label !== shown.label || latest.detail !== shown.detail)) setShown(latest);

  return (
    <LoadingContext.Provider value={set}>
      {children}
      <LoadingScreen show={!!latest} label={shown.label} detail={shown.detail} />
    </LoadingContext.Provider>
  );
};

/** Shows the full-screen loader while `active` (after a short delay, so quick waits don't flash it) */
// eslint-disable-next-line react/only-export-components
export function useLoadingScreen(active: boolean, label: string, detail?: string) {
  const set = useContext(LoadingContext);
  const id = useId();
  useEffect(() => {
    set(id, active ? { label, detail } : null);
  }, [set, id, active, label, detail]);
  useEffect(() => () => set(id, null), [set, id]);
}
