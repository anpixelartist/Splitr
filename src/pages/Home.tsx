import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Wallet, Plus, HardDrive, AlertTriangle, X, Search, Pin, PinOff, CheckCheck, ChevronRight, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useGroup } from '../context/GroupContext';
import { usePrefs } from '../context/PrefsContext';
import { useToast } from '../context/ToastContext';
import { CreateGroupModal } from '../components/CreateGroupModal';
import { ProfileModal } from '../components/ProfileModal';
import { JoinCodeInput } from '../components/JoinCodeInput';
import { GroupRow, GroupAvatar } from '../components/GroupRow';
import { Sheet } from '../components/Sheet';
import { HomeGlance } from '../components/HomeGlance';
import { HomeEmpty } from '../components/HomeEmpty';
import { glance as glanceOf, greeting, firstName, loadPositions, POSITIONS_CHANGED, type PositionMap } from '../lib/position';
import { groupPeople, memberCount } from '../lib/claims';
import { arrangeGroups, matchesSearch, unreadCount, activityLine, formatWhen } from '../lib/activity';
import { loadGroupUse, groupUseScores } from '../lib/groupUse';
import type { Group } from '../types';

// Claimed participants are the member who claimed them: listed once, not twice
const peopleIn = (group: Group) => {
  const { members, unclaimed } = groupPeople(group);
  return [...members.map(uid => group.memberNames?.[uid] ?? ''), ...unclaimed.map(p => p.name)];
};

const membersText = (group: Group) => {
  const n = memberCount(group);
  return `${n} ${n === 1 ? 'member' : 'members'}`;
};

/** The current time, refreshed every minute so "2:14 pm" turns into "Yesterday" */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const SectionLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 className="px-4 pt-5 pb-1.5 text-[0.8125rem] font-semibold uppercase tracking-wide text-gray-500">{children}</h2>
);

export const Home: React.FC = () => {
  const { user, userName, photoURL, contacts, addContact, isLocalOnly, authError, clearAuthError } = useAuth();
  // The address that failed to load, so a new photo gets its own chance
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const { groups, createGroup, loading } = useGroup();
  const { pinned, seen, togglePin, markSeen } = usePrefs();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const uid = user?.uid;
  const now = useNow();

  const [query, setQuery] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [actionsFor, setActionsFor] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  // Pinned first, then most used. Scores all decay at the same rate, so the
  // order doesn't shift as `now` ticks.
  const scores = useMemo(() => (uid ? groupUseScores(loadGroupUse(uid), now) : {}), [uid, now]);
  const arranged = useMemo(() => arrangeGroups(groups, pinned, scores), [groups, pinned, scores]);
  const pinnedIds = useMemo(() => new Set(arranged.pinned.map(g => g.id)), [arranged]);

  // What each group last showed me (lib/position.ts): read from this device, no Firestore reads
  const [positions, setPositions] = useState<PositionMap>(() => (uid ? loadPositions(uid) : {}));
  useEffect(() => {
    const refresh = () => setPositions(uid ? loadPositions(uid) : {});
    refresh();
    window.addEventListener(POSITIONS_CHANGED, refresh);
    return () => window.removeEventListener(POSITIONS_CHANGED, refresh);
  }, [uid]);
  const glance = useMemo(() => glanceOf(groups, positions), [groups, positions]);
  const hello = firstName(userName);

  const searching = query.trim().length > 0;
  const results = useMemo(
    () => searching ? [...arranged.pinned, ...arranged.rest].filter(g => matchesSearch(g, peopleIn(g), query)) : [],
    [searching, arranged, query],
  );

  const actionsGroup = actionsFor ? groups.find(g => g.id === actionsFor) ?? null : null;

  const handleCreateGroup = async (
    groupName: string,
    participants: { id: string; name: string }[],
    currency: string,
  ) => {
    try {
      const id = await createGroup(groupName, participants, currency);
      setShowCreateModal(false);
      navigate(`/group/${id}`);
    } catch {
      showToast("Couldn't create the group. Please try again.", 'error');
    }
  };

  // Joining goes through the group's invite screen, which asks "Which of
  // these is you?" when the group has name-only members.
  const joinWithCode = (raw: string) => {
    const code = raw.trim().toUpperCase();
    if (!code) return;
    if (isLocalOnly) {
      showToast('Joining groups needs the online version of Splitr.', 'error');
      return;
    }
    setJoinCode('');
    setShowAddSheet(false);
    navigate(`/group/${code}`);
  };

  const row = (group: Group) => (
    <GroupRow
      key={group.id}
      group={group}
      subtitle={activityLine(group, uid) ?? membersText(group)}
      when={group.activity ? formatWhen(group.activity.at, now) : null}
      unread={unreadCount(group, uid, seen)}
      pinned={pinnedIds.has(group.id)}
      onOpen={() => navigate(`/group/${group.id}`)}
      onActions={() => setActionsFor(group.id)}
    />
  );

  const list = (items: Group[]) => (
    <ul className="bg-surface rounded-[1.375rem] overflow-hidden">{items.map(row)}</ul>
  );

  const showEmpty = !loading && groups.length === 0;

  return (
    <div className="max-w-2xl mx-auto px-4 pb-36">

      {/* ── Header: title, profile, search. Stays put while the list scrolls ── */}
      <header className="sticky top-0 z-30 -mx-4 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 bg-[rgb(var(--page)/0.82)] backdrop-blur-xl backdrop-saturate-150">
        <div className="flex items-center justify-between h-12">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[0.55rem] bg-gradient-to-b from-[#2E8BFF] to-blue-600 flex items-center justify-center shadow-sm shadow-blue-600/30">
              <Wallet className="w-[1.125rem] h-[1.125rem] text-white" aria-hidden="true" />
            </div>
            <h1 className="text-[1.75rem] font-bold tracking-tight text-gray-900">Splitr</h1>
          </div>
          <button
            onClick={() => setShowProfile(true)}
            className="flex items-center gap-2 rounded-full hover:opacity-80 transition-opacity"
            title="Profile & contacts"
            aria-label="Profile & contacts"
          >
            <span className="text-sm font-medium text-gray-600 hidden sm:block">{userName}</span>
            {photoURL && photoURL !== failedPhoto ? (
              <img
                src={photoURL}
                alt=""
                width={36}
                height={36}
                className="w-9 h-9 rounded-full object-cover bg-gray-200"
                referrerPolicy="no-referrer"
                onError={() => setFailedPhoto(photoURL)}
              />
            ) : (
              <span className="w-9 h-9 bg-gradient-to-b from-gray-300 to-gray-400 text-white rounded-full flex items-center justify-center font-semibold text-sm select-none">
                {userName.charAt(0).toUpperCase()}
              </span>
            )}
          </button>
        </div>

        {groups.length > 0 && (
          <div className="relative mt-2">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-[1.125rem] h-[1.125rem] text-gray-400 pointer-events-none" aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); } }}
              placeholder="Search groups or people"
              aria-label="Search groups or people"
              enterKeyHint="search"
              autoComplete="off"
              className="w-full h-10 rounded-xl !bg-gray-100 pl-10 pr-10 text-base sm:text-[0.9375rem] text-gray-900 placeholder:text-gray-400 outline-none focus:ring-2 focus:ring-blue-600/60 [&::-webkit-search-cancel-button]:hidden"
            />
            {searching && (
              <button
                type="button"
                onClick={() => { setQuery(''); searchRef.current?.focus(); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-gray-300 text-surface flex items-center justify-center"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" strokeWidth={3} />
              </button>
            )}
          </div>
        )}
      </header>

      {/* ── Notices ── */}
      {authError && (
        <div role="alert" className="anim-fade-in mt-2 flex items-start gap-3 bg-red-50 border border-red-200 rounded-2xl p-3 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="flex-1">{authError}</p>
          <button onClick={clearAuthError} className="p-1 -m-1 rounded hover:bg-red-100" aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {isLocalOnly && (
        <p className="mt-1 mb-1 flex items-center justify-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
          <HardDrive className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Local-only mode: saved in this browser, not shared
        </p>
      )}

      {/* ── Greeting and at-a-glance ── */}
      {groups.length > 0 && !searching && (
        <div className="mt-1">
          <p className="px-1 pb-2.5 text-[0.9375rem] font-medium text-gray-500 truncate">
            {greeting(new Date(now).getHours())}{hello ? `, ${hello}` : ''}
          </p>
          <HomeGlance glance={glance} groupCount={groups.length} onOpenGroup={id => navigate(`/group/${id}`)} />
        </div>
      )}

      {/* ── Groups ── */}
      {loading && groups.length === 0 ? (
        <ul className="mt-3 bg-surface rounded-[1.375rem] overflow-hidden" aria-label="Loading groups">
          {[0, 1, 2].map(i => (
            <li key={i} className="flex items-center gap-3 pl-4 animate-pulse">
              <div className="w-12 h-12 rounded-[0.9rem] bg-gray-100" />
              <div className="flex-1 py-4 pr-4 space-y-2 border-b border-gray-200/70">
                <div className="h-3.5 w-1/2 rounded bg-gray-100" />
                <div className="h-3 w-1/3 rounded bg-gray-100" />
              </div>
            </li>
          ))}
        </ul>
      ) : showEmpty ? (
        <HomeEmpty onCreate={() => setShowCreateModal(true)} onJoin={() => setShowAddSheet(true)} />
      ) : searching ? (
        <section aria-live="polite" className="mt-3">
          {results.length > 0 ? list(results) : (
            <p className="py-12 text-center text-[0.9375rem] text-gray-500">
              No groups match “{query.trim()}”
            </p>
          )}
        </section>
      ) : (
        <>
          {arranged.pinned.length > 0 && (
            <section>
              <SectionLabel>Pinned</SectionLabel>
              {list(arranged.pinned)}
            </section>
          )}
          {arranged.rest.length > 0 && (
            <section className={arranged.pinned.length > 0 ? '' : 'mt-3'}>
              {arranged.pinned.length > 0 && <SectionLabel>Groups</SectionLabel>}
              {list(arranged.rest)}
            </section>
          )}
          {arranged.pinned.length === 0 && groups.length > 1 && (
            <p className="mt-4 text-center text-xs text-gray-400">
              <span className="[@media(hover:hover)]:hidden">Press and hold a group to pin it to the top</span>
              <span className="hidden [@media(hover:hover)]:inline">Right-click a group to pin it to the top</span>
            </p>
          )}
        </>
      )}

      {/* ── New group / join: one button, out of the way of the list ── */}
      {!showEmpty && (
        <div className="fixed inset-x-0 bottom-0 z-40 pointer-events-none">
          <div className="max-w-2xl mx-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex justify-end">
            <button
              onClick={() => setShowAddSheet(true)}
              className="pointer-events-auto h-14 min-w-14 px-4 sm:px-5 rounded-2xl bg-blue-600 text-white font-semibold shadow-lg shadow-blue-600/30 hover:bg-blue-700 active:scale-95 transition-transform flex items-center justify-center gap-2"
              aria-label="New group or join one"
            >
              <Plus className="w-6 h-6" strokeWidth={2.5} aria-hidden="true" />
              <span className="hidden sm:inline">New</span>
            </button>
          </div>
        </div>
      )}

      {/* ── Sheets and modals ── */}
      {showAddSheet && (
        <Sheet title="Add a group" onClose={() => setShowAddSheet(false)}>
          <div className="px-5 pt-3 space-y-5">
            <button
              onClick={() => { setShowAddSheet(false); setShowCreateModal(true); }}
              className="w-full flex items-center gap-3.5 p-3.5 rounded-2xl bg-gray-100 hover:bg-gray-200/70 transition-colors text-left"
            >
              <span className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                <Plus className="w-5 h-5" strokeWidth={2.5} aria-hidden="true" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block font-semibold text-gray-900">New group</span>
                <span className="block text-sm text-gray-500">For a trip, a flat or a dinner</span>
              </span>
              <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
            </button>

            <div>
              <div className="flex items-center gap-2 mb-2.5 px-1">
                <UserPlus className="w-4 h-4 text-gray-500" aria-hidden="true" />
                <p className="text-sm font-semibold text-gray-700">Join with a code</p>
              </div>
              {/* A full code opens the group's invite screen right away; Join is for shorter old codes */}
              <form onSubmit={e => { e.preventDefault(); joinWithCode(joinCode); }} className="space-y-3">
                <JoinCodeInput value={joinCode} onChange={setJoinCode} onComplete={joinWithCode} />
                <button
                  type="submit"
                  disabled={joinCode.length < 4}
                  className="w-full py-3 rounded-full font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 hover:bg-blue-100 transition-colors disabled:opacity-50"
                >
                  Join group
                </button>
              </form>
            </div>
          </div>
        </Sheet>
      )}

      {actionsGroup && (
        <GroupActionsSheet
          group={actionsGroup}
          pinned={pinnedIds.has(actionsGroup.id)}
          unread={unreadCount(actionsGroup, uid, seen)}
          onClose={() => setActionsFor(null)}
          onTogglePin={() => togglePin(actionsGroup.id)}
          onMarkRead={() => { if (actionsGroup.activity) markSeen(actionsGroup.id, actionsGroup.activity.n); }}
          onOpen={() => navigate(`/group/${actionsGroup.id}`)}
        />
      )}

      {showCreateModal && (
        <CreateGroupModal
          contacts={contacts}
          onAddContact={addContact}
          onClose={() => setShowCreateModal(false)}
          onCreate={handleCreateGroup}
        />
      )}

      {showProfile && (
        <ProfileModal onClose={() => setShowProfile(false)} />
      )}
    </div>
  );
};

// ─── What a long press (or right-click) on a group offers ────────────────────

const GroupActionsSheet: React.FC<{
  group: Group;
  pinned: boolean;
  unread: number;
  onClose: () => void;
  onTogglePin: () => void;
  onMarkRead: () => void;
  onOpen: () => void;
}> = ({ group, pinned, unread, onClose, onTogglePin, onMarkRead, onOpen }) => {
  const item = 'w-full flex items-center gap-3 px-4 py-3.5 text-left font-medium text-gray-900 hover:bg-gray-200/60 active:bg-gray-200 transition-colors';
  const then = (action: () => void) => () => { onClose(); action(); };
  return (
    <Sheet title={group.name} showTitle={false} onClose={onClose}>
      <div className="px-5 pt-3 pb-4 flex items-center gap-3">
        <GroupAvatar group={group} size="md" />
        <div className="min-w-0">
          <p className="font-semibold text-gray-900 truncate">{group.name}</p>
          <p className="text-sm text-gray-500">{membersText(group)} · <span className="font-mono">{group.id}</span></p>
        </div>
      </div>
      <div className="mx-4 rounded-2xl bg-gray-100 overflow-hidden divide-y divide-gray-200/80">
        <button className={item} onClick={then(onTogglePin)}>
          {pinned
            ? <PinOff className="w-5 h-5 text-gray-500" aria-hidden="true" />
            : <Pin className="w-5 h-5 text-gray-500 rotate-45" aria-hidden="true" />}
          {pinned ? 'Unpin' : 'Pin to top'}
        </button>
        {unread > 0 && (
          <button className={item} onClick={then(onMarkRead)}>
            <CheckCheck className="w-5 h-5 text-gray-500" aria-hidden="true" />
            Mark as read
          </button>
        )}
        <button className={item} onClick={then(onOpen)}>
          <ChevronRight className="w-5 h-5 text-gray-500" aria-hidden="true" />
          Open group
        </button>
      </div>
    </Sheet>
  );
};
