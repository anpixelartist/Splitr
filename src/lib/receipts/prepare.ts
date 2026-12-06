// How a receipt image is prepared and read, shared by the web reader (ocr.ts)
// and the bench (scripts/ocr-bench), so the two can't drift apart.

/** Phone screenshots are read at this width: big text stays whole, small text stays legible */
export const READ_WIDTH = 1080;
/** Very tall (scrolling) screenshots are shrunk to this height instead of allocating a huge canvas */
export const READ_MAX_HEIGHT = 3600;

/** Tesseract settings: sparse text finds big headline amounts, Sauvola copes with white-on-colour headers */
export const TESSERACT_PARAMS = {
  tessedit_pageseg_mode: '11',
  thresholding_method: '2',
} as const;

/** The size to read an image of this size at; never enlarged */
export function readSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, READ_WIDTH / width, READ_MAX_HEIGHT / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Greys RGBA pixels in place and turns light-on-dark receipts (PhonePe, BHIM
 * and Google Pay in dark mode) into dark-on-light, which Tesseract reads better.
 */
export function greyAndInvert(rgba: Uint8ClampedArray | Uint8Array): void {
  let sum = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const y = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    rgba[i] = rgba[i + 1] = rgba[i + 2] = y;
    sum += y;
  }
  if (sum / (rgba.length / 4) < 128) {
    for (let i = 0; i < rgba.length; i += 4) rgba[i] = rgba[i + 1] = rgba[i + 2] = 255 - rgba[i];
  }
}
