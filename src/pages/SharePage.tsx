import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronDown, Loader2, ReceiptText, ShieldCheck } from 'lucide-react';
import { GroupPickList } from '../components/GroupPickList';
import { clearShares, isShareId, readShare, type ShareMeta } from '../lib/shareInbox';
import { hashRef, parseReceipt, type ParsedReceipt, type ReceiptApp } from '../lib/receipts';
import { readReceiptText } from '../lib/receipts/ocr';
import { byRecent, defaultGroupFor, prefillParams } from '../lib/prefill';
import { useGroup } from '../context/GroupContext';
import { DEFAULT_CURRENCY, formatDate, formatMoney } from '../lib/money';
import type { ExpenseSource, Group } from '../types';

const APP_NAMES: Record<ReceiptApp, string> = {
  phonepe: 'PhonePe', bhim: 'BHIM', supermoney: 'super.money', paytm: 'Paytm', gpay: 'Google Pay',
};

type Loaded = { parsed: ParsedReceipt; source?: ExpenseSource; rejected?: ShareMeta['rejected'] } | null;

// One load per share, so React's double effect in development doesn't read a
// share that the first run already deleted
const loads = new Map<string, Promise<Loaded>>();

async function load(id: string, onReading: (parsed: ParsedReceipt) => void): Promise<Loaded> {
  const share = await readShare(id);
  // The receipt is now only in memory: delete it from the phone's storage right away
  await clearShares();
  if (!share) return null;
  const { meta, image } = share;
  const input = { text: meta.text ?? meta.title, fileName: meta.fileName, sharedAt: new Date(meta.sharedAt) };
  let parsed = parseReceipt(input);
  if (image) {
    onReading(parsed);
    try {
      parsed = parseReceipt({ ...input, ocrText: await readReceiptText(image) });
    } catch {
      // Couldn't read the image: keep what the share text and file name gave
    }
  }
  // Only the hash of the reference goes any further than this page
  const source: ExpenseSource | undefined = parsed.ref
    ? { kind: 'upi', app: parsed.app ?? 'other', refHash: await hashRef(parsed.ref) }
    : undefined;
  return { parsed, source, rejected: meta.rejected };
}

/** /share?id=…: a receipt shared from a UPI app, read on this phone, then sent to a group's Add Expense */
export const SharePage: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const id = params.get('id');
  const invalid = params.get('error') === '1' || !isShareId(id);
  const [status, setStatus] = useState<'loading' | 'reading' | 'done'>('loading');
  const [result, setResult] = useState<Loaded>(null);
  const [choosing, setChoosing] = useState(false);
  const { groups } = useGroup();
  // Suggested group: the rupee group you add expenses to most
  const suggested = useMemo(() => defaultGroupFor(byRecent(groups), DEFAULT_CURRENCY), [groups]);

  useEffect(() => {
    if (invalid || !id) return;
    let live = true;
    if (!loads.has(id)) loads.set(id, load(id, () => { if (live) setStatus('reading'); }));
    loads.get(id)!.then(r => { if (live) { setResult(r); setStatus('done'); } }, () => { if (live) setStatus('done'); });
    return () => { live = false; };
  }, [id, invalid]);

  const parsed = result?.parsed;
  const pick = (group: Group) => {
    // A rupee amount only fills in a rupee group: ₹500 must never become £500
    const inr = (group.currency ?? DEFAULT_CURRENCY) === 'INR';
    const q = prefillParams({ amount: inr ? parsed?.amount : undefined, description: parsed?.payee });
    navigate(`/group/${group.id}?${q}`, { replace: true, state: result?.source ? { source: result.source } : null });
  };

  return (
    <div className="max-w-md md:max-w-2xl mx-auto p-4 space-y-6">
      <header className="flex items-center gap-3 py-4">
        <button
          onClick={() => navigate('/', { replace: true })}
          className="p-2 -ml-2 rounded-full hover:bg-gray-100 transition-colors"
          aria-label="Cancel"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-[1.375rem] font-bold tracking-tight">Add a payment</h1>
      </header>

      {status !== 'done' && !invalid ? (
        <div className="bg-surface rounded-3xl p-8 text-center space-y-3" role="status">
          <Loader2 className="w-7 h-7 text-blue-600 animate-spin mx-auto" />
          <p className="font-semibold text-gray-900">{status === 'reading' ? 'Reading the receipt…' : 'Opening…'}</p>
          <p className="text-sm text-gray-500 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-4 h-4" /> Read on this phone. Nothing is uploaded.
          </p>
        </div>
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
