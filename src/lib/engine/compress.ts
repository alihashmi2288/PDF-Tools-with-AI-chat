import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, decodePDFRawStream } from 'pdf-lib';
import { Progress, breathe, canvasBlob, loadPdf } from './core';
import { dropUnreachable } from './pages';

export type Level = 'light' | 'balanced' | 'strong';
interface Setting { px: number; q: number }
const LEVELS: Record<Level, Setting> = {
  // Longest image side allowed: 220, 150 and 100 dpi across an A4 page.
  light: { px: 2600, q: 0.85 }, balanced: { px: 1750, q: 0.72 }, strong: { px: 1170, q: 0.52 },
};
/** Steps towards a chosen size, best first. The last is about 95 dpi across an A4 page: any lower and small print stops being readable. */
const STEPS: (Setting | null)[] = [null, { px: 4200, q: 0.95 }, { px: 3300, q: 0.91 }, { px: 2600, q: 0.85 }, { px: 2200, q: 0.8 }, { px: 1900, q: 0.74 }, { px: 1650, q: 0.68 }, { px: 1450, q: 0.6 }, { px: 1300, q: 0.54 }, { px: 1200, q: 0.47 }, { px: 1100, q: 0.4 }];
const N = PDFName.of;

/**
 * Re-encodes the images inside a PDF and drops leftover objects. Text, fonts and vector
 * drawings are never touched, so words stay sharp and selectable at every level.
 */
export async function compressPdf(file: Blob | Uint8Array, how: Level | Setting | null, progress?: Progress) {
  const doc = await loadPdf(file);
  const set = typeof how === 'string' ? LEVELS[how] : how;
  dropUnreachable(doc);
  const masks = new Set<string>();
  const images: [PDFRef, PDFRawStream][] = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.dict.get(N('Subtype')) !== N('Image')) continue;
    for (const k of ['SMask', 'Mask']) { const m = obj.dict.get(N(k)); if (m instanceof PDFRef) masks.add(m.tag); }
    images.push([ref, obj]);
  }
  let changed = 0;
  for (const [i, [ref, img]] of images.entries()) {
    progress?.(i / images.length, `Image ${i + 1} of ${images.length}`);
    if (masks.has(ref.tag) || !set) continue;
    try {
      const next = await shrink(doc, img, set.px, set.q);
      if (next && next.contents.length < img.contents.length * 0.95) { doc.context.assign(ref, next); changed++; }
    } catch { /* an image we can't decode is left exactly as it was */ }
    await breathe();
  }
  const bytes = await doc.save({ useObjectStreams: true });
  const left = images.reduce((a, [ref]) => { const o = doc.context.lookup(ref); return a + (o instanceof PDFRawStream ? o.contents.length : 0); }, 0);
  return { bytes, images: images.length - masks.size, changed, left };
}

/** Finds the best quality that fits the size asked for. When none does, gives the smallest that can still be read. */
export async function compressTo(file: Blob, most: number, progress?: Progress) {
  if (file.size <= most) return { bytes: null, fits: true, pictures: false };
  const raw = new Uint8Array(await file.arrayBuffer()); let tries = 0;
  const attempt = (i: number) => { const from = tries++ / 5; return compressPdf(raw, STEPS[i], (v, l) => progress?.(Math.min(0.99, from + v / 5), l)); };
  let lo = 0, hi = STEPS.length - 1, best = await attempt(hi);
  if (best.bytes.length > most) return { bytes: best.bytes.length < file.size ? best.bytes : null, fits: false, pictures: best.left > best.bytes.length / 2 };
  while (lo < hi) {
    const mid = (lo + hi) >> 1, r = await attempt(mid);
    if (r.bytes.length <= most) { hi = mid; best = r; } else lo = mid + 1;
  }
  return { bytes: best.bytes, fits: true, pictures: true };
}

async function shrink(doc: PDFDocument, img: PDFRawStream, maxPx: number, q: number): Promise<PDFRawStream | null> {
  const d = img.dict;
  const num = (k: string) => { const v = d.lookup(N(k)); return v instanceof PDFNumber ? v.asNumber() : 0; };
  const w = num('Width'), h = num('Height');
  if (w * h < 4096 || d.get(N('ImageMask')) || d.get(N('Decode')) || d.get(N('Mask')) instanceof PDFArray) return null;
  const comps = components(doc, d.lookup(N('ColorSpace')));
  if (comps !== 1 && comps !== 3) return null;

  let f = d.lookup(N('Filter'));
  if (f instanceof PDFArray) { if (f.size() !== 1) return null; f = f.lookup(0); }
  let source: CanvasImageSource;
  if (f === N('DCTDecode')) {
    source = await createImageBitmap(new Blob([img.contents as BlobPart], { type: 'image/jpeg' }), { colorSpaceConversion: 'none' });
  } else if (f === N('FlateDecode') && num('BitsPerComponent') === 8) {
    let parms = d.lookup(N('DecodeParms'));
    if (parms instanceof PDFArray) parms = parms.lookup(0);
    const pred = parms instanceof PDFDict ? Number(parms.lookup(N('Predictor'))?.toString() ?? 1) : 1;
    let raw = decodePDFRawStream(img).decode();
    if (pred >= 10) raw = unfilter(raw, w, h, comps);
    else if (pred !== 1) return null;
    if (raw.length < w * h * comps) return null;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let p = 0, s = 0; p < rgba.length; p += 4) {
      rgba[p] = raw[s]; rgba[p + 1] = raw[comps === 3 ? s + 1 : s]; rgba[p + 2] = raw[comps === 3 ? s + 2 : s]; rgba[p + 3] = 255;
      s += comps;
    }
    source = await createImageBitmap(new ImageData(rgba, w, h));
  } else return null;

  const k = Math.min(1, maxPx / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, c.width, c.height);
  (source as ImageBitmap).close?.();
  const jpg = new Uint8Array(await (await canvasBlob(c, 'image/jpeg', q)).arrayBuffer());
  const dict = d.clone(doc.context);
  dict.set(N('Width'), PDFNumber.of(c.width));
  dict.set(N('Height'), PDFNumber.of(c.height));
  dict.set(N('BitsPerComponent'), PDFNumber.of(8));
  dict.set(N('ColorSpace'), N('DeviceRGB')); // browsers always write 3-channel JPEGs
  dict.set(N('Filter'), N('DCTDecode'));
  dict.delete(N('DecodeParms'));
  dict.set(N('Length'), PDFNumber.of(jpg.length));
  c.width = 0;
  return PDFRawStream.of(dict, jpg);
}

function components(doc: PDFDocument, cs: unknown): number {
  if (cs === N('DeviceRGB') || cs === N('CalRGB')) return 3;
  if (cs === N('DeviceGray') || cs === N('CalGray')) return 1;
  if (cs instanceof PDFArray) {
    const kind = cs.lookup(0);
    if (kind === N('CalRGB')) return 3;
    if (kind === N('CalGray')) return 1;
    if (kind === N('ICCBased')) return Number((cs.lookup(1) as PDFRawStream).dict.lookup(N('N'))?.toString() ?? 0);
  }
  return 0;
}

/** Reverses PNG row filters, which PDF writers often apply before Flate. */
function unfilter(src: Uint8Array, w: number, h: number, bpp: number): Uint8Array {
  const row = w * bpp, out = new Uint8Array(row * h);
  for (let y = 0, s = 0; y < h; y++) {
    const t = src[s++], o = y * row;
    for (let x = 0; x < row; x++) {
      const a = x >= bpp ? out[o + x - bpp] : 0, b = y ? out[o + x - row] : 0, c = x >= bpp && y ? out[o + x - row - bpp] : 0;
      let p = 0;
      if (t === 1) p = a; else if (t === 2) p = b; else if (t === 3) p = (a + b) >> 1;
      else if (t === 4) { const e = a + b - c, pa = Math.abs(e - a), pb = Math.abs(e - b), pc = Math.abs(e - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[o + x] = src[s++] + p;
    }
  }
  return out;
}
