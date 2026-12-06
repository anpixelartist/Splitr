import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { useAnimate } from 'motion/react-mini';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { useGroup, DELETE_UNDO_MS } from '../context/GroupContext';
import { useAuth } from '../context/AuthContext';
import { useMarkSeenWhileOpen } from '../context/PrefsContext';
import { recordGroupUse } from '../lib/groupUse';
import { savePosition } from '../lib/position';
import { ArrowLeft, Share2, Plus, Crown, Trash2, CheckCircle2, MoreHorizontal, LogOut, ChevronDown, ChevronRight, SearchX, UserPlus, Loader2, Copy, ArrowRight, X, Pencil, ShieldCheck, ShieldOff, Unlink } from 'lucide-react';
import { calculateBalances, isSettled } from '../lib/settlement';
import { AddExpenseModal } from '../components/AddExpenseModal';
import { ScanReceiptButton } from '../components/ScanReceiptButton';
import { SettleModal } from '../components/SettleModal';
import { BalanceHero } from '../components/BalanceHero';
import { ExpenseFeed } from '../components/ExpenseFeed';
import { SegmentedControl } from '../components/SegmentedControl';
import { PersonAvatar } from '../components/PersonAvatar';
import { Sheet } from '../components/Sheet';
import { useLoadingScreen } from '../components/LoadingScreen';
import { useToast } from '../context/ToastContext';
import { DEFAULT_CURRENCY, formatMoney, formatDate } from '../lib/money';
import { unclaimedParticipants, claimedBy, memberCount } from '../lib/claims';
import { effectiveStatus, allowedActions } from '../lib/payments';
import { ledger, overpayment, planAfterPending } from '../lib/ledger';
import { labelMap } from '../lib/customLabels';
import { receiptFor } from '../lib/receipts/handoff';
import { readPrefill, markGroupUsed, type Prefill } from '../lib/prefill';
import { type Expense, type PaymentStatus, type SettlementRecord } from '../types';

/** `value`, except that while `hold` is true it stays at what it was when holding began */
function useHeldWhile<T>(value: T, hold: boolean): T {
  const [held, setHeld] = useState(value);
  if (!hold && held !== value) setHeld(value);
  return hold ? held : value;
}

const sheetItem = 'w-full flex items-center gap-3 px-4 py-3.5 text-left font-medium text-gray-900 hover:bg-gray-200/60 active:bg-gray-200 transition-colors disabled:opacity-50 disabled:hover:bg-transparent';

export const GroupDetails: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    currentGroup,
    currentGroupStatus,
    isMember,
    joinGroup,
    getMemberName,
    setCurrentGroupId,
    expenses: liveExpenses,
    settlementRecords,
    getUsersInGroup,
    isAdmin,
    deleteExpense,
    undoDeleteExpense,
    recordSettlements,
    decidePayment,
    promoteToAdmin,
    demoteAdmin,
    deleteGroup,
    leaveGroup,
    claimParticipant,
    unlinkClaim,
    payIds, payIdChangedAt,
    labels,
  } = useGroup();
  const labelsById = useMemo(() => labelMap(labels), [labels]);

  const { showToast } = useToast();
  const currency = currentGroup?.currency ?? DEFAULT_CURRENCY;
  const money = (n: number) => formatMoney(n, currency);

  const [activeTab, setActiveTab] = useState<'expenses' | 'balances'>('expenses');
  const [isAddExpenseOpen, setIsAddExpenseOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  // ?add=1&amount=…&desc=… (from /add or a shared receipt) opens Add Expense filled in
  const [prefill, setPrefill] = useState<Prefill | undefined>(undefined);
  // The share page passes the receipt's hashed reference in navigation state, never in the link
  const location = useLocation();
  // A receipt handed over by the share page (lib/receipts/handoff.ts)
  const sharedReceipt = receiptFor((location.state as { receipt?: unknown } | null)?.receipt);
  const [openExpense, setOpenExpense] = useState<Expense | null>(null);
  const [isSettleOpen, setIsSettleOpen] = useState(false);
  // While an expense sheet is open the page behind it keeps showing what it
  // showed, so the new row sliding in and the balance rolling happen in view
  // once the sheet closes, not hidden underneath it.
  const expenses = useHeldWhile(liveExpenses, isAddExpenseOpen || openExpense !== null);
  const [showGroupMenu, setShowGroupMenu] = useState(false);
  // Long press (or ⋯) on an expense, and tapping a person, open these sheets
  const [expenseActions, setExpenseActions] = useState<Expense | null>(null);
  const [personActions, setPersonActions] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [joining, setJoining] = useState(false);
  // Joining: which name-only placeholder this person is ('new' = none of them)
  const [claimChoice, setClaimChoice] = useState<string | null>(null);
  const claimDismissKey = `splitr_claim_dismissed_${id}_${user?.uid}`;
  const [claimBannerDismissed, setClaimBannerDismissed] = useState(() => {
    try { return localStorage.getItem(claimDismissKey) === '1'; } catch { return false; }
  });

  useEffect(() => {
    if (id) setCurrentGroupId(id);
    return () => setCurrentGroupId(null);
  }, [id, setCurrentGroupId]);

  // The context can still hold the previous group for a moment after `id` changes
  const shownGroup = currentGroup?.id === id ? currentGroup : null;

  // Unread badges on Home clear while the group is open
  useMarkSeenWhileOpen(shownGroup, isMember);

  // Home lists the groups I open most first (once per visit, members only)
  const usedGroup = useRef<string | null>(null);
  useEffect(() => {
    if (!id || !user || !isMember || shownGroup === null || usedGroup.current === id) return;
    usedGroup.current = id;
    recordGroupUse(user.uid, id);
  }, [id, user, isMember, shownGroup]);

  // The quick-add picker (/add) offers this device's recent groups first
  useEffect(() => {
    if (id && isMember) markGroupUsed(id);
  }, [id, isMember]);

  // Opened once, when the person can add to this group; the link is then
  // cleaned so Back or a reload doesn't open the form again.
  const wantsAdd = searchParams.get('add') === '1';
  useEffect(() => {
    if (!wantsAdd || !isMember || !currentGroup) return;
    setPrefill({ ...readPrefill(searchParams), ...(sharedReceipt ? { receipt: sharedReceipt } : {}) });
    setIsAddExpenseOpen(true);
    setSearchParams({}, { replace: true });
  }, [wantsAdd, isMember, currentGroup, searchParams, setSearchParams, sharedReceipt]);

  // getUsersInGroup is now synchronous — reads from group.memberNames, no Firestore
  const groupUsers = useMemo(() => getUsersInGroup(), [getUsersInGroup]);

  // What counts (lib/ledger.ts): payments the receiver confirmed, or that
  // auto-confirmed after 7 days; expenses Splitr could have saved. Pending
  // payments are listed separately.
  const counted = useMemo(
    () => ledger(currentGroup ?? { members: [] }, expenses, settlementRecords),
    [currentGroup, expenses, settlementRecords],
  );
  const confirmedPayments = counted.payments;
  const pendingPayments = useMemo(
    () => settlementRecords.filter(r => counted.status.get(r.id) === 'pending'),
    [settlementRecords, counted],
  );
  const ignoredExpenseIds = useMemo(() => new Set(counted.ignoredExpenses.map(e => e.id)), [counted]);

  const balances = useMemo(
    () => calculateBalances(counted.expenses, confirmedPayments),
    [counted, confirmedPayments],
  );
  // Without the payments waiting for confirmation, so nobody pays a debt twice
  const settlementPlan = useMemo(() => planAfterPending(counted, settlementRecords), [counted, settlementRecords]);

  // Home adds up my balance across groups from what each group last showed me
  // (lib/position.ts), so it needs no reads of its own. Waits a moment so a
  // half-loaded list is never written, and forgets the group instead when it
  // looks unloaded (activity says there was something, the lists are empty).
  const myUid = user?.uid;
  const activityN = shownGroup?.activity?.n ?? 0;
  useEffect(() => {
    if (!myUid || !id || !isMember || !shownGroup) return;
    const timer = setTimeout(() => {
      if (activityN > 0 && expenses.length === 0 && settlementRecords.length === 0) {
        savePosition(myUid, id, null);
        return;
      }
      const toConfirmNow = pendingPayments.filter(r =>
        allowedActions(r, myUid, { memberUids: shownGroup.members, isAdmin }).includes('confirmed')).length;
      savePosition(myUid, id, { b: balances[myUid]?.netBalance ?? 0, p: toConfirmNow, n: activityN });
    }, 600);
    return () => clearTimeout(timer);
  }, [myUid, id, isMember, shownGroup, activityN, expenses.length, settlementRecords.length, pendingPayments, balances, isAdmin]);
  const { groupSpend, yourShare } = useMemo(() => ({
    groupSpend: counted.expenses.reduce((sum, e) => sum + e.amount, 0),
    yourShare: counted.expenses.reduce((sum, e) => sum + (e.splits.find(s => s.userId === user?.uid)?.amount ?? 0), 0),
  }), [counted, user?.uid]);

  // The timestamp of the most-recent settlement record (ISO string, lexicographically comparable)
  const lastSettledAt = useMemo(
    () => confirmedPayments.length > 0
      ? confirmedPayments.reduce((max, r) => r.createdAt > max ? r.createdAt : max, '')
      : null,
    [confirmedPayments],
  );

  // An expense is "settled" only if it was created BEFORE the last settlement was recorded.
  // Expenses added after the last settlement are never settled — even if the net balance
  // happens to be zero — because those new debts haven't been explicitly settled yet.
  const isExpenseSettled = (expense: { createdAt: string }) =>
    lastSettledAt !== null &&
    settlementPlan.length === 0 &&
    pendingPayments.length === 0 &&
    expense.createdAt <= lastSettledAt;

  // The group banner shows only when every expense is pre-settlement (no new unsettled expenses)
  const isGroupSettled =
    settlementPlan.length === 0 &&
    pendingPayments.length === 0 &&
    confirmedPayments.length > 0 &&
    expenses.length > 0 &&
    expenses.every(e => e.createdAt <= (lastSettledAt ?? ''));

  const getUserName = (uid: string) =>
    groupUsers.find(u => u.id === uid)?.name ?? getMemberName(uid);

  const isFirebaseMember = (uid: string) =>
    currentGroup?.members.includes(uid) ?? false;

  const isMemberAdmin = (uid: string) => {
    if (!currentGroup) return false;
    if (currentGroup.admins?.length) return currentGroup.admins.includes(uid);
    return currentGroup.createdBy === uid;
  };

  const handleShare = async () => {
    if (!currentGroup) return;
    const url = `${window.location.origin}/group/${currentGroup.id}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Join ${currentGroup.name} on Splitr`,
          text: `Join my group "${currentGroup.name}" on Splitr — code: ${currentGroup.id}`,
          url,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return; // user cancelled
      }
    }
    try {
      await navigator.clipboard.writeText(`Join "${currentGroup.name}" on Splitr: ${url} (code ${currentGroup.id})`);
      showToast('Invite link copied');
    } catch {
      showToast(`Group code: ${currentGroup.id}`);
    }
  };

  const handleJoin = async () => {
    if (!id) return;
    setJoining(true);
    const result = await joinGroup(id, claimChoice && claimChoice !== 'new' ? claimChoice : undefined);
    setJoining(false);
    if (result === 'joined') showToast(`Joined ${currentGroup?.name ?? 'group'}`);
    else if (result === 'claim-taken') {
      // The list refreshes live; make them pick again rather than join as a duplicate
      const taken = currentGroup?.participants?.find(p => p.id === claimChoice)?.name;
      setClaimChoice(null);
      showToast(`${taken ?? 'That name'} was already picked by someone who joined. Choose again.`, 'error');
    }
    else if (result === 'offline') showToast("You're offline — connect to join this group.", 'error');
    else if (result === 'not-found') showToast('This group no longer exists.', 'error');
    else showToast("Couldn't join the group. Please try again.", 'error');
  };

  const handleClaim = async (p: { id: string; name: string }) => {
    const bal = balances[p.id]?.netBalance ?? 0;
    const owed = bal === 0 ? '' : `, including what ${p.name} ${bal < 0 ? 'owes' : 'is owed'} (${money(Math.abs(bal))})`;
    if (!window.confirm(`Take over ${p.name}'s place in this group${owed}?\n\nAn admin can undo this.`)) return;
    await claimParticipant(p.id);
    showToast(`You're now ${p.name} in this group`);
  };

  const dismissClaimBanner = () => {
    setClaimBannerDismissed(true);
    try { localStorage.setItem(claimDismissKey, '1'); } catch { /* ignore */ }
  };

  const handleUnlink = async (memberName: string, participantId: string, participantName: string) => {
    if (!window.confirm(`Unlink ${memberName} from "${participantName}"?\n\n${participantName}'s share of past expenses goes back to the name-only entry.`)) return;
    await unlinkClaim(participantId);
    showToast(`${memberName} is no longer linked to ${participantName}`);
  };

  const nameOrYou = (id: string, you = 'you') => id === user?.uid ? you : getUserName(id);

  const actionLabel = (r: SettlementRecord, action: PaymentStatus) =>
    action === 'confirmed' ? 'Confirm'
      : action === 'rejected' ? 'Reject'
      : (r.status ?? 'confirmed') === 'pending' ? 'Cancel' : 'Undo';

  const handlePaymentAction = async (r: SettlementRecord, action: PaymentStatus) => {
    const payment = `${money(r.amount)} from ${nameOrYou(r.from)} to ${nameOrYou(r.to)}`;
    const extra = action === 'confirmed' ? overpayment(counted, r) : 0;
    if (extra > 0 && !window.confirm(
      `Confirm ${payment}?\n\nThat's ${money(extra)} more than ${nameOrYou(r.from)} still owed. It may be the same payment recorded twice: if so, reject it instead.`,
    )) return;
    if (action === 'rejected' && !window.confirm(`Reject ${payment}?\n\nIt won't count, and balances stay as they are.`)) return;
    if (action === 'cancelled' && (r.status ?? 'confirmed') === 'confirmed'
      && !window.confirm(`Undo ${payment}?\n\nBalances go back to before this payment.`)) return;
    await decidePayment(r.id, action);
    showToast(action === 'confirmed' ? 'Payment confirmed' : action === 'rejected' ? 'Payment rejected' : 'Payment undone');
  };

  const paymentButtons = (r: SettlementRecord) =>
    allowedActions(r, user?.uid ?? '', { memberUids: currentGroup?.members ?? [], isAdmin }).map(a => (
      <button
        key={a}
        onClick={() => handlePaymentAction(r, a)}
        className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors ${
          a === 'confirmed'
            ? 'bg-green-600 border-green-600 text-white hover:bg-green-700'
            : 'border-gray-200 text-gray-600 hover:bg-gray-50'
        }`}
      >
        {actionLabel(r, a)}
      </button>
    ));

  // No "are you sure?": the row folds away and Undo is offered instead
  const handleDeleteExpense = async (expense: Expense) => {
    await deleteExpense(expense.id);
    showToast(`Deleted “${expense.description}”`, 'success', {
      action: { label: 'Undo', onClick: () => undoDeleteExpense(expense.id) },
      duration: DELETE_UNDO_MS,
    });
  };

  const handleLeaveGroup = async () => {
    setShowGroupMenu(false);
    const myBalance = balances[user?.uid || '']?.netBalance || 0;
    if (!isSettled(myBalance)) {
      showToast(
        myBalance < 0
          ? `Settle the ${money(Math.abs(myBalance))} you owe before leaving.`
          : `You're still owed ${money(myBalance)} — settle up before leaving.`,
        'error',
      );
      return;
    }
    if (!window.confirm(`Leave "${currentGroup?.name}"? You'll need the group code to rejoin.`)) return;
    if (await leaveGroup()) navigate('/');
  };

  const handleDeleteGroup = async () => {
    setShowGroupMenu(false);
    if (!window.confirm(`Delete "${currentGroup?.name}" and all its expenses? This cannot be undone.`)) return;
    await deleteGroup();
    navigate('/');
  };

  // ── Layout helpers. Hooks, so before the early returns below ──────────────

  // Day headers in the expense list stick just under the page header
  const [headerEl, setHeaderEl] = useState<HTMLElement | null>(null);
  const [headerH, setHeaderH] = useState(0);
  useLayoutEffect(() => {
    if (!headerEl) return;
    const update = () => setHeaderH(headerEl.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(headerEl);
    return () => ro.disconnect();
  }, [headerEl]);

  // Phones: the newly chosen tab slides in from the side it lives on
  const [panels, animatePanels] = useAnimate();
  const firstTab = useRef(true);
  useEffect(() => {
    if (firstTab.current) { firstTab.current = false; return; }
    if (!panels.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const from = activeTab === 'balances' ? 18 : -18;
    animatePanels(
      `[data-panel="${activeTab}"]`,
      { opacity: [0, 1], transform: [`translateX(${from}px)`, 'translateX(0)'] },
      { duration: 0.32, ease: [0.32, 0.72, 0, 1] },
    );
  }, [activeTab, animatePanels, panels]);

  const nameOf = useCallback(
    (uid: string) => groupUsers.find(u => u.id === uid)?.name ?? getMemberName(uid),
    [groupUsers, getMemberName],
  );

  // Full-screen wait while the group loads or a join goes through
  useLoadingScreen(
    !currentGroup && currentGroupStatus !== 'not-found',
    'Opening the group',
    { detail: !navigator.onLine ? "You're offline: this group isn't saved on this device yet." : undefined },
  );
  useLoadingScreen(joining, `Joining ${currentGroup?.name ?? 'the group'}`);

  if (currentGroupStatus === 'not-found') {
    return (
      <div className="max-w-md mx-auto min-h-screen flex flex-col items-center justify-center p-8 text-center">
        <SearchX className="w-12 h-12 text-gray-300 mb-4" />
        <h1 className="text-xl font-bold text-gray-800 mb-1">Group not found</h1>
        <p className="text-gray-500 mb-6">
          The code <span className="font-mono">{id}</span> doesn't match any group. It may have been deleted.
        </p>
        <button onClick={() => navigate('/')} className="bg-blue-600 text-white px-5 py-2.5 rounded-xl font-medium hover:bg-blue-700">
          Back to my groups
        </button>
      </div>
    );
  }

  if (!currentGroup) return null; // the loading screen covers this

  // Visiting a shared link for a group you haven't joined yet
  const joinChoices = unclaimedParticipants(currentGroup.participants, currentGroup.claims);
  if (!isMember) {
    return (
      <div className="max-w-md mx-auto min-h-screen flex flex-col items-center justify-center p-8 text-center">
        <div className="w-16 h-16 bg-blue-100 rounded-2xl flex items-center justify-center mb-4">
          <UserPlus className="w-8 h-8 text-blue-600 dark:text-blue-400" />
        </div>
        <p className="text-sm text-gray-500 mb-1">You've been invited to</p>
        <h1 className="text-2xl font-bold text-gray-900 mb-1">{currentGroup.name}</h1>
        <p className="text-sm text-gray-400 mb-6">
          {memberCount(currentGroup)} members · code{' '}
          <span className="font-mono">{currentGroup.id}</span>
        </p>
        {joinChoices.length > 0 && (
          <div className="w-full text-left mb-5">
            <p className="font-semibold text-gray-900">Which of these is you?</p>
            <p className="text-xs text-gray-500 mt-0.5 mb-3">
              Friends may have added you by name before you joined. Pick yourself so your share of past expenses becomes yours.
            </p>
            <div className="space-y-2" role="radiogroup" aria-label="Which of these is you?">
              {[...joinChoices, { id: 'new', name: "I'm not on this list" }].map(p => (
                <label
                  key={p.id}
                  className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                    claimChoice === p.id ? 'border-green-500 bg-green-50' : 'bg-surface hover:bg-gray-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="claim"
                    className="w-4 h-4 accent-green-600"
                    checked={claimChoice === p.id}
                    onChange={() => setClaimChoice(p.id)}
                  />
                  <span className={p.id === 'new' ? 'text-gray-600' : 'font-medium text-gray-800'}>{p.name}</span>
                </label>
              ))}
            </div>
          </div>
        )}
        <button
          onClick={handleJoin}
          disabled={joining || (joinChoices.length > 0 && !claimChoice)}
          className="w-full bg-green-600 text-white py-3 rounded-xl font-semibold hover:bg-green-700 disabled:opacity-60 flex items-center justify-center gap-2"
        >
          {joining && <Loader2 className="w-5 h-5 animate-spin" />}
          Join group
        </button>
        <button onClick={() => navigate('/')} className="mt-3 text-sm text-gray-500 hover:text-gray-700">
          Not now
        </button>
      </div>
    );
  }

  const myBalance = balances[user?.uid || '']?.netBalance || 0;
  const permissions = { memberUids: currentGroup.members, isAdmin };
  const toConfirm = pendingPayments.filter(r => allowedActions(r, user?.uid ?? '', permissions).includes('confirmed')).length;
  const people = memberCount(currentGroup);

  const claimChoices = unclaimedParticipants(currentGroup.participants, currentGroup.claims);
  const showClaimBanner = !claimBannerDismissed && claimChoices.length > 0
    && currentGroup.createdBy !== user?.uid // the creator added these names
    && !claimedBy(currentGroup.claims, user?.uid ?? '');

  const hero = (
    <BalanceHero
      balance={myBalance}
      groupSpend={groupSpend}
      yourShare={yourShare}
      currency={currency}
      canSettle={settlementPlan.length > 0}
      onSettle={() => setIsSettleOpen(true)}
      toConfirm={toConfirm}
      onReview={() => {
        setActiveTab('balances');
        requestAnimationFrame(() => document.getElementById('pending-payments')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      }}
    />
  );

  const sectionTitle = 'px-4 pb-1.5 text-[0.8125rem] font-semibold uppercase tracking-wide text-gray-500';
  const insetList = 'bg-surface rounded-[1.375rem] overflow-hidden divide-y divide-gray-200/70';

  // Who can do what to a person (admins only): make or revoke admin, unlink a claim
  const personMenu = (uid: string) => {
    const memberIsAdmin = isMemberAdmin(uid);
    const claimedId = isFirebaseMember(uid) ? claimedBy(currentGroup.claims, uid) : undefined;
    const claimedName = claimedId ? currentGroup.participants?.find(p => p.id === claimedId)?.name : undefined;
    return {
      canAdmin: isAdmin && isFirebaseMember(uid) && uid !== user?.uid,
      memberIsAdmin,
      isLastAdmin: memberIsAdmin && (currentGroup.admins?.length ?? 0) <= 1,
      claimedId,
      claimedName,
      canUnlink: isAdmin && !!claimedId && !!claimedName,
    };
  };

  return (
    <div className="min-h-screen" style={{ '--group-header-h': `${headerH}px` } as React.CSSProperties}>
      {/* ── Header: back, name, invite, menu; tabs on phones ── */}
      <header ref={setHeaderEl} className="sticky top-0 z-20 bg-[rgb(var(--page)/0.82)] backdrop-blur-xl backdrop-saturate-150">
        <div className="max-w-md md:max-w-2xl lg:max-w-5xl mx-auto px-2 lg:px-6 pt-[env(safe-area-inset-top)]">
          <div className="h-14 flex items-center gap-1">
            <button onClick={() => navigate('/')} className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-gray-200/60 text-blue-600 dark:text-blue-400" aria-label="Back to groups">
              <ArrowLeft className="w-[1.375rem] h-[1.375rem]" />
            </button>
            <div className="flex-1 min-w-0 text-center px-1">
              <h1 className="text-[1.0625rem] font-semibold text-gray-900 truncate leading-tight">{currentGroup.name}</h1>
              <p className="text-xs text-gray-500 leading-tight mt-0.5">
                {people} {people === 1 ? 'person' : 'people'}
                {isAdmin && <span className="text-amber-600 dark:text-amber-400"> · you're admin</span>}
              </p>
            </div>
            <button onClick={handleShare} className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-gray-200/60 text-blue-600 dark:text-blue-400" aria-label="Invite people">
              <Share2 className="w-5 h-5" />
            </button>
            <button onClick={() => setShowGroupMenu(true)} className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-gray-200/60 text-blue-600 dark:text-blue-400" aria-label="Group options">
              <MoreHorizontal className="w-[1.375rem] h-[1.375rem]" />
            </button>
          </div>
          <div className="px-2 pb-2.5 lg:hidden">
            <SegmentedControl
              label="Show"
              value={activeTab}
              onChange={setActiveTab}
              options={[
                { value: 'expenses', label: 'Expenses', controls: 'panel-expenses' },
                { value: 'balances', label: 'Balances', badge: toConfirm, controls: 'panel-balances' },
              ]}
            />
          </div>
        </div>
      </header>

      <main className="max-w-md md:max-w-2xl lg:max-w-5xl mx-auto px-4 lg:px-8 pt-2 pb-32">
        {/* Joined as a new person while a placeholder with your name exists */}
        <AnimatePresence initial={false}>
          {showClaimBanner && (
            <m.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="mb-3 bg-surface rounded-[1.375rem] p-4">
                <p className="font-semibold text-gray-900">Are you one of these people?</p>
                <p className="text-sm text-gray-500 mt-0.5">
                  They were added by name before you joined. Picking yourself moves their share of expenses to you.
                </p>
                <div className="flex flex-wrap gap-2 mt-3">
                  {claimChoices.map(p => (
                    <button
                      key={p.id}
                      onClick={() => handleClaim(p)}
                      className="px-3.5 py-1.5 rounded-full bg-blue-50 text-sm font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100"
                    >
                      I'm {p.name}
                    </button>
                  ))}
                  <button onClick={dismissClaimBanner} className="px-3 py-1.5 text-sm text-gray-500 hover:text-gray-700">
                    None of these
                  </button>
                </div>
              </div>
            </m.div>
          )}
        </AnimatePresence>

        {/* Phones: where I stand stays on top of both tabs */}
        <div className="lg:hidden mb-1">{hero}</div>

        <div ref={panels} className="lg:grid lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-8 lg:items-start">
          {/* ── Expenses ── */}
          <div id="panel-expenses" role="tabpanel" aria-label="Expenses" data-panel="expenses" className={`${activeTab === 'expenses' ? '' : 'hidden'} lg:block`}>
            {isGroupSettled && (
              <div className="anim-fade-in-up mt-3 flex items-center gap-3 rounded-[1.375rem] bg-green-50 px-4 py-3">
                <span className="anim-pop-in w-8 h-8 rounded-full bg-green-500 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5 text-white" strokeWidth={2.5} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-green-800 dark:text-green-300 leading-tight">All settled up</p>
                  <p className="text-xs text-green-700/80 dark:text-green-400/80 mt-0.5">
                    {confirmedPayments.length} payment{confirmedPayments.length !== 1 ? 's' : ''} · last on {formatDate(lastSettledAt ?? confirmedPayments[0].createdAt)}
                  </p>
                </div>
              </div>
            )}
            <div className="mt-2">
              <ExpenseFeed
                key={currentGroup.id}
                expenses={expenses}
                labels={labelsById}
                uid={user?.uid}
                nameOf={nameOf}
                money={money}
                isSettled={isExpenseSettled}
                notCounted={ignoredExpenseIds}
                canDelete={isAdmin}
                onOpen={setOpenExpense}
                onActions={setExpenseActions}
              />
            </div>
          </div>

          {/* ── Balances ── */}
          <div id="panel-balances" role="tabpanel" aria-label="Balances" data-panel="balances" className={`space-y-6 pt-3 lg:pt-0 ${activeTab === 'balances' ? '' : 'hidden'} lg:block`}>
            <div className="hidden lg:block">{hero}</div>

            {/* Payments waiting for the receiver: not in the balance yet */}
            {pendingPayments.length > 0 && (
              <section id="pending-payments" className="scroll-mt-40">
                <h2 className={sectionTitle}>Waiting for confirmation</h2>
                <ul className={insetList}>
                  {pendingPayments.map(r => {
                    const buttons = paymentButtons(r);
                    return (
                      <li key={r.id} className="p-4">
                        <div className="flex items-center gap-3">
                          <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
                          <p className="flex-1 min-w-0 text-[0.9375rem] text-gray-900">
                            {r.to === user?.uid
                              ? <><strong className="font-semibold">{getUserName(r.from)}</strong> says they paid you</>
                              : <>{nameOrYou(r.from, 'You')} paid {nameOrYou(r.to)}</>}
                          </p>
                          <span className="font-semibold tabular-nums text-gray-900">{money(r.amount)}</span>
                        </div>
                        <p className="text-xs text-gray-500 mt-1 pl-5">
                          {r.to === user?.uid
                            ? 'It counts once you confirm, or by itself in 7 days.'
                            : `Waiting for ${getUserName(r.to)} to confirm.`}
                        </p>
                        {buttons.length > 0 && <div className="flex gap-2 mt-2.5 pl-5">{buttons}</div>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* Who pays whom */}
            <section>
              <div className="flex items-end justify-between">
                <h2 className={sectionTitle}>Settle up</h2>
                {settlementPlan.length > 0 && (
                  <button onClick={() => setIsSettleOpen(true)} className="mb-1 mr-2 text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                    Record a payment
                  </button>
                )}
              </div>
              {settlementPlan.length === 0 ? (
                <div className="bg-surface rounded-[1.375rem] px-4 py-5 text-center">
                  <p className="font-medium text-gray-700">
                    {pendingPayments.length > 0 ? 'Nothing left to pay' : isGroupSettled ? 'Everyone is settled up' : 'Nobody owes anything'}
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    {pendingPayments.length > 0
                      ? 'Once the payments above are confirmed'
                      : expenses.length === 0 ? 'Add an expense to start tracking' : 'New expenses will show who pays whom here'}
                  </p>
                </div>
              ) : (
                <ul className={insetList}>
                  <AnimatePresence initial={false}>
                    {settlementPlan.map(t => {
                      const involvesMe = t.from === user?.uid || t.to === user?.uid;
                      return (
                        <m.li
                          key={`${t.from}-${t.to}`}
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className="overflow-hidden"
                        >
                          <div className={`flex items-center gap-2.5 px-4 py-3 ${involvesMe ? 'bg-blue-50/60' : ''}`}>
                            <PersonAvatar id={t.from} name={getUserName(t.from)} size="sm" />
                            <ArrowRight className="w-3.5 h-3.5 text-gray-400 shrink-0" aria-hidden="true" />
                            <PersonAvatar id={t.to} name={getUserName(t.to)} size="sm" />
                            <p className="flex-1 min-w-0 text-sm text-gray-700 truncate ml-1">
                              <span className="font-semibold text-gray-900">{nameOrYou(t.from, 'You')}</span>
                              {t.from === user?.uid ? ' pay ' : ' pays '}
                              <span className="font-semibold text-gray-900">{nameOrYou(t.to)}</span>
                            </p>
                            <span className="font-semibold tabular-nums text-gray-900">{money(t.amount)}</span>
                          </div>
                        </m.li>
                      );
                    })}
                  </AnimatePresence>
                </ul>
              )}
            </section>

            {/* People */}
            <section>
              <h2 className={sectionTitle}>People</h2>
              <ul className={insetList}>
                {groupUsers.map(u => {
                  const isMe = u.id === user?.uid;
                  const bal = balances[u.id]?.netBalance || 0;
                  const m = personMenu(u.id);
                  const hasMenu = m.canAdmin || m.canUnlink;
                  const body = (
                    <>
                      <PersonAvatar id={u.id} name={u.name} />
                      <span className="flex-1 min-w-0">
                        <span className="flex items-center gap-1.5">
                          <span className="font-medium text-gray-900 truncate">{u.name}{isMe && <span className="text-gray-500 font-normal"> (you)</span>}</span>
                          {m.memberIsAdmin && <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-label="Admin" />}
                        </span>
                        {/* Only when it tells you something */}
                        {(!isFirebaseMember(u.id) || (m.claimedName && m.claimedName !== u.name)) && (
                          <span className="block text-xs text-gray-500 truncate">
                            {!isFirebaseMember(u.id) ? 'Not on Splitr yet' : `Was “${m.claimedName}”`}
                          </span>
                        )}
                      </span>
                      <span className={`text-sm font-semibold tabular-nums shrink-0 ${bal > 0 ? 'text-green-600 dark:text-green-400' : bal < 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-400 font-normal'}`}>
                        {bal === 0 ? 'settled' : `${bal > 0 ? '+' : '−'}${money(Math.abs(bal))}`}
                      </span>
                      {hasMenu && <ChevronRight className="w-4 h-4 text-gray-300 shrink-0" aria-hidden="true" />}
                    </>
                  );
                  return (
                    <li key={u.id}>
                      {hasMenu ? (
                        <button onClick={() => setPersonActions(u.id)} className="w-full text-left flex items-center gap-3 px-4 py-2.5 min-h-[3.25rem] hover:bg-gray-50 active:bg-gray-100 transition-colors" aria-label={`Manage ${u.name}`}>
                          {body}
                        </button>
                      ) : (
                        <div className="flex items-center gap-3 px-4 py-2.5 min-h-[3.25rem]">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Payment history: folded away, latest 5 first */}
            {settlementRecords.length > 0 && (
              <section>
                <button
                  onClick={() => {
                    if (showHistory) setShowAllHistory(false);
                    setShowHistory(h => !h);
                  }}
                  aria-expanded={showHistory}
                  className="w-full flex items-center justify-between pr-2 group"
                >
                  <h2 className={sectionTitle}>Payment history</h2>
                  <span className="mb-1.5 flex items-center gap-1 text-sm text-gray-500 group-hover:text-gray-700">
                    {settlementRecords.length}
                    <ChevronDown className={`w-4 h-4 transition-transform duration-300 ${showHistory ? 'rotate-180' : ''}`} />
                  </span>
                </button>
                <AnimatePresence initial={false}>
                  {showHistory && (
                    <m.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                      className="overflow-hidden"
                    >
                      <ul className={insetList}>
                        {(showAllHistory ? settlementRecords : settlementRecords.slice(0, 5)).map(r => {
                          const status = counted.status.get(r.id) ?? effectiveStatus(r);
                          const autoConfirmed = status === 'confirmed' && r.status === 'pending';
                          const inactive = status === 'rejected' || status === 'cancelled';
                          const buttons = status !== 'pending' ? paymentButtons(r) : [];
                          return (
                            <li key={r.id} className={`px-4 py-3 ${inactive ? 'opacity-60' : ''}`}>
                              <div className="flex items-center gap-3">
                                <span className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${status === 'confirmed' ? 'bg-green-100' : status === 'pending' ? 'bg-amber-100' : 'bg-gray-100'}`}>
                                  <CheckCircle2 className={`w-4 h-4 ${status === 'confirmed' ? 'text-green-600 dark:text-green-400' : 'text-gray-400'}`} aria-hidden="true" />
                                </span>
                                <div className="flex-1 min-w-0 text-sm">
                                  <p className={`truncate ${inactive ? 'line-through text-gray-500' : 'text-gray-900'}`}>
                                    <span className="font-semibold">{nameOrYou(r.from, 'You')}</span>
                                    <span className="text-gray-500"> paid </span>
                                    <span className="font-semibold">{nameOrYou(r.to)}</span>
                                  </p>
                                  <p className="text-xs text-gray-500 truncate">
                                    {status === 'pending' ? 'Pending' : status === 'rejected' ? 'Rejected' : status === 'cancelled' ? 'Undone' : autoConfirmed ? 'Auto-confirmed' : 'Confirmed'}
                                    {' · '}{formatDate(r.createdAt)}
                                    {r.recordedBy && <> · by {nameOrYou(r.recordedBy)}</>}
                                  </p>
                                </div>
                                <span className={`font-semibold tabular-nums shrink-0 ${inactive ? 'line-through text-gray-400' : 'text-gray-900'}`}>{money(r.amount)}</span>
                              </div>
                              {buttons.length > 0 && <div className="flex justify-end gap-2 mt-2">{buttons}</div>}
                            </li>
                          );
                        })}
                      </ul>
                      {settlementRecords.length > 5 && !showAllHistory && (
                        <button
                          onClick={() => setShowAllHistory(true)}
                          className="mt-2 w-full py-2.5 text-sm font-semibold text-blue-600 dark:text-blue-400 rounded-2xl hover:bg-gray-200/50 transition-colors"
                        >
                          Show all {settlementRecords.length} payments
                        </button>
                      )}
                    </m.div>
                  )}
                </AnimatePresence>
              </section>
            )}
          </div>
        </div>
      </main>

      {/* ── Add expense: floats over the list instead of taking a bar ── */}
      <div className="fixed inset-x-0 bottom-0 z-30 pointer-events-none">
        <div className="max-w-md md:max-w-2xl lg:max-w-5xl mx-auto px-4 lg:px-8 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex justify-center lg:justify-start gap-3">
          <m.button
            onClick={() => { setActiveTab('expenses'); setIsAddExpenseOpen(true); }}
            whileTap={{ scale: 0.94 }}
            whileHover={{ y: -1 }}
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
            className="pointer-events-auto bg-blue-600 text-white pl-5 pr-6 h-[3.25rem] rounded-full shadow-[0_10px_30px_-8px_rgb(0_113_227/0.6)] flex items-center gap-2 whitespace-nowrap font-semibold text-[1.0625rem] hover:bg-blue-700"
          >
            <Plus className="w-[1.375rem] h-[1.375rem]" strokeWidth={2.5} aria-hidden="true" /> Add expense
          </m.button>
          {isMember && (
            <ScanReceiptButton
              inr={currency === 'INR'}
              listen={!isAddExpenseOpen && !openExpense && !isSettleOpen}
              onRead={p => { setPrefill(p); setActiveTab('expenses'); setIsAddExpenseOpen(true); }}
            />
          )}
        </div>
      </div>

      {/* ── Sheets ── */}
      {showGroupMenu && (
        <Sheet title={currentGroup.name} showTitle={false} onClose={() => setShowGroupMenu(false)}>
          <div className="px-5 pt-3 pb-4">
            <p className="font-semibold text-gray-900 truncate">{currentGroup.name}</p>
            <p className="text-sm text-gray-500">{people} {people === 1 ? 'person' : 'people'} · {currency}</p>
          </div>
          <div className="mx-4 rounded-2xl bg-gray-100 overflow-hidden divide-y divide-gray-200/80">
            <button className={sheetItem} onClick={() => { setShowGroupMenu(false); handleShare(); }}>
              <UserPlus className="w-5 h-5 text-gray-500" aria-hidden="true" /> Invite people
            </button>
            <button
              className={sheetItem}
              onClick={async () => {
                setShowGroupMenu(false);
                try { await navigator.clipboard.writeText(currentGroup.id); showToast('Group code copied'); }
                catch { showToast(`Group code: ${currentGroup.id}`); }
              }}
            >
              <Copy className="w-5 h-5 text-gray-500" aria-hidden="true" />
              <span className="flex-1">Copy group code</span>
              <span className="font-mono text-sm text-gray-500">{currentGroup.id}</span>
            </button>
          </div>
          <div className="mx-4 mt-3 rounded-2xl bg-gray-100 overflow-hidden divide-y divide-gray-200/80">
            <button className={sheetItem} onClick={handleLeaveGroup}>
              <LogOut className="w-5 h-5 text-gray-500" aria-hidden="true" /> Leave group
            </button>
            {isAdmin && (
              <button className={`${sheetItem} !text-red-600 dark:!text-red-400`} onClick={handleDeleteGroup}>
                <Trash2 className="w-5 h-5" aria-hidden="true" /> Delete group
              </button>
            )}
          </div>
        </Sheet>
      )}

      {expenseActions && (
        <Sheet title={expenseActions.description} showTitle={false} onClose={() => setExpenseActions(null)}>
          <div className="px-5 pt-3 pb-4">
            <p className="font-semibold text-gray-900 truncate">{expenseActions.description}</p>
            <p className="text-sm text-gray-500">
              {nameOrYou(expenseActions.paidBy, 'You')} paid {money(expenseActions.amount)} · {formatDate(expenseActions.createdAt)}
            </p>
          </div>
          <div className="mx-4 rounded-2xl bg-gray-100 overflow-hidden divide-y divide-gray-200/80">
            <button className={sheetItem} onClick={() => { const e = expenseActions; setExpenseActions(null); setOpenExpense(e); }}>
              <Pencil className="w-5 h-5 text-gray-500" aria-hidden="true" /> {expenseActions.createdBy === user?.uid || isAdmin ? 'Open and edit' : 'Open'}
            </button>
            {isAdmin && (
              <button className={`${sheetItem} !text-red-600 dark:!text-red-400`} onClick={() => { const e = expenseActions; setExpenseActions(null); handleDeleteExpense(e); }}>
                <Trash2 className="w-5 h-5" aria-hidden="true" /> Delete expense
              </button>
            )}
          </div>
        </Sheet>
      )}

      {personActions && (() => {
        const u = groupUsers.find(x => x.id === personActions);
        if (!u) return null;
        const m = personMenu(u.id);
        const close = () => setPersonActions(null);
        return (
          <Sheet title={u.name} showTitle={false} onClose={close}>
            <div className="px-5 pt-3 pb-4 flex items-center gap-3">
              <PersonAvatar id={u.id} name={u.name} />
              <div className="min-w-0">
                <p className="font-semibold text-gray-900 truncate">{u.name}</p>
                <p className="text-sm text-gray-500">{m.memberIsAdmin ? 'Admin' : 'Member'}</p>
              </div>
            </div>
            <div className="mx-4 rounded-2xl bg-gray-100 overflow-hidden divide-y divide-gray-200/80">
              {m.canAdmin && (
                <button
                  className={sheetItem}
                  disabled={m.memberIsAdmin && m.isLastAdmin}
                  onClick={async () => {
                    close();
                    if (m.memberIsAdmin) { await demoteAdmin(u.id); showToast(`${u.name} is no longer an admin`); }
                    else { await promoteToAdmin(u.id); showToast(`${u.name} is now an admin`); }
                  }}
                >
                  {m.memberIsAdmin
                    ? <><ShieldOff className="w-5 h-5 text-gray-500" aria-hidden="true" /> {m.isLastAdmin ? "Can't remove the last admin" : 'Remove as admin'}</>
                    : <><ShieldCheck className="w-5 h-5 text-gray-500" aria-hidden="true" /> Make admin</>}
                </button>
              )}
              {m.canUnlink && m.claimedId && m.claimedName && (
                <button className={sheetItem} onClick={() => { close(); handleUnlink(u.name, m.claimedId!, m.claimedName!); }}>
                  <Unlink className="w-5 h-5 text-gray-500" aria-hidden="true" /> Unlink from “{m.claimedName}”
                </button>
              )}
              <button className={sheetItem} onClick={close}>
                <X className="w-5 h-5 text-gray-500" aria-hidden="true" /> Cancel
              </button>
            </div>
          </Sheet>
        );
      })()}

      {isAddExpenseOpen && (
        <AddExpenseModal
          onClose={() => { setIsAddExpenseOpen(false); setPrefill(undefined); }}
          users={groupUsers}
          prefill={prefill}
        />
      )}

      {openExpense && (
        <AddExpenseModal
          key={openExpense.id}
          expense={openExpense}
          readOnly={openExpense.createdBy !== user?.uid && !isAdmin}
          settledBefore={lastSettledAt !== null && openExpense.createdAt <= lastSettledAt}
          onClose={() => setOpenExpense(null)}
          onDelete={isAdmin ? () => { const e = openExpense; setOpenExpense(null); handleDeleteExpense(e); } : undefined}
          users={groupUsers}
        />
      )}

      {isSettleOpen && (
        <SettleModal
          pendingTransactions={settlementPlan}
          groupName={currentGroup.name}
          currency={currency}
          getUserName={getUserName}
          currentUserId={user?.uid || ''}
          onRecord={async (selected) => { await recordSettlements(selected); }}
          payIdOf={uid => (currentGroup.members.includes(uid) ? payIds[uid] : undefined)}
          payIdChangedAtOf={uid => payIdChangedAt[uid]}
          members={currentGroup.members}
          onClose={() => setIsSettleOpen(false)}
        />
      )}
    </div>
  );
};
