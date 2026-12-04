import React, { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { GroupPickList } from '../components/GroupPickList';
import { prefillParams, readPrefill } from '../lib/prefill';

/**
 * /add?amount=…&desc=…: choose a group, then Add Expense opens there filled in.
 * Reached from the app icon's "Add expense" shortcut or from a link.
 */
export const AddPicker: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const prefill = useMemo(() => readPrefill(searchParams), [searchParams]);
  const query = prefillParams(prefill).toString();

  return (
    <div className="max-w-md md:max-w-2xl mx-auto p-4 space-y-6">
      <header className="flex items-center gap-3 py-4">
        <button
          onClick={() => navigate('/')}
          className="p-2 -ml-2 rounded-full hover:bg-gray-100 transition-colors"
          aria-label="Back to groups"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-[1.375rem] font-bold tracking-tight">Add expense to…</h1>
          {(prefill.description || prefill.amount) && (
            <p className="text-sm text-gray-500 truncate">
              {[prefill.description, prefill.amount].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      </header>
      <GroupPickList onPick={g => navigate(`/group/${g.id}?${query}`, { replace: true })} />
    </div>
  );
};
