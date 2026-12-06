// QR codes for Pay & split: the payee's upi://pay details, scanned inside the
// payer's own UPI app. NPCI doesn't allow other apps to open a person-to-person
// payment (docs/upi-capture/vision.md), but scanning a QR is the UPI app's own flow.

import qrcode from 'qrcode-generator';

/** The QR's dark squares, row by row */
export function qrModules(text: string): boolean[][] {
  // Medium error correction: still scans from a slightly blurry screen
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}

/** One SVG path for all dark squares, in module units (viewBox 0 0 n n) */
export function qrPath(modules: boolean[][]): string {
  let d = '';
  modules.forEach((row, r) => row.forEach((dark, c) => { if (dark) d += `M${c} ${r}h1v1h-1z`; }));
  return d;
}

/** A QR code as a PNG, with a white border and a caption, for sharing to a UPI app or saving */
export async function qrPng(modules: boolean[][], caption: string): Promise<Blob> {
  const n = modules.length;
  // Small on purpose: saved images stay a few KB, and still scan from the gallery
  const scale = 8, quiet = 4;
  const side = (n + quiet * 2) * scale;
  const captionHeight = 48;
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side + captionHeight;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('No canvas');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#000000';
  modules.forEach((row, r) => row.forEach((dark, c) => {
    if (dark) g.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
  }));
  g.font = '600 20px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText(caption.slice(0, 40), side / 2, side + 26, side - 24);
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('No image'))), 'image/png'));
}
