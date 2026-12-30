import { PDFArray, PDFDict, PDFNumber, PDFName, type PDFPage, PDFRawStream, PDFStream, decodePDFRawStream } from 'pdf-lib';
import { type Progress, breathe, loadPdf } from './core';
import { around } from './layers';
import { openPdf, renderPage } from './pdfjs';

const N = PDFName.of, RAD = Math.PI / 180;
export const MOST = 15;
export interface Tilt { /** Degrees to turn the page by, clockwise. 0 when it's straight, and null when it can't be told. */ angle: number | null }

/**
 * How far the lines on a page lean, in degrees clockwise. The feet of letters and ruled lines are collected as
 * points. At the right angle they fall into few, full rows, so the rows' sizes vary the most there.
 */
export function lean(grey: Uint8ClampedArray | Uint8Array, w: number, h: number): number | null {
  // What's dark is judged against the brightness around it, so shadows on a scan don't count as ink.
  const cell = 32, cw = Math.ceil(w / cell), ch = Math.ceil(h / cell), light = new Float32Array(cw * ch);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { const hist = new Uint32Array(256); let n = 0; for (let y = j * cell; y < Math.min(h, (j + 1) * cell); y++) for (let x = i * cell; x < Math.min(w, (i + 1) * cell); x++) { hist[grey[y * w + x]]++; n++; } let c = 0, v = 255; for (; v > 0; v--) { c += hist[v]; if (c >= n * 0.3) break; } light[j * cw + i] = v; }
  const dark = (x: number, y: number) => { const l = light[((y / cell) | 0) * cw + ((x / cell) | 0)]; return l > 60 && grey[y * w + x] < l * 0.72; };
  // The faint squares that JPEG leaves in a photo are perfectly straight, so only an edge with real contrast counts.
  const sharp = (x: number, y: number) => grey[(y + 2) * w + x] - grey[(y - 1) * w + x] > light[((y / cell) | 0) * cw + ((x / cell) | 0)] * 0.22;
  const xs: number[] = [], ys: number[] = [], edge = Math.max(2, Math.round(Math.min(w, h) * 0.015));
  for (let y = edge; y < h - edge - 2; y++) for (let x = edge; x < w - edge; x++) if (dark(x, y) && !dark(x, y + 1) && sharp(x, y)) { xs.push(x - w / 2); ys.push(y - h / 2); }
  if (xs.length < 400) return null;
  const step = Math.max(1, xs.length / 12000), R = Math.ceil(Math.hypot(w, h) / 2) + 2;
  const score = (deg: number, keep: (x: number, y: number) => boolean) => {
    const s = Math.sin(deg * RAD), c = Math.cos(deg * RAD), bins = new Float32Array(2 * R); let n = 0;
    for (let k = 0; k < xs.length; k += step) { const i = k | 0; if (!keep(xs[i], ys[i])) continue; const v = ys[i] * c - xs[i] * s + R, b = Math.floor(v), f = v - b; bins[b] += 1 - f; bins[b + 1] += f; n++; }
    let t = 0; for (let i = 0; i < bins.length; i++) t += bins[i] * bins[i];
    return n ? t / n / n : 0;
  };
  const best = (keep: (x: number, y: number) => boolean) => {
    const wide: [number, number][] = []; for (let a = -MOST - 2; a <= MOST + 2; a += 0.5) wide.push([a, score(a, keep)]);
    let top = wide.reduce((m, x) => (x[1] > m[1] ? x : m));
    for (const d of [0.1, 0.02]) for (let a = top[0] - d * 6, end = top[0] + d * 6; a <= end; a += d) { const v = score(a, keep); if (v > top[1]) top = [a, v]; }
    // The usual score away from the peak shows how much the peak stands out.
    const rest = wide.filter(([a]) => Math.abs(a - top[0]) > 2).map((x) => x[1]).sort((a, b) => a - b);
    return { angle: top[0], clear: top[1] / (rest[rest.length >> 1] || 1) };
  };
  const all = best(() => true);
  if (Math.abs(all.angle) > MOST + 0.5 || all.clear < 1.35) return null;
  // Two parts of a page of text agree. Those of a photo or a sketch seldom do.
  const mid = [...ys].sort((a, b) => a - b)[ys.length >> 1], parts = [best((_, y) => y < mid), best((_, y) => y >= mid)], sides = [best((x) => x < 0), best((x) => x >= 0)];
  const agree = (p: { angle: number; clear: number }[]) => p.every((q) => Math.abs(q.angle - all.angle) < 0.8);
  if (!agree(parts) && !(all.clear > 2 && agree(sides))) return null;
  return all.angle;
}

/** Looks at each page. Anything under a tenth of a degree counts as straight. */
export async function findTilt(src: Blob, progress: Progress, each: (page: number, angle: number | null) => void) {
  const pdf = await openPdf(src);
  try {
    for (let i = 0; i < pdf.numPages; i++) {
      progress(i / pdf.numPages, `Checking page ${i + 1} of ${pdf.numPages}`);
      const page = await pdf.getPage(i + 1), v = page.getViewport({ scale: 1 }), canvas = await renderPage(page, 1400 / Math.max(v.width, v.height), { annotations: false });
      const w = canvas.width, h = canvas.height, d = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
      for (let k = 0; k < g.length; k++) g[k] = (d[k * 4] * 77 + d[k * 4 + 1] * 150 + d[k * 4 + 2] * 29) >> 8;
      canvas.width = 0; page.cleanup();
      const a = lean(g, w, h);
      each(i, a === null ? null : Math.abs(a) < 0.1 ? 0 : -Math.round(a * 100) / 100);
      await breathe();
    }
  } finally { await pdf.destroy(); }
}

/** Turns what's on the pages, not a picture of them. Angles are clockwise. */
export async function straighten(src: Blob, angles: Map<number, number>): Promise<{ bytes: Uint8Array; turned: number }> {
  const doc = await loadPdf(src); let turned = 0;
  for (const [i, deg] of angles) {
    if (Math.abs(deg) < 0.05) continue;
    const page = doc.getPage(i), b = page.getCropBox(), m = page.getMediaBox(), cx = b.x + b.width / 2, cy = b.y + b.height / 2, c = Math.cos(-deg * RAD), s = Math.sin(-deg * RAD);
    const at = [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
    asOne(page);
    around(page, `q 1 1 1 rg ${m.x} ${m.y} ${m.width} ${m.height} re f Q ${at.map((v) => +v.toFixed(6)).join(' ')} cm`, '');
    const go = (x: number, y: number) => [at[0] * x + at[2] * y + at[4], at[1] * x + at[3] * y + at[5]];
    for (const r of page.node.Annots()?.asArray() ?? []) {
      const a = doc.context.lookup(r); if (!(a instanceof PDFDict)) continue;
      const nums = (k: string) => { const v = a.lookup(N(k)); return v instanceof PDFArray ? v.asArray().map((x) => { const n = doc.context.lookup(x); return n instanceof PDFNumber ? n.asNumber() : 0; }) : null; };
      const q = nums('QuadPoints'); if (q) a.set(N('QuadPoints'), doc.context.obj(q.flatMap((_, k) => (k % 2 ? [] : go(q[k], q[k + 1])))));
      const R = nums('Rect'); if (R?.length === 4) { const [x, y] = go((R[0] + R[2]) / 2, (R[1] + R[3]) / 2), w = Math.abs(R[2] - R[0]) / 2, h = Math.abs(R[3] - R[1]) / 2; a.set(N('Rect'), doc.context.obj([x - w, y - h, x + w, y + h])); }
    }
    turned++;
  }
  return { bytes: await doc.save({ updateFieldAppearances: false }), turned };
}

/** Patterns and shadings are placed by the page, not by what is drawn before them. Inside a form of its own, the page's content carries them along. */
function asOne(page: PDFPage) {
  const res = page.node.Resources(), ctx = page.doc.context;
  if (!res?.has(N('Pattern'))) return;
  const list = page.node.Contents(), parts = (list instanceof PDFArray ? list.asArray().map((r) => ctx.lookup(r)) : [list]).filter((s): s is PDFStream => s instanceof PDFStream);
  const text: number[] = []; for (const s of parts) { for (const v of s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents()) text.push(v); text.push(10); }
  const b = page.getMediaBox(), form = ctx.register(ctx.flateStream(new Uint8Array(text), { Type: 'XObject', Subtype: 'Form', BBox: [b.x, b.y, b.x + b.width, b.y + b.height], Resources: res }));
  page.node.set(N('Resources'), ctx.obj({ XObject: { MfPage: form } })); page.node.set(N('Contents'), ctx.register(ctx.flateStream('/MfPage Do')));
}
