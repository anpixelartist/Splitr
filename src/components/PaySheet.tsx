import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, Copy, Download, Loader2, QrCode, Share2, ShieldCheck } from 'lucide-react';
import { formatMoney } from '../lib/money';
import { maskUpiId, upiPayLink } from '../lib/upi';
import { IOS_UPI_APPS, UPI_CHOOSER_LINK } from '../lib/upiApps';
import { androidAppPayLink, inAndroidApp, isAndroid, isIOS } from '../lib/platform';
import { qrModules, qrPath, qrPng } from '../lib/qr';

/** NPCI's limit for paying a person from a shared QR image */
export const SHARED_QR_LIMIT = 2000;

interface Props {
  /** pay: I pay them. receive: they pay me, scanning my QR */
  mode: 'pay' | 'receive';
  /** The other person */
  otherName: string;
  /** Who gets the money, and their UPI ID */
  payeeName: string;
  upiId: string;
  amount: number;
  note: string;
  /** "today", "yesterday"…: the payee changed their UPI ID in the last 48 hours */
  changedWhen?: string;
  onRecord: () => Promise<void>;
  onBack: () => void;
}

const canShareImages = () => {
  try {
    return typeof navigator !== 'undefined' && !!navigator.canShare
      && navigator.canShare({ files: [new File([new Uint8Array(1)], 'qr.png', { type: 'image/png' })] });
  } catch { return false; }
};

/**
 * Pay a group member with a QR the payer's own UPI app reads: the UPI ID and
 * amount fill in there, and the payer checks the name and enters their PIN.
 * Splitr never sees the payment, so the payee's confirmation stays the proof.
 */
export const PaySheet: React.FC<Props> = ({ mode, otherName, payeeName, upiId, amount, note, changedWhen, onRecord, onBack }) => {
  const link = useMemo(() => upiPayLink({ upiId, name: payeeName, amount, note }), [upiId, payeeName, amount, note]);
  const modules = useMemo(() => (link ? qrModules(link) : null), [link]);
  const [busy, setBusy] = useState<'share' | 'save' | 'record' | null>(null);
  const [copied, setCopied] = useState<'id' | 'amount' | null>(null);
  const [showId, setShowId] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = formatMoney(amount, 'INR');
  const fileName = `splitr-pay-${payeeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
  const caption = `Pay ${payeeName} ${money}`;
  const overLimit = amount > SHARED_QR_LIMIT;
  const paying = mode === 'pay';

  const image = async () => new File([await qrPng(modules!, caption)], fileName, { type: 'image/png' });

  const share = async () => {
    setBusy('share'); setError(null);
    try {
      await navigator.share({ files: [await image()] });
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setError('Couldn’t share the QR. Save it instead.');
    } finally { setBusy(null); }
  };

  const save = async () => {
    setBusy('save'); setError(null);
    // iPhone: a download lands in Files, which UPI apps can't scan from; the
    // share sheet's Save Image puts it in Photos
    if (platform === 'ios' && shareable) {
      try {
        await navigator.share({ files: [await image()] });
        setSaved(true);
      } catch (e) {
        if ((e as Error)?.name !== 'AbortError') setError('Couldn’t save the QR. Touch and hold it, then Save to Photos.');
      } finally { setBusy(null); }
      return;
    }
    try {
      const url = URL.createObjectURL(await image());
      const a = document.createElement('a');
      a.href = url; a.download = fileName; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setSaved(true);
    } catch {
      setError('Couldn’t save the QR.');
    } finally { setBusy(null); }
  };

  const copy = async (what: 'id' | 'amount') => {
    try {
      await navigator.clipboard.writeText(what === 'id' ? upiId : amount.toFixed(2));
      setCopied(what);
      setTimeout(() => setCopied(c => (c === what ? null : c)), 2000);
    } catch { setError('Couldn’t copy. Select the text instead.'); }
  };

  const record = async () => {
    setBusy('record');
    try { await onRecord(); } finally { setBusy(null); }
  };

  const shareable = canShareImages();
  // The Splitr Android app, Android's browser, an iPhone, or a computer
  const platform = inAndroidApp() ? 'app' : isAndroid() ? 'android' : isIOS() ? 'ios' : 'computer';
  const appButton = 'w-full text-center py-3 rounded-2xl bg-gray-100 text-gray-900 font-semibold active:scale-[0.98]';

  return (
    <div className="bg-surface w-full max-w-md sheet rounded-t-3xl sm:rounded-3xl shadow-xl flex flex-col max-h-[90dvh] overflow-hidden pb-[env(safe-area-inset-bottom)] sm:pb-0">
      <div className="p-4 border-b flex items-center gap-2 shrink-0">
        <button onClick={onBack} disabled={busy === 'record'} className="p-2 -ml-2 rounded-full hover:bg-gray-100 disabled:opacity-40" aria-label="Back">
          <ArrowLeft className="w-5 h-5 text-gray-600" />
        </button>
        <div className="min-w-0">
          <h2 className="text-lg font-bold truncate">{paying ? `Pay ${otherName} ${money}` : `${otherName} pays you ${money}`}</h2>
          <p className="text-sm text-gray-500 truncate">
            {paying ? 'Save the QR, then scan it in your UPI app' : `Ask ${otherName} to scan this with any UPI app`}
          </p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {modules ? (
          <figure className="mx-auto w-56 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-gray-200">
            <svg viewBox={`-2 -2 ${modules.length + 4} ${modules.length + 4}`} className="w-full h-auto" role="img" aria-label={`QR code: ${caption}`} shapeRendering="crispEdges">
              <rect x={-2} y={-2} width={modules.length + 4} height={modules.length + 4} fill="#fff" />
              <path d={qrPath(modules)} fill="#000" />
            </svg>
            <figcaption className="text-center text-xs text-gray-600 mt-1">{maskUpiId(upiId)}</figcaption>
          </figure>
        ) : (
          <p className="text-sm text-red-600 text-center">This amount can’t be paid by UPI (over ₹1,00,000).</p>
        )}

        {modules && paying && link && platform === 'app' && (
          // The Android app: its own screen saves the QR to Photos (replacing the
          // last one) and lists the UPI apps on this phone
          <div className="space-y-3">
            <a href={androidAppPayLink(link)} className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white font-semibold py-3.5 rounded-2xl active:scale-[0.98]">
              <QrCode className="w-5 h-5" /> Save QR &amp; open UPI app
            </a>
            <ol className="rounded-2xl border border-gray-200 px-4 py-3 space-y-1.5 text-sm text-gray-700 list-decimal list-inside marker:text-gray-400">
              <li>Pick your UPI app from the list</li>
              <li>Tap <strong>Scan</strong>, then the <strong>gallery</strong> icon</li>
              <li>Pick the Splitr QR: {payeeName}’s name and {money} fill in</li>
            </ol>
            {overLimit && <p className="text-xs text-gray-500 text-center">Above {formatMoney(SHARED_QR_LIMIT, 'INR')}, a UPI app may decline a QR from the gallery: then pay by UPI ID.</p>}
          </div>
        )}

        {modules && paying && platform !== 'app' && (
          <div className="space-y-3">
            <button onClick={save} disabled={!!busy} className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white font-semibold py-3.5 rounded-2xl active:scale-[0.98] disabled:opacity-60">
              {busy === 'save' ? <Loader2 className="w-5 h-5 animate-spin" /> : saved ? <Check className="w-5 h-5" /> : <Download className="w-5 h-5" />}
              {saved ? 'QR saved' : platform === 'ios' ? 'Save QR to Photos' : 'Save QR'}
            </button>
            <ol className="rounded-2xl border border-gray-200 px-4 py-3 space-y-1.5 text-sm text-gray-700 list-decimal list-inside marker:text-gray-400">
              {platform === 'ios' && <li>Tap <strong>Save QR to Photos</strong>, then <strong>Save Image</strong></li>}
              <li>Open your UPI app{platform === 'android' || platform === 'ios' ? ' below' : ' (GPay, PhonePe, Paytm…)'}</li>
              <li>Tap <strong>Scan</strong>, then the <strong>gallery</strong> icon</li>
              <li>Pick the Splitr QR: {payeeName}’s name and {money} fill in</li>
            </ol>
            {platform === 'android' && (
              <>
                <a href={UPI_CHOOSER_LINK} className={`block ${appButton}`}>Open UPI app</a>
                <p className="text-xs text-gray-500 text-center">PhonePe, Paytm and some others show an error first: close it, then tap Scan.</p>
              </>
            )}
            {platform === 'ios' && (
              <div className="grid grid-cols-4 gap-2">
                {IOS_UPI_APPS.map(app => (
                  <a key={app.name} href={app.url} className="text-center py-2.5 rounded-xl bg-gray-100 text-gray-800 text-sm font-semibold active:scale-[0.97]">
                    {app.name}
                  </a>
                ))}
              </div>
            )}
            {(platform === 'computer' || overLimit) && (
              <p className="text-xs text-gray-500 text-center">
                {platform === 'computer' && 'On a computer? Scan this screen with your phone’s UPI app instead.'}
                {overLimit && ` Above ${formatMoney(SHARED_QR_LIMIT, 'INR')}, a UPI app may decline a QR from the gallery: then pay by UPI ID.`}
              </p>
            )}
          </div>
        )}

        {modules && !paying && (
          <div className="space-y-2">
            <p className="text-sm text-gray-600 text-center">
              {otherName}’s UPI app fills in your UPI ID and {money}. Not together? Send them the QR.
            </p>
            {shareable && (
              <button onClick={share} disabled={!!busy} className="w-full flex items-center justify-center gap-2 text-blue-600 font-semibold py-2.5 rounded-2xl disabled:opacity-60">
                {busy === 'share' ? <Loader2 className="w-5 h-5 animate-spin" /> : <Share2 className="w-5 h-5" />}
                Send QR to {otherName}
              </button>
            )}
          </div>
        )}

        {modules && paying && (
          <div className="rounded-2xl border border-gray-200">
            <button onClick={() => setShowId(s => !s)} aria-expanded={showId} className="w-full text-left px-4 py-3 text-sm font-medium text-gray-700">
              Pay by UPI ID instead
            </button>
            {showId && (
              <dl className="px-4 pb-3 grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-2 text-sm">
                <dt className="text-gray-500">UPI ID</dt>
                <dd className="font-medium text-gray-900 truncate">{maskUpiId(upiId)}</dd>
                <button onClick={() => copy('id')} className="flex items-center gap-1 text-blue-600 font-semibold" aria-label="Copy UPI ID">
                  {copied === 'id' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied === 'id' ? 'Copied' : 'Copy'}
                </button>
                <dt className="text-gray-500">Amount</dt>
                <dd className="font-medium text-gray-900">{amount.toFixed(2)}</dd>
                <button onClick={() => copy('amount')} className="flex items-center gap-1 text-blue-600 font-semibold" aria-label="Copy amount">
                  {copied === 'amount' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied === 'amount' ? 'Copied' : 'Copy'}
                </button>
              </dl>
            )}
            {showId && (
              <p className="px-4 pb-3 text-xs text-gray-500">
                Copy the UPI ID, open your UPI app and choose <strong>Pay UPI ID</strong>. You’ll type the amount there.
              </p>
            )}
          </div>
        )}

        {paying && changedWhen && (
          <p role="alert" className="p-2.5 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-sm text-amber-900 dark:text-amber-200 font-medium">
            {payeeName} changed their UPI ID {changedWhen}. Check with them that it’s really theirs before paying.
          </p>
        )}
        {paying && (
          <p className="flex gap-2 text-xs text-gray-500">
            <ShieldCheck className="w-4 h-4 shrink-0 text-green-600" />
            Before your PIN, check the UPI app shows {payeeName}’s name. It may be spelt differently, but if it’s someone you don’t know, don’t pay.
          </p>
        )}
        {error && <p role="alert" className="text-sm text-red-600 text-center">{error}</p>}
      </div>

      <div className="p-4 border-t bg-gray-50 shrink-0">
        <button
          onClick={record}
          disabled={busy === 'record'}
          className="w-full bg-green-600 text-white font-bold py-3.5 rounded-xl hover:bg-green-700 active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2"
        >
          {busy === 'record' && <Loader2 className="w-5 h-5 animate-spin" />}
          {paying ? `I’ve paid ${otherName}` : `${otherName} paid me`}
        </button>
        <p className="text-xs text-gray-400 text-center mt-2">
          {paying ? `${otherName} will be asked to confirm it arrived.` : 'Only once it shows in your bank or UPI app.'}
        </p>
      </div>
    </div>
  );
};
