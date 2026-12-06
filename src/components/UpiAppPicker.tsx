import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { openUpiAppLink, POPULAR_COUNT, rememberUpiApp, searchUpiApps, type UpiApp } from '../lib/upiApps';

/**
 * Pick your UPI app once: Splitr can't see which apps are installed, so the
 * list is every UPI app it knows, most used first, with a search. Tapping one
 * opens it and remembers it for next time.
 */
export const UpiAppPicker: React.FC<{ onPicked: (app: UpiApp) => void; onCancel?: () => void }> = ({ onPicked, onCancel }) => {
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const found = useMemo(() => searchUpiApps(query), [query]);
  const shown = query.trim() || all ? found : found.slice(0, POPULAR_COUNT);
  // It opens below the QR: bring it into view
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, []);

  return (
    <div ref={ref} className="rounded-2xl border border-gray-200 overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-200">
        <Search className="w-4 h-4 text-gray-400 shrink-0" />
        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Your UPI app or bank"
          aria-label="Search UPI apps"
          className="flex-1 min-w-0 bg-transparent outline-none text-base sm:text-sm py-1"
        />
        {onCancel && (
          <button type="button" onClick={onCancel} className="text-sm font-semibold text-blue-600 shrink-0">Cancel</button>
        )}
      </div>
      <ul className="max-h-64 overflow-y-auto divide-y divide-gray-200">
        {shown.map(app => (
          <li key={app.pkg}>
            <a
              href={openUpiAppLink(app)}
              onClick={() => { rememberUpiApp(app); onPicked(app); }}
              className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 active:bg-gray-100"
            >
              <span className="w-8 h-8 rounded-lg bg-gray-100 text-gray-600 flex items-center justify-center text-sm font-bold shrink-0">
                {app.name.charAt(0).toUpperCase()}
              </span>
              <span className="flex-1 text-sm font-medium text-gray-900">{app.name}</span>
              {app.bank && <span className="text-xs text-gray-400">Bank</span>}
              <ChevronRight className="w-4 h-4 text-gray-300 shrink-0" />
            </a>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="px-4 py-3 text-sm text-gray-500">
            Not listed: open your UPI app yourself, then scan the saved QR from the gallery.
          </li>
        )}
      </ul>
      {!query.trim() && !all && found.length > POPULAR_COUNT && (
        <button type="button" onClick={() => setAll(true)} className="w-full py-2.5 text-sm font-semibold text-blue-600 border-t border-gray-200">
          Show all {found.length} apps
        </button>
      )}
    </div>
  );
};
