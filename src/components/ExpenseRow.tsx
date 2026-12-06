import React from 'react';
import { Check, MoreHorizontal } from 'lucide-react';
import type { Expense } from '../types';
import { myImpact } from '../lib/expenseFeed';
import { CATEGORY_LOOK, LABEL_COLORS } from '../lib/categoryLook';
import { resolveLabel } from '../lib/customLabels';
import type { CustomLabel } from '../types';
import { useLongPress } from './useLongPress';

type Props = {
  expense: Expense;
  /** The group's custom labels by id, to show the expense's own label */
  labels?: ReadonlyMap<string, CustomLabel>;
  uid: string | undefined;
  payerName: string;
  money: (n: number) => string;
  settled: boolean;
  /** Ignored by balances (lib/ledger.ts): the shares don't add up, or it names someone outside the group */
  notCounted?: boolean;
  /** Shown in the subtitle when the list groups by month */
  date?: string;
  /** Mouse users get a ⋯ button for the same actions as a long press */
  hasActions: boolean;
  onOpen: () => void;
  onActions: () => void;
};

export const ExpenseRow: React.FC<Props> = ({ expense, labels, uid, payerName, money, settled, notCounted = false, date, hasActions, onOpen, onActions }) => {
  const { consumeLongPress, handlers } = useLongPress(onActions);
  const shown = resolveLabel(expense, labels);
  const { icon: Icon, tint: builtInTint } = CATEGORY_LOOK[shown.category];
  const tint = shown.custom ? LABEL_COLORS[shown.custom.color].tint : builtInTint;
  const impact = myImpact(expense, uid);
  const paidByMe = expense.paidBy === uid;

  const side =
    notCounted ? { label: 'not counted', amount: null, tone: 'text-red-600 dark:text-red-400' }
    : impact.kind === 'lent' ? { label: 'you lent', amount: money(impact.amount), tone: 'text-green-600 dark:text-green-400' }
    : impact.kind === 'borrowed' ? { label: 'you borrowed', amount: money(impact.amount), tone: 'text-red-600 dark:text-red-400' }
    : impact.kind === 'self' ? { label: 'just you', amount: null, tone: 'text-gray-400' }
    : { label: 'not involved', amount: null, tone: 'text-gray-400' };

  const subtitle = `${paidByMe ? 'You' : payerName} paid ${money(expense.amount)}`;

  // Render inside an <li className="group/exp">: the list item decides the
  // last row's separator and the hover state
  return (
    <div className="relative">
      <button
        type="button"
        {...(hasActions ? handlers : {})}
        onClick={() => { if (!consumeLongPress()) onOpen(); }}
        aria-label={`${expense.description}. ${shown.custom ? `${shown.custom.name}. ` : ''}${date ? `${date}. ` : ''}${subtitle}. ${side.label}${side.amount ? ` ${side.amount}` : ''}${expense.editedBy ? '. Edited' : ''}${settled ? '. Settled' : ''}${notCounted ? '. Not counted: the shares don\'t add up, or it names someone outside the group' : ''}`}
        className="w-full text-left flex items-center gap-3 pl-4 select-none [-webkit-touch-callout:none] hover:bg-gray-50 active:bg-gray-100 transition-colors focus-visible:outline-none focus-visible:bg-gray-50"
      >
        <span aria-hidden="true" className={`relative w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${tint}`}>
          {shown.custom
            ? <span className="text-xl leading-none">{shown.custom.emoji}</span>
            : <Icon className="w-5 h-5" strokeWidth={2} />}
          {settled && (
            <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-green-500 ring-2 ring-surface flex items-center justify-center">
              <Check className="w-2.5 h-2.5 text-white" strokeWidth={4} />
            </span>
          )}
        </span>
        {/* Hairline separators start after the icon, as in iOS lists */}
        <span className="flex-1 min-w-0 flex items-center gap-3 py-2.5 pr-4 border-b border-gray-200/70 group-last/exp:border-b-0">
          <span className="flex-1 min-w-0">
            <span className="block font-medium text-gray-900 truncate">{expense.description}</span>
            <span className="block text-[0.8125rem] text-gray-500 truncate">
              {date && <>{date} · </>}
              {subtitle}
              {expense.editedBy && <span className="text-gray-400"> · edited</span>}
              {notCounted && <span className="text-red-600 dark:text-red-400"> · shares don't add up</span>}
            </span>
          </span>
          <span className="text-right shrink-0">
            <span className={`block text-[0.6875rem] leading-tight ${side.amount ? 'text-gray-500' : side.tone}`}>{side.label}</span>
            {side.amount && <span className={`block text-[0.9375rem] font-semibold tabular-nums ${side.tone}`}>{side.amount}</span>}
          </span>
        </span>
      </button>

      {hasActions && (
        <button
          type="button"
          onClick={onActions}
          aria-label={`More for ${expense.description}`}
          className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-surface shadow-sm ring-1 ring-gray-200 flex items-center justify-center text-gray-500 hover:text-gray-900 transition-opacity opacity-0 pointer-events-none [@media(hover:hover)]:group-hover/exp:opacity-100 [@media(hover:hover)]:group-hover/exp:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
