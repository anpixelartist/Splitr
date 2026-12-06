// Receipt reading bench: how well the parser does on real receipts, per field,
// per app and per reader. The receipts themselves never enter git (they hold
// UTRs and UPI IDs): they live in SPLITR_OCR_CORPUS, ~/.splitr/ocr-corpus by default.
//
//   npx jiti scripts/ocr-bench/bench.ts import <export.json>   shares exported from the share-test app
//   npx jiti scripts/ocr-bench/bench.ts tesseract              read every image the way the web app does
//   npx jiti scripts/ocr-bench/bench.ts score [reader…]        tesseract, mlkit (JSON pulled from the phone)
//
// See README.md. Exits 1 if any reader fills in a wrong amount.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseReceipt, type ParsedReceipt } from '../../src/lib/receipts';
import { greyAndInvert, readSize, TESSERACT_PARAMS } from '../../src/lib/receipts/prepare';
import { fromMlKit, fromTesseract, type OcrPage } from '../../src/lib/receipts/layout';

const CORPUS = process.env.SPLITR_OCR_CORPUS ?? path.join(os.homedir(), '.splitr', 'ocr-corpus');
const FIELDS = ['app', 'amount', 'payee', 'date', 'upiId', 'notPaid'] as const;

interface Share { id: string; image: string; text?: string; fileName?: string; sharedAt: string }
const shares = (): Share[] => JSON.parse(fs.readFileSync(path.join(CORPUS, 'shares.json'), 'utf8'));

function importExport(file: string) {
  fs.mkdirSync(CORPUS, { recursive: true, mode: 0o700 });
  const ex = JSON.parse(fs.readFileSync(file, 'utf8'));
  const list: Share[] = fs.existsSync(path.join(CORPUS, 'shares.json')) ? shares() : [];
  for (const s of ex.shares) for (const f of s.files) {
    const id = String(list.length + 1).padStart(3, '0');
    const [, b64] = f.data.split(',');
    const image = `${id}.${f.real === 'JPEG' ? 'jpg' : 'png'}`;
    fs.writeFileSync(path.join(CORPUS, image), Buffer.from(b64, 'base64'), { mode: 0o600 });
    list.push({ id, image, text: s.text || s.title || undefined, fileName: f.name, sharedAt: s.time });
  }
  fs.writeFileSync(path.join(CORPUS, 'shares.json'), JSON.stringify(list, null, 1));
  console.log(`${list.length} receipts in ${CORPUS}. Add the right answers to truth.json (see README).`);
}

// The web app's preparation (lib/receipts/prepare.ts): read width, grey,
// light-on-dark turned dark-on-light. macOS `sips` decodes the image.
function prepare(image: string): Buffer {
  const tmp = path.join(os.tmpdir(), `ocr-bench-${process.pid}.bmp`);
  const dim = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', image]).toString();
  const iw = Number(dim.match(/pixelWidth: (\d+)/)![1]), ih = Number(dim.match(/pixelHeight: (\d+)/)![1]);
  const size = readSize(iw, ih);
  execFileSync('sips', ['-s', 'format', 'bmp', '--resampleHeightWidth', String(size.height), String(size.width), image, '--out', tmp], { stdio: 'ignore' });
  const b = Buffer.from(fs.readFileSync(tmp));
  fs.unlinkSync(tmp);
  const off = b.readUInt32LE(10), w = b.readInt32LE(18), h = Math.abs(b.readInt32LE(22)), bpp = b.readUInt16LE(28) / 8;
  const row = Math.ceil((w * bpp) / 4) * 4;
  // BMP (BGR, padded rows) to RGBA and back, around the shared grey/invert
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = off + y * row + x * bpp, o = (y * w + x) * 4;
    rgba[o] = b[i + 2]; rgba[o + 1] = b[i + 1]; rgba[o + 2] = b[i];
  }
  greyAndInvert(rgba);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = off + y * row + x * bpp;
    b[i] = b[i + 1] = b[i + 2] = rgba[(y * w + x) * 4];
  }
  return b;
}

async function runTesseract() {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, { langPath: path.resolve('node_modules/@tesseract.js-data/eng/4.0.0_best_int'), cacheMethod: 'none' });
  await worker.setParameters({ ...TESSERACT_PARAMS, ...JSON.parse(process.env.TESS_EXTRA ?? '{}') });
  const out = path.join(CORPUS, 'tesseract');
  fs.mkdirSync(out, { recursive: true });
  for (const s of shares()) {
    const img = prepare(path.join(CORPUS, s.image));
    const { data } = await worker.recognize(img, {}, { blocks: true, text: true });
    const page = fromTesseract(data.blocks as never, { width: img.readInt32LE(18), height: Math.abs(img.readInt32LE(22)) });
    fs.writeFileSync(path.join(out, `${s.id}.json`), JSON.stringify({ text: data.text, page }));
    process.stdout.write('.');
  }
  await worker.terminate();
  console.log(`\nRead ${shares().length} receipts into ${out}`);
}

/** What one reader gave for one receipt, as the app would pass it to the parser */
function readerInput(reader: string, s: Share): { ocrText?: string; ocr?: OcrPage } | undefined {
  const dir = path.join(CORPUS, reader);
  if (reader === 'tesseract') {
    const f = path.join(dir, `${s.id}.json`);
    if (!fs.existsSync(f)) return undefined;
    const r = JSON.parse(fs.readFileSync(f, 'utf8'));
    return { ocrText: r.text, ocr: process.env.TEXT_ONLY ? undefined : r.page };
  }
  if (reader === 'mlkit') {
    const f = path.join(dir, `${s.image}.json`);
    if (!fs.existsSync(f)) return undefined;
    return { ocr: fromMlKit(JSON.parse(fs.readFileSync(f, 'utf8'))) };
  }
  throw new Error(`Unknown reader ${reader}`);
}

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

function score(readers: string[]) {
  const truth: Record<string, Partial<Record<(typeof FIELDS)[number], string | null>>> = JSON.parse(fs.readFileSync(path.join(CORPUS, 'truth.json'), 'utf8'));
  let wrongAmounts = 0;
  for (const reader of readers) {
    const tally: Record<string, [number, number, number]> = Object.fromEntries(FIELDS.map(f => [f, [0, 0, 0]]));
    const perApp: Record<string, [number, number]> = {};
    console.log(`\n── ${reader} ──`);
    for (const s of shares()) {
      const t = truth[s.id];
      const input = readerInput(reader, s);
      if (!t || !input) continue;
      const p: ParsedReceipt = parseReceipt({ text: s.text, fileName: s.fileName, sharedAt: new Date(s.sharedAt), ...input });
      const notes: string[] = [];
      for (const f of FIELDS) {
        if (!(f in t)) continue;
        const got = p[f];
        // null in truth.json: the field must stay empty (a failed payment's amount)
        if (t[f] === null) { if (got === undefined) tally[f][0]++; else { tally[f][1]++; notes.push(`${f}: WRONG ${JSON.stringify(got)} (should be empty)`); if (f === 'amount') wrongAmounts++; } continue; }
        if (got === undefined) { tally[f][2]++; notes.push(`${f}: —`); }
        else if (norm(got) === norm(t[f])) tally[f][0]++;
        else { tally[f][1]++; notes.push(`${f}: WRONG ${JSON.stringify(got)}`); if (f === 'amount') wrongAmounts++; }
      }
      const app = t.app ?? '?';
      perApp[app] ??= [0, 0];
      perApp[app][1]++;
      if (t.amount === null ? p.amount === undefined : p.amount !== undefined && norm(p.amount) === norm(t.amount)) perApp[app][0]++;
      console.log(`${s.id} ${app.padEnd(10)} ${notes.join('  ') || 'all right'}`);
    }
    console.log('\nfield    right wrong empty');
    for (const f of FIELDS) console.log(`${f.padEnd(8)} ${tally[f].map(n => String(n).padStart(5)).join(' ')}`);
    console.log(`amount per app: ${Object.entries(perApp).map(([a, [r, n]]) => `${a} ${r}/${n}`).join(', ')}`);
  }
  if (wrongAmounts) { console.log(`\n✗ ${wrongAmounts} wrong amount(s): a wrong amount is worse than an empty one`); process.exitCode = 1; }
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'import') importExport(args[0]);
else if (cmd === 'tesseract') runTesseract().catch(e => { console.error(e); process.exitCode = 1; });
else if (cmd === 'score') score(args.length ? args : ['tesseract', 'mlkit'].filter(r => fs.existsSync(path.join(CORPUS, r))));
else console.log('Usage: bench.ts import <export.json> | tesseract | score [tesseract|mlkit…]');
