import React, { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Users } from 'lucide-react';
import { useGroup } from '../context/GroupContext';
import { DEFAULT_CURRENCY } from '../lib/money';
import { byRecent, prefillParams, readPrefill } from '../lib/prefill';

/**
 * /add?amount=…&desc=…: choose a group, then Add Expense opens there filled in.
 * Reached from the app icon's "Add expense" shortcut or from a link.
 */
export const AddPicker: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { groups } = useGroup();
  const prefill = useMemo(() => readPrefill(searchParams), [searchParams]);
  const sorted = useMemo(() => byRecent(groups), [groups]);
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

      {sorted.length === 0 ? (
        <div className="bg-surface rounded-3xl py-12 px-6 text-center">
          <div className="w-14 h-14 rounded-2xl bg-gray-100 flex items-center justify-center mx-auto mb-3">
            <Users className="w-7 h-7 text-gray-400" />
          </div>
          <p className="font-semibold text-gray-900">No groups yet</p>
          <p className="text-sm text-gray-500 mt-1">Create or join a group first, then add the expense there.</p>
        </div>
      ) : (
        <div className="bg-surface rounded-3xl overflow-hidden">
          {sorted.map(group => (
            <button
              key={group.id}
              onClick={() => navigate(`/group/${group.id}?${query}`, { replace: true })}
              className="group w-full text-left flex items-center gap-3 pl-4 hover:bg-gray-50 active:bg-gray-100 transition-colors"
            >
              <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white font-semibold shrink-0">
                {group.name.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0 flex items-center gap-3 py-3 pr-3 border-b border-gray-200/70 group-last:border-b-0">
                <div className="flex-1 min-w-0">
                  <h2 className="font-semibold text-gray-900 truncate">{group.name}</h2>
                  <p className="text-sm text-gray-500">{group.currency ?? DEFAULT_CURRENCY}</p>
                </div>
                <ChevronRight className="w-4 h-4 text-gray-300 shrink-0" />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
