import { type PDFImage, PDFDocument, PDFName, PDFRef } from 'pdf-lib';
import { type Progress, UserError, pdfBlob } from './core';
import { PAPER } from './import';
import type { Look, Quad } from './scan';
import type { Ask, Tell } from './scan.worker';

/** A photo with everything but its picture taken out: re-drawn, so place, time and camera details are gone. */
export interface Photo { blob: Blob; w: number; h: number }
export interface ScanPage extends Photo { quad: Quad; turn: number }
type Job = Ask extends infer A ? (A extends Ask ? Omit<A, 'id' | 'px' | 'w' | 'h'> : never) : never;

/** One worker for the whole visit. */
export class Scanner {
  private w: Worker; private n = 0; private wait = new Map<number, { ok: (t: Tell) => void; no: (e: unknown) => void }>();
  constructor() {
    this.w = new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' });
    this.w.onmessage = (e: MessageEvent<Tell>) => { const p = this.wait.get(e.data.id); this.wait.delete(e.data.id); if ('failed' in e.data) p?.no(new UserError('This photo couldn’t be worked on. Try another one.')); else p?.ok(e.data); };
    this.w.onerror = () => { this.wait.forEach((p) => p.no(new UserError('This photo couldn’t be worked on. It may be too large for this device.'))); this.wait.clear(); };
  }
  private ask(d: ImageData, m: Job): Promise<Tell> { const id = ++this.n; return new Promise((ok, no) => { this.wait.set(id, { ok, no }); this.w.postMessage({ ...m, id, px: d.data.buffer, w: d.width, h: d.height }, [d.data.buffer]); }); }
  async find(d: ImageData): Promise<Quad | null> { return ((await this.ask(d, { do: 'find' })) as { quad: Quad | null }).quad; }
  async flatten(p: ScanPage, o: { look: Look; even: boolean; most: number }): Promise<ImageData> { const r = (await this.ask(await pixels(p), { do: 'flatten', quad: p.quad, turn: p.turn, ...o })) as { px: ArrayBuffer; w: number; h: number }; return new ImageData(new Uint8ClampedArray(r.px), r.w, r.h); }
  stop() { this.w.terminate(); this.wait.clear(); }
}

const canvasOf = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })!] as const; };
const toBlob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new UserError('This device ran out of memory. Close other tabs, or scan fewer pages at once.'))), type, q));
/** Draws a photo or a camera picture afresh, upright and no larger than needed. */
export async function takePhoto(src: CanvasImageSource, w: number, h: number): Promise<Photo> {
  const k = Math.min(1, 3200 / Math.max(w, h)), W = Math.round(w * k), H = Math.round(h * k), [c, g] = canvasOf(W, H); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(src, 0, 0, W, H);
  const blob = await toBlob(c, 'image/jpeg', 0.92); c.width = 0; return { blob, w: W, h: H };
}
export async function openPhoto(file: File): Promise<Photo> {
  let b: ImageBitmap; try { b = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new UserError(/\.hei[cf]$/i.test(file.name) || /hei[cf]/.test(file.type) ? `“${file.name}” is a HEIC photo, which this browser can’t open. Save it as a JPEG first, or use Safari.` : `“${file.name}” isn’t a photo this browser can open.`); }
  try { return await takePhoto(b, b.width, b.height); } finally { b.close(); }
}
export async function pixels(p: Photo, most = Infinity): Promise<ImageData> {
  const b = await createImageBitmap(p.blob), k = Math.min(1, most / Math.max(b.width, b.height)), w = Math.round(b.width * k), h = Math.round(b.height * k), [c, g] = canvasOf(w, h); g.drawImage(b, 0, 0, w, h); b.close(); const d = g.getImageData(0, 0, w, h); c.width = 0; return d;
}
export async function picture(d: ImageData, type = 'image/jpeg', q = 0.85) { const [c, g] = canvasOf(d.width, d.height); g.putImageData(d, 0, 0); const b = await toBlob(c, type, q); c.width = 0; return b; }

export async function scansToPdf(scanner: Scanner, list: ScanPage[], o: { paper: 'a4' | 'letter' | 'own'; look: Look; even: boolean }, progress: Progress): Promise<Blob> {
  const doc = await PDFDocument.create();
  for (const [i, s] of list.entries()) {
    progress(i / list.length, `Page ${i + 1} of ${list.length}`);
    const d = await scanner.flatten(s, { look: o.look, even: o.even, most: 2400 }), { width: w, height: h } = d; let im: PDFImage | PDFRef;
    if (o.look === 'mono') { const line = (w + 7) >> 3, b = new Uint8Array(line * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d.data[(y * w + x) * 4]) b[y * line + (x >> 3)] |= 128 >> (x & 7); im = doc.context.register(doc.context.flateStream(b, { Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceGray', BitsPerComponent: 1 })); }
    else im = await doc.embedJpg(await (await picture(d, 'image/jpeg', 0.8)).arrayBuffer());
    let W: number, H: number; if (o.paper === 'own') { const k = 842 / Math.max(w, h); [W, H] = [w * k, h * k]; } else { const [a, b] = PAPER[o.paper]; [W, H] = w > h ? [b, a] : [a, b]; }
    // A sheet within a hair of the chosen paper fills it. Anything else keeps its shape, with white around it.
    const off = (w / h) / (W / H), fill = off > 0.96 && off < 1.042, k = Math.min(W / w, H / h), iw = fill ? W : w * k, ih = fill ? H : h * k, x = (W - iw) / 2, y = (H - ih) / 2, page = doc.addPage([W, H]);
    if (im instanceof PDFRef) { const { pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = await import('pdf-lib'), key = page.node.newXObject('Scan', im); page.pushOperators(pushGraphicsState(), concatTransformationMatrix(iw, 0, 0, ih, x, y), drawObject(key as PDFName), popGraphicsState()); } else page.drawImage(im, { x, y, width: iw, height: ih });
  }
  progress(1); return pdfBlob(await doc.save());
}
