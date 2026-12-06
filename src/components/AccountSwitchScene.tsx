import React, { useEffect, useRef, useState } from 'react';
import { m } from 'motion/react';
import { Check, Loader2, UserRound, X } from 'lucide-react';
import { useAuth, type AccountSwitch } from '../context/AuthContext';
import { useGroup } from '../context/GroupContext';

// Signing in as a Google account that already uses Splitr, from a guest:
// the guest on the left, the Google account on the right. Each guest group
// flies across as it's moved, the Google account counts them in, then the
// guest merges into it and it turns into a check once the account has
// actually loaded. The story plays at a readable pace even when the work is
// instant (one beat per group), and never longer than the work itself plus
// that. Follows the OS "reduce motion" setting (MotionConfig in App).

const BEAT_MS = 700;        // one group flying across
const STAGE_W = 288;        // px: guest at 0, Google at STAGE_W - BUBBLE
const BUBBLE = 72;
const SPRING = { type: 'spring', stiffness: 320, damping: 30 } as const;

const Bubble: React.FC<{ label: string; photo?: string | null; tone: 'guest' | 'google'; children?: React.ReactNode }> =
  ({ label, photo, tone, children }) => (
    <span className={`relative w-[4.5rem] h-[4.5rem] rounded-full flex items-center justify-center text-2xl font-bold select-none shadow-lg ${
      tone === 'guest'
        ? 'bg-gradient-to-b from-gray-200 to-gray-300 text-gray-600 dark:from-gray-600 dark:to-gray-700 dark:text-gray-100'
        : 'bg-gradient-to-b from-[#2E8BFF] to-blue-600 text-white shadow-blue-600/30'
    }`}>
      {photo ? <img src={photo} alt="" className="w-full h-full rounded-full object-cover" referrerPolicy="no-referrer" />
        : !label.trim() ? <UserRound className="w-8 h-8" aria-hidden="true" />
        : label.trim().charAt(0).toUpperCase()}
      {children}
    </span>
  );

const Step: React.FC<{ state: 'todo' | 'doing' | 'done'; children: React.ReactNode }> = ({ state, children }) => (
  <li className={`flex items-center gap-2.5 text-sm transition-colors ${state === 'todo' ? 'text-gray-400' : 'text-gray-800'}`}>
    <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${state === 'done' ? 'bg-green-500 text-white' : 'border border-gray-300'}`}>
      {state === 'done' ? <Check className="w-3 h-3" strokeWidth={3.5} />
        : state === 'doing' ? <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin" /> : null}
    </span>
    {children}
  </li>
);

type Shown = 'confirm' | 'moving' | 'loading' | 'done';

function title(shown: Shown, s: AccountSwitch): string {
  switch (shown) {
    case 'confirm': return 'This Google account already uses Splitr';
    case 'moving': return 'Bringing your groups along';
    case 'loading': return 'Opening your account';
    case 'done': return `All set${s.google.name ? `, ${s.google.name.split(' ')[0]}` : ''}!`;
  }
}

export const AccountSwitchScene: React.FC = () => {
  const { accountSwitch: s, answerAccountSwitch, endAccountSwitch, user } = useAuth();
  const { groupsFromServer } = useGroup();

  // How many groups have been shown flying across: one beat each, never ahead
  // of the real work
  const settled = s ? s.groups.filter(g => g.state === 'moved' || g.state === 'failed').length : 0;
  const total = s?.groups.length ?? 0;
  const [shownCount, setShownCount] = useState(0);
  useEffect(() => {
    if (!s || s.phase === 'confirm') { setShownCount(0); return; }
    if (shownCount >= settled) return;
    const t = setTimeout(() => setShownCount(n => n + 1), shownCount === 0 ? 250 : BEAT_MS);
    return () => clearTimeout(t);
  }, [s, shownCount, settled]);
  const caughtUp = shownCount >= total;

  // What the screen shows: the story trails the work until it catches up
  const shown: Shown = !s ? 'confirm'
    : s.phase === 'confirm' ? 'confirm'
    : s.phase === 'done' ? 'done'
    : !caughtUp || s.phase === 'moving' ? 'moving'
    : 'loading';

  // Finish once the story has caught up and the Google account's groups have
  // come from the server: first see the list reset for the new account, then
  // its answer arrive
  const sawReset = useRef(false);
  useEffect(() => {
    if (s?.phase !== 'loading') { sawReset.current = false; return; }
    if (!user || user.isAnonymous) return;
    if (!groupsFromServer) sawReset.current = true;
    else if (sawReset.current && caughtUp) endAccountSwitch();
  }, [s?.phase, user, groupsFromServer, caughtUp, endAccountSwitch]);
  // Never keep someone waiting on a slow network: their groups appear as they arrive
  useEffect(() => {
    if (s?.phase !== 'loading') return;
    const t = setTimeout(endAccountSwitch, 12_000);
    return () => clearTimeout(t);
  }, [s?.phase, endAccountSwitch]);

  if (!s) return null;
  const movedShown = s.groups.slice(0, shownCount).filter(g => g.state === 'moved').length;
  const merged = shown === 'done';
  const busy = shown === 'moving' || shown === 'loading';
  const flying = shownCount > 0 && shown === 'moving' ? s.groups[shownCount - 1] : undefined;

  return (
    <div role="dialog" aria-modal="true" aria-label={title(shown, s)}
      className="fixed inset-0 z-[120] flex items-center justify-center p-6 bg-[rgb(var(--page))]">
      {/* A soft glow that drifts towards the Google account as things move */}
      <m.div aria-hidden="true" className="absolute inset-0 pointer-events-none"
        animate={{ background: shown === 'confirm'
          ? 'radial-gradient(520px circle at 50% 34%, rgb(10 132 255 / 0.10), transparent 60%)'
          : 'radial-gradient(520px circle at 60% 34%, rgb(10 132 255 / 0.18), transparent 62%)' }}
        transition={{ duration: 1.2 }} />

      <div className="relative w-full max-w-sm flex flex-col items-center text-center">
        {/* ── The stage: guest → Google ── */}
        <div className="relative mb-8" style={{ width: STAGE_W, height: BUBBLE + 22 }} aria-hidden="true">
          {/* The path between them, flowing while work happens */}
          <svg className="absolute overflow-visible" style={{ left: BUBBLE, top: BUBBLE / 2 - 1, width: STAGE_W - 2 * BUBBLE, height: 2 }}>
            <m.line x1="6" y1="1" x2={STAGE_W - 2 * BUBBLE - 6} y2="1" stroke="currentColor" strokeWidth="2" strokeDasharray="4 6"
              strokeLinecap="round" className="text-gray-300 dark:text-gray-600"
              animate={{ strokeDashoffset: busy ? [0, -40] : 0, opacity: merged ? 0 : 1 }}
              transition={{ strokeDashoffset: { duration: 0.9, repeat: busy ? Infinity : 0, ease: 'linear' }, opacity: { duration: 0.3 } }} />
          </svg>

          {/* Guest: slides into the Google account at the end */}
          <div className="absolute left-0 top-0 flex flex-col items-center" style={{ width: BUBBLE }}>
            <m.div animate={merged ? { x: STAGE_W - BUBBLE, scale: 0.35, opacity: 0 } : { x: 0, scale: 1, opacity: 1 }}
              transition={{ ...SPRING, opacity: { duration: 0.3, delay: 0.25 } }}>
              <Bubble label={s.guestName} tone="guest" />
            </m.div>
            <m.span className="mt-1.5 text-[0.6875rem] font-medium text-gray-500" animate={{ opacity: merged ? 0 : 1 }}>Guest</m.span>
          </div>

          {/* Each group flies across in its own beat */}
          {s.groups.slice(0, shownCount).map((g, i) => (
            <m.span key={i}
              className={`absolute max-w-[8.5rem] truncate px-2.5 py-1 rounded-full text-xs font-semibold shadow-md ${
                g.state === 'failed' ? 'bg-red-500 text-white' : 'bg-surface text-gray-800 ring-1 ring-gray-200 dark:ring-gray-700'}`}
              style={{ left: BUBBLE / 2, top: BUBBLE / 2 - 12 }}
              initial={{ x: 0, y: 0, opacity: 0, scale: 0.6, rotate: -8 }}
              animate={g.state === 'failed'
                ? { x: [0, 60, 40], y: [0, -26, 18], opacity: [0, 1, 0], scale: [0.6, 1, 0.8], rotate: [-8, 0, 12] }
                : { x: [0, (STAGE_W - BUBBLE) / 2, STAGE_W - BUBBLE], y: [0, -34, 0], opacity: [0, 1, 1, 0], scale: [0.6, 1, 0.5], rotate: [-8, 0, 6] }}
              transition={{ duration: BEAT_MS / 1000 * 1.25, ease: [0.4, 0, 0.2, 1], opacity: { times: [0, 0.15, 0.8, 1] } }}>
              {g.name}
            </m.span>
          ))}

          {/* Google account: counts the groups in, pulses while opening, turns into a check */}
          <div className="absolute right-0 top-0 flex flex-col items-center" style={{ width: BUBBLE }}>
            <m.div key={merged ? 'merged' : movedShown} animate={{ scale: merged || movedShown > 0 ? [1, 1.12, 1] : 1 }}
              transition={{ duration: 0.4, delay: merged ? 0.3 : BEAT_MS / 1000 * 0.95 }}>
              <Bubble label={s.google.name} photo={s.google.photo} tone="google">
                {shown === 'loading' && (
                  <m.span className="absolute inset-0 rounded-full ring-2 ring-blue-500"
                    animate={{ scale: [1, 1.4], opacity: [0.7, 0] }} transition={{ duration: 1.2, repeat: Infinity }} />
                )}
                {movedShown > 0 && !merged && (
                  <m.span key={movedShown}
                    className="absolute -top-1 -right-1 min-w-6 h-6 px-1.5 rounded-full bg-green-500 ring-2 ring-[rgb(var(--page))] text-white text-xs font-bold flex items-center justify-center"
                    initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ ...SPRING, delay: BEAT_MS / 1000 * 0.9 }}>
                    +{movedShown}
                  </m.span>
                )}
                {merged && (
                  <m.span className="absolute inset-0 rounded-full bg-green-500 flex items-center justify-center"
                    initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...SPRING, delay: 0.35 }}>
                    <Check className="w-9 h-9 text-white" strokeWidth={3} />
                  </m.span>
                )}
              </Bubble>
            </m.div>
            <span className="mt-1.5 text-[0.6875rem] font-medium text-gray-500 max-w-[9rem] truncate">{s.google.email ?? 'Google'}</span>
          </div>
        </div>

        {/* ── Words ── */}
        <h1 className="text-xl font-bold tracking-tight text-gray-900" aria-live="polite">{title(shown, s)}</h1>

        {shown === 'confirm' ? (
          <>
            <p className="text-sm text-gray-500 mt-2">
              Your groups, expenses, payments and contacts from this guest account will move into{' '}
              <strong className="text-gray-800">{s.google.email ?? s.google.name}</strong>, so everything is in one place.
              Nothing is lost.
            </p>
            <div className="w-full mt-6 space-y-2">
              <button type="button" onClick={() => answerAccountSwitch(true)}
                className="w-full py-3.5 rounded-2xl bg-blue-600 text-white font-semibold active:scale-[0.98] transition-transform">
                Bring my groups and sign in
              </button>
              <button type="button" onClick={() => answerAccountSwitch(false)}
                className="w-full py-3 rounded-2xl text-gray-600 font-medium flex items-center justify-center gap-1.5">
                <X className="w-4 h-4" /> Not now, stay a guest
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-gray-500 mt-1 min-h-5" aria-live="polite">
              {shown === 'moving' && (total === 0 ? 'Checking your guest account…'
                : flying ? `${shownCount} of ${total} · ${flying.name}` : `Getting ${total} group${total === 1 ? '' : 's'} ready…`)}
              {shown === 'loading' && 'Loading your groups…'}
              {shown === 'done' && 'Everything is in your Google account now.'}
            </p>
            <ul className="mt-5 space-y-2.5 text-left">
              <Step state="done">Confirmed it’s you</Step>
              <Step state={shown === 'moving' ? 'doing' : 'done'}>
                {total === 0 && shown !== 'moving' ? 'No guest groups to bring'
                  : `Brought ${Math.min(movedShown, total)} of ${total || '…'} group${total === 1 ? '' : 's'}`}
              </Step>
              <Step state={shown === 'loading' ? 'doing' : shown === 'done' ? 'done' : 'todo'}>Opened your account</Step>
            </ul>
          </>
        )}
      </div>
    </div>
  );
};
