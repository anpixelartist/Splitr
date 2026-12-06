import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { EXPENSE_CATEGORIES, LABEL_COLOR_IDS, type CustomLabel, type ExpenseCategory, type LabelColor } from '../types';
import { CATEGORY_LOOK, LABEL_COLORS } from '../lib/categoryLook';
import { EMOJI_CHOICES, LABEL_NAME_MAX, checkLabelName, defaultBase, firstEmoji } from '../lib/customLabels';
import { Sheet } from './Sheet';

type Props = {
  /** Editing this label; absent = making a new one */
  label?: CustomLabel;
  /** The group's labels, to refuse a name that is taken */
  labels: CustomLabel[];
  onCreate: (input: { name: string; emoji: string; color: LabelColor; base: ExpenseCategory }) => Promise<void>;
  onSave: (changes: { name: string; emoji: string; color: LabelColor }) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
};

/** Make, change or delete a custom label (shared by everyone in the group) */
export const LabelFormSheet: React.FC<Props> = ({ label, labels, onCreate, onSave, onDelete, onClose }) => {
  const [name, setName] = useState(label?.name ?? '');
  const [emoji, setEmoji] = useState(label?.emoji ?? EMOJI_CHOICES[0]);
  const [typed, setTyped] = useState('');
  const [color, setColor] = useState<LabelColor>(label?.color ?? 'blue');
  const [base, setBase] = useState<ExpenseCategory>(label?.base ?? 'other');
  // The closest built-in label follows the name until it is chosen by hand
  const [baseTouched, setBaseTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shownBase = !label && !baseTouched ? defaultBase(name) : base;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const checked = checkLabelName(name, labels, label?.id);
    if ('error' in checked) { setError(checked.error); return; }
    setBusy(true);
    try {
      if (label) await onSave({ name: checked.name, emoji, color });
      else await onCreate({ name: checked.name, emoji, color, base: shownBase });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!label) return;
    if (!window.confirm(`Delete the label “${label.name}” for everyone in this group?\n\nExpenses that use it stay, and show the ${CATEGORY_LOOK[label.base].name} label instead.`)) return;
    setBusy(true);
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  };

  // In a portal: this opens from inside the expense form, whose own box would clip it
  return createPortal(
    <Sheet title={label ? 'Edit label' : 'New label'} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={submit} className="px-5 pt-2 pb-2 space-y-4 max-h-[75vh] overflow-y-auto">
        <p className="text-[0.8125rem] text-gray-500">Everyone in the group sees and can use this label.</p>

        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}

        <div>
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className={`w-11 h-11 shrink-0 rounded-xl flex items-center justify-center text-xl ${LABEL_COLORS[color].tint}`}>{emoji}</span>
            <div className="flex-1 min-w-0">
              <label htmlFor="label-name" className="sr-only">Name</label>
              <input
                id="label-name"
                value={name}
                onChange={e => { setName(e.target.value); setError(null); }}
                maxLength={LABEL_NAME_MAX}
                autoFocus
                placeholder="Name, like Pets or Party"
                className="w-full min-h-[2.75rem] px-3 rounded-xl border border-gray-200 bg-surface text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>
        </div>

        <fieldset>
          <legend className="text-sm font-medium text-gray-700 mb-1.5">Emoji</legend>
          <div className="flex flex-wrap gap-1">
            {EMOJI_CHOICES.map(em => (
              <button
                key={em}
                type="button"
                aria-label={em}
                aria-pressed={em === emoji}
                onClick={() => { setEmoji(em); setTyped(''); }}
                className={`w-11 h-11 rounded-xl text-xl flex items-center justify-center ${em === emoji ? 'bg-blue-600/15 ring-2 ring-blue-600' : 'hover:bg-gray-100'}`}
              >{em}</button>
            ))}
          </div>
          <label htmlFor="label-emoji" className="sr-only">Or type an emoji</label>
          <input
            id="label-emoji"
            value={typed}
            onChange={e => {
              setTyped(e.target.value);
              const found = firstEmoji(e.target.value);
              if (found) setEmoji(found);
            }}
            placeholder="Or type another emoji"
            className="mt-2 w-full min-h-[2.75rem] px-3 rounded-xl border border-gray-200 bg-surface text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </fieldset>

        <fieldset>
          <legend className="text-sm font-medium text-gray-700 mb-1.5">Colour</legend>
          <div className="flex flex-wrap gap-1">
            {LABEL_COLOR_IDS.map(c => (
              <button
                key={c}
                type="button"
                aria-label={LABEL_COLORS[c].name}
                aria-pressed={c === color}
                onClick={() => setColor(c)}
                className="w-11 h-11 rounded-full flex items-center justify-center"
              >
                <span className={`w-8 h-8 rounded-full flex items-center justify-center ${LABEL_COLORS[c].tint} ${c === color ? 'ring-2 ring-blue-600' : ''}`}>
                  {c === color && <Check className="w-4 h-4" strokeWidth={3} aria-hidden="true" />}
                </span>
              </button>
            ))}
          </div>
        </fieldset>

        {!label ? (
          <div>
            <label htmlFor="label-base" className="block text-sm font-medium text-gray-700 mb-1">Closest built-in label</label>
            <select
              id="label-base"
              value={shownBase}
              onChange={e => { setBase(e.target.value as ExpenseCategory); setBaseTouched(true); }}
              className="w-full min-h-[2.75rem] px-3 rounded-xl border border-gray-200 bg-surface text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {EXPENSE_CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LOOK[c].name}</option>)}
            </select>
            <p className="mt-1 text-[0.8125rem] text-gray-500">Totals and older versions of the app count these expenses as this.</p>
          </div>
        ) : (
          <p className="text-[0.8125rem] text-gray-500">Counts as {CATEGORY_LOOK[label.base].name} in totals.</p>
        )}

        <div className="flex gap-2 pt-1">
          {label && (
            <button type="button" onClick={() => void remove()} disabled={busy}
              className="min-h-[2.75rem] px-4 rounded-xl font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 disabled:opacity-50">
              Delete
            </button>
          )}
          <button type="button" onClick={onClose} disabled={busy}
            className="min-h-[2.75rem] px-4 rounded-xl font-semibold text-gray-600 hover:bg-gray-100 disabled:opacity-50 ml-auto">
            Cancel
          </button>
          <button type="submit" disabled={busy || !name.trim()}
            className="min-h-[2.75rem] px-5 rounded-xl font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50">
            {label ? 'Save' : 'Add label'}
          </button>
        </div>
      </form>
    </Sheet>,
    document.body,
  );
};
