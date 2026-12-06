// Reading a receipt image and turning it into what Add Expense needs. Shared
// by the share page and "Scan receipt", so both fill things in the same way.

import { parseReceipt, type ParsedReceipt, type ReceiptInput } from './index';
import type { SharedReceipt } from './handoff';

export interface ReadResult {
  parsed: ParsedReceipt;
  /** Kept in memory only; hashed with the chosen group's key when saved */
  receipt?: SharedReceipt;
  /** The reading gave up (too slow, or no reader): only what the share text gave is filled in */
  stopped?: 'timeout' | 'failed' | 'cancelled';
}

/**
 * Parses the share text, then the image read on this device. Never throws:
 * a reading that fails or runs over time leaves the person to type.
 */
export async function readAndParse(
  input: ReceiptInput,
  image: Blob | undefined,
  options: { onProgress?: (progress: number) => void; signal?: AbortSignal } = {},
): Promise<ReadResult> {
  let parsed = parseReceipt(input);
  let stopped: ReadResult['stopped'];
  if (image) {
    try {
      // Loaded only now: the reader is large
      const { readReceipt, ReadStopped } = await import('./ocr');
      try {
        const { text, page } = await readReceipt(image, options);
        parsed = parseReceipt({ ...input, ocrText: text, ocr: page });
      } catch (e) {
        stopped = e instanceof ReadStopped ? e.why : 'failed';
      }
    } catch {
      stopped = 'failed';
    }
  }
  // A failed, pending or incoming payment is not this receipt's expense: nothing to keep.
  // The payee and UPI ID travel in memory only, for the name and label suggestions;
  // they are only ever saved as a keyed hash (lib/places.ts)
  const receipt: SharedReceipt | undefined = !parsed.notPaid && (parsed.ref || parsed.payee || parsed.upiId)
    ? {
      app: parsed.app ?? 'other',
      ...(parsed.ref ? { ref: parsed.ref } : {}),
      ...(parsed.payee ? { payee: parsed.payee } : {}),
      ...(parsed.upiId ? { upiId: parsed.upiId } : {}),
    }
    : undefined;
  return { parsed, receipt, stopped };
}
