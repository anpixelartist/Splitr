import React from 'react';
import { useLongPress } from './useLongPress';
import { MoreHorizontal, Pin } from 'lucide-react';
import type { Group } from '../types';
import { badgeText } from '../lib/activity';
import { tintFor, initialOf } from '../lib/tint';

export const GroupAvatar: React.FC<{ group: Pick<Group, 'id' | 'name'>; size?: 'md' | 'lg' }> = ({ group, size = 'lg' }) => (
  <div
    aria-hidden="true"
    className={`${tintFor(group.id)} ${size === 'lg' ? 'w-12 h-12 text-lg rounded-[0.9rem]' : 'w-10 h-10 text-base rounded-xl'} flex items-center justify-center text-white font-semibold shrink-0`}
  >
    {initialOf(group.name)}
  </div>
);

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
