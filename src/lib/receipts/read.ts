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
  return { parsed, receipt: toReceipt(parsed), stopped };
}

/**
 * What waits in memory for Add Expense. The reference is hashed with the
 * chosen group's key (key.ts); the payee and UPI ID are for the name and label
 * suggestions and are only ever saved as a keyed hash (lib/places.ts).
 * A failed, pending or incoming payment is not this receipt's expense: nothing to keep.
 */
export function toReceipt(parsed: ParsedReceipt): SharedReceipt | undefined {
  if (parsed.notPaid || !(parsed.ref || parsed.payee || parsed.upiId)) return undefined;
  return {
    app: parsed.app ?? 'other',
    ...(parsed.ref ? { ref: parsed.ref } : {}),
    ...(parsed.payee ? { payee: parsed.payee } : {}),
    ...(parsed.upiId ? { upiId: parsed.upiId } : {}),
  };
}
