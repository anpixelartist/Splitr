import React, { useEffect, useMemo, useState } from 'react';
import { useLoadingScreen } from '../components/LoadingScreen';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronDown, ReceiptText } from 'lucide-react';
import { GroupPickList } from '../components/GroupPickList';
import { clearShares, isShareId, readShare, type ShareMeta } from '../lib/shareInbox';
import { parseReceipt, type ParsedReceipt, type ReceiptApp } from '../lib/receipts';
import { handOffReceipt } from '../lib/receipts/handoff';
import { readAndParse, toReceipt, type ReadResult } from '../lib/receipts/read';
import { clearAppFragment, decodeAppReceipt, takeAppFragment } from '../lib/receipts/appHandoff';
import { byRecent, defaultGroupFor, prefillParams } from '../lib/prefill';
import { useGroup } from '../context/GroupContext';
import { DEFAULT_CURRENCY, formatDate, formatMoney } from '../lib/money';
import type { Group } from '../types';

const APP_NAMES: Record<ReceiptApp, string> = {
  phonepe: 'PhonePe', bhim: 'BHIM', supermoney: 'super.money', paytm: 'Paytm', gpay: 'Google Pay',
};

// Receipts that are not a payment you made: nothing is filled in from them
const NOT_PAID: Record<NonNullable<ParsedReceipt['notPaid']>, string> = {
  failed: 'This payment failed, so no money left your account. Nothing was filled in.',
  pending: 'This payment is still pending. Add it once it’s successful, or type it in yourself.',
  received: 'This is money you received, not a payment you made. Nothing was filled in.',
};

type Loaded = (ReadResult & { rejected?: ShareMeta['rejected'] }) | null;

// One load per share, so React's double effect in development doesn't read a
// share that the first run already deleted. How far it got goes to whichever
// screen is showing it now.
const loads = new Map<string, Promise<Loaded>>();
type Progress = { status: 'loading' | 'reading'; progress?: number };
// Lets the loading screen's Cancel stop the reading
const aborts = new Map<string, AbortController>();
const listeners = new Map<string, (p: Progress) => void>();
const latest = new Map<string, Progress>();
const notify = (id: string, p: Progress) => { latest.set(id, p); listeners.get(id)?.(p); };

// The Android app read the receipt with ML Kit and put the result in the
// address's fragment (never sent to a server). No image is needed.
function loadFromApp(fragment: string | undefined): Loaded {
  const shared = fragment ? decodeAppReceipt(fragment) : undefined;
  if (!shared) return null;
  const parsed = parseReceipt({ text: shared.text, fileName: shared.fileName, sharedAt: shared.sharedAt, ocr: shared.ocr });
  return { parsed, receipt: toReceipt(parsed) };
}

async function load(id: string): Promise<Loaded> {
  const share = await readShare(id);
  // The receipt is now only in memory: delete it from the phone's storage right away
  await clearShares();
  if (!share) return null;
  const { meta, image } = share;
  const input = { text: meta.text ?? meta.title, fileName: meta.fileName, sharedAt: new Date(meta.sharedAt) };
  if (image) notify(id, { status: 'reading', progress: 0 });
  const abort = new AbortController();
  aborts.set(id, abort);
  // The reference stays in memory: it's hashed with the chosen group's key
  // (lib/receipts/key.ts), and only that hash is ever saved
  const read = await readAndParse(input, image, { signal: abort.signal, onProgress: progress => notify(id, { status: 'reading', progress }) });
  aborts.delete(id);
  return { ...read, rejected: meta.rejected };
}

/**
 * /share?id=…: a receipt shared from a UPI app, read on this phone, then sent to a group's Add Expense.
 * /share?from=app#r=…: the same, already read by the Android app.
 */
export const SharePage: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const id = params.get('id');
  const fromApp = params.get('from') === 'app';
  // A second share can arrive as only a new fragment, with no page load
  const [handoff, setHandoff] = useState(0);
  useEffect(() => {
    const again = () => setHandoff(n => n + 1);
    window.addEventListener('hashchange', again);
    return () => window.removeEventListener('hashchange', again);
  }, []);
  const invalid = params.get('error') === '1' || (!fromApp && !isShareId(id));
  const [status, setStatus] = useState<'loading' | 'reading' | 'done'>('loading');
  const [progress, setProgress] = useState<number | undefined>(undefined);
  const [result, setResult] = useState<Loaded>(null);
  const [choosing, setChoosing] = useState(false);
  const { groups } = useGroup();
  // Suggested group: the rupee group you add expenses to most
  const suggested = useMemo(() => defaultGroupFor(byRecent(groups), DEFAULT_CURRENCY), [groups]);

  useEffect(() => {
    if (invalid) return;
    // The app's hand-off is read (and wiped from the address) once, whatever re-renders
    const fragment = fromApp ? takeAppFragment() : undefined;
    const key = fromApp ? `app:${handoff}:${fragment ?? ''}` : id!;
    let live = true;
    const show = (p: Progress) => { if (live) { setStatus(p.status); setProgress(p.progress); } };
    listeners.set(key, show);
    const seen = latest.get(key);
    if (seen) show(seen);
    if (!loads.has(key)) loads.set(key, fromApp ? Promise.resolve(loadFromApp(fragment)) : load(id!));
    loads.get(key)!.then(r => { if (live) { setResult(r); setStatus('done'); } }, () => { if (live) setStatus('done'); });
    return () => { live = false; if (listeners.get(key) === show) listeners.delete(key); };
  }, [id, invalid, fromApp, handoff]);

  // The app's full-screen loader; while reading, the coin turns with the work
  useLoadingScreen(status !== 'done' && !invalid, status === 'reading' ? 'Reading the receipt' : 'Opening the receipt', {
    detail: 'Read on this phone. Nothing is uploaded.',
    progress: status === 'reading' ? progress : undefined,
    onCancel: status === 'reading' && id ? () => aborts.get(id)?.abort() : undefined,
  });

  const parsed = result?.parsed;
  const pick = (group: Group) => {
    clearAppFragment();
    // A rupee amount only fills in a rupee group: ₹500 must never become £500
    const inr = (group.currency ?? DEFAULT_CURRENCY) === 'INR';
    const q = prefillParams({ amount: inr ? parsed?.amount : undefined, description: parsed?.payee });
    navigate(`/group/${group.id}?${q}`, { replace: true, state: result?.receipt ? { receipt: handOffReceipt(result.receipt) } : null });
  };

  return (
    <div className="max-w-md md:max-w-2xl mx-auto p-4 space-y-6">
      <header className="flex items-center gap-3 py-4">
        <button
          onClick={() => { clearAppFragment(); navigate('/', { replace: true }); }}
          className="p-2 -ml-2 rounded-full hover:bg-gray-100 transition-colors"
          aria-label="Cancel"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-[1.375rem] font-bold tracking-tight">Add a payment</h1>
      </header>

      {status !== 'done' && !invalid ? (
        // Covered by the full-screen loader; this keeps the page from jumping
        <div className="min-h-[12rem]" aria-hidden="true" />
      ) : !result ? (
        <div className="bg-surface rounded-3xl p-8 text-center space-y-2">
          <p className="font-semibold text-gray-900">Nothing to add</p>
          <p className="text-sm text-gray-500">Share the receipt from your UPI app again: tap Share, then Splitr.</p>
        </div>
      ) : (
        <>
          <section className="bg-surface rounded-3xl p-5 space-y-3" aria-label="What the receipt says">
            <div className="flex items-center gap-2 text-sm text-gray-500">
              <ReceiptText className="w-4 h-4" />
              {parsed?.app ? `From ${APP_NAMES[parsed.app]}` : 'From a shared receipt'}
              {parsed?.date && <> · {formatDate(`${parsed.date}T12:00:00`)}</>}
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-gray-500">Amount</dt>
              <dd className="font-semibold text-gray-900">
                {parsed?.amount ? formatMoney(Number(parsed.amount), 'INR') : <span className="font-normal text-gray-400">Not read: you’ll type it</span>}
              </dd>
              <dt className="text-gray-500">Paid to</dt>
              <dd className="font-semibold text-gray-900 break-words">
                {parsed?.payee ?? <span className="font-normal text-gray-400">Not read: you’ll type it</span>}
              </dd>
            </dl>
            {parsed?.notPaid && (
              <p className="text-sm text-amber-700 dark:text-amber-300" role="status">
                {NOT_PAID[parsed.notPaid]}
              </p>
            )}
            {result.stopped && result.stopped !== 'cancelled' && !parsed?.amount && (
              <p className="text-sm text-amber-700 dark:text-amber-300" role="status">
                {result.stopped === 'timeout' ? 'Reading took too long on this phone, so you’ll type it in.' : 'The receipt couldn’t be read, so you’ll type it in.'}
              </p>
            )}
            {result.rejected && (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                {result.rejected === 'size' ? 'The image was too big to read (over 10 MB).' : 'That file isn’t a receipt image, so it wasn’t read.'}
              </p>
            )}
            <p className="text-xs text-gray-400">You’ll check everything before it’s saved.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold tracking-tight px-1">Add to</h2>
            {suggested ? (
              <>
                <div className="bg-surface rounded-3xl p-4 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white font-semibold shrink-0">
                    {suggested.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-gray-900 truncate">{suggested.name}</p>
                    <p className="text-sm text-gray-500">{suggested.currency ?? DEFAULT_CURRENCY}</p>
                  </div>
                </div>
                <button
                  onClick={() => pick(suggested)}
                  className="w-full bg-blue-600 text-white font-bold py-3.5 rounded-2xl active:scale-[0.98] transition-all"
                >
                  Add to {suggested.name}
                </button>
                {groups.length > 1 && (
                  <button
                    onClick={() => setChoosing(c => !c)}
                    aria-expanded={choosing}
                    className="w-full flex items-center justify-center gap-1 text-blue-600 font-semibold py-2"
                  >
                    Choose another group <ChevronDown className={`w-4 h-4 transition-transform ${choosing ? 'rotate-180' : ''}`} />
                  </button>
                )}
                {choosing && (
                  <>
                    {parsed?.amount && (
                      <p className="text-sm text-gray-500 px-1">In a group that doesn’t use rupees, you’ll type the amount in its currency.</p>
                    )}
                    <GroupPickList onPick={pick} exclude={suggested.id} />
                  </>
                )}
              </>
            ) : (
              <GroupPickList onPick={pick} />
            )}
          </section>
        </>
      )}
    </div>
  );
};
