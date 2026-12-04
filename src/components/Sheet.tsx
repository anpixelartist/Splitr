import React, { useEffect, useId, useRef } from 'react';

type Props = {
  title: string;
  /** Shown as the sheet's heading; set false to keep it for screen readers only */
  showTitle?: boolean;
  onClose: () => void;
  children: React.ReactNode;
};

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

// A tap that lands within this long after opening is the finger lifting from
// the long press that opened the sheet (iOS sends it to the backdrop)
const IGNORE_TAPS_MS = 400;

/**
 * A bottom sheet on phones, a centred card on larger screens. Closes with
 * Escape or a tap outside, keeps Tab inside, and gives focus back to whatever
 * opened it (unless something else, such as a modal opening next, took it).
 */
export const Sheet: React.FC<Props> = ({ title, showTitle = true, onClose, children }) => {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  const openedAt = useRef(0);

  useEffect(() => {
    openedAt.current = Date.now();
    const opener = document.activeElement as HTMLElement | null;
    const el = panel.current;
    el?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onCloseRef.current(); return; }
      if (e.key !== 'Tab' || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === el || !el.contains(active))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (active === last || !el.contains(active))) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      // Focus was in the sheet (now gone) unless something new claimed it
      const active = document.activeElement;
      if (!active || active === document.body || el?.contains(active)) opener?.focus?.({ preventScroll: true });
    };
  }, []);

  return (
    <div
      className="anim-fade-in fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-50 sm:p-4"
      onClick={e => {
        if (e.target === e.currentTarget && Date.now() - openedAt.current > IGNORE_TAPS_MS) onClose();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="sheet bg-surface w-full sm:max-w-sm rounded-t-[1.75rem] sm:rounded-3xl shadow-2xl outline-none pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4"
      >
        {/* Grabber, as on iOS sheets */}
        <div className="flex justify-center pt-2 pb-1 sm:hidden" aria-hidden="true">
          <div className="w-9 h-1 rounded-full bg-gray-300" />
        </div>
        <h2 id={titleId} className={showTitle ? 'px-5 pt-3 sm:pt-5 pb-1 text-lg font-bold tracking-tight text-gray-900' : 'sr-only'}>
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
};
