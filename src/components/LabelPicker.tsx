import React, { useEffect, useRef } from 'react';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '../types';
import { CATEGORY_LOOK } from '../lib/categoryLook';

interface Props {
  value: ExpenseCategory;
  onPick: (category: ExpenseCategory) => void;
  disabled?: boolean;
}

/** A row of label chips that scrolls sideways: one is always chosen (the form preselects it) */
export const LabelPicker: React.FC<Props> = ({ value, onPick, disabled = false }) => {
  const row = useRef<HTMLDivElement>(null);

  // Keep the chosen chip in view when it changes (a guess following the typing, a remembered label)
  useEffect(() => {
    const el = row.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    const box = row.current;
    if (!el || !box) return;
    if (el.offsetLeft < box.scrollLeft || el.offsetLeft + el.offsetWidth > box.scrollLeft + box.clientWidth) {
      box.scrollTo({ left: Math.max(0, el.offsetLeft - 16) });
    }
  }, [value]);

  return (
    <div
      ref={row}
      role="radiogroup"
      aria-label="Label"
      className="relative flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {EXPENSE_CATEGORIES.map(c => {
        const { icon: Icon, tint, name } = CATEGORY_LOOK[c];
        const on = c === value;
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onPick(c)}
            className={`snap-start shrink-0 flex items-center gap-1.5 pl-1.5 pr-3 py-1.5 rounded-full border text-sm font-medium whitespace-nowrap transition-colors disabled:opacity-60 ${
              on ? 'border-blue-600 ring-1 ring-blue-600 text-gray-900' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >
            <span aria-hidden="true" className={`w-6 h-6 rounded-full flex items-center justify-center ${tint}`}>
              <Icon className="w-3.5 h-3.5" strokeWidth={2} />
            </span>
            {name}
          </button>
        );
      })}
    </div>
  );
};
