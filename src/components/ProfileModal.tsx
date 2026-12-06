import React, { useState, useRef, useEffect } from 'react';
import { X, Pencil, Check, Trash2, Plus, LogOut, Monitor, Sun, Moon, AlertTriangle, Camera, ChevronRight, ArrowLeft, IndianRupee, Palette, Users, Fingerprint, ShieldCheck, Eraser, Sparkles } from 'lucide-react';
import { shrinkPhoto } from '../lib/avatar';
import { APP_LOCK_CHANGED, canLock, disableLock, enableLock, lockFor, unlock } from '../lib/appLock';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getThemePref, setThemePref, type ThemePref } from '../lib/theme';
import { maskUpiId, normaliseUpiId } from '../lib/upi';
import { clearMemory } from '../lib/placeStore';
import { IMPROVE_POLICY_URL, readImproveConsent, setImproveConsent } from '../lib/consent';

const THEME_OPTIONS = [
  { value: 'system', label: 'System', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
] as const;

interface Props {
  onClose: () => void;
}

// The profile is a short list; each row opens its own page in the sheet
type View = 'main' | 'upi' | 'appearance' | 'contacts' | 'signin' | 'improve';
const TITLES: Record<View, string> = {
  main: 'Profile', upi: 'Your UPI ID', appearance: 'Appearance', contacts: 'Contacts', signin: 'Sign in with Google',
  improve: 'Help improve suggestions',
};

/** One tappable row in a grouped list */
const Row: React.FC<{ icon: React.ReactNode; label: string; value?: React.ReactNode; onClick: () => void; danger?: boolean; action?: boolean }> =
  ({ icon, label, value, onClick, danger, action }) => (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 active:bg-gray-100 transition-colors ${danger ? 'text-red-600' : 'text-gray-900'}`}
    >
      <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${danger ? 'bg-red-50' : 'bg-gray-100 text-gray-600'}`}>{icon}</span>
      <span className="flex-1 font-medium">{label}</span>
      {value !== undefined && <span className="text-sm text-gray-500 truncate max-w-[45%]">{value}</span>}
      {!danger && !action && <ChevronRight className="w-4 h-4 text-gray-300 shrink-0" />}
    </button>
  );

export const ProfileModal: React.FC<Props> = ({ onClose }) => {
  const { userName, updateUserName, upiId, updateUpiId, contacts, addContact, updateContact, removeContact, signInWithGoogle, signOut, isGoogleUser, isLocalOnly, user, authError, clearAuthError, photoURL, hasOwnPhoto, updatePhoto } = useAuth();
  // The address that failed to load, so a new photo gets its own chance
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const showPhoto = !!photoURL && photoURL !== failedPhoto;
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const choosePhoto = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError(null);
    try {
      updatePhoto(await shrinkPhoto(file));
    } catch {
      setPhotoError('That picture couldn’t be used. Try a JPEG or PNG photo.');
    }
  };

  // Name editing
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(userName);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const { showToast } = useToast();
  const [view, setView] = useState<View>('main');
  const [themePref, setThemePrefState] = useState<ThemePref>(getThemePref);
  const [draftUpi, setDraftUpi] = useState(upiId ?? '');
  const upiChanged = draftUpi.trim().toLowerCase() !== (upiId ?? '');
  const upiValid = draftUpi.trim() === '' || !!normaliseUpiId(draftUpi);
  const [savingUpi, setSavingUpi] = useState(false);
  const [upiError, setUpiError] = useState<string | null>(null);
  const saveUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!upiValid || savingUpi) return;
    const next = draftUpi.trim() === '' ? '' : normaliseUpiId(draftUpi)!;
    setUpiError(null);
    setSavingUpi(true);
    try {
      // Adding or changing asks for the screen lock (App lock) and a fresh Google sign-in
      await updateUpiId(next);
      setDraftUpi(next);
      showToast(next ? 'UPI ID saved' : 'UPI ID removed');
      setView('main');
    } catch (err) {
      setUpiError(err instanceof Error ? err.message : 'Your UPI ID couldn’t be saved. Please try again.');
    } finally {
      setSavingUpi(false);
    }
  };

  // App lock: this device's screen lock before Splitr opens (lib/appLock.ts)
  const [lockSupported, setLockSupported] = useState(false);
  const [lockOn, setLockOn] = useState(() => !!(user && lockFor(user.uid)));
  const [lockBusy, setLockBusy] = useState(false);
  useEffect(() => { void canLock().then(setLockSupported); }, []);
  const toggleLock = async () => {
    if (!user || lockBusy) return;
    setLockBusy(true);
    try {
      if (lockOn) {
        // Turning it off needs the screen lock too
        if (!(await unlock(user.uid))) { showToast('Screen lock not confirmed: App lock is still on'); return; }
        disableLock(user.uid);
        setLockOn(false);
        showToast('App lock is off on this device');
      } else {
        await enableLock(user.uid, userName);
        setLockOn(true);
        showToast('App lock is on: Splitr will ask for your screen lock');
      }
      window.dispatchEvent(new Event(APP_LOCK_CHANGED));
    } catch {
      showToast('App lock couldn’t be turned on on this device');
    } finally {
      setLockBusy(false);
    }
  };

  // Contacts
  // "Help improve suggestions": off until the person says yes (lib/consent.ts)
  const [improveOn, setImproveOn] = useState<boolean | null>(null);
  const [improveBusy, setImproveBusy] = useState(false);
  useEffect(() => {
    if (!user || isLocalOnly) return;
    let live = true;
    readImproveConsent(user.uid).then(on => { if (live) setImproveOn(on); }, () => { if (live) setImproveOn(false); });
    return () => { live = false; };
  }, [user, isLocalOnly]);
  const chooseImprove = async (on: boolean) => {
    if (!user) return;
    setImproveBusy(true);
    try {
      await setImproveConsent(user.uid, on);
      setImproveOn(on);
      showToast(on ? 'Thanks! You can turn this off at any time.' : 'Turned off. Your data won’t be used to improve suggestions.');
      setView('main');
    } catch {
      showToast('Couldn’t save that. Check your connection and try again.');
    } finally {
      setImproveBusy(false);
    }
  };

  const clearNames = async () => {
    if (!user || !window.confirm('Clear the names and labels Splitr remembers for you? Your expenses are not changed.')) return;
    try {
      await clearMemory(user.uid);
      showToast('Name & label memory cleared');
    } catch {
      showToast('Couldn’t clear it. Check your connection and try again.');
    }
  };
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [upgradeAcknowledged, setUpgradeAcknowledged] = useState(false);
  const [newContactName, setNewContactName] = useState('');
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [editingContactName, setEditingContactName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const contactEditRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingName) nameInputRef.current?.focus();
  }, [editingName]);

  useEffect(() => {
    if (editingContactId) contactEditRef.current?.focus();
  }, [editingContactId]);

  const saveName = async () => {
    if (draftName.trim()) {
      await updateUserName(draftName.trim());
      showToast('Name saved');
    }
    setEditingName(false);
  };

  const handleAddContact = async () => {
    const name = newContactName.trim();
    if (!name) return;
    await addContact(name);
    setNewContactName('');
    showToast(`${name} added to contacts`);
  };

  const commitContactEdit = async () => {
    if (!editingContactId) return;
    await updateContact(editingContactId, editingContactName);
    setEditingContactId(null);
    showToast('Contact updated');
  };

  const handleDeleteContact = async (id: string) => {
    await removeContact(id);
    setConfirmDeleteId(null);
    showToast('Contact removed');
  };

  return (
    <div className="anim-fade-in fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4">
      <div className="bg-surface w-full max-w-md sheet rounded-t-3xl sm:rounded-3xl shadow-xl flex flex-col max-h-[90dvh] pb-[env(safe-area-inset-bottom)] sm:pb-0">

        {/* Header */}
        <div className="flex items-center gap-2 p-5 border-b shrink-0">
          {view !== 'main' && (
            <button onClick={() => setView('main')} className="p-1.5 -ml-1.5 rounded-full hover:bg-gray-100 text-gray-600" aria-label="Back">
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <h2 className="flex-1 text-lg font-bold text-gray-900">{TITLES[view]}</h2>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-gray-100 text-gray-500" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 p-5 space-y-6">

          {view === 'main' && (
            <>
              {/* ── Identity ── */}
              <section className="flex items-center gap-4">
                <div className="flex flex-col items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="relative w-14 h-14 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    aria-label="Change photo"
                    title="Change photo"
                  >
                    {showPhoto ? (
                      <img
                        src={photoURL!}
                        alt=""
                        width={56}
                        height={56}
                        className="w-14 h-14 rounded-full object-cover bg-blue-100"
                        referrerPolicy="no-referrer"
                        onError={() => setFailedPhoto(photoURL)}
                      />
                    ) : (
                      <span className="w-14 h-14 rounded-full bg-blue-100 text-blue-700 dark:text-blue-300 flex items-center justify-center font-bold text-2xl select-none">
                        {((editingName && draftName) || userName).charAt(0).toUpperCase()}
                      </span>
                    )}
                    <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-blue-600 ring-2 ring-surface flex items-center justify-center">
                      <Camera className="w-3.5 h-3.5 text-white" aria-hidden="true" />
                    </span>
                  </button>
                  {hasOwnPhoto && (
                    <button
                      type="button"
                      onClick={() => { setPhotoError(null); updatePhoto(null); }}
                      className="text-xs text-gray-500 hover:text-red-600"
                    >
                      {isGoogleUser ? 'Use Google’s' : 'Remove'}
                    </button>
                  )}
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => { void choosePhoto(e.target.files?.[0]); e.target.value = ''; }}
                  />
                </div>

                <div className="flex-1 min-w-0">
                  {editingName ? (
                    <div className="flex items-center gap-2">
                      <input
                        ref={nameInputRef}
                        value={draftName}
                        onChange={e => setDraftName(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') saveName();
                          if (e.key === 'Escape') { setDraftName(userName); setEditingName(false); }
                        }}
                        className="flex-1 border-b-2 border-blue-500 outline-none text-lg font-semibold py-0.5 bg-transparent"
                      />
                      <button onClick={saveName} className="p-1.5 text-green-600 dark:text-green-400 hover:bg-green-50 rounded-lg">
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => { setDraftName(userName); setEditingName(false); }}
                        className="p-1.5 text-gray-400 hover:bg-gray-100 rounded-lg"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-semibold text-gray-900 truncate">{userName}</span>
                      <button
                        onClick={() => { setDraftName(userName); setEditingName(true); }}
                        className="p-1.5 text-gray-400 hover:text-blue-500 hover:bg-blue-50 rounded-lg shrink-0"
                        title="Edit name"
                        aria-label="Edit name"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  <p className="text-sm text-gray-500 mt-0.5 truncate">
                    {isGoogleUser ? (user?.email ?? 'Signed in with Google') : isLocalOnly ? 'Saved in this browser only' : 'Guest on this device'}
                  </p>
                  {photoError && <p className="text-sm text-red-600 mt-1">{photoError}</p>}
                </div>
              </section>

              <div className="rounded-2xl border divide-y overflow-hidden bg-surface">
                {!isLocalOnly && upiId !== null && (
                  <Row
                    icon={<IndianRupee className="w-4 h-4" />}
                    label="UPI ID"
                    value={upiId ? maskUpiId(upiId) : <span className="text-blue-600 font-medium">Add</span>}
                    onClick={() => { setDraftUpi(upiId ?? ''); setView('upi'); }}
                  />
                )}
                {lockSupported && user && (
                  <div className="w-full flex items-center gap-3 px-4 py-3">
                    <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 bg-gray-100 text-gray-600"><Fingerprint className="w-4 h-4" /></span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-medium text-gray-900">App lock</span>
                      <span className="block text-xs text-gray-500">Fingerprint, face or PIN to open Splitr and change your UPI ID</span>
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={lockOn}
                      aria-label="App lock"
                      disabled={lockBusy}
                      onClick={() => void toggleLock()}
                      className={`relative shrink-0 w-12 h-7 rounded-full transition-colors disabled:opacity-50 ${lockOn ? 'bg-green-500' : 'bg-gray-300'}`}
                    >
                      <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${lockOn ? 'translate-x-5' : ''}`} />
                    </button>
                  </div>
                )}
                <Row
                  icon={<Palette className="w-4 h-4" />}
                  label="Appearance"
                  value={THEME_OPTIONS.find(o => o.value === themePref)?.label}
                  onClick={() => setView('appearance')}
                />
                {!isLocalOnly && user && (
                  <Row icon={<Eraser className="w-4 h-4" />} label="Clear name & label memory" action onClick={() => void clearNames()} />
                )}
                {!isLocalOnly && user && (
                  <Row
                    icon={<Sparkles className="w-4 h-4" />}
                    label="Help improve suggestions"
                    value={improveOn === null ? undefined : improveOn ? 'On' : 'Off'}
                    onClick={() => setView('improve')}
                  />
                )}
                <Row
                  icon={<Users className="w-4 h-4" />}
                  label="Contacts"
                  value={contacts.length > 0 ? String(contacts.length) : undefined}
                  onClick={() => setView('contacts')}
                />
              </div>

              {isGoogleUser ? (
                <div className="rounded-2xl border overflow-hidden bg-surface">
                  <Row icon={<LogOut className="w-4 h-4" />} label="Sign out" danger onClick={async () => { await signOut(); onClose(); }} />
                </div>
              ) : isLocalOnly ? (
                <p className="text-xs text-gray-400 text-center">Google sign-in and sharing need Firebase to be configured (see DEPLOYMENT.md).</p>
              ) : (
                <div className="space-y-2">
                  <div className="rounded-2xl border overflow-hidden bg-surface">
                    <Row
                      icon={<svg viewBox="0 0 48 48" className="w-4 h-4" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.31-8.16 2.31-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>}
                      label="Sign in with Google"
                      onClick={() => { setUpgradeAcknowledged(false); setView('signin'); }}
                    />
                  </div>
                  <p className="text-xs text-gray-400 px-1">Use Splitr on all your devices. Your groups come with you.</p>
                </div>
              )}

              <p className="text-xs text-gray-400 text-center pt-2 pb-1">
                Questions or problems?{' '}
                <a href="mailto:splitr.support1@gmail.com" className="underline hover:text-blue-600">splitr.support1@gmail.com</a>
              </p>
            </>
          )}

          {/* ── Appearance ── */}
          {view === 'appearance' && (
          <section>
            <div className="grid grid-cols-3 bg-gray-100 rounded-xl p-1" role="radiogroup" aria-label="Theme">
              {THEME_OPTIONS.map(({ value, label, Icon }) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={themePref === value}
                  onClick={() => { setThemePref(value); setThemePrefState(value); }}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                    themePref === value ? 'bg-surface shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                </button>
              ))}
            </div>
          </section>
          )}

          {/* ── Opt-in notice for improving suggestions (privacy policy, "Improving suggestions") ── */}
          {view === 'improve' && !isLocalOnly && user && (
          <section className="space-y-4 text-sm text-gray-600">
            <p className="text-gray-900">
              Splitr suggests a label and a name when you add an expense. With your permission, we use the labels and names you
              choose to make those suggestions better for everyone. It’s off unless you turn it on.
            </p>
            <div className="space-y-1.5">
              <p className="font-semibold text-gray-900">What we’d use</p>
              <ul className="list-disc pl-5 space-y-1">
                <li>The names and labels of expenses <em>you</em> add, and whether you picked the label or kept our suggestion</li>
                <li>The amount rounded to a range (such as ₹100–500), and the time of day</li>
                <li>Which UPI app a receipt came from</li>
              </ul>
            </div>
            <div className="space-y-1.5">
              <p className="font-semibold text-gray-900">What we never use</p>
              <ul className="list-disc pl-5 space-y-1">
                <li>Your name, email or account, people’s names (removed from expense names), group names or members</li>
                <li>UPI IDs, transaction references, bank details or receipt images</li>
              </ul>
            </div>
            <div className="space-y-1.5">
              <p className="font-semibold text-gray-900">Our promise</p>
              <p>
                We use this only to improve Splitr’s suggestions. Never for ads, never sold or shared with anyone, never to make
                decisions about you. If we ever want to use it for anything else, we’ll ask you again first.
              </p>
            </div>
            <p>
              You can turn it off here at any time; we then stop using your data and delete it from our training copy within 30 days.
              Splitr works the same either way. We haven’t started collecting yet: if you say yes now, nothing is copied until we do,
              and we’ll update the policy first.
            </p>
            <a href={IMPROVE_POLICY_URL} target="_blank" rel="noopener noreferrer" className="inline-block text-blue-600 font-medium">
              Read the full details in our privacy policy
            </a>
            <div className="flex gap-3 pt-1">
              {improveOn ? (
                <button type="button" disabled={improveBusy} onClick={() => void chooseImprove(false)}
                  className="flex-1 py-3 rounded-2xl font-semibold bg-gray-100 text-gray-900 disabled:opacity-50">
                  Turn off
                </button>
              ) : (
                <>
                  <button type="button" disabled={improveBusy} onClick={() => setView('main')}
                    className="flex-1 py-3 rounded-2xl font-semibold bg-gray-100 text-gray-900 disabled:opacity-50">
                    Not now
                  </button>
                  <button type="button" disabled={improveBusy} onClick={() => void chooseImprove(true)}
                    className="flex-1 py-3 rounded-2xl font-semibold bg-blue-600 text-white disabled:opacity-50">
                    I agree, turn on
                  </button>
                </>
              )}
            </div>
          </section>
          )}

          {/* ── UPI ID for Pay & split (signed-in only: guests have no shared groups) ── */}
          {view === 'upi' && !isLocalOnly && upiId !== null && (
            <section>
              <p className="text-sm text-gray-500 mb-3">Optional. People who owe you get a Pay button in Settle up: it shows a QR their UPI app scans, with your UPI ID and the amount filled in. Only people in your groups can see your ID.</p>
              {isGoogleUser ? (
                <p className="text-xs text-gray-400 mb-2 flex items-start gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden="true" />
                  To change it, you’ll confirm it’s you with Google{lockOn ? ' and your screen lock' : ''}. People paying you are told for 2 days after it changes.
                </p>
              ) : (
                <p className="text-sm text-gray-600 mb-2">
                  {upiId ? 'Guest accounts can only remove a UPI ID. ' : ''}Sign in with Google to {upiId ? 'change it' : 'receive payments'}: changing a UPI ID needs you to confirm it’s you, which a guest account can’t do.
                </p>
              )}
              {(isGoogleUser || !!upiId) && (
              <form onSubmit={e => void saveUpi(e)} className="flex gap-2">
                <input
                  type="text"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="name@okbank"
                  aria-label="Your UPI ID"
                  aria-invalid={!upiValid}
                  value={draftUpi}
                  onChange={e => setDraftUpi(e.target.value)}
                  autoFocus
                  className={`flex-1 min-w-0 border rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-blue-500 ${upiValid ? 'border-gray-300' : 'border-red-400'}`}
                />
                <button
                  type="submit"
                  disabled={!upiChanged || !upiValid || savingUpi || (!isGoogleUser && draftUpi.trim() !== '')}
                  className="px-4 rounded-xl bg-blue-600 text-white font-semibold disabled:opacity-40"
                >
                  {savingUpi ? 'Saving…' : draftUpi.trim() === '' && upiId ? 'Remove' : 'Save'}
                </button>
              </form>
              )}
              {!upiValid && <p className="text-sm text-red-600 mt-1.5">That doesn’t look like a UPI ID (like name@okbank).</p>}
              {upiError && <p role="alert" className="text-sm text-red-600 mt-1.5">{upiError}</p>}
            </section>
          )}

          {/* ── Sign in (guests) ── */}
          {view === 'signin' && !isGoogleUser && !isLocalOnly && (
              <div className="space-y-3">
                <p className="text-sm text-gray-600">You're a guest: your profile lives only on this device. Signed in, it's on all your devices.</p>
                {(googleError ?? authError) && (
                  <p role="alert" className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 border border-amber-200 rounded-lg p-2">
                    {googleError ?? authError}
                  </p>
                )}
                {/* Guests must acknowledge the risk before leaving for Google */}
                  <div className="anim-fade-in bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
                    <p className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Before you sign in
                    </p>
                    <ul className="text-sm text-gray-700 space-y-1.5 list-disc pl-5">
                      <li>Your groups, expenses and contacts are tied to this guest profile on this device.</li>
                      <li>With a Google account that's <strong>new to Splitr</strong>, everything moves into it and nothing is lost.</li>
                      <li>With a Google account <strong>already used with Splitr</strong>, you switch to that account and your guest data on this device <strong>can be lost</strong>.</li>
                    </ul>
                    <label className="flex items-start gap-2.5 text-sm text-gray-800 cursor-pointer">
                      <input
                        type="checkbox"
                        className="w-5 h-5 mt-0.5 shrink-0 rounded"
                        checked={upgradeAcknowledged}
                        onChange={e => setUpgradeAcknowledged(e.target.checked)}
                      />
                      I understand I could lose my guest data
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => { setUpgradeAcknowledged(false); setView('main'); }}
                        className="flex-1 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium hover:bg-gray-200"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={!upgradeAcknowledged || googleLoading}
                        onClick={async () => {
                          setGoogleError(null);
                          clearAuthError();
                          setGoogleLoading(true);
                          try {
                            await signInWithGoogle();
                          } catch (err) {
                            setGoogleError(err instanceof Error ? err.message : 'Google sign-in failed. Please try again.');
                          } finally {
                            setGoogleLoading(false);
                          }
                        }}
                        className="flex-1 py-2.5 rounded-xl bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                      >
                        {googleLoading && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                        Continue to Google
                      </button>
                    </div>
                  </div>
              </div>
          )}

          {/* ── Contacts ── */}
          {view === 'contacts' && (
          <section>
            {/* Add new */}
            <div className="mb-1">
            <div className="flex items-center gap-2 border rounded-xl px-3 py-2 focus-within:ring-2 focus-within:ring-blue-500 bg-gray-50">
              <Plus className="w-4 h-4 text-gray-400 shrink-0" />
              <input
                type="text"
                placeholder="Add a contact…"
                value={newContactName}
                onChange={e => setNewContactName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAddContact()}
                className="flex-1 text-base sm:text-sm outline-none bg-transparent placeholder-gray-400 py-0.5"
              />
              {newContactName.trim() && (
                <button
                  onClick={handleAddContact}
                  className="text-xs px-2.5 py-1 rounded-lg shrink-0 bg-blue-600 text-white hover:bg-blue-700 transition-all"
                >
                  Add
                </button>
              )}
            </div>
            </div>

            {contacts.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-4">
                No contacts yet. Add people you split with often so you can quickly pick them when creating a group.
              </p>
            ) : (
              <div className="rounded-xl border divide-y bg-surface">
                {contacts.map(contact => {
                  const isEditing = editingContactId === contact.id;
                  const isConfirming = confirmDeleteId === contact.id;

                  return (
                    <div key={contact.id} className="flex items-center gap-3 px-3 py-2.5">
                      <div className="w-8 h-8 rounded-full bg-gray-100 text-gray-600 flex items-center justify-center font-bold text-sm shrink-0">
                        {contact.name.charAt(0).toUpperCase()}
                      </div>

                      {isEditing ? (
                        <input
                          ref={contactEditRef}
                          value={editingContactName}
                          onChange={e => setEditingContactName(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') commitContactEdit();
                            if (e.key === 'Escape') setEditingContactId(null);
                          }}
                          className="flex-1 text-base sm:text-sm border-b border-blue-400 outline-none py-0.5 font-medium"
                        />
                      ) : (
                        <span className="flex-1 text-sm font-medium text-gray-800 truncate">
                          {contact.name}
                        </span>
                      )}

                      <div className="flex items-center gap-1 shrink-0">
                        {isEditing ? (
                          <>
                            <button onClick={commitContactEdit} className="p-1.5 text-green-600 dark:text-green-400 hover:bg-green-50 rounded-lg">
                              <Check className="w-4 h-4" />
                            </button>
                            <button onClick={() => setEditingContactId(null)} className="p-1.5 text-gray-400 hover:bg-gray-100 rounded-lg">
                              <X className="w-4 h-4" />
                            </button>
                          </>
                        ) : isConfirming ? (
                          <>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-xs px-2 py-1 border rounded-lg text-gray-500 hover:bg-gray-50"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => handleDeleteContact(contact.id)}
                              className="text-xs px-2 py-1 bg-red-600 text-white rounded-lg hover:bg-red-700"
                            >
                              Delete
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => {
                                setEditingContactId(contact.id);
                                setEditingContactName(contact.name);
                                setConfirmDeleteId(null);
                              }}
                              className="p-1.5 text-gray-400 hover:text-blue-500 hover:bg-blue-50 rounded-lg"
                              title="Rename"
                              aria-label={`Rename ${contact.name}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => { setConfirmDeleteId(contact.id); setEditingContactId(null); }}
                              className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg"
                              title="Delete"
                              aria-label={`Delete ${contact.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          )}
        </div>
      </div>
    </div>
  );
};
