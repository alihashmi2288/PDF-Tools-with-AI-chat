import { PDFDocument, PDFName, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState } from 'pdf-lib';
import { type Output, type Progress, UserError, baseName, breathe, pdfBlob } from './core';
import { PAPER } from './import';
import { dropUnreachable } from './pages';
import { openPdf, renderPage } from './pdfjs';
import { type TiffOut, writeTiff } from './tiff';
import type { Ask, Packed, Tell } from './tiff.worker';

const start = () => { if (typeof DecompressionStream === 'undefined') throw new UserError('This browser is too old to work with TIFF files. Please update it.'); return new Worker(new URL('./tiff.worker.ts', import.meta.url), { type: 'module' }); };

/** Adds every page of a TIFF to a document. */
async function addTiff(doc: PDFDocument, file: File, o: { page: string; exact: boolean }, progress: Progress): Promise<{ blank: number[]; torn: number[]; pages: number }> {
  const w = start(), blank: number[] = [], torn: number[] = []; let count = 1;
  const add = (p: Packed) => {
    const cs = { mono: 'DeviceGray', grey: 'DeviceGray', rgb: 'DeviceRGB', cmyk: 'DeviceCMYK', jpeg: p.parts === 1 ? 'DeviceGray' : 'DeviceRGB' }[p.kind], bits = p.kind === 'mono' ? 1 : 8, colours = { mono: 1, grey: 1, rgb: 3, cmyk: 4, jpeg: p.parts ?? 3 }[p.kind];
    const im = doc.context.register(doc.context.stream(p.data, { Type: 'XObject', Subtype: 'Image', Width: p.w, Height: p.h, ColorSpace: cs, BitsPerComponent: bits, Filter: p.kind === 'jpeg' ? 'DCTDecode' : 'FlateDecode', ...(p.rows ? { DecodeParms: { Predictor: 15, Colors: colours, BitsPerComponent: bits, Columns: p.w } } : {}) }));
    const side = p.turn >= 5, [iw, ih] = p.size ?? (() => { const k = Math.min(595.28 / Math.min(p.w, p.h), 841.89 / Math.max(p.w, p.h)); return [p.w * k, p.h * k]; })();
    let W = side ? ih : iw, H = side ? iw : ih, k = Math.min(1, 14400 / Math.max(W, H)), x = 0, y = 0; W *= k; H *= k; let [pw, ph] = [W, H];
    if (o.page !== 'own') { const [a, b] = PAPER[o.page]; [pw, ph] = W > H ? [b, a] : [a, b]; k = Math.min(pw / W, ph / H); W *= k; H *= k; x = (pw - W) / 2; y = (ph - H) / 2; }
    // Where the picture's own right and up go once it is turned or mirrored the way the file says.
    const [a, b, c, d, e, f] = ({ 2: [-1, 0, 0, 1, 1, 0], 3: [-1, 0, 0, -1, 1, 1], 4: [1, 0, 0, -1, 0, 1], 5: [0, -1, -1, 0, 1, 1], 6: [0, -1, 1, 0, 0, 1], 7: [0, 1, 1, 0, 0, 0], 8: [0, 1, -1, 0, 1, 0] } as Record<number, number[]>)[p.turn] ?? [1, 0, 0, 1, 0, 0];
    const page = doc.addPage([pw, ph]); page.node.setXObject(PDFName.of('Im'), im);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(a * W, b * H, c * W, d * H, x + e * W, y + f * H), drawObject('Im'), popGraphicsState());
  };
  try {
    const buf = await file.arrayBuffer();
    await new Promise<void>((done, fail) => {
      w.onerror = () => fail(new UserError('The TIFF reader stopped working. The file may be too large for this device’s memory.'));
      w.onmessage = (e: MessageEvent<Tell>) => { try { const m = e.data; if ('count' in m) count = m.count; else if ('done' in m) done(); else if ('failed' in m) fail(m.ours ? new UserError(m.failed) : new UserError('This TIFF couldn’t be read. It may be damaged.')); else if ('page' in m) { progress((m.at + 1) / count, `Page ${m.at + 1} of ${count}`); add(m.page); if (m.page.blank) blank.push(m.at + 1); if (m.page.lost) torn.push(m.at + 1); } } catch (x) { fail(x); } };
      w.postMessage({ do: 'read', file: buf, exact: o.exact } satisfies Ask, [buf]);
    });
  } finally { w.terminate(); }
  return { blank, torn, pages: count };
}

export async function tiffsToPdf(files: File[], o: { join: boolean; page: string; exact: boolean }, progress: Progress) {
  const outputs: Output[] = [], failed: { name: string; why: string }[] = [], notes: string[] = []; let doc = await PDFDocument.create(), total = 0;
  for (const [i, f] of files.entries()) {
    const had = doc.getPageCount();
    try {
      const r = await addTiff(doc, f, o, (v, l) => progress((i + v) / files.length, files.length > 1 ? `${f.name}: ${l?.toLowerCase()}` : l)), many = files.length > 1 ? ` of ${f.name}` : '', say = (l: number[]) => `${l.length === 1 ? 'Page' : 'Pages'} ${l.slice(0, 12).join(', ')}${l.length > 12 ? ' and more' : ''}${many}`;
      if (r.torn.length) notes.push(`${say(r.torn)} ${r.torn.length === 1 ? 'is' : 'are'} damaged in the TIFF, so part of ${r.torn.length === 1 ? 'it is' : 'them is'} missing.`);
      if (r.blank.length) notes.push(`${say(r.blank)} ${r.blank.length === 1 ? 'is' : 'are'} empty in the TIFF itself.`);
      total += r.pages;
      if (!o.join) { outputs.push({ name: `${baseName(f.name)}.pdf`, blob: pdfBlob(await doc.save()) }); doc = await PDFDocument.create(); }
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      if (files.length === 1) throw e;
      failed.push({ name: f.name, why: e.message }); if (o.join) while (doc.getPageCount() > had) doc.removePage(doc.getPageCount() - 1); else doc = await PDFDocument.create();
    }
    await breathe();
  }
  if (o.join && failed.length) dropUnreachable(doc);
  if (o.join && total) outputs.push({ name: `${baseName(files.find((f) => !failed.some((x) => x.name === f.name))!.name)}.pdf`, blob: pdfBlob(await doc.save()) });
  if (!outputs.length) throw new UserError(`None of these files could be converted. ${failed[0].name}: ${failed[0].why}`);
  return { outputs, failed, pages: total, notes };
}

/** Pages of a PDF as TIFFs: one file with all of them, or one file each. */
export async function pdfToTiff(file: File, o: { dpi: number; one: boolean; pages?: number[] }, progress: Progress): Promise<Output[]> {
  const pdf = await openPdf(file), w = start(), list = o.pages?.length ? o.pages : Array.from({ length: pdf.numPages }, (_, i) => i), pad = String(pdf.numPages).length, done: TiffOut[] = [], out: Output[] = [];
  try {
    for (const [k, i] of list.entries()) {
      progress(k / list.length, `Page ${i + 1}`);
      const page = await pdf.getPage(i + 1), c = await renderPage(page, o.dpi / 72), W = c.width, H = c.height, px = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data.buffer as ArrayBuffer, dpi = (W / page.getViewport({ scale: 1 }).width) * 72; c.width = 0; page.cleanup();
      const r = await new Promise<{ kind: TiffOut['kind']; data: Uint8Array }>((ok, no) => { w.onerror = () => no(new UserError('There isn’t enough memory for this page. Choose a lower quality.')); w.onmessage = (e: MessageEvent<Tell>) => ('id' in e.data ? ok(e.data) : no(new UserError('failed' in e.data ? e.data.failed : 'This page couldn’t be saved.'))); w.postMessage({ do: 'pack', id: k, w: W, h: H, px } satisfies Ask, [px]); });
      const t: TiffOut = { w: W, h: H, dpi, ...r }; if (o.one) done.push(t); else out.push({ name: `${baseName(file.name)}-page-${String(i + 1).padStart(pad, '0')}.tif`, blob: writeTiff([t]) });
    }
    return o.one ? [{ name: `${baseName(file.name)}.tif`, blob: writeTiff(done) }] : out;
  } finally { w.terminate(); await pdf.destroy(); }
}
