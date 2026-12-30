import { BlendMode, PDFArray, PDFDict, PDFName, type PDFPage, PDFRef } from 'pdf-lib';
import { type Progress, UserError, breathe, inVisualSpace, loadPdf, visualRectToUser } from './core';
import { readLetters } from './letters';
import { embedVisual, flatten, isBlank } from './pages';
import { openPdf, renderPage } from './pdfjs';

const N = PDFName.of;
/** Puts drawing instructions before and after everything on a page. What the page does itself is kept apart from them. */
export function around(page: PDFPage, before: string, after: string) {
  const ctx = page.doc.context, had = page.node.get(N('Contents')), list = had instanceof PDFRef ? ctx.lookup(had) : had;
  const own = list instanceof PDFArray ? list.asArray() : had ? [had] : [];
  page.node.set(N('Contents'), ctx.obj([ctx.register(ctx.flateStream(`q ${before}\nq\n`)), ...own, ctx.register(ctx.flateStream(`\nQ\nQ ${after}\n`))]));
}

// ---- inverted colours ------------------------------------------------------------

export interface InvertOpts { soft: boolean; photos: boolean; flat: boolean; only: Set<number> | null }
type Rect = { x: number; y: number; w: number; h: number };
const meet = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const join = (l: Rect[]): Rect[] => { for (let i = 0; i < l.length; i++) for (let k = i + 1; k < l.length; k++) if (meet(l[i], l[k])) { const a = l[i], b = l[k], x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), one = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; return join([...l.filter((_, n) => n !== i && n !== k), one]); } return l; };

/** Areas that hold a photo: a picture with many in-between shades that reaches its own corners and doesn't fill the page. */
async function photosOn(src: Uint8Array, only: Set<number>, progress: Progress): Promise<Map<number, Rect[]>> {
  const letters = await readLetters(src, (v, l) => progress(v / 2, l), only), pdf = await openPdf(src), out = new Map<number, Rect[]>();
  try {
    for (const i of only) {
      const p = letters[i], list = (p?.pictures ?? []).filter((d) => !d.turned && (d.box[2] - d.box[0]) * (d.box[3] - d.box[1]) < p.width * p.height * 0.7 && d.box[2] - d.box[0] > 20 && d.box[3] - d.box[1] > 20);
      if (!list.length) continue;
      progress(0.5 + i / letters.length / 2, `Looking for photos on page ${i + 1}`);
      const page = await pdf.getPage(i + 1), c = await renderPage(page, Math.min(1, 900 / p.width), { annotations: false }), g = c.getContext('2d', { willReadFrequently: true })!, k = c.width / p.width, found: Rect[] = [];
      for (const { box: [l, t, r, b] } of list) {
        const x = Math.round(l * k), y = Math.round(t * k), w = Math.max(4, Math.round((r - l) * k)), h = Math.max(4, Math.round((b - t) * k)), d = g.getImageData(x, y, w, h).data;
        const lum = (px: number, py: number) => { const o = (py * w + px) * 4; return (d[o] * 77 + d[o + 1] * 150 + d[o + 2] * 29) >> 8; };
        let mid = 0; for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) { const v = lum(px, py); if (v > 24 && v < 236) mid++; }
        const m = Math.max(1, Math.round(Math.min(w, h) * 0.03)), corners = [[m, m], [w - 1 - m, m], [m, h - 1 - m], [w - 1 - m, h - 1 - m]].filter(([px, py]) => lum(px, py) > 250).length;
        if (mid / (w * h) > 0.45 && corners < 2) found.push({ x: l / p.width, y: t / p.height, w: (r - l) / p.width, h: (b - t) / p.height });
      }
      c.width = 0; page.cleanup();
      if (found.length) out.set(i, join(found));
    }
  } finally { await pdf.destroy(); }
  return out;
}

export async function invertPdf(src: Blob, o: InvertOpts, progress: Progress = () => {}): Promise<{ bytes: Uint8Array; pages: number; photos: number }> {
  let raw = new Uint8Array(await src.arrayBuffer());
  if (o.flat) raw = new Uint8Array((await flatten(raw)).bytes);
  const doc = await loadPdf(raw), ctx = doc.context, use = new Set(doc.getPageIndices().filter((i) => !o.only || o.only.has(i))); let photos = 0;
  if (!use.size) throw new UserError('Choose at least one page.');
  const keep = o.photos ? await photosOn(raw, use, progress) : new Map<number, Rect[]>();
  // Exclusion with white turns every colour into its opposite. With a light grey the ends stop short of black and white.
  const gs = ctx.register(ctx.obj({ Type: 'ExtGState', BM: 'Exclusion', ca: 1, CA: 1, SMask: 'None', AIS: false })), s = o.soft ? 0.88 : 1;
  for (const i of use) {
    const page = doc.getPage(i), m = page.getMediaBox(), area = `${m.x - 5} ${m.y - 5} ${m.width + 10} ${m.height + 10} re`, own = keep.get(i) ?? [];
    photos += own.length;
    const holes = own.map((r) => { const u = visualRectToUser(page, r); return `${u.x.toFixed(2)} ${u.y.toFixed(2)} ${u.width.toFixed(2)} ${u.height.toFixed(2)} re`; }).join(' ');
    const name = page.node.newExtGState('MfInvert', gs);
    around(page, `q 1 1 1 rg ${area} f Q`, `q ${name} gs ${s} ${s} ${s} rg ${area} ${holes} f* Q`);
    // Colours are mixed as red, green and blue, and only with what is on this page.
    page.node.set(N('Group'), ctx.obj({ Type: 'Group', S: 'Transparency', CS: 'DeviceRGB', I: true }));
  }
  return { bytes: await doc.save({ updateFieldAppearances: false }), pages: use.size, photos };
}

/** Whether a PDF has anything lying over its pages, besides links. */
export async function hasMarks(src: Blob): Promise<boolean> {
  const doc = await loadPdf(src);
  return doc.getPages().some((p) => p.node.Annots()?.asArray().some((r) => { const a = doc.context.lookup(r); return a instanceof PDFDict && !['/Link', '/Popup'].includes(String(a.get(N('Subtype')))); }));
}

// ---- one PDF over another ----------------------------------------------------------

export interface OverlayOpts {
  front: boolean; opacity: number; /** Percent of the largest size that fits the page. */ size: number;
  /** Such as "top-left" or "middle-center". */ place: string; only: Set<number> | null; rest: 'once' | 'last' | 'all'; multiply: boolean;
}
/** Which page of the overlay goes on the nth chosen page, or null for none. */
export const overlayPage = (n: number, count: number, rest: OverlayOpts['rest']) => (n < count ? n : rest === 'last' ? count - 1 : rest === 'all' ? n % count : null);

export async function overlay(base: Blob, over: Blob, o: OverlayOpts, progress: Progress = () => {}): Promise<{ bytes: Uint8Array; used: number }> {
  const [doc, top] = await Promise.all([loadPdf(base), loadPdf(over)]), use = doc.getPageIndices().filter((i) => !o.only || o.only.has(i)), ready = new Map<number, Awaited<ReturnType<typeof embedVisual>> | null>(); let used = 0;
  if (!use.length) throw new UserError('Choose at least one page.');
  // Blending needs the overlay on top. On a light page the result looks as if it lay underneath.
  const front = o.front || o.multiply, look = { opacity: o.opacity, blendMode: o.multiply ? BlendMode.Multiply : undefined };
  for (const [n, i] of use.entries()) {
    const k = overlayPage(n, top.getPageCount(), o.rest); if (k === null) break;
    if (!ready.has(k)) { const p = top.getPage(k); ready.set(k, isBlank(p) ? null : await embedVisual(doc, p)); }
    const v = ready.get(k); if (!v) continue;
    const page = doc.getPage(i), own = isBlank(page) ? 0 : (page.node.normalize(), (page.node.Contents() as unknown as PDFArray).size()), [row, col] = o.place.split('-');
    await inVisualSpace(page, (W, H) => {
      const f = Math.min(W / v.width, H / v.height) * (o.size / 100), w = v.width * f, h = v.height * f;
      v.draw(page, col === 'left' ? 0 : col === 'right' ? W - w : (W - w) / 2, row === 'top' ? H - h : row === 'bottom' ? 0 : (H - h) / 2, w, h, look);
    });
    const list = page.node.Contents();
    // What was just drawn goes to the front of the queue, so that the page's own content covers it.
    if (!front && own && list instanceof PDFArray) for (let at = list.size() - 1, moved = list.size() - own; moved > 0; moved--) { const last = list.get(at); list.remove(at); list.insert(0, last); }
    used++;
    if (n % 20 === 0) { progress(n / use.length, `Page ${n + 1} of ${use.length}`); await breathe(); }
  }
  if (o.opacity < 1 || o.multiply) {
    // As one group, the overlay fades or blends as a whole instead of letter by letter.
    await doc.flush();
    for (const v of ready.values()) { const d = v && doc.context.lookup(v.ref), dict = d && 'dict' in d ? (d.dict as PDFDict) : null; if (dict && !dict.has(N('Group'))) dict.set(N('Group'), doc.context.obj({ Type: 'Group', S: 'Transparency' })); }
  }
  return { bytes: await doc.save({ updateFieldAppearances: false }), used };
}

/** Whether a page paints its whole area, so that nothing beneath it can show. */
export async function isSolid(src: Blob, index = 0): Promise<boolean> {
  const pdf = await openPdf(src);
  try {
    if (index >= pdf.numPages) return false;
    const page = await pdf.getPage(index + 1), v = page.getViewport({ scale: 1 }), c = await renderPage(page, 200 / Math.max(v.width, v.height), { background: 'rgba(0,0,0,0)', annotations: false });
    const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data; let full = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 230) full++;
    return full / (d.length / 4) > 0.9;
  } finally { await pdf.destroy(); }
}
