import React, { useState } from 'react';
import NumberFlow from '@number-flow/react';
import { m } from 'motion/react';
import { BellRing, CheckCircle2, ChevronRight } from 'lucide-react';
import { currencyDigits, formatMoney } from '../lib/money';
import type { Glance } from '../lib/position';
import { Sheet } from './Sheet';

type Props = {
  glance: Glance;
  /** How many groups I'm in */
  groupCount: number;
  onOpenGroup: (id: string) => void;
};

/**
 * "At a glance" at the top of Home: where I stand across my groups, one
 * currency at a time (never added together), with a quiet nudge when
 * payments wait for my OK. Same look as the group screen's BalanceHero.
 */
export const HomeGlance: React.FC<Props> = ({ glance, groupCount, onOpenGroup }) => {
  const [listOpen, setListOpen] = useState(false);
  const { totals, counted, unknown, toConfirm } = glance;
  const open = totals.filter(t => t.net !== 0);
  const main = open[0];
  const others = open.slice(1);
  const known = counted > 0;
  const tone = !known ? 'unknown' : !main ? 'settled' : main.net > 0 ? 'owed' : 'owe';

  const label = { unknown: 'Your balance', settled: 'All settled up', owed: 'You are owed', owe: 'You owe' }[tone];
  const amountColor = { owed: 'text-green-600 dark:text-green-400', owe: 'text-red-600 dark:text-red-400', settled: 'text-gray-900', unknown: 'text-gray-900' }[tone];
  const glow = { owed: 'bg-green-400', owe: 'bg-red-400', settled: 'bg-blue-500', unknown: 'bg-blue-500' }[tone];

  const pendingTotal = toConfirm.reduce((n, g) => n + g.count, 0);
  const across = counted === 1 ? 'in 1 group' : `across ${counted} groups`;
  const footnote = unknown > 0
    ? known
      ? `${across[0].toUpperCase()}${across.slice(1)} · ${unknown} not counted until opened`
      : 'Shows up as you open your groups'
    : tone === 'settled' ? `Nothing owed ${across}` : `${across[0].toUpperCase()}${across.slice(1)}`;

  return (
    <m.section
      aria-label="At a glance"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 260, damping: 28 }}
      className="relative overflow-hidden rounded-[1.75rem] bg-surface px-5 py-4 shadow-[0_1px_2px_rgb(0_0_0/0.04),0_12px_32px_-18px_rgb(0_0_0/0.2)]"
    >
      <m.div
        aria-hidden="true"
        className={`pointer-events-none absolute -top-24 -right-16 h-52 w-52 rounded-full blur-3xl ${glow}`}
        initial={false}
        animate={{ opacity: tone === 'owed' || tone === 'owe' ? 0.22 : 0.1 }}
        transition={{ duration: 0.6 }}
      />

      <div className="relative flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-gray-500 flex items-center gap-1.5">
            {tone === 'settled' && <CheckCircle2 className="w-4 h-4 text-green-500" aria-hidden="true" />}
            {label}
          </p>
          {main && (
            <NumberFlow
              value={Math.abs(main.net)}
              format={{ style: 'currency', currency: main.currency, minimumFractionDigits: currencyDigits(main.currency), maximumFractionDigits: currencyDigits(main.currency) }}
              className={`mt-1 block text-[2rem] leading-none font-semibold tracking-tight tabular-nums ${amountColor}`}
            />
          )}
        </div>
        {others.length > 0 && (
          <ul className="flex flex-col items-end gap-1 shrink-0" aria-label="Other currencies">
            {others.slice(0, 2).map(t => (
              <li
                key={t.currency}
                className={`rounded-full px-2.5 py-1 text-[0.8125rem] font-semibold tabular-nums ${t.net > 0
                  ? 'bg-green-50 text-green-700 dark:text-green-300'
                  : 'bg-red-50 text-red-700 dark:text-red-300'}`}
                aria-label={`${t.net > 0 ? 'You are owed' : 'You owe'} ${formatMoney(Math.abs(t.net), t.currency)}`}
              >
                {t.net > 0 ? '+' : '−'} {formatMoney(Math.abs(t.net), t.currency)}
              </li>
            ))}
            {others.length > 2 && <li className="text-xs text-gray-500">+{others.length - 2} more</li>}
          </ul>
        )}
      </div>

      {groupCount > 0 && (
        <p className="relative mt-2.5 text-[0.8125rem] text-gray-500">{footnote}</p>
      )}

      {pendingTotal > 0 && (
        <button
          type="button"
          onClick={() => (toConfirm.length === 1 ? onOpenGroup(toConfirm[0].id) : setListOpen(true))}
          className="relative mt-3 w-full text-left"
        >
          <span className="flex items-center gap-2.5 rounded-2xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800 dark:text-amber-200 active:opacity-80">
            <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="flex-1 font-medium">
              {pendingTotal === 1 ? 'A payment to you needs your OK' : `${pendingTotal} payments to you need your OK`}
            </span>
            <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </span>
        </button>
      )}

      {listOpen && (
        <Sheet title="Payments to confirm" onClose={() => setListOpen(false)}>
          <ul className="mx-4 mb-4 rounded-2xl bg-gray-100 overflow-hidden divide-y divide-gray-200/80">
            {toConfirm.map(g => (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => { setListOpen(false); onOpenGroup(g.id); }}
                  className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-gray-200/60 active:bg-gray-200 transition-colors"
                >
                  <span className="flex-1 min-w-0 font-medium text-gray-900 truncate">{g.name}</span>
                  <span className="text-sm text-gray-500">{g.count === 1 ? '1 payment' : `${g.count} payments`}</span>
                  <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </m.section>
  );
};
