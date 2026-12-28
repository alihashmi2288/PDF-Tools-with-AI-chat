import { PDFArray, PDFDict, PDFDocument, PDFName, PDFPageLeaf, PDFRef, PDFPage, PDFStream, degrees } from 'pdf-lib';
import {
  Family, Progress, UserError, baseName, breathe, canvasBlob, centredOrigin, embedAnyImage, inVisualSpace,
  loadPdf, prepareText, visualGeometry, visualRectToUser,
} from './core';
import { openPdf, renderPage } from './pdfjs';

type Src = Blob | Uint8Array;

/** Builds a new PDF from pages of one or more sources. `null` source means a blank page. */
export interface PagePick { src: number | null; index: number; rotate?: number; size?: [number, number] }

export async function assemble(sources: PDFDocument[], picks: PagePick[]): Promise<Uint8Array> {
  if (!picks.length) throw new UserError('Keep at least one page. A PDF can’t be empty.');
  const out = await PDFDocument.create();
  // Copy each source's pages in one call so shared fonts and images are stored once.
  const copied = new Map<string, PDFPage[]>();
  for (let s = 0; s < sources.length; s++) {
    const need = picks.filter((p) => p.src === s).map((p) => p.index);
    if (!need.length) continue;
    const pages = await out.copyPages(sources[s], need);
    need.forEach((idx, k) => {
      const key = `${s}:${idx}`;
      copied.set(key, [...(copied.get(key) ?? []), pages[k]]);
    });
  }
  for (const p of picks) {
    const page = p.src === null ? out.addPage(p.size ?? [595.28, 841.89]) : out.addPage(copied.get(`${p.src}:${p.index}`)!.shift()!);
    if (p.rotate) page.setRotation(degrees((((page.getRotation().angle + p.rotate) % 360) + 360) % 360));
  }
  if (sources.length === 1) copyInfo(sources[0], out);
  dropStrays(out);
  return out.save();
}

function copyInfo(from: PDFDocument, to: PDFDocument) {
  try {
    const t = from.getTitle(); if (t) to.setTitle(t);
    const a = from.getAuthor(); if (a) to.setAuthor(a);
    const s = from.getSubject(); if (s) to.setSubject(s);
  } catch { /* malformed info dictionaries are not worth failing over */ }
}

export async function mergePdfs(files: File[], progress?: Progress): Promise<Uint8Array> {
  const docs: PDFDocument[] = [];
  for (const [i, f] of files.entries()) {
    try {
      docs.push(await loadPdf(f));
    } catch (e) {
      if (e instanceof UserError) throw new UserError(`“${f.name}”: ${e.message}`, e.action);
      throw e;
    }
    progress?.((i + 1) / (files.length + 1), `Reading ${f.name}`);
    await breathe();
  }
  return assemble(docs, docs.flatMap((d, src) => d.getPageIndices().map((index) => ({ src, index }))));
}

export async function cropPages(src: Src, r: { x: number; y: number; w: number; h: number }, only?: number) {
  const doc = await loadPdf(src);
  doc.getPages().forEach((page, i) => {
    if (only !== undefined && only !== i) return;
    const u = visualRectToUser(page, r);
    page.setCropBox(u.x, u.y, u.width, u.height);
  });
  return doc.save();
}

// ---- stamps ----------------------------------------------------------------

export interface NumberOpts {
  position: string; format: string; size: number; color: string; family: Family; startAt: number; skipFirst: boolean;
}
export async function numberPages(src: Src, o: NumberOpts) {
  const doc = await loadPdf(src);
  const pages = doc.getPages();
  const skip = o.skipFirst && pages.length > 1 ? 1 : 0;
  const last = pages.length - skip + o.startAt - 1;
  const [v, h] = o.position.split('-');
  for (let i = skip; i < pages.length; i++) {
    const t = await prepareText(doc, o.format.replaceAll('{n}', String(i - skip + o.startAt)).replaceAll('{total}', String(last)), { size: o.size, color: o.color, family: o.family });
    await inVisualSpace(pages[i], (W, H) => {
      const x = h === 'left' ? 36 : h === 'right' ? W - 36 - t.width : (W - t.width) / 2;
      t.draw(pages[i], x, v === 'top' ? H - 28 - o.size * 0.7 : 28);
    });
  }
  return doc.save();
}

export interface HeaderOpts {
  hl: string; hc: string; hr: string; fl: string; fc: string; fr: string; size: number; color: string; skipFirst: boolean;
}
export async function headerFooter(src: Src, o: HeaderOpts, filename: string) {
  const doc = await loadPdf(src);
  const pages = doc.getPages();
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  if (![o.hl, o.hc, o.hr, o.fl, o.fc, o.fr].some((s) => s.trim())) throw new UserError('Type some text for at least one position.');
  for (let i = o.skipFirst && pages.length > 1 ? 1 : 0; i < pages.length; i++) {
    const fill = (s: string) => s.replace(/\{page\}/gi, String(i + 1)).replace(/\{total\}/gi, String(pages.length)).replace(/\{date\}/gi, date).replace(/\{filename\}/gi, baseName(filename));
    const items = await Promise.all(([[o.hl, 0, 1], [o.hc, 1, 1], [o.hr, 2, 1], [o.fl, 0, 0], [o.fc, 1, 0], [o.fr, 2, 0]] as const)
      .filter(([s]) => s.trim()).map(async ([s, col, top]) => ({ t: await prepareText(doc, fill(s), { size: o.size, color: o.color }), col, top })));
    await inVisualSpace(pages[i], (W, H) => {
      for (const { t, col, top } of items)
        t.draw(pages[i], col === 0 ? 36 : col === 1 ? (W - t.width) / 2 : W - 36 - t.width, top ? H - 28 - o.size * 0.7 : 28);
    });
  }
  return doc.save();
}

export interface WatermarkOpts {
  text?: string; image?: Blob; size: number; angle: number; opacity: number; color: string; tiled: boolean;
}
export async function watermark(src: Src, o: WatermarkOpts) {
  const doc = await loadPdf(src);
  let w: number, h: number, scaleTo: (W: number, H: number) => number, draw: (p: PDFPage, x: number, y: number, k: number) => void;
  if (o.image) {
    const img = await embedAnyImage(doc, o.image);
    w = img.width; h = img.height;
    scaleTo = (W, H) => Math.min((W * o.size) / 100 / w, (H * o.size) / 100 / h) * (o.tiled ? 0.45 : 1);
    draw = (p, x, y, k) => p.drawImage(img, { x, y, width: w * k, height: h * k, opacity: o.opacity, rotate: degrees(o.angle) });
  } else {
    if (!o.text?.trim()) throw new UserError('Type the watermark text first.');
    const size = o.size * (o.tiled ? 0.6 : 1);
    const t = await prepareText(doc, o.text, { size, bold: true, color: o.color, opacity: o.opacity });
    w = t.width; h = size * 0.72;
    scaleTo = () => 1;
    draw = (p, x, y) => t.draw(p, x, y, o.angle);
  }
  for (const page of doc.getPages()) {
    await inVisualSpace(page, (W, H) => {
      const k = scaleTo(W, H), bw = w * k, bh = h * k;
      const put = (cx: number, cy: number) => { const at = centredOrigin(cx, cy, bw, bh, o.angle); draw(page, at.x, at.y, k); };
      if (!o.tiled) return put(W / 2, H / 2);
      const t = (o.angle * Math.PI) / 180;
      const ex = Math.abs(bw * Math.cos(t)) + Math.abs(bh * Math.sin(t)), ey = Math.abs(bw * Math.sin(t)) + Math.abs(bh * Math.cos(t));
      const nx = Math.max(1, Math.min(8, Math.floor(W / (ex + 36)))), ny = Math.max(2, Math.min(12, Math.floor(H / (ey + 48))));
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) put(((i + 0.5) * W) / nx, ((j + 0.5) * H) / ny);
    });
  }
  return doc.save();
}

// ---- layout ----------------------------------------------------------------

/** Embeds a page as displayed (rotation applied) and returns a draw function. */
async function embedVisual(out: PDFDocument, page: PDFPage) {
  const { width, height } = visualGeometry(page);
  const b = page.getCropBox();
  const e = await out.embedPage(page, { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height });
  const rot = (((Math.round(page.getRotation().angle / 90) * 90) % 360) + 360) % 360;
  return {
    width, height,
    draw(dest: PDFPage, x: number, y: number, w: number, h: number) {
      const flip = rot === 90 || rot === 270;
      const at = rot === 90 ? { x, y: y + h } : rot === 180 ? { x: x + w, y: y + h } : rot === 270 ? { x: x + w, y } : { x, y };
      dest.drawPage(e, { ...at, width: flip ? h : w, height: flip ? w : h, rotate: degrees(-rot) });
    },
  };
}

/** pdf-lib can't embed a page that has no content stream. */
const isBlank = (p: PDFPage) => !p.node.Contents();

export async function resizePages(src: Src, W: number, H: number, mode: string, matchOrientation: boolean) {
  if (!(W >= 36 && H >= 36 && W <= 14400 && H <= 14400)) throw new UserError('Page sides must be between 0.5 and 200 inches.');
  const doc = await loadPdf(src);
  const out = await PDFDocument.create();
  for (const page of doc.getPages()) {
    const g = visualGeometry(page);
    const turn = matchOrientation && g.width > g.height !== W > H && g.width !== g.height;
    const [w, h] = turn ? [H, W] : [W, H];
    const dest = out.addPage([w, h]);
    if (isBlank(page)) continue;
    const v = await embedVisual(out, page);
    const k = mode === 'actual' ? 1 : Math.min(w / v.width, h / v.height);
    const dw = mode === 'stretch' ? w : v.width * k, dh = mode === 'stretch' ? h : v.height * k;
    v.draw(dest, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }
  copyInfo(doc, out);
  return out.save();
}

export async function nUp(src: Src, perSheet: number | 'booklet', border: boolean) {
  const doc = await loadPdf(src);
  const out = await PDFDocument.create();
  let order: (PDFPage | null)[] = doc.getPages();
  const first = visualGeometry(doc.getPage(0));
  const A = [595.28, 841.89];
  let cols: number, rows: number;
  if (perSheet === 'booklet') {
    const n = Math.ceil(order.length / 4) * 4;
    const at = (i: number) => order[i] ?? null;
    const o: (PDFPage | null)[] = [];
    for (let i = 0; i < n / 2; i++) o.push(...(i % 2 ? [at(i), at(n - 1 - i)] : [at(n - 1 - i), at(i)]));
    order = o; cols = 2; rows = 1;
  } else {
    [cols, rows] = ({ 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3] } as Record<number, [number, number]>)[perSheet];
    if (first.width > first.height && cols !== rows) [cols, rows] = [rows, cols];
  }
  // Pick the sheet orientation that wastes the least space.
  const fit = ([w, h]: number[]) => Math.min(w / cols / first.width, h / rows / first.height);
  const [W, H] = fit(A) >= fit([A[1], A[0]]) ? A : [A[1], A[0]];
  const m = perSheet === 'booklet' ? 0 : 14, gap = perSheet === 'booklet' ? 0 : 10;
  const cw = (W - m * 2 - gap * (cols - 1)) / cols, ch = (H - m * 2 - gap * (rows - 1)) / rows;
  let sheet: PDFPage | undefined;
  for (const [i, page] of order.entries()) {
    const cell = i % (cols * rows);
    if (cell === 0) sheet = out.addPage([W, H]);
    if (!page || isBlank(page)) continue;
    const v = await embedVisual(out, page);
    const k = Math.min(cw / v.width, ch / v.height), w = v.width * k, h = v.height * k;
    const x = m + (cell % cols) * (cw + gap) + (cw - w) / 2, y = H - m - ch - Math.floor(cell / cols) * (ch + gap) + (ch - h) / 2;
    v.draw(sheet!, x, y, w, h);
    if (border) sheet!.drawRectangle({ x, y, width: w, height: h, borderWidth: 0.5, borderOpacity: 0.35 });
  }
  return out.save();
}

// ---- rasterising -----------------------------------------------------------

export async function mapRaster(
  src: Src, dpi: number, edit: (ctx: CanvasRenderingContext2D, pageIndex: number) => void,
  opts: { format?: 'jpeg' | 'png'; quality?: number; pages?: Set<number>; base?: PDFDocument } = {}, progress?: Progress,
) {
  const pdf = await openPdf(src);
  const out = await PDFDocument.create();
  const total = pdf.numPages;
  const keep = opts.base && opts.pages ? opts.base.getPageIndices().filter((i) => !opts.pages!.has(i)) : [];
  const kept = keep.length ? await out.copyPages(opts.base!, keep) : [];
  for (let i = 0; i < total; i++) {
    progress?.(i / total, `Page ${i + 1} of ${total}`);
    const k = keep.indexOf(i);
    if (k >= 0) { out.addPage(kept[k]); continue; }
    const page = await pdf.getPage(i + 1);
    const canvas = await renderPage(page, dpi / 72);
    edit(canvas.getContext('2d', { willReadFrequently: true })!, i);
    const fmt = opts.format ?? 'jpeg';
    const bytes = new Uint8Array(await (await canvasBlob(canvas, `image/${fmt}`, opts.quality ?? 0.88)).arrayBuffer());
    const img = fmt === 'png' ? await out.embedPng(bytes) : await out.embedJpg(bytes);
    const v = page.getViewport({ scale: 1 });
    out.addPage([v.width, v.height]).drawImage(img, { x: 0, y: 0, width: v.width, height: v.height });
    canvas.width = 0;
    page.cleanup();
    await breathe();
  }
  await pdf.destroy();
  if (kept.length) dropStrays(out);
  return out;
}

export async function grayscale(src: Src, mode: string, threshold: number, progress?: Progress) {
  const mono = mode === 'mono';
  const out = await mapRaster(src, mono ? 200 : 170, (ctx) => {
    const img = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height), d = img.data;
    for (let p = 0; p < d.length; p += 4) {
      let g = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
      if (mono) g = g >= threshold ? 255 : 0;
      d[p] = d[p + 1] = d[p + 2] = g;
    }
    ctx.putImageData(img, 0, 0);
  }, { format: mono ? 'png' : 'jpeg', quality: 0.85 }, progress);
  return out.save();
}

export interface Box { page: number; x: number; y: number; w: number; h: number }

/**
 * True redaction: any page with a box is replaced by an image with the area painted out,
 * so the text and pictures underneath no longer exist in the file. Building a new document
 * also leaves behind the original's metadata, bookmarks, attachments and edit history.
 */
export async function redact(src: Src, boxes: Box[], color: string, progress?: Progress) {
  if (!boxes.length) throw new UserError('Mark at least one area to redact.');
  const base = await loadPdf(src);
  const out = await mapRaster(src, 200, (ctx, i) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = color;
    const { width: W, height: H } = ctx.canvas;
    for (const b of boxes) if (b.page === i) ctx.fillRect(Math.floor(b.x * W), Math.floor(b.y * H), Math.ceil(b.w * W) + 1, Math.ceil(b.h * H) + 1);
  }, { pages: new Set(boxes.map((b) => b.page)), base, quality: 0.9 }, progress);
  return out.save();
}

// ---- flatten, repair, metadata ----------------------------------------------

/** Draws form fields and annotations into the page itself, then removes the interactive versions. */
export async function flatten(src: Src) {
  const doc = await loadPdf(src);
  let count = 0;
  try {
    const form = doc.getForm();
    count = form.getFields().length;
    if (count) form.flatten();
  } catch { /* odd forms still have widget appearances, handled below */ }
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    const keep: PDFRef[] = [];
    for (let i = 0; i < annots.size(); i++) {
      const ref = annots.get(i);
      const a = doc.context.lookup(ref);
      if (!(a instanceof PDFDict)) continue;
      const sub = a.lookupMaybe(PDFName.of('Subtype'), PDFName)?.asString();
      if (sub === '/Link') { if (ref instanceof PDFRef) keep.push(ref); continue; }
      count++;
      if (sub === '/Popup') continue;
      try { drawAppearance(doc, page, a); } catch { /* no drawable appearance */ }
    }
    if (keep.length) page.node.set(PDFName.of('Annots'), doc.context.obj(keep));
    else page.node.delete(PDFName.of('Annots'));
  }
  return { bytes: await doc.save(), count };
}

function drawAppearance(doc: PDFDocument, page: PDFPage, a: PDFDict) {
  const flags = Number(a.get(PDFName.of('F'))?.toString() ?? 0);
  if (flags & 2) return; // hidden
  let n = a.lookupMaybe(PDFName.of('AP'), PDFDict)?.get(PDFName.of('N'));
  let s: any = doc.context.lookup(n);
  if (s instanceof PDFDict) {
    const state = a.lookupMaybe(PDFName.of('AS'), PDFName);
    n = state && s.get(state);
    s = doc.context.lookup(n);
  }
  if (!(n instanceof PDFRef) || !s?.dict) return;
  const nums = (arr?: PDFArray) => arr?.asArray().map((v) => Number(doc.context.lookup(v)!.toString()));
  const rect = nums(a.lookup(PDFName.of('Rect'), PDFArray))!;
  const bbox = nums(s.dict.lookup(PDFName.of('BBox'), PDFArray))!;
  const m = nums(s.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray)) ?? [1, 0, 0, 1, 0, 0];
  const xs = [], ys = [];
  for (const [x, y] of [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]]) { xs.push(m[0] * x + m[2] * y + m[4]); ys.push(m[1] * x + m[3] * y + m[5]); }
  const bx = Math.min(...xs), by = Math.min(...ys), bw = Math.max(...xs) - bx, bh = Math.max(...ys) - by;
  if (!bw || !bh) return;
  const rx = Math.min(rect[0], rect[2]), ry = Math.min(rect[1], rect[3]);
  const sx = Math.abs(rect[2] - rect[0]) / bw, sy = Math.abs(rect[3] - rect[1]) / bh;
  const key = page.node.newXObject('FlatAnnot', n);
  const stream = doc.context.flateStream(`q ${sx} 0 0 ${sy} ${rx - bx * sx} ${ry - by * sy} cm ${key.toString()} Do Q`);
  page.node.normalize();
  page.node.wrapContentStreams(doc.context.getPushGraphicsStateContentStream(), doc.context.getPopGraphicsStateContentStream());
  page.node.addContentStream(doc.context.register(stream));
}

export async function repair(src: Src, progress?: Progress): Promise<{ bytes: Uint8Array; how: string }> {
  try {
    const doc = await PDFDocument.load(src instanceof Uint8Array ? src : await src.arrayBuffer(), { throwOnInvalidObject: false, updateMetadata: false });
    const n = doc.getPageCount();
    if (n > 0) {
      const bytes = await assemble([doc], doc.getPageIndices().map((index) => ({ src: 0, index })));
      const check = await openPdf(bytes);
      const ok = check.numPages === n;
      await check.destroy();
      if (ok) return { bytes, how: `Rebuilt the file’s structure and kept all ${n} page${n === 1 ? '' : 's'} with their text.` };
    }
  } catch (e) {
    if (/encrypted/i.test(String(e))) throw e;
  }
  try {
    const out = await mapRaster(src, 180, () => {}, {}, progress);
    return { bytes: await out.save(), how: 'The structure was too damaged to rebuild, so each page was saved as an image. Text won’t be selectable.' };
  } catch {
    throw new UserError('Nothing readable is left in this file. If you have another copy, or can download it again, try that one.');
  }
}

export interface Info { title: string; author: string; subject: string; keywords: string; creator: string; producer: string }
export async function readInfo(src: Src): Promise<Info> {
  const d = await loadPdf(src);
  const g = (f: () => string | undefined) => { try { return f() ?? ''; } catch { return ''; } };
  return { title: g(() => d.getTitle()), author: g(() => d.getAuthor()), subject: g(() => d.getSubject()), keywords: g(() => d.getKeywords()), creator: g(() => d.getCreator()), producer: g(() => d.getProducer()) };
}
export async function writeInfo(src: Src, i: Info | null) {
  const d = await loadPdf(src);
  d.catalog.delete(PDFName.of('Metadata')); // the XMP copy would contradict or leak the values
  if (!i) {
    (d.context.trailerInfo as any).Info = undefined;
    const page = PDFName.of('PieceInfo');
    d.catalog.delete(page);
    d.getPages().forEach((p) => { p.node.delete(page); p.node.delete(PDFName.of('Metadata')); });
  } else {
    d.setTitle(i.title); d.setAuthor(i.author); d.setSubject(i.subject);
    d.setKeywords(i.keywords.split(',').map((k) => k.trim()).filter(Boolean));
    d.setCreator(i.creator); d.setProducer(i.producer); d.setModificationDate(new Date());
  }
  dropUnreachable(d);
  return d.save();
}

/** Deletes objects nothing refers to any more, so removed data is really gone from the file. */
export function dropUnreachable(doc: PDFDocument) {
  const ctx = doc.context, seen = new Set<string>();
  const stack: any[] = [ctx.trailerInfo.Root, ctx.trailerInfo.Info];
  while (stack.length) {
    let o = stack.pop();
    if (o instanceof PDFRef) {
      if (seen.has(o.tag)) continue;
      seen.add(o.tag);
      o = ctx.lookup(o);
    }
    if (o instanceof PDFDict) stack.push(...o.values());
    else if (o instanceof PDFArray) stack.push(...o.asArray());
    else if (o?.dict instanceof PDFDict) stack.push(...o.dict.values());
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) ctx.delete(ref);
}

/**
 * Copying a page also copies everything it points to: a link brings along the page it leads to, and a form field
 * brings its relatives from other pages. This deletes whatever isn't part of the pages kept, so content someone
 * removed or redacted can't stay hidden in the file.
 */
function dropStrays(doc: PDFDocument) {
  const N = PDFName.of, ctx = doc.context, pages = doc.getPages();
  const dict = (o: unknown) => { const d = o instanceof PDFRef ? ctx.lookup(o) : o; return d instanceof PDFDict ? d : undefined; };
  // Kept: the page tree, each page's own annotations, and the form fields those belong to.
  const kept = new Set<PDFDict>(), refs = new Set(pages.map((p) => p.ref.tag));
  const up = (d?: PDFDict) => { for (; d && !kept.has(d); d = dict(d.get(N('Parent')))) kept.add(d); };
  for (const p of pages) {
    for (let d: unknown = p.node.get(N('Parent')); d; d = dict(d)?.get(N('Parent'))) if (d instanceof PDFRef) { if (refs.has(d.tag)) break; refs.add(d.tag); }
    p.node.Annots()?.asArray().forEach((a) => up(dict(a)));
  }
  for (const d of kept) {
    const kids = d.lookup(N('Kids'));
    if (kids instanceof PDFArray) d.set(N('Kids'), ctx.obj(kids.asArray().filter((k) => { const c = dict(k); return c && kept.has(c); })));
  }
  const stray = (d: PDFDict) => {
    const type = d.lookup(N('Type')), body = d.lookup(N('Contents'));
    return d instanceof PDFPageLeaf || ['Page', 'Pages', 'StructElem', 'StructTreeRoot'].some((t) => type === N(t)) || body instanceof PDFStream || body instanceof PDFArray
      || d.has(N('Pg')) || d.has(N('FT')) || (d.has(N('Rect')) && d.has(N('Subtype'))) || (d.has(N('T')) && d.has(N('Kids')));
  };
  for (const [ref, o] of ctx.enumerateIndirectObjects()) if (o instanceof PDFDict && !refs.has(ref.tag) && !kept.has(o) && stray(o)) ctx.delete(ref);
  dropUnreachable(doc);
}

// ---- bookmarks ---------------------------------------------------------------

export interface Chapter { title: string; start: number; end: number }
export async function readChapters(src: Src): Promise<Chapter[]> {
  const pdf = await openPdf(src);
  const outline = (await pdf.getOutline()) ?? [];
  const found: { title: string; start: number }[] = [];
  for (const item of outline) {
    try {
      const dest = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest;
      if (dest) found.push({ title: item.title.trim(), start: typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0]) });
    } catch { /* bookmark to nowhere */ }
  }
  found.sort((a, b) => a.start - b.start);
  const list = found.filter((c, i) => !i || c.start !== found[i - 1].start);
  if (list.length && list[0].start > 0) list.unshift({ title: 'Front matter', start: 0 });
  const n = pdf.numPages;
  await pdf.destroy();
  return list.map((c, i) => ({ title: c.title || `Part ${i + 1}`, start: c.start, end: (list[i + 1]?.start ?? n) - 1 }));
}
