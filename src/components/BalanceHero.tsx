import React from 'react';
import NumberFlow from '@number-flow/react';
import { m, AnimatePresence } from 'motion/react';
import { BellRing, CheckCircle2, ChevronRight, HandCoins } from 'lucide-react';
import { currencyDigits, formatMoney } from '../lib/money';

type Props = {
  balance: number;    // positive: I am owed; negative: I owe
  groupSpend: number;
  yourShare: number;
  currency: string;
  canSettle: boolean;
  onSettle: () => void;
  /** Payments others recorded to me, waiting for my OK */
  toConfirm: number;
  onReview: () => void;
};

/**
 * Where I stand in the group, always at the top: the amount rolls to its new
 * value when anything changes (NumberFlow skips that under reduced motion).
 */
export const BalanceHero: React.FC<Props> = ({ balance, groupSpend, yourShare, currency, canSettle, onSettle, toConfirm, onReview }) => {
  const digits = currencyDigits(currency);
  const tone = balance > 0 ? 'owed' : balance < 0 ? 'owe' : 'settled';
  const label = { owed: 'You are owed', owe: 'You owe', settled: "You're all square" }[tone];
  const amountColor = { owed: 'text-green-600 dark:text-green-400', owe: 'text-red-600 dark:text-red-400', settled: 'text-gray-900' }[tone];
  const glow = { owed: 'bg-green-400', owe: 'bg-red-400', settled: 'bg-blue-500' }[tone];

  return (
    <section aria-label="Your balance" className="relative overflow-hidden rounded-[1.75rem] bg-surface p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04),0_12px_32px_-18px_rgb(0_0_0/0.2)]">
      <m.div
        aria-hidden="true"
        className={`pointer-events-none absolute -top-24 -right-16 h-56 w-56 rounded-full blur-3xl ${glow}`}
        initial={false}
        animate={{ opacity: tone === 'settled' ? 0.12 : 0.22 }}
        transition={{ duration: 0.6 }}
      />

      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-gray-500 flex items-center gap-1.5">
            {tone === 'settled' && <CheckCircle2 className="w-4 h-4 text-green-500" aria-hidden="true" />}
            {label}
          </p>
          <NumberFlow
            value={Math.abs(balance)}
            format={{ style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }}
            className={`mt-1 block text-[2.25rem] leading-none font-semibold tracking-tight tabular-nums ${amountColor}`}
          />
        </div>
        {canSettle && (
          <m.button
            type="button"
            onClick={onSettle}
            whileTap={{ scale: 0.94 }}
            className="shrink-0 mt-0.5 inline-flex items-center gap-1.5 rounded-full bg-green-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm shadow-green-600/30 hover:bg-green-700"
          >
            <HandCoins className="w-4 h-4" aria-hidden="true" />
            Settle up
          </m.button>
        )}
      </div>

      <p className="relative mt-3 text-[0.8125rem] text-gray-500 tabular-nums">
        Group spent <span className="font-semibold text-gray-700">{formatMoney(groupSpend, currency)}</span>
        <span className="mx-1.5 text-gray-300">·</span>
        your share <span className="font-semibold text-gray-700">{formatMoney(yourShare, currency)}</span>
      </p>

      <AnimatePresence initial={false}>
        {toConfirm > 0 && (
          <m.button
            type="button"
            onClick={onReview}
            initial={{ opacity: 0, height: 0, marginTop: 0 }}
            animate={{ opacity: 1, height: 'auto', marginTop: 14 }}
            exit={{ opacity: 0, height: 0, marginTop: 0 }}
            transition={{ type: 'spring', stiffness: 400, damping: 34 }}
            className="relative w-full overflow-hidden"
          >
            <span className="flex items-center gap-2.5 rounded-2xl bg-amber-50 px-3.5 py-2.5 text-left text-sm text-amber-800 dark:text-amber-200">
              <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="flex-1 font-medium">
                {toConfirm === 1 ? 'A payment to you needs your OK' : `${toConfirm} payments to you need your OK`}
              </span>
              <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </span>
          </m.button>
        )}
      </AnimatePresence>
    </section>
  );
};
