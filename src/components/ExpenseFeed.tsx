import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Receipt, Search, X } from 'lucide-react';
import type { CustomLabel, Expense } from '../types';
import { groupForFeed, dayLabel } from '../lib/expenseFeed';
import { matchesSearch } from '../lib/activity';
import { ExpenseRow } from './ExpenseRow';

const PAGE = 40; // rows shown before "Show older"
const SEARCH_FROM = 8; // the search field appears once a group has this many

type Props = {
  expenses: Expense[]; // newest first
  /** The group's custom labels by id */
  labels?: ReadonlyMap<string, CustomLabel>;
  uid: string | undefined;
  nameOf: (id: string) => string;
  money: (n: number) => string;
  isSettled: (e: Expense) => boolean;
  /** Ids of expenses balances ignore (lib/ledger.ts) */
  notCounted?: Set<string>;
  canDelete: boolean;
  onOpen: (e: Expense) => void;
  onActions: (e: Expense) => void;
};

// A soft spring for rows arriving and leaving; heights animate so the rows
// below glide instead of jumping
const ROW_SPRING = { type: 'spring', stiffness: 420, damping: 38, mass: 0.9 } as const;
const FLASH = 'rgb(10 132 255 / 0.16)';
const NO_FLASH = 'rgb(10 132 255 / 0)';

export const ExpenseFeed: React.FC<Props> = ({ expenses, labels, uid, nameOf, money, isSettled, notCounted, canDelete, onOpen, onActions }) => {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  // "Today" moves on at midnight, also in an app left open for days
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 60_000);
    const onShow = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onShow); };
  }, []);

  // Expenses that weren't in the previous list (mine, someone else's, or one
  // brought back with Undo) slide in with a short highlight. The first batch,
  // e.g. when the list loads, just appears.
  const [track, setTrack] = useState(() => ({ list: expenses, fresh: new Set<string>() }));
  if (track.list !== expenses) {
    const before = new Set(track.list.map(e => e.id));
    const fresh = before.size === 0 ? new Set<string>() : new Set(expenses.filter(e => !before.has(e.id)).map(e => e.id));
    setTrack({ list: expenses, fresh });
  }

  const searching = query.trim().length > 0;
  const filtered = useMemo(
    () => searching ? expenses.filter(e => matchesSearch({ id: '', name: e.description }, [nameOf(e.paidBy)], query)) : expenses,
    [searching, expenses, query, nameOf],
  );
  const visible = searching ? filtered : filtered.slice(0, limit);
  const days = useMemo(() => groupForFeed(visible, now), [visible, now]);
  const hidden = filtered.length - visible.length;

  if (expenses.length === 0) {
    return (
      <div className="anim-fade-in-up text-center py-14 px-6">
        <div className="w-16 h-16 rounded-[1.25rem] bg-surface shadow-sm flex items-center justify-center mx-auto mb-4">
          <Receipt className="w-8 h-8 text-blue-600" aria-hidden="true" />
        </div>
        <p className="text-lg font-bold tracking-tight text-gray-900">No expenses yet</p>
        <p className="text-[0.9375rem] text-gray-500 mt-1">Add the first one and Splitr works out who owes whom.</p>
      </div>
    );
  }

  return (
    <div>
      {expenses.length >= SEARCH_FROM && (
        <div className="relative mb-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); } }}
            placeholder={`Search ${expenses.length} expenses`}
            aria-label="Search expenses"
            enterKeyHint="search"
            autoComplete="off"
            className="w-full h-9 rounded-xl !bg-gray-200/60 pl-9 pr-9 text-base sm:text-sm text-gray-900 placeholder:text-gray-400 outline-none focus:ring-2 focus:ring-blue-600/60 [&::-webkit-search-cancel-button]:hidden"
          />
          {searching && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-gray-300 text-surface flex items-center justify-center"
              aria-label="Clear search"
            >
              <X className="w-3 h-3" strokeWidth={3} />
            </button>
          )}
        </div>
      )}

      {searching && filtered.length === 0 && (
        <p className="py-10 text-center text-[0.9375rem] text-gray-500">No expenses match “{query.trim()}”</p>
      )}

      <AnimatePresence initial={false}>
        {days.map(day => (
          <m.section
            key={day.key}
            aria-label={day.label}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, overflow: 'visible' }}
            // Clipped only while leaving, so the sticky day header works otherwise
            // and the sections below don't slide over the fading rows
            exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
            transition={{ duration: 0.2 }}
          >
            <h3 className="sticky top-[var(--group-header-h,0px)] z-[1] px-4 pt-3.5 pb-1.5 text-[0.8125rem] font-semibold text-gray-500 bg-[rgb(var(--page)/0.88)] backdrop-blur-md">
              {day.label}
            </h3>
            <ul className="bg-surface rounded-[1.375rem] overflow-hidden">
              <AnimatePresence initial={false}>
                {day.items.map(e => {
                  const isNew = track.fresh.has(e.id);
                  return (
                    <m.li
                      key={e.id}
                      className="group/exp overflow-hidden"
                      initial={isNew ? { opacity: 0, height: 0, backgroundColor: FLASH } : false}
                      animate={{ opacity: 1, height: 'auto', backgroundColor: NO_FLASH }}
                      exit={{ opacity: 0, height: 0, transition: { duration: 0.22, ease: [0.32, 0.72, 0, 1] } }}
                      transition={{ ...ROW_SPRING, backgroundColor: { duration: 1.8, delay: 0.25, ease: 'easeOut' } }}
                    >
                      <ExpenseRow
                        expense={e}
                        labels={labels}
                        uid={uid}
                        payerName={nameOf(e.paidBy)}
                        money={money}
                        settled={isSettled(e)}
                        notCounted={notCounted?.has(e.id) ?? false}
                        date={day.showDates ? dayLabel(Date.parse(e.createdAt), now) : undefined}
                        hasActions={canDelete}
                        onOpen={() => onOpen(e)}
                        onActions={() => onActions(e)}
                      />
                    </m.li>
                  );
                })}
              </AnimatePresence>
            </ul>
          </m.section>
        ))}
      </AnimatePresence>

      {canDelete && !searching && (
        <p className="mt-3 text-center text-xs text-gray-400">
          <span className="[@media(hover:hover)]:hidden">Press and hold an expense to delete it</span>
          <span className="hidden [@media(hover:hover)]:inline">Right-click an expense to delete it</span>
        </p>
      )}

      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setLimit(l => l + PAGE)}
          className="mt-4 w-full py-3 rounded-2xl bg-surface text-[0.9375rem] font-semibold text-blue-600 dark:text-blue-400 hover:bg-gray-50 transition-colors"
        >
          Show {Math.min(hidden, PAGE)} older {Math.min(hidden, PAGE) === 1 ? 'expense' : 'expenses'}
        </button>
      )}
    </div>
  );
};
