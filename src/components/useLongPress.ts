import type React from 'react';
import { useEffect, useRef } from 'react';

const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE_PX = 10;

/**
 * Press and hold (touch), right-click, or the context-menu key open a row's
 * actions; a plain tap opens the row. The tap that ends a long press is
 * swallowed so the row doesn't open underneath the actions sheet.
 */
export function useLongPress(onLongPress: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  // When the last long press fired: only a click right after it is swallowed,
  // so a later Enter or click (right-click opens no click) is never lost
  const firedAt = useRef(0);
  const fire = () => {
    firedAt.current = Date.now();
    navigator.vibrate?.(10);
    onLongPress();
  };

  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    start.current = null;
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  return {
    /** True (once) when this click ends a long press and should be ignored */
    consumeLongPress: () => {
      const was = Date.now() - firedAt.current < 1000;
      firedAt.current = 0;
      return was;
    },
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        firedAt.current = 0;
        if (e.pointerType === 'mouse') return; // mice right-click instead
        start.current = { x: e.clientX, y: e.clientY };
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          timer.current = undefined;
          start.current = null;
          fire();
        }, LONG_PRESS_MS);
      },
      onPointerMove: (e: React.PointerEvent) => {
        const s = start.current;
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_TOLERANCE_PX) cancel(); // scrolling
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onContextMenu: (e: React.MouseEvent) => {
        // Android fires this on long press too: one sheet, whichever comes first
        e.preventDefault();
        if (Date.now() - firedAt.current < 1000) return;
        cancel();
        fire();
      },
    },
  };
}
