import React, { useEffect, useRef } from 'react';
import { Plus } from 'lucide-react';
import { EXPENSE_CATEGORIES, type CustomLabel, type ExpenseCategory } from '../types';
import { CATEGORY_LOOK, LABEL_COLORS } from '../lib/categoryLook';
import { useLongPress } from './useLongPress';

/** What is chosen: a built-in label, or one of the group's custom labels (then `category` is its base) */
export type PickedLabel = { category: ExpenseCategory; labelId?: string };

interface Props {
  value: PickedLabel;
  onPick: (pick: PickedLabel) => void;
  /** The group's custom labels, shown after the built-in ones */
  labels?: CustomLabel[];
  /** Offered at the end of the row: makes a new custom label */
  onNew?: () => void;
  /** Long press or right-click on a custom label this person may change; undefined = they may not */
  onManage?: (label: CustomLabel) => void;
  disabled?: boolean;
}

const chipClass = (on: boolean) =>
  `snap-start shrink-0 flex items-center gap-1.5 pl-1.5 pr-3 py-1.5 min-h-[2.75rem] rounded-full border text-sm font-medium whitespace-nowrap transition-colors disabled:opacity-60 select-none [-webkit-touch-callout:none] ${
    on ? 'border-blue-600 ring-1 ring-blue-600 text-gray-900' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
  }`;

const CustomChip: React.FC<{ label: CustomLabel; on: boolean; disabled: boolean; onPick: () => void; onManage?: () => void }> = ({ label, on, disabled, onPick, onManage }) => {
  const { consumeLongPress, handlers } = useLongPress(() => onManage?.());
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled}
      {...(onManage ? handlers : {})}
      onClick={() => { if (!consumeLongPress()) onPick(); }}
      aria-description={onManage ? 'Press and hold to edit or delete this label' : undefined}
      className={chipClass(on)}
    >
      <span aria-hidden="true" className={`w-6 h-6 rounded-full flex items-center justify-center text-sm leading-none ${LABEL_COLORS[label.color].tint}`}>
        {label.emoji}
      </span>
      {label.name}
    </button>
  );
};

/** A row of label chips that scrolls sideways: one is always chosen (the form preselects it) */
export const LabelPicker: React.FC<Props> = ({ value, onPick, labels = [], onNew, onManage, disabled = false }) => {
  const row = useRef<HTMLDivElement>(null);
  const customOn = value.labelId && labels.some(l => l.id === value.labelId) ? value.labelId : undefined;

  // Keep the chosen chip in view when it changes (a guess following the typing, a remembered label)
  useEffect(() => {
    const el = row.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    const box = row.current;
    if (!el || !box) return;
    if (el.offsetLeft < box.scrollLeft || el.offsetLeft + el.offsetWidth > box.scrollLeft + box.clientWidth) {
      box.scrollTo({ left: Math.max(0, el.offsetLeft - 16) });
    }
  }, [value.category, customOn]);

  return (
    <div
      ref={row}
      role="radiogroup"
      aria-label="Label"
      className="relative flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {EXPENSE_CATEGORIES.map(c => {
        const { icon: Icon, tint, name } = CATEGORY_LOOK[c];
        const on = !customOn && c === value.category;
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onPick({ category: c })}
            className={chipClass(on)}
          >
            <span aria-hidden="true" className={`w-6 h-6 rounded-full flex items-center justify-center ${tint}`}>
              <Icon className="w-3.5 h-3.5" strokeWidth={2} />
            </span>
            {name}
          </button>
        );
      })}
      {labels.map(l => (
        <CustomChip
          key={l.id}
          label={l}
          on={l.id === customOn}
          disabled={disabled}
          onPick={() => onPick({ category: l.base, labelId: l.id })}
          onManage={onManage ? () => onManage(l) : undefined}
        />
      ))}
      {onNew && (
        <button
          type="button"
          disabled={disabled}
          onClick={onNew}
          className="snap-start shrink-0 flex items-center gap-1 pl-2.5 pr-3 py-1.5 min-h-[2.75rem] rounded-full border border-dashed border-gray-300 text-sm font-medium whitespace-nowrap text-blue-600 hover:bg-gray-50 disabled:opacity-60"
        >
          <Plus className="w-4 h-4" strokeWidth={2.25} aria-hidden="true" />
          New label
        </button>
      )}
    </div>
  );
};
