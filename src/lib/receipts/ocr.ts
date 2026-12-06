// Reading a receipt image on the phone with Tesseract.js. Its files are served
// by Splitr itself (vite.config.ts copies them to /tesseract/), never a CDN, and
// the image never leaves the device. Loaded only when a receipt is read.

import { fromTesseract, type OcrPage } from './layout';
import { greyAndInvert, readSize, TESSERACT_PARAMS } from './prepare';

/** /tesseract/<version>, set in vite.config.ts */
declare const __TESSERACT_DIR__: string;

/**
 * Decode through canvas only, at the read size (never larger than a phone
 * screen's width, and capped in height so a very long screenshot can't
 * allocate a huge canvas), then grey and invert dark receipts.
 */
async function prepare(image: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(image);
  const size = readSize(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('No canvas');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  greyAndInvert(img.data);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// Tesseract reports each stage from 0 to 1; together they make one 0..1 for
// the loading screen. Reading the text itself is most of the wait.
const STAGES: Record<string, [number, number]> = {
  'loading tesseract core': [0, 0.15],
  'initializing tesseract': [0.15, 0.2],
  'loading language traineddata': [0.2, 0.35],
  'initializing api': [0.35, 0.4],
  'recognizing text': [0.4, 1],
};

/** Reading took longer than the limit, or was cancelled */
export class ReadStopped extends Error {
  why: 'timeout' | 'cancelled';
  constructor(why: 'timeout' | 'cancelled') { super(why); this.why = why; }
}

/** After this the reading is given up and the person types it in (older phones) */
export const READ_TIMEOUT_MS = 25_000;

export interface ReceiptReading { text: string; page: OcrPage }

/**
 * The receipt's text and word positions, read on this device. `onProgress`
 * gets 0..1, only ever going up. Throws ReadStopped on timeout or cancel.
 */
export async function readReceipt(
  image: Blob,
  options: { onProgress?: (progress: number) => void; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<ReceiptReading> {
  const { onProgress, signal, timeoutMs = READ_TIMEOUT_MS } = options;
  let done = 0;
  const report = (status: string, p: number) => {
    const stage = STAGES[status];
    if (!stage || !onProgress) return;
    const next = stage[0] + (stage[1] - stage[0]) * Math.min(1, Math.max(0, p));
    if (next > done) { done = next; onProgress(done); }
  };
  if (signal?.aborted) throw new ReadStopped('cancelled');
  let worker: Awaited<ReturnType<typeof import('tesseract.js').createWorker>> | undefined;
  let stopped: ReadStopped | undefined;
  let stop: () => void = () => {};
  const stoppedEarly = new Promise<never>((_, reject) => {
    const give = (why: ReadStopped['why']) => { stopped = new ReadStopped(why); void worker?.terminate(); reject(stopped); };
    const timer = setTimeout(() => give('timeout'), timeoutMs);
    const onAbort = () => give('cancelled');
    signal?.addEventListener('abort', onAbort);
    stop = () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); };
  });
  stoppedEarly.catch(() => {});
  const work = (async (): Promise<ReceiptReading> => {
    const [{ createWorker }, canvas] = await Promise.all([import('tesseract.js'), prepare(image)]);
    worker = await createWorker('eng', 1, {
      workerPath: `${__TESSERACT_DIR__}/worker.min.js`,
      corePath: `${__TESSERACT_DIR__}/`,
      langPath: `${__TESSERACT_DIR__}/lang`,
      // The service worker caches the language file; don't keep a second copy in IndexedDB
      cacheMethod: 'none',
      workerBlobURL: false,
      logger: (m: { status: string; progress: number }) => report(m.status, m.progress),
    });
    if (stopped) { await worker.terminate(); throw stopped; }
    await worker.setParameters(TESSERACT_PARAMS as never);
    const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });
    onProgress?.(1);
    return { text: data.text, page: fromTesseract(data.blocks as never, { width: canvas.width, height: canvas.height }) };
  })();
  try {
    return await Promise.race([work, stoppedEarly]);
  } finally {
    stop();
    work.catch(() => {});
    await worker?.terminate().catch(() => {});
  }
}
