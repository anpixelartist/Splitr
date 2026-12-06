import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScanLine } from 'lucide-react';
import { useLoadingScreen } from './LoadingScreen';
import { useToast } from '../context/ToastContext';
import { MAX_SHARE_BYTES } from '../lib/shareInbox';
import { readAndParse } from '../lib/receipts/read';
import type { Prefill } from '../lib/prefill';

/**
 * "Scan receipt" for people who can't share into the app (iPhone, desktop, a
 * browser): pick, paste or drop a screenshot of a UPI receipt. It's read on
 * this device, then Add Expense opens filled in, as it does for a shared one.
 */
export const ScanReceiptButton: React.FC<{
  /** A rupee amount only fills in a rupee group */
  inr: boolean;
  onRead: (prefill: Prefill) => void;
  /** Paste and drop listen only while nothing else is open */
  listen?: boolean;
}> = ({ inr, onRead, listen = true }) => {
  const { showToast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<number | undefined>(undefined);

  const scan = useCallback(async (file: File) => {
    if (abort.current) return;
    if (!file.type.startsWith('image/')) { showToast('That file isn’t an image.', 'error'); return; }
    if (file.size > MAX_SHARE_BYTES) { showToast('That image is too big to read (over 10 MB).', 'error'); return; }
    const controller = new AbortController();
    abort.current = controller;
    setProgress(0);
    setReading(true);
    const { parsed, receipt, stopped } = await readAndParse({ sharedAt: new Date() }, file, { signal: controller.signal, onProgress: setProgress });
    abort.current = null;
    setReading(false);
    if (controller.signal.aborted) return;
    if (parsed.notPaid) showToast(
      parsed.notPaid === 'failed' ? 'That payment failed, so nothing was filled in.'
        : parsed.notPaid === 'pending' ? 'That payment is still pending, so nothing was filled in.'
        : 'That is money you received, so nothing was filled in.', 'error');
    else if (stopped === 'timeout') showToast('Reading took too long on this phone. Type it in instead.', 'error');
    else if (!parsed.amount && !parsed.payee) showToast('Couldn’t read that receipt. Type it in instead.', 'error');
    onRead({ amount: inr ? parsed.amount : undefined, description: parsed.payee, ...(receipt ? { receipt } : {}) });
  }, [inr, onRead, showToast]);

  // Paste or drop a screenshot anywhere on the page
  useEffect(() => {
    if (!listen) return;
    const imageIn = (files: FileList | null | undefined) => Array.from(files ?? []).find(f => f.type.startsWith('image/'));
    const onPaste = (e: ClipboardEvent) => { const f = imageIn(e.clipboardData?.files); if (f) { e.preventDefault(); void scan(f); } };
    const onDragOver = (e: DragEvent) => { if (Array.from(e.dataTransfer?.items ?? []).some(i => i.type.startsWith('image/'))) e.preventDefault(); };
    const onDrop = (e: DragEvent) => { const f = imageIn(e.dataTransfer?.files); if (f) { e.preventDefault(); void scan(f); } };
    window.addEventListener('paste', onPaste);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [listen, scan]);

  useEffect(() => () => abort.current?.abort(), []);

  useLoadingScreen(reading, 'Reading the receipt', {
    detail: 'Read on this phone. Nothing is uploaded.',
    progress,
    onCancel: () => abort.current?.abort(),
  });

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void scan(f); }}
      />
      <button
        onClick={() => input.current?.click()}
        className="pointer-events-auto bg-surface text-gray-700 w-[3.25rem] h-[3.25rem] rounded-full shadow-lg flex items-center justify-center hover:bg-gray-100"
        aria-label="Scan a receipt"
        title="Scan a receipt (or paste or drop a screenshot)"
      >
        <ScanLine className="w-[1.375rem] h-[1.375rem]" aria-hidden="true" />
      </button>
    </>
  );
};
