// Reading a receipt image on the phone with Tesseract.js. Its files are served
// by Splitr itself (vite.config.ts copies them to /tesseract/), never a CDN, and
// the image never leaves the device. Loaded only when a receipt is shared.

/** /tesseract/<version>, set in vite.config.ts */
declare const __TESSERACT_DIR__: string;

/** Longest side we read at: enough for receipt text, quick on a mid-range phone */
const MAX_SIDE = 1600;

/**
 * Decode through canvas only, grey it, and turn light-on-dark receipts
 * (PhonePe, BHIM and Google Pay in dark mode) into dark-on-light, which
 * Tesseract reads much better.
 */
async function prepare(image: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(image);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('No canvas');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = y;
    sum += y;
  }
  if (sum / (d.length / 4) < 128) {
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i];
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** The receipt's text, read on this device */
export async function readReceiptText(image: Blob): Promise<string> {
  const [{ createWorker }, canvas] = await Promise.all([import('tesseract.js'), prepare(image)]);
  const worker = await createWorker('eng', 1, {
    workerPath: `${__TESSERACT_DIR__}/worker.min.js`,
    corePath: `${__TESSERACT_DIR__}/`,
    langPath: `${__TESSERACT_DIR__}/lang`,
    // The service worker caches the language file; don't keep a second copy in IndexedDB
    cacheMethod: 'none',
    workerBlobURL: false,
  });
  try {
    const { data } = await worker.recognize(canvas);
    return data.text;
  } finally {
    await worker.terminate();
  }
}
