import React, { useEffect, useRef } from 'react';
import { MoreHorizontal, Pin } from 'lucide-react';
import type { Group } from '../types';
import { badgeText } from '../lib/activity';

// Apple's system colours, picked per group so each keeps its own icon colour
const GROUP_TINTS = ['bg-[#0A84FF]', 'bg-[#30B0C7]', 'bg-[#34C759]', 'bg-[#FF9F0A]', 'bg-[#FF375F]', 'bg-[#BF5AF2]', 'bg-[#5E5CE6]'];
const tintFor = (id: string) => GROUP_TINTS[[...id].reduce((h, c) => h + c.charCodeAt(0), 0) % GROUP_TINTS.length];

export const GroupAvatar: React.FC<{ group: Pick<Group, 'id' | 'name'>; size?: 'md' | 'lg' }> = ({ group, size = 'lg' }) => (
  <div
    aria-hidden="true"
    className={`${tintFor(group.id)} ${size === 'lg' ? 'w-12 h-12 text-lg rounded-[0.9rem]' : 'w-10 h-10 text-base rounded-xl'} flex items-center justify-center text-white font-semibold shrink-0`}
  >
    {[...group.name.trim()][0]?.toUpperCase() ?? '?'}
  </div>
);

const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE_PX = 10;

/**
 * Press and hold (touch), right-click, or the context-menu key open the
 * group's actions; a plain tap opens the group. The tap that ends a long
 * press is swallowed so the group doesn't open underneath the sheet.
 */
function useLongPress(onLongPress: () => void) {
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

type Props = {
  group: Group;
  subtitle: string;
  when: string | null;
  unread: number;
  pinned: boolean;
  onOpen: () => void;
  onActions: () => void;
};

export const GroupRow: React.FC<Props> = ({ group, subtitle, when, unread, pinned, onOpen, onActions }) => {
  const { consumeLongPress, handlers } = useLongPress(onActions);
  const hasNew = unread > 0;

  return (
    <li className="group/row relative">
      <button
        type="button"
        {...handlers}
        onClick={() => {
          if (!consumeLongPress()) onOpen();
        }}
        aria-label={`${group.name}${hasNew ? `, ${unread} new` : ''}${pinned ? ', pinned' : ''}. ${subtitle}`}
        className="w-full text-left flex items-center gap-3 pl-4 select-none [-webkit-touch-callout:none] hover:bg-gray-50 active:bg-gray-100 transition-colors focus-visible:outline-none focus-visible:bg-gray-50"
      >
        <GroupAvatar group={group} />
        {/* Hairline separators start after the icon, as in iOS lists */}
        <div className="flex-1 min-w-0 flex items-center gap-3 py-3 pr-4 border-b border-gray-200/70 group-last/row:border-b-0">
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline gap-2">
              <h3 className="flex-1 min-w-0 font-semibold text-[1.0625rem] text-gray-900 truncate">{group.name}</h3>
              {when && (
                <span className={`text-xs shrink-0 tabular-nums ${hasNew ? 'text-blue-600 font-semibold' : 'text-gray-400'}`}>
                  {when}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-0.5 min-h-[1.375rem]">
              <p className={`flex-1 min-w-0 text-sm truncate ${hasNew ? 'text-gray-700 font-medium' : 'text-gray-500'}`}>
                {subtitle}
              </p>
              {pinned && <Pin aria-hidden="true" className="w-3.5 h-3.5 text-gray-400 rotate-45 shrink-0" />}
              {hasNew && (
                <span aria-hidden="true" className="anim-pop-in min-w-[1.375rem] h-[1.375rem] px-1.5 rounded-full bg-blue-600 text-white text-xs font-semibold flex items-center justify-center tabular-nums shrink-0">
                  {badgeText(unread)}
                </span>
              )}
            </div>
          </div>
        </div>
      </button>

      {/* Mouse and keyboard users get a visible way to the same actions. Invisible
          and click-through otherwise, so a tap on that corner still opens the group. */}
      <button
        type="button"
        onClick={onActions}
        aria-label={`More for ${group.name}`}
        className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-surface shadow-sm ring-1 ring-gray-200 flex items-center justify-center text-gray-500 hover:text-gray-900 transition-opacity opacity-0 pointer-events-none [@media(hover:hover)]:group-hover/row:opacity-100 [@media(hover:hover)]:group-hover/row:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>
    </li>
  );
};
