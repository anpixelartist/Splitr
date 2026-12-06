import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { db, isFirebaseConfigured } from '../firebase/config';
import {
  collection, query, where, onSnapshot, doc, getDoc, getDocs,
  setDoc, updateDoc, deleteDoc, arrayUnion, writeBatch, runTransaction, deleteField, FieldPath, serverTimestamp, increment, Timestamp,
  type DocumentReference,
} from 'firebase/firestore';
import type { Group, GroupActivity, Expense, SettlementRecord, PaymentStatus, CustomLabel, ExpenseCategory, LabelColor } from '../types';
import { byCreated, canManageLabel, MAX_CUSTOM_LABELS, parseCustomLabel } from '../lib/customLabels';
import { useAuth } from './AuthContext';
import { useLoadingScreen } from '../components/LoadingScreen';
import { useToast } from './ToastContext';
import { calculateBalances, isSettled, validateExpense } from '../lib/settlement';
import { applyClaims, resolveId, groupPeople } from '../lib/claims';
import { initialStatus } from '../lib/payments';
import { ledger } from '../lib/ledger';
import { ListenRetry } from '../lib/listenRetry';
import { isReceiptKey, newReceiptKey } from '../lib/receipts/key';
import { DEFAULT_CURRENCY, currencyDigits } from '../lib/money';
import { readGroup, MAX_ACTIVITY_STEP } from '../lib/activity';
import { v4 as uuidv4 } from 'uuid';
import { normaliseUpiId } from '../lib/upi';
import { markExpenseAdded } from '../lib/prefill';

// ─── Firestore layout ────────────────────────────────────────────────────────
//   groups/{groupId}                      group doc (members, admins, names…)
//   groups/{groupId}/expenses/{id}        expenses
//   groups/{groupId}/labels/{id}          custom labels the group made up (members only)
//   groups/{groupId}/settlements/{id}     recorded settlement payments
//   users/{uid}                           profile + contacts, pinned groups, seen activity (PrefsContext)
// Sub-collections let the security rules restrict reads to group members.

const groupDoc = (gid: string) => doc(db, 'groups', gid);
const expensesCol = (gid: string) => collection(db, 'groups', gid, 'expenses');
// Members' UPI IDs for Pay & split: one doc per member, readable by members only
const payIdsCol = (gid: string) => collection(db, 'groups', gid, 'payIds');
// Group secrets only members can read (groups/{gid}/keys/receipts)
const receiptKeyDoc = (gid: string) => doc(db, 'groups', gid, 'keys', 'receipts');
const labelsCol = (gid: string) => collection(db, 'groups', gid, 'labels');
const settlementsCol = (gid: string) => collection(db, 'groups', gid, 'settlements');

// ─── localStorage helpers ───────────────────────────────────────────────────
// The full store in local-only mode (no Firebase config); otherwise a cache so
// the UI renders instantly before Firestore answers. Keys are scoped per user
// so a shared device never shows one account's data to another.

const lsKey = (k: string) => `splitr_${k}`;

function lsGet<T>(key: string): T[] {
  try { return JSON.parse(localStorage.getItem(lsKey(key)) || '[]'); } catch { return []; }
}
function lsSave(key: string, data: unknown) {
  try { localStorage.setItem(lsKey(key), JSON.stringify(data)); } catch { /* storage full / blocked */ }
}
function lsDel(key: string) {
  try { localStorage.removeItem(lsKey(key)); } catch { /* ignore */ }
}

const groupsLsKey = (uid: string) => `groups_${uid}`;
const expensesLsKey = (uid: string, groupId: string) => `expenses_${uid}_${groupId}`;
const labelsLsKey = (uid: string, groupId: string) => `labels_${uid}_${groupId}`;
const settlementsLsKey = (uid: string, groupId: string) => `settlements_${uid}_${groupId}`;

// Older versions stored expenses/settlements under unscoped keys. Move them
// over the first time a group is opened so local-only data isn't lost.
function lsGetMigrating<T>(scopedKey: string, legacyKey: string): T[] {
  try {
    if (localStorage.getItem(lsKey(scopedKey)) === null && localStorage.getItem(lsKey(legacyKey)) !== null) {
      const legacy = lsGet<T>(legacyKey);
      lsSave(scopedKey, legacy);
      lsDel(legacyKey);
      return legacy;
    }
  } catch { /* storage blocked */ }
  return lsGet<T>(scopedKey);
}

// Server timestamps arrive as Firestore Timestamps (or null while a local
// write is pending); keep plain milliseconds in state and localStorage.
const toMillis = (v: unknown): number | undefined =>
  v && typeof (v as { toMillis?: unknown }).toMillis === 'function'
    ? (v as { toMillis: () => number }).toMillis()
    : typeof v === 'number' ? v : undefined;

const readSettlement = (data: Record<string, unknown>, id: string): SettlementRecord => ({
  ...(data as unknown as SettlementRecord),
  id,
  recordedAt: toMillis(data.recordedAt),
  decidedAt: toMillis(data.decidedAt),
});

const readExpense = (data: Record<string, unknown>, id: string): Expense => ({
  ...(data as unknown as Expense),
  id,
  editedAt: toMillis(data.editedAt),
});

// A deleted expense stays hidden this long before the delete is sent, so it
// can be undone (re-creating it afterwards would break the create rules).
export const DELETE_UNDO_MS = 5000;

const byNewest = (a: { createdAt: string }, b: { createdAt: string }) =>
  new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();

// ─── Group code generation ───────────────────────────────────────────────────
// 6 chars from a 31-symbol alphabet without look-alikes (0/O, 1/I/L) ≈ 887M codes.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;

// How long the first load waits for the server before showing what it has
const GROUPS_WAIT_MS = 15_000;

const randomGroupCode = () => {
  const bytes = new Uint8Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
};

// The longest name firestore.rules accept in a group's memberNames
const nameInGroup = (name: string) => name.slice(0, 100);

// ─── Admin helpers ───────────────────────────────────────────────────────────

const adminsOf = (group: Group): string[] =>
  group.admins && group.admins.length > 0
    ? group.admins
    : group.createdBy ? [group.createdBy] : []; // backward compat: creator is admin on old groups

const resolveIsAdmin = (group: Group | null, uid: string | undefined): boolean =>
  !!group && !!uid && adminsOf(group).includes(uid);

// ─── Context types ───────────────────────────────────────────────────────────

export type GroupStatus = 'idle' | 'loading' | 'ready' | 'not-found';
// 'claim-taken': the name they picked was claimed by someone else first
export type JoinResult = 'joined' | 'not-found' | 'offline' | 'unavailable' | 'claim-taken' | 'error';

interface GroupContextType {
  groups: Group[];
  currentGroup: Group | null;
  currentGroupStatus: GroupStatus;
  setCurrentGroupId: (id: string | null) => void;
  expenses: Expense[];
  /** The group's custom labels, oldest first */
  labels: CustomLabel[];
  settlementRecords: SettlementRecord[];
  loading: boolean;
  /** The server has answered for this account's groups (not just the local cache) */
  groupsFromServer: boolean;
  isAdmin: boolean;
  isMember: boolean;
  createGroup: (name: string, participants?: { id: string; name: string }[], currency?: string) => Promise<string>;
  /** Joins by code; `claimId` = the name-only participant this person says they are. */
  joinGroup: (groupId: string, claimId?: string) => Promise<JoinResult>;
  /** For a member who joined as a new person: "that placeholder was me". */
  claimParticipant: (participantId: string) => Promise<void>;
  /** Admins: undo a wrong claim. */
  unlinkClaim: (participantId: string) => Promise<void>;
  addExpense: (expense: Omit<Expense, 'id' | 'createdAt' | 'createdBy'>) => Promise<void>;
  /** This group's key for hashing shared receipts (lib/receipts/key.ts); undefined offline or local-only */
  receiptKey: () => Promise<string | undefined>;
  /** The person who added it, or an admin. Keeps its date and position. */
  updateExpense: (id: string, changes: Pick<Expense, 'description' | 'amount' | 'paidBy' | 'splits'> & Partial<Pick<Expense, 'split' | 'category' | 'categorySource' | 'labelId'>>) => Promise<void>;
  /** Any member. Throws a readable message when the name is taken or the group has too many. Returns the new label's id. */
  createLabel: (input: { name: string; emoji: string; color: LabelColor; base: ExpenseCategory }) => Promise<string>;
  /** Its creator or an admin */
  updateLabel: (id: string, changes: { name: string; emoji: string; color: LabelColor }) => Promise<void>;
  /** Its creator or an admin. Expenses keep their built-in label and show that. */
  deleteLabel: (id: string) => Promise<void>;
  /** Hides it now and deletes it after DELETE_UNDO_MS unless undone. */
  deleteExpense: (id: string) => Promise<void>;
  undoDeleteExpense: (id: string) => void;
  recordSettlements: (transactions: { from: string; to: string; amount: number }[]) => Promise<void>;
  /** Confirm, reject or undo a recorded payment (who may do what: lib/payments.ts). */
  decidePayment: (id: string, status: PaymentStatus) => Promise<void>;
  promoteToAdmin: (uid: string) => Promise<void>;
  demoteAdmin: (uid: string) => Promise<void>;
  deleteGroup: () => Promise<void>;
  /** Resolves false (and does nothing) while the user still owes or is owed money. */
  leaveGroup: () => Promise<boolean>;
  getUsersInGroup: () => { id: string; name: string }[];
  /** Name for any uid/participant id, including members who have left. */
  getMemberName: (id: string) => string;
  /** UPI IDs that members of the current group chose to share, by uid */
  payIds: Record<string, string>;
  /** When each member's UPI ID last changed (ms, server time), for the "changed recently" warning */
  payIdChangedAt: Record<string, number>;
}

const GroupContext = createContext<GroupContextType>({
  groups: [], currentGroup: null, currentGroupStatus: 'idle', setCurrentGroupId: () => {},
  expenses: [], labels: [], settlementRecords: [], loading: true, groupsFromServer: false, isAdmin: false, isMember: false,
  payIds: {},
  payIdChangedAt: {},
  createGroup: async () => '',
  joinGroup: async () => 'error',
  claimParticipant: async () => {},
  unlinkClaim: async () => {},
  addExpense: async () => {},
  receiptKey: async () => undefined,
  updateExpense: async () => {},
  createLabel: async () => '',
  updateLabel: async () => {},
  deleteLabel: async () => {},
  deleteExpense: async () => {},
  undoDeleteExpense: () => {},
  recordSettlements: async () => {},
  decidePayment: async () => {},
  promoteToAdmin: async () => {},
  demoteAdmin: async () => {},
  deleteGroup: async () => {},
  leaveGroup: async () => false,
  getUsersInGroup: () => [],
  getMemberName: () => 'Unknown',
});

// eslint-disable-next-line react/only-export-components
export const useGroup = () => useContext(GroupContext);

// ─── Provider ────────────────────────────────────────────────────────────────

export const GroupProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, userName, hasDefaultName, updateUserName, upiId, upiIdChangedAt, accountSwitch } = useAuth();
  const { showToast } = useToast();
  const uid = user?.uid;

  const [groups, setGroups] = useState<Group[]>([]);
  const [currentGroupId, setCurrentGroupId] = useState<string | null>(null);
  const [currentGroup, setCurrentGroup] = useState<Group | null>(null);
  const [currentGroupStatus, setCurrentGroupStatus] = useState<GroupStatus>('idle');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [labels, setLabels] = useState<CustomLabel[]>([]);
  const [settlementRecords, setSettlementRecords] = useState<SettlementRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Ref keeps up-to-date groups value accessible inside snapshot callbacks
  // without adding `groups` to effect deps (which would recreate subscriptions)
  const groupsRef = useRef<Group[]>([]);
  useEffect(() => { groupsRef.current = groups; }, [groups]);

  // True once the server has confirmed my membership (no pending local write).
  // Subscribing to expenses earlier gets rejected by the security rules, e.g.
  // right after creating a group that hasn't uploaded yet, or mid-join.
  const [membershipSynced, setMembershipSynced] = useState(false);
  // Bumped to re-subscribe after a listener was rejected
  const [listenerRetry, setListenerRetry] = useState(0);

  // Everything below reads expenses and payments with claimed placeholders
  // resolved to the member who claimed them (see lib/claims.ts).
  const resolved = useMemo(
    () => applyClaims(expenses, settlementRecords, currentGroup?.claims),
    [expenses, settlementRecords, currentGroup?.claims],
  );

  const isAdmin = resolveIsAdmin(currentGroup, uid);
  const isMember = !!currentGroup && !!uid && currentGroup.members.includes(uid);
  const canListen = isMember && (!isFirebaseConfigured || membershipSynced);

  // Background Firestore write. Local state is already updated (optimistic UI);
  // writes never block because offline writes only resolve once the server
  // acknowledges them. A rejected write (e.g. permission denied) is reported.
  const remote = useCallback((write: () => Promise<unknown>, what: string) => {
    if (!isFirebaseConfigured) return;
    write().catch((err) => {
      console.error(`[Splitr] Failed to ${what}`, err);
      showToast(`Couldn't ${what}. Please try again.`, 'error');
    });
  }, [showToast]);

  const saveGroupsLocal = (next: Group[]) => {
    groupsRef.current = next;
    if (uid) lsSave(groupsLsKey(uid), next);
  };

  // ── Listen for user's groups ──────────────────────────────────────────────
  // Right after switching accounts the first listen can be refused while
  // Firestore catches up with the new sign-in: retry it (1 s, 2 s, 4 s…)
  // instead of leaving Home empty until a restart. groupsFromServer says the
  // server has answered for this account (AccountSwitchScene waits for it).
  const [groupsFromServer, setGroupsFromServer] = useState(false);
  // Bumped to listen again: always a new value, so React never skips it
  const [groupsRetry, setGroupsRetry] = useState(0);
  const groupsListenRetry = useRef(new ListenRetry());
  useEffect(() => {
    const attempt = groupsListenRetry.current.attemptFor(uid ?? null);
    // Always reset on account change so one user never sees another's groups
    if (!uid) {
      setGroups([]);
      groupsRef.current = [];
      setLoading(false);
      setGroupsFromServer(false);
      return;
    }

    if (attempt === 0) {
      const saved = lsGet<Group>(groupsLsKey(uid));
      setGroups(saved);
      groupsRef.current = saved;
      setLoading(saved.length === 0 && isFirebaseConfigured);
      setGroupsFromServer(false);
    }

    if (!isFirebaseConfigured) return;

    // Until the server has answered once, there's nothing to show yet: say so
    // (the loader) instead of showing "No groups yet" and then the groups
    // popping in. Offline, or if the server takes too long, stop waiting.
    let waiting = groupsRef.current.length === 0;
    const stopWaiting = () => { waiting = false; setLoading(false); };
    const giveUp = setTimeout(stopWaiting, GROUPS_WAIT_MS);
    const onOffline = () => { if (waiting) stopWaiting(); };
    window.addEventListener('offline', onOffline);
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const q = query(collection(db, 'groups'), where('members', 'array-contains', uid));
    const unsub = onSnapshot(
      q,
      // Metadata changes too, so the server's first answer arrives even when
      // it only confirms what the cache said (e.g. "no groups at all")
      { includeMetadataChanges: true },
      (snapshot) => {
        // An empty answer from the local cache just means "not synced yet":
        // keep the localStorage seed and keep waiting, unless offline.
        if (snapshot.empty && snapshot.metadata.fromCache) {
          if (waiting && !navigator.onLine) stopWaiting();
          return;
        }
        groupsListenRetry.current.answered(!snapshot.metadata.fromCache);
        if (!snapshot.metadata.fromCache) setGroupsFromServer(true);
        // Nothing changed but the metadata, and we're not waiting on it
        if (!waiting && snapshot.docChanges().length === 0) return;
        const data = snapshot.docs.map(d => readGroup(d.data({ serverTimestamps: 'estimate' }), d.id));
        setGroups(data);
        groupsRef.current = data;
        lsSave(groupsLsKey(uid), data);
        stopWaiting();
      },
      (err) => {
        console.error('[Splitr] groups listener failed', err);
        const delay = groupsListenRetry.current.failed();
        if (delay === null) stopWaiting();
        else retryTimer = setTimeout(() => setGroupsRetry(n => n + 1), delay);
      },
    );
    return () => {
      unsub();
      clearTimeout(giveUp);
      clearTimeout(retryTimer);
      window.removeEventListener('offline', onOffline);
    };
  }, [uid, groupsRetry]);

  // The first load on this device (nothing saved yet) shows the app's loader,
  // except while AccountSwitchScene is telling that story itself
  useLoadingScreen(!!uid && loading && groups.length === 0 && !accountSwitch, 'Loading your groups');

  // ── Listen for the current group doc ──────────────────────────────────────
  useEffect(() => {
    setMembershipSynced(false);
    setListenerRetry(0);
    if (!currentGroupId) {
      setCurrentGroup(null);
      setCurrentGroupStatus('idle');
      return;
    }

    // Seed from local state so GroupDetails renders immediately
    const localGroup = groupsRef.current.find(g => g.id === currentGroupId) ?? null;
    setCurrentGroup(localGroup);
    setCurrentGroupStatus(localGroup ? 'ready' : isFirebaseConfigured ? 'loading' : 'not-found');

    if (!isFirebaseConfigured) return;

    return onSnapshot(
      groupDoc(currentGroupId),
      { includeMetadataChanges: true }, // so we hear when a pending write is acknowledged
      (docSnap) => {
        if (docSnap.exists()) {
          const g = readGroup(docSnap.data({ serverTimestamps: 'estimate' }), docSnap.id);
          setCurrentGroup(g);
          setCurrentGroupStatus('ready');
          setMembershipSynced(!!uid && g.members.includes(uid) && !docSnap.metadata.hasPendingWrites);
        } else if (!docSnap.metadata.fromCache) {
          // The server says it doesn't exist (wrong code, or deleted)
          setCurrentGroup(null);
          setCurrentGroupStatus('not-found');
        }
      },
      (err) => {
        console.error('[Splitr] group listener failed', err);
        if (!localGroup) setCurrentGroupStatus('not-found');
      },
    );
  }, [currentGroupId, uid]);

  // ── Seed expenses + settlements from the local cache (members only) ────────
  useEffect(() => {
    if (!currentGroupId || !uid || !isMember) {
      setExpenses([]);
      setSettlementRecords([]);
      setLabels([]);
      return;
    }
    const gid = currentGroupId;
    setLabels(lsGet<CustomLabel>(labelsLsKey(uid, gid)));
    setExpenses(lsGetMigrating<Expense>(expensesLsKey(uid, gid), `expenses_${gid}`));
    setSettlementRecords(lsGetMigrating<SettlementRecord>(settlementsLsKey(uid, gid), `settlements_${gid}`));
  }, [currentGroupId, uid, isMember]);

  // ── Listen for expenses + settlements once membership is confirmed ─────────
  useEffect(() => {
    if (!isFirebaseConfigured || !currentGroupId || !uid || !canListen) return;
    const gid = currentGroupId;

    // A rejected listener is dead; try again a few times (e.g. the rules saw a
    // membership change a moment before it landed).
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const onListenError = (what: string) => (err: unknown) => {
      console.error(`[Splitr] ${what} listener failed`, err);
      if (listenerRetry < 3 && !retryTimer) {
        retryTimer = setTimeout(() => setListenerRetry(n => n + 1), 1500 * (listenerRetry + 1));
      }
    };

    const expUnsub = onSnapshot(
      expensesCol(gid),
      (snapshot) => {
        if (snapshot.empty && snapshot.metadata.fromCache) return;
        const data = snapshot.docs
          .map(d => readExpense(d.data({ serverTimestamps: 'estimate' }), d.id))
          .filter(e => !pendingDeletes.current.has(e.id)); // waiting out the Undo window
        data.sort(byNewest);
        setExpenses(data);
        lsSave(expensesLsKey(uid, gid), data);
      },
      onListenError('expenses'),
    );

    const settUnsub = onSnapshot(
      settlementsCol(gid),
      (snapshot) => {
        if (snapshot.empty && snapshot.metadata.fromCache) return;
        const data = snapshot.docs.map(d => readSettlement(d.data({ serverTimestamps: 'estimate' }), d.id));
        data.sort(byNewest);
        setSettlementRecords(data);
        lsSave(settlementsLsKey(uid, gid), data);
      },
      onListenError('settlements'),
    );

    return () => {
      clearTimeout(retryTimer);
      expUnsub();
      settUnsub();
    };
  }, [currentGroupId, uid, canListen, listenerRetry]);

  // ── Custom labels ──────────────────────────────────────────────────────────
  // Its own retry, so a failing labels listener (say, rules not updated yet)
  // never restarts the expense and payment listeners.
  const [labelsRetry, setLabelsRetry] = useState(0);
  useEffect(() => {
    if (!isFirebaseConfigured || !currentGroupId || !uid || !canListen) return;
    const gid = currentGroupId;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const unsub = onSnapshot(
      labelsCol(gid),
      (snapshot) => {
        if (snapshot.empty && snapshot.metadata.fromCache) return;
        const data = snapshot.docs
          .map(d => parseCustomLabel(d.data(), d.id, toMillis(d.data({ serverTimestamps: 'estimate' }).createdAt)))
          .filter((l): l is CustomLabel => !!l)
          .sort(byCreated);
        setLabels(data);
        lsSave(labelsLsKey(uid, gid), data);
      },
      (err) => {
        console.error('[Splitr] labels listener failed', err);
        if (labelsRetry < 3) retryTimer = setTimeout(() => setLabelsRetry(n => n + 1), 3000 * (labelsRetry + 1));
      },
    );
    return () => { clearTimeout(retryTimer); unsub(); };
  }, [currentGroupId, uid, canListen, labelsRetry]);

  // ── Members' UPI IDs (Pay & split) ─────────────────────────────────────────
  const [payIds, setPayIds] = useState<Record<string, string>>({});
  const [payIdChangedAt, setPayIdChangedAt] = useState<Record<string, number>>({});
  const [payIdsLoaded, setPayIdsLoaded] = useState(false);
  useEffect(() => {
    setPayIds({});
    setPayIdChangedAt({});
    setPayIdsLoaded(false);
    if (!isFirebaseConfigured || !currentGroupId || !uid || !canListen) return;
    // With metadata changes: when the cached list and the server's are both
    // empty, this is the only way to hear that the server has answered
    return onSnapshot(payIdsCol(currentGroupId), { includeMetadataChanges: true }, snap => {
      const next: Record<string, string> = {};
      const changed: Record<string, number> = {};
      for (const d of snap.docs) {
        const id = normaliseUpiId(String(d.data().upiId ?? ''));
        if (!id) continue;
        next[d.id] = id;
        const at = d.data().changedAt;
        if (at instanceof Timestamp) changed[d.id] = at.toMillis();
      }
      setPayIds(next);
      setPayIdChangedAt(changed);
      if (!snap.metadata.fromCache) setPayIdsLoaded(true);
    }, () => { /* not readable yet: no Pay buttons */ });
  }, [currentGroupId, uid, canListen]);

  // Share my UPI ID (from my private profile) with the group I'm looking at,
  // or take it back when I've removed it. The copy carries the profile's
  // change time exactly: firestore.rules accept nothing else.
  const payIdSyncs = useRef(new Set<string>());
  useEffect(() => {
    if (!payIdsLoaded || !currentGroupId || !uid || upiId === null) return;
    const changedMs = upiIdChangedAt?.toMillis();
    if ((payIds[uid] ?? '') === upiId && payIdChangedAt[uid] === changedMs) return;
    const attempt = `${currentGroupId}:${upiId}:${changedMs ?? ''}`;
    if (payIdSyncs.current.has(attempt)) return; // don't retry-loop on failure
    payIdSyncs.current.add(attempt);
    const ref = doc(payIdsCol(currentGroupId), uid);
    (upiId ? setDoc(ref, { upiId, ...(upiIdChangedAt ? { changedAt: upiIdChangedAt } : {}) }) : deleteDoc(ref)).catch(() => {});
  }, [payIdsLoaded, payIds, payIdChangedAt, currentGroupId, uid, upiId, upiIdChangedAt]);

  // ── Keep my display name current in every group I'm in ────────────────────
  // Each group caches member names; this fixes them up after a rename.
  const nameSyncAttempts = useRef(new Set<string>());
  useEffect(() => {
    if (!isFirebaseConfigured || !uid || !userName) return;
    for (const g of groups) {
      const name = nameInGroup(userName);
      if (!g.members.includes(uid) || g.memberNames?.[uid] === name) continue;
      const attempt = `${g.id}:${name}`;
      if (nameSyncAttempts.current.has(attempt)) continue; // don't retry-loop on failure
      nameSyncAttempts.current.add(attempt);
      updateDoc(groupDoc(g.id), { [`memberNames.${uid}`]: name }).catch(() => {});
    }
  }, [groups, uid, userName]);

  // ── Older groups: list the name-only participants' ids ────────────────────
  // firestore.rules use `participantIds` to tell placeholders from everyone
  // else. Groups created before it existed get it from the first admin who
  // opens the app. Only admins may write it.
  const participantIdSyncs = useRef(new Set<string>());
  useEffect(() => {
    if (!isFirebaseConfigured || !uid) return;
    for (const g of groups) {
      if (g.participantIds || !adminsOf(g).includes(uid) || !g.members.includes(uid)) continue;
      if (participantIdSyncs.current.has(g.id)) continue; // once per session
      participantIdSyncs.current.add(g.id);
      const participantIds = (g.participants ?? []).map(p => p.id);
      updateDoc(groupDoc(g.id), { participantIds }).catch(() => {});
    }
  }, [groups, uid]);

  // ── Helpers ───────────────────────────────────────────────────────────────

  // Apply a group update to all local state and localStorage immediately
  const updateGroupLocally = (updated: Group) => {
    setCurrentGroup(updated);
    setGroups(prev => {
      const next = prev.map(g => g.id === updated.id ? updated : g);
      saveGroupsLocal(next);
      return next;
    });
  };

  const removeGroupLocally = (gid: string) => {
    if (uid) {
      lsDel(expensesLsKey(uid, gid));
      lsDel(settlementsLsKey(uid, gid));
      lsDel(labelsLsKey(uid, gid));
    }
    setGroups(prev => {
      const next = prev.filter(g => g.id !== gid);
      saveGroupsLocal(next);
      return next;
    });
    setExpenses([]);
    setLabels([]);
    setSettlementRecords([]);
    setCurrentGroup(null);
  };

  // Something new in a group: bump its activity counter so other members see
  // an unread badge (lib/activity.ts). Best effort: the expense or payment is
  // already saved, so a failure here only costs a badge and is not reported.
  const bumpActivity = (gid: string, kind: GroupActivity['kind'], count: number) => {
    if (!uid || count < 1) return;
    const step = Math.min(count, MAX_ACTIVITY_STEP);
    const bump = (g: Group): Group => g.id !== gid ? g : {
      ...g, activity: { n: (g.activity?.n ?? 0) + step, at: Date.now(), by: uid, kind },
    };
    setCurrentGroup(prev => prev && bump(prev));
    setGroups(prev => {
      const next = prev.map(bump);
      saveGroupsLocal(next);
      return next;
    });
    if (!isFirebaseConfigured) return;
    updateDoc(groupDoc(gid), {
      'activity.n': increment(step),
      'activity.at': serverTimestamp(),
      'activity.by': uid,
      'activity.kind': kind,
    }).catch(err => console.warn('[Splitr] Could not update group activity', err));
  };

  // Deletes a group with all its expenses and settlements. Queries the server
  // so nothing is orphaned; falls back to what's loaded locally when offline.
  const purgeGroup = async (gid: string, knownExpenses: Expense[], knownSettlements: SettlementRecord[]) => {
    let refs: DocumentReference[];
    try {
      const [exp, sett, pay, lab] = await Promise.all([
        getDocs(expensesCol(gid)), getDocs(settlementsCol(gid)), getDocs(payIdsCol(gid)),
        getDocs(labelsCol(gid)).catch(() => undefined), // older rules: no labels to delete
      ]);
      refs = [
        ...exp.docs.map(d => d.ref), ...sett.docs.map(d => d.ref), ...pay.docs.map(d => d.ref),
        ...(lab?.docs.map(d => d.ref) ?? []), receiptKeyDoc(gid),
      ];
    } catch {
      refs = [
        ...knownExpenses.map(e => doc(expensesCol(gid), e.id)),
        ...knownSettlements.map(s => doc(settlementsCol(gid), s.id)),
      ];
    }
    // Batches hold up to 500 writes; the group doc goes last so the security
    // rules can still see the group while its children are being deleted.
    const all = [...refs, groupDoc(gid)];
    for (let i = 0; i < all.length; i += 450) {
      const batch = writeBatch(db);
      all.slice(i, i + 450).forEach(ref => batch.delete(ref));
      await batch.commit();
    }
  };

  // ── CRUD — all use optimistic updates ────────────────────────────────────
  //
  // Pattern for every write:
  //   1. Update local state + localStorage IMMEDIATELY (instant UI, works offline)
  //   2. Sync to Firestore in the background via remote(), which reports failures

  const createGroup = async (
    name: string,
    participants: { id: string; name: string }[] = [],
    currency: string = DEFAULT_CURRENCY,
  ): Promise<string> => {
    if (!user) throw new Error('Must be logged in');

    // Avoid codes that are already taken. Offline we can't check, but the
    // security rules reject overwriting an existing group anyway.
    let groupId = randomGroupCode();
    if (isFirebaseConfigured && navigator.onLine) {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          if (!(await getDoc(groupDoc(groupId))).exists()) break;
        } catch {
          break;
        }
        groupId = randomGroupCode();
      }
    }

    const newGroup: Group = {
      id: groupId, name,
      members: [user.uid],
      participants,
      participantIds: participants.map(p => p.id),
      createdBy: user.uid,
      admins: [user.uid],
      memberNames: { [user.uid]: nameInGroup(userName) },
      currency,
      createdAt: new Date().toISOString(),
    };

    // 1. Instant local update
    const updated = [...groupsRef.current, newGroup];
    setGroups(updated);
    saveGroupsLocal(updated);

    // 2. Background Firebase sync
    remote(() => setDoc(groupDoc(groupId), newGroup), 'create the group');

    return groupId;
  };

  // A claimed placeholder's name becomes the joiner's name if they haven't
  // chosen one yet ("User a1b2" → "Priya").
  const nameAfterClaim = (group: Group | null, participantId: string) => {
    const name = group?.participants?.find(p => p.id === participantId)?.name;
    return name && hasDefaultName ? name : userName;
  };
  const adoptParticipantName = (group: Group | null, participantId: string) => {
    const name = nameAfterClaim(group, participantId);
    if (name !== userName) updateUserName(name);
    return name;
  };

  const joinGroup = async (rawCode: string, claimId?: string): Promise<JoinResult> => {
    if (!user) return 'error';
    const groupId = rawCode.trim().toUpperCase();
    if (!groupId) return 'not-found';
    if (!isFirebaseConfigured) return 'unavailable';
    if (groupsRef.current.some(g => g.id === groupId)) return 'joined';
    if (!navigator.onLine) return 'offline';

    try {
      // A transaction re-reads the group if it changes underneath us, so a
      // claim made by someone else a moment ago is seen, not overwritten.
      let claimedFrom: Group | null = null;
      const result = await runTransaction(db, async tx => {
        const snap = await tx.get(groupDoc(groupId));
        if (!snap.exists()) return 'not-found' as const;
        const group = { ...snap.data(), id: snap.id } as Group;
        if (group.members?.includes(user.uid)) return 'joined' as const;
        if (claimId) {
          // They said "that's me": never fall back to joining as a new person,
          // or the group would count them twice.
          if (!group.participants?.some(p => p.id === claimId)) return 'claim-taken' as const;
          const owner = group.claims?.[claimId];
          if (owner && owner !== user.uid) return 'claim-taken' as const;
        }
        // Someone who left and is coming back keeps their earlier claim: they are
        // recognised as that person already, so no new claim is written (the
        // rules allow one claim per member, and re-writing the same one is refused).
        const writeClaim = !!claimId && !Object.values(group.claims ?? {}).includes(user.uid);
        const name = nameInGroup(writeClaim ? nameAfterClaim(group, claimId) : userName);
        claimedFrom = writeClaim ? group : null;
        // Add member uid + store display name so others can show our name without Firestore reads.
        // FieldPath: participant ids are UUIDs, which aren't safe in a dotted string path.
        tx.update(groupDoc(groupId),
          'members', arrayUnion(user.uid),
          new FieldPath('memberNames', user.uid), name,
          ...(writeClaim ? [new FieldPath('claims', claimId), user.uid] : []),
        );
        return 'joined' as const;
      });
      // Only after the write went through (a transaction may run more than once)
      if (result === 'joined' && claimId && claimedFrom) adoptParticipantName(claimedFrom, claimId);
      return result;
    } catch (err) {
      console.error('[Splitr] join failed', err);
      return navigator.onLine ? 'error' : 'offline';
    }
  };

  // The group's receipt key: read it, or make it if this is the first shared
  // receipt here. Two members making one at once is fine: the rules let only
  // the first be created, and the other reads it back.
  const receiptKey = async (): Promise<string | undefined> => {
    if (!currentGroupId || !uid || !isFirebaseConfigured) return undefined;
    const ref = receiptKeyDoc(currentGroupId);
    try {
      const found = (await getDoc(ref)).data()?.key;
      if (isReceiptKey(found)) return found;
      const key = newReceiptKey();
      try {
        await setDoc(ref, { key });
        return key;
      } catch {
        const again = (await getDoc(ref)).data()?.key;
        return isReceiptKey(again) ? again : undefined;
      }
    } catch {
      return undefined; // offline: the expense is saved without its receipt check
    }
  };

  const addExpense = async (expenseData: Omit<Expense, 'id' | 'createdAt' | 'createdBy'>) => {
    if (!currentGroupId || !uid) return;
    const gid = currentGroupId;

    // Refuse to write an expense that would create or destroy money
    const problem = validateExpense(expenseData, getUsersInGroup().map(u => u.id), currencyDigits(currentGroup?.currency ?? DEFAULT_CURRENCY));
    if (problem) throw new Error(problem);

    const newExpense: Expense = {
      ...expenseData,
      id: uuidv4(),
      createdBy: uid,
      createdAt: new Date().toISOString(),
    };

    // 1. Instant local update
    setExpenses(prev => {
      const updated = [newExpense, ...prev];
      lsSave(expensesLsKey(uid, gid), updated);
      return updated;
    });

    // 2. Background Firebase sync
    remote(() => setDoc(doc(expensesCol(gid), newExpense.id), newExpense), 'save the expense');
    bumpActivity(gid, 'expense', 1);
    // The group picker lists the groups you add to most first
    markExpenseAdded(gid);
  };

  const recordSettlements = async (
    transactions: { from: string; to: string; amount: number }[],
  ) => {
    if (!currentGroupId || !uid) return;
    const gid = currentGroupId;

    const now = new Date().toISOString();
    const roster = currentGroup ?? { members: [] };
    const newRecords: SettlementRecord[] = transactions.map(t => ({
      id: uuidv4(),
      groupId: gid,
      from: t.from,
      to: t.to,
      amount: t.amount,
      recordedBy: uid,
      createdAt: now,
      status: initialStatus(uid, t.to, roster),
      recordedAt: Date.now(), // replaced by the server's time on write
    }));

    // 1. Instant local update
    setSettlementRecords(prev => {
      const updated = [...newRecords, ...prev];
      lsSave(settlementsLsKey(uid, gid), updated);
      return updated;
    });

    // 2. Background Firebase sync (one atomic batch)
    remote(() => {
      const batch = writeBatch(db);
      newRecords.forEach(r => batch.set(doc(settlementsCol(gid), r.id), { ...r, recordedAt: serverTimestamp() }));
      return batch.commit();
    }, 'record the settlement');
    bumpActivity(gid, 'payment', newRecords.length);
  };

  const decidePayment = async (id: string, status: PaymentStatus) => {
    if (!currentGroupId || !uid) return;
    const gid = currentGroupId;
    setSettlementRecords(prev => {
      const updated = prev.map(r => r.id === id ? { ...r, status, decidedBy: uid, decidedAt: Date.now() } : r);
      lsSave(settlementsLsKey(uid, gid), updated);
      return updated;
    });
    const what = status === 'confirmed' ? 'confirm the payment' : status === 'rejected' ? 'reject the payment' : 'undo the payment';
    remote(() => updateDoc(doc(settlementsCol(gid), id), { status, decidedBy: uid, decidedAt: serverTimestamp() }), what);
  };

  const updateExpense = async (
    id: string,
    changes: Pick<Expense, 'description' | 'amount' | 'paidBy' | 'splits' | 'split' | 'category' | 'categorySource' | 'labelId'>,
  ) => {
    if (!currentGroupId || !uid) return;
    const gid = currentGroupId;
    const existing = expenses.find(e => e.id === id);
    if (!existing || (existing.createdBy !== uid && !isAdmin)) throw new Error('Only the person who added this expense or an admin can edit it.');
    const problem = validateExpense(changes, getUsersInGroup().map(u => u.id), currencyDigits(currentGroup?.currency ?? DEFAULT_CURRENCY));
    if (problem) throw new Error(problem);

    const editedAt = Date.now();
    setExpenses(prev => {
      const updated = prev.map(e => {
        if (e.id !== id) return e;
        const next: Expense = { ...e, ...changes, editedBy: uid, editedAt };
        if (!changes.labelId) delete next.labelId; // a built-in label was picked
        return next;
      });
      lsSave(expensesLsKey(uid, gid), updated);
      return updated;
    });
    remote(() => updateDoc(doc(expensesCol(gid), id), {
      ...changes, editedBy: uid, editedAt: serverTimestamp(),
      ...(!changes.labelId && existing.labelId ? { labelId: deleteField() } : {}),
    }), 'save your changes');
  };

  // ── Custom labels ────────────────────────────────────────────────────────
  const saveLabelsLocal = (gid: string, next: CustomLabel[]) => {
    setLabels(next);
    if (uid) lsSave(labelsLsKey(uid, gid), next);
  };

  const createLabel = async (input: { name: string; emoji: string; color: LabelColor; base: ExpenseCategory }) => {
    if (!currentGroupId || !uid) return '';
    const gid = currentGroupId;
    if (labels.length >= MAX_CUSTOM_LABELS) throw new Error(`A group can have up to ${MAX_CUSTOM_LABELS} custom labels.`);
    const label: CustomLabel = { ...input, id: uuidv4(), createdBy: uid, createdAt: Date.now() };
    saveLabelsLocal(gid, [...labels, label]);
    const { id, createdAt: _at, ...fields } = label;
    void _at;
    remote(() => setDoc(doc(labelsCol(gid), id), { ...fields, createdAt: serverTimestamp() }), 'save the label');
    return id;
  };

  const updateLabel = async (id: string, changes: { name: string; emoji: string; color: LabelColor }) => {
    if (!currentGroupId || !uid) return;
    const gid = currentGroupId;
    const existing = labels.find(l => l.id === id);
    if (!existing || !canManageLabel(existing, uid, isAdmin)) throw new Error('Only the person who made this label or an admin can change it.');
    saveLabelsLocal(gid, labels.map(l => l.id === id ? { ...l, ...changes } : l));
    remote(() => updateDoc(doc(labelsCol(gid), id), changes), 'save the label');
  };

  // Expenses keep their stored built-in label and show that once the custom
  // one is gone. Clearing `labelId` from them would mean editing every one
  // (only their adders and admins may, and each would read "edited").
  const deleteLabel = async (id: string) => {
    if (!currentGroupId || !uid) return;
    const gid = currentGroupId;
    const existing = labels.find(l => l.id === id);
    if (!existing || !canManageLabel(existing, uid, isAdmin)) throw new Error('Only the person who made this label or an admin can delete it.');
    saveLabelsLocal(gid, labels.filter(l => l.id !== id));
    remote(() => deleteDoc(doc(labelsCol(gid), id)), 'delete the label');
  };

  const pendingDeletes = useRef(new Map<string, { gid: string; expense: Expense; timer: ReturnType<typeof setTimeout> }>());

  const commitDelete = (id: string) => {
    const p = pendingDeletes.current.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    pendingDeletes.current.delete(id);
    remote(() => deleteDoc(doc(expensesCol(p.gid), id)), 'delete the expense');
  };
  const commitDeleteRef = useRef(commitDelete);
  useEffect(() => { commitDeleteRef.current = commitDelete; });

  // Closing or switching away from the app sends any delete still waiting
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden') [...pendingDeletes.current.keys()].forEach(id => commitDeleteRef.current(id));
    };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, []);

  // Settlement records are deliberately kept: they are money that really
  // changed hands, so balances stay correct after an expense is removed.
  const deleteExpense = async (id: string) => {
    if (!isAdmin || !currentGroupId || !uid) return;
    const gid = currentGroupId;
    const expense = expenses.find(e => e.id === id);
    if (!expense) return;

    setExpenses(prev => {
      const updated = prev.filter(e => e.id !== id);
      lsSave(expensesLsKey(uid, gid), updated);
      return updated;
    });
    const timer = setTimeout(() => commitDeleteRef.current(id), DELETE_UNDO_MS);
    pendingDeletes.current.set(id, { gid, expense, timer });
  };

  const undoDeleteExpense = (id: string) => {
    const p = pendingDeletes.current.get(id);
    if (!p || !uid) return;
    clearTimeout(p.timer);
    pendingDeletes.current.delete(id);
    if (p.gid !== currentGroupId) return;
    setExpenses(prev => {
      const updated = [p.expense, ...prev.filter(e => e.id !== id)].sort(byNewest);
      lsSave(expensesLsKey(uid, p.gid), updated);
      return updated;
    });
  };

  const promoteToAdmin = async (memberUid: string) => {
    if (!currentGroup || !isAdmin) return;
    const admins = [...new Set([...adminsOf(currentGroup), memberUid])];

    updateGroupLocally({ ...currentGroup, admins });
    // Write the full list: on legacy groups (no `admins` field) arrayUnion would
    // drop the creator's implicit admin role.
    remote(() => updateDoc(groupDoc(currentGroup.id), { admins }), 'update admins');
  };

  const demoteAdmin = async (memberUid: string) => {
    if (!currentGroup || !isAdmin) return;
    const current = adminsOf(currentGroup);
    if (current.length <= 1) return; // never remove the last admin
    const admins = current.filter(a => a !== memberUid);

    updateGroupLocally({ ...currentGroup, admins });
    remote(() => updateDoc(groupDoc(currentGroup.id), { admins }), 'update admins');
  };

  const claimParticipant = async (participantId: string) => {
    if (!currentGroup || !uid || !isMember) return;
    if (currentGroup.claims?.[participantId]) return;
    if (Object.values(currentGroup.claims ?? {}).includes(uid)) return; // one claim per member
    updateGroupLocally({ ...currentGroup, claims: { ...currentGroup.claims, [participantId]: uid } });
    adoptParticipantName(currentGroup, participantId);
    remote(() => updateDoc(groupDoc(currentGroup.id), new FieldPath('claims', participantId), uid), 'link your name');
  };

  const unlinkClaim = async (participantId: string) => {
    if (!currentGroup || !isAdmin) return;
    const claims = { ...currentGroup.claims };
    delete claims[participantId];
    updateGroupLocally({ ...currentGroup, claims });
    remote(() => updateDoc(groupDoc(currentGroup.id), new FieldPath('claims', participantId), deleteField()), 'unlink the name');
  };

  const leaveGroup = async (): Promise<boolean> => {
    if (!currentGroup || !uid) return false;
    const counted = ledger(currentGroup, resolved.expenses, resolved.settlements);
    const myBalance = calculateBalances(counted.expenses, counted.payments)[uid]?.netBalance ?? 0;
    if (!isSettled(myBalance)) return false;

    const gid = currentGroup.id;
    const otherMembers = currentGroup.members.filter(m => m !== uid);
    const expensesCopy = [...expenses];
    const settlementsCopy = [...settlementRecords];

    // Admin succession: if I'm the last admin, auto-promote the first remaining member
    const currentAdmins = adminsOf(currentGroup);
    const remainingAdmins = currentAdmins.filter(a => a !== uid && otherMembers.includes(a));
    const newAdmins = remainingAdmins.length > 0 ? remainingAdmins : otherMembers.slice(0, 1);

    removeGroupLocally(gid);
    // Take my UPI ID back from the group (purging deletes it anyway)
    if (isFirebaseConfigured && otherMembers.length > 0) deleteDoc(doc(payIdsCol(gid), uid)).catch(() => {});

    if (otherMembers.length === 0) {
      // Last member leaving — delete the whole group and its data
      remote(() => purgeGroup(gid, expensesCopy, settlementsCopy), 'delete the group');
    } else {
      // memberNames is kept so past expenses still show this member's name.
      // Only admins may touch `admins` (security rules), so others send members only.
      const change = currentAdmins.includes(uid)
        ? { members: otherMembers, admins: newAdmins }
        : { members: otherMembers };
      remote(() => updateDoc(groupDoc(gid), change), 'leave the group');
    }
    return true;
  };

  const deleteGroup = async () => {
    if (!currentGroup || !isAdmin) return;
    const gid = currentGroup.id;
    const expensesCopy = [...expenses];
    const settlementsCopy = [...settlementRecords];

    removeGroupLocally(gid);
    remote(() => purgeGroup(gid, expensesCopy, settlementsCopy), 'delete the group');
  };

  // Synchronous — reads names from the group's memberNames cache (no Firestore calls).
  const getUsersInGroup = useCallback((): { id: string; name: string }[] => {
    if (!currentGroup) return [];

    const { members, unclaimed } = groupPeople(currentGroup);
    const memberUsers = members.map(m => ({
      id: m,
      name: m === uid
        ? userName
        : currentGroup.memberNames?.[m] ?? `Member ${m.substring(0, 4)}`,
    }));

    // A claimed placeholder is now that member, so it isn't listed twice
    return [...memberUsers, ...unclaimed];
  }, [currentGroup, uid, userName]);

  const getMemberName = useCallback((rawId: string): string => {
    const id = resolveId(currentGroup?.claims, rawId);
    if (id === uid) return userName;
    return currentGroup?.memberNames?.[id]
      ?? currentGroup?.participants?.find(p => p.id === id)?.name
      ?? 'Former member';
  }, [currentGroup, uid, userName]);

  return (
    <GroupContext.Provider value={{
      groups, currentGroup, currentGroupStatus, setCurrentGroupId,
      expenses: resolved.expenses, labels, settlementRecords: resolved.settlements,
      loading, groupsFromServer, isAdmin, isMember,
      createGroup, joinGroup, claimParticipant, unlinkClaim, receiptKey,
      addExpense, updateExpense, createLabel, updateLabel, deleteLabel, deleteExpense, undoDeleteExpense, recordSettlements, decidePayment,
      promoteToAdmin, demoteAdmin, deleteGroup, leaveGroup,
      getUsersInGroup, getMemberName,
      payIds, payIdChangedAt,
    }}>
      {children}
    </GroupContext.Provider>
  );
};
