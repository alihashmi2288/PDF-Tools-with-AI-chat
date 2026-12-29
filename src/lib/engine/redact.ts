import { PDFArray, PDFCheckBox, PDFDict, PDFDocument, PDFDropdown, PDFHexString, PDFName, PDFNumber, PDFOptionList, PDFRadioGroup, PDFRef, PDFTextField, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState } from 'pdf-lib';
import { Progress, UserError, breathe, canvasBlob, encodable, getFont, inVisualSpace, loadPdf, prepareText } from './core';
import { fieldPlaces } from './form';
import { Hidden, dictOf, inventory, look, nameOf, reach, stripPage, unseenText } from './hidden';
import { Box, Letter, PageLetters, arrange, boxedOver, boxesFor, fold, hiddenShare, offPage, readLetters, runsOf, search, wordFinder } from './letters';
import { drawAppearance, dropStrays } from './pages';
import { PATTERNS } from './patterns';
import { openPdf, renderPage } from './pdfjs';

export type { Box } from './letters';
/** An area to black out. `kind` says what it is, in words a report can show; `word` is the exact search that found it, and `also` the searches of smaller marks it took over. */
export interface Mark extends Box { kind: string; word?: string; also?: string[] }
export const BY_HAND = 'Marked by hand', BY_WORD = 'Word or phrase', COVERED = 'Already covered in the original';

const N = PDFName.of;

export interface Ready {
  name: string;
  /** The document with its form entries turned into page text and its comments taken off. */
  file: File;
  found: Hidden;
  /** Marks suggested because the original was already blacked out there, with the content left underneath. */
  covered: Mark[];
  /** Pages that hide something a copy would carry along, so they are always saved as pictures. */
  risky: Set<number>;
  /** Form entries in scripts the standard font lacks: drawn as pictures, so their text is remembered here. */
  drawn: { page: number; text: string; box: Box }[];
}

/** Opens a file for redaction. Everything seen and searched afterwards is the version that will be saved. */
export async function prepare(file: File): Promise<Ready> {
  const raw = new Uint8Array(await file.arrayBuffer()), doc = await loadPdf(raw), ctx = doc.context, found = inventory(doc, raw), pages = doc.getPages();
  const covered: Mark[] = [], drawn: Ready['drawn'] = [], risky = new Set<number>();
  await freshenFields(doc, drawn);
  for (const [i, page] of pages.entries()) {
    for (const r of page.node.Annots()?.asArray() ?? []) {
      const a = dictOf(ctx, r), sub = nameOf(ctx, a, 'Subtype');
      if (!a) continue;
      if (sub === 'Widget') try { drawAppearance(doc, page, a); } catch { /* nothing to draw */ }
      else if (solid(doc, a, sub)) covered.push(...rects(doc, a, sub).map((b) => ({ ...toBox(page, b), page: i, kind: COVERED })));
    }
    page.node.delete(N('Annots'));
    const props = dictOf(ctx, dictOf(ctx, page.node.Resources())?.get(N('Properties')));
    if (props?.values().some((v) => ['OCG', 'OCMD'].includes(nameOf(ctx, dictOf(ctx, v), 'Type')))) risky.add(i);
    else for (const o of reach(doc, page.node)) if (o instanceof PDFDict && o.has(N('OC')) || (o as { dict?: PDFDict }).dict?.has(N('OC'))) { risky.add(i); break; }
  }
  doc.catalog.delete(N('AcroForm'));
  return { name: file.name, file: new File([(await doc.save()) as BlobPart], file.name, { type: 'application/pdf' }), found, covered, risky, drawn };
}

/** Makes sure every form entry has something to draw, because viewers may make it up as they go. */
async function freshenFields(doc: PDFDocument, drawn: Ready['drawn']) {
  const acro = dictOf(doc.context, doc.catalog.get(N('AcroForm')));
  if (!acro) return;
  const all = look(doc.context, acro.get(N('NeedAppearances')))?.toString() === 'true';
  let fields: ReturnType<ReturnType<PDFDocument['getForm']>['getFields']> = [];
  try { fields = doc.getForm().getFields(); } catch { return; }
  const font = await getFont(doc, {});
  for (const f of fields) try {
    const bare = f.acroField.getWidgets().some((w) => !w.getAppearances()?.normal);
    if (f instanceof PDFTextField || f instanceof PDFDropdown || f instanceof PDFOptionList) {
      const text = f instanceof PDFTextField ? f.getText() ?? '' : f.getSelected().join('\n');
      if (!text || !(all || bare)) continue;
      if (encodable(font, text.replace(/\s/g, ' '))) { f.updateAppearances(font); continue; }
      for (const p of fieldPlaces(doc, f)) {
        const page = doc.getPage(p.page), t = await prepareText(doc, text.replace(/\s+/g, ' '), { size: 11 });
        await inVisualSpace(page, (W, H) => { t.draw(page, p.x * W + 2, H - (p.y + p.h / 2) * H - 4); });
        drawn.push({ page: p.page, text, box: { page: p.page, x: p.x, y: p.y, w: p.w, h: p.h } });
      }
      f.acroField.getWidgets().forEach((w) => w.dict.delete(N('AP')));
    } else if (bare && f instanceof PDFCheckBox) f.updateAppearances(); else if (bare && f instanceof PDFRadioGroup) f.updateAppearances();
  } catch { /* an entry this can't redraw keeps whatever look it has */ }
}

const nums = (doc: PDFDocument, o: unknown) => { const a = look(doc.context, o); return a instanceof PDFArray ? a.asArray().map((v) => { const n = look(doc.context, v); return n instanceof PDFNumber ? n.asNumber() : 0; }) : []; };
/** True for comments used as a cover: a filled box, or dark highlighting. Taking those off would show what they hid. */
export function solid(doc: PDFDocument, a: PDFDict, sub: string) {
  if (['Square', 'Circle', 'Polygon', 'FreeText'].includes(sub)) return nums(doc, a.get(N(sub === 'FreeText' ? 'C' : 'IC'))).length > 0;
  if (sub === 'Redact' || sub === 'Stamp') return true;
  const c = nums(doc, a.get(N('C')));
  const light = c.length === 1 ? c[0] : c.length === 3 ? 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2] : c.length === 4 ? 1 - Math.min(1, 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2] + c[3]) : 1;
  return (sub === 'Highlight' || sub === 'Ink' || sub === 'Line') && light < 0.4;
}
export function rects(doc: PDFDocument, a: PDFDict, sub: string): number[][] {
  const q = sub === 'Highlight' || sub === 'Redact' ? nums(doc, a.get(N('QuadPoints'))) : [], out: number[][] = [];
  for (let i = 0; i + 7 < q.length; i += 8) { const x = [q[i], q[i + 2], q[i + 4], q[i + 6]], y = [q[i + 1], q[i + 3], q[i + 5], q[i + 7]]; out.push([Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]); }
  if (!out.length) { const r = nums(doc, a.get(N('Rect'))); if (r.length === 4) out.push([Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]); }
  return out;
}
/** A rectangle in the page's own units, as fractions of the page as displayed. */
export function toBox(page: ReturnType<PDFDocument['getPage']>, [x0, y0, x1, y1]: number[]): Omit<Box, 'page'> {
  const b = page.getCropBox(), rot = (((Math.round(page.getRotation().angle / 90) * 90) % 360) + 360) % 360;
  const u = (x: number) => (x - b.x) / b.width, v = (y: number) => (y - b.y) / b.height;
  const p = ([[u(x0), v(y0)], [u(x1), v(y1)]] as const).map(([x, y]) => (rot === 90 ? [y, x] : rot === 180 ? [1 - x, y] : rot === 270 ? [1 - y, 1 - x] : [x, 1 - y]));
  const lo = (k: 0 | 1) => Math.max(0, Math.min(p[0][k], p[1][k])), hi = (k: 0 | 1) => Math.min(1, Math.max(p[0][k], p[1][k]));
  return { x: lo(0), y: lo(1), w: Math.max(0, hi(0) - lo(0)), h: Math.max(0, hi(1) - lo(1)) };
}

/** Reads every letter, including form entries that had to be drawn as pictures. */
export async function readReady(r: Ready, progress?: Progress): Promise<PageLetters[]> {
  const pages = await readLetters(r.file, progress);
  for (const d of r.drawn) {
    const p = pages[d.page], x0 = d.box.x * p.width, x1 = x0 + d.box.w * p.width, y0 = d.box.y * p.height, y1 = y0 + d.box.h * p.height;
    // Which letter is where isn't known, so finding any part of the entry marks all of it.
    [...d.text.replace(/\s+/g, ' ')].forEach((c, i, all) => { const w = (x1 - x0) / all.length; p.letters.push({ c, a0: x0 + i * w, a1: x0 + (i + 1) * w, v: y1 + 0.01 * d.page, size: w * 1.5, dir: 0, box: [x0, y0, x1, y1], core: [x0, y0, x1, y1], line: -1 }); });
    arrange(p);
  }
  // Someone may have drawn black boxes on the page before. What's under them is suggested, or a copy of the page would carry it along.
  r.covered = addMarks(r.covered, markBoxed(pages));
  return pages;
}

/** Words under a black box that was drawn on the page itself: hidden from view, but still there to copy. */
export const markBoxed = (pages: PageLetters[]): Mark[] => pages.flatMap((p, i) => runsOf(p, i, (l) => boxedOver(p, l), 1).flatMap((h) => boxesFor(p, h).map((b) => ({ ...b, kind: COVERED }))));

/** Finds a word, or one of the patterns, and marks it. */
export function findMarks(pages: PageLetters[], what: { word: string } | { pattern: string }): Mark[] {
  const p = 'pattern' in what ? PATTERNS.find((x) => x.id === what.pattern)! : null, word = 'word' in what ? what.word : undefined;
  return search(pages, p ? p.find : wordFinder(word!), !!p).filter((h) => !h.letters.every((l) => offPage(pages[h.page], l)))
    .flatMap((h) => boxesFor(pages[h.page], h).map((b) => ({ ...b, kind: p ? p.one : BY_WORD, word: p ? undefined : word })));
}

/** Adds marks. One that's already covered is left out, and one that covers smaller marks takes their place, so each spot counts once. */
export function addMarks(old: Mark[], more: Mark[]): Mark[] {
  let out = [...old];
  const e = 0.002, covers = (a: Box, b: Box) => a.page === b.page && a.x <= b.x + e && a.y <= b.y + e && a.x + a.w >= b.x + b.w - e && a.y + a.h >= b.y + b.h - e;
  for (const m of more) {
    if (out.some((o) => covers(o, m))) continue;
    // Their words are still looked for in the finished file.
    const inside = out.filter((o) => covers(m, o)), also = inside.flatMap((o) => [...(o.word ? [o.word] : []), ...(o.also ?? [])]);
    if (inside.length) out = out.filter((o) => !inside.includes(o));
    out.push(also.length ? { ...m, also } : m);
  }
  return out;
}

export interface Term { text: string; find: ReturnType<typeof wordFinder>; plain: string }
/** The words that must not be left anywhere: what was searched for, and what is under each mark. */
export function termsOf(pages: PageLetters[], marks: Mark[]): Term[] {
  const words = new Map<string, string>();
  // A colon or bracket caught at the edge of a mark isn't part of the word.
  const add = (raw: string) => { const t = raw.replace(/^[^\p{L}\p{N}@+]+|[^\p{L}\p{N}]+$/gu, ''), plain = fold(t).replace(/[^\p{L}\p{N}]/gu, ''); if (plain.length >= 3 && !words.has(plain)) words.set(plain, t); };
  marks.forEach((m) => [m.word, ...(m.also ?? [])].forEach((w) => w && add(w)));
  pages.forEach((p, i) => {
    const boxes = marks.filter((m) => m.page === i && !m.word);
    if (!boxes.length) return;
    for (const b of boxes) for (const line of p.lines) {
      const under = line.filter((l) => hiddenShare(p, l, [b]) > 0.5);
      if (!under.length) continue;
      const text = under.map((l, k) => (k && Math.max(l.a0 - under[k - 1].a1, under[k - 1].a0 - l.a1) > l.size * 0.17 && l.c !== ' ' && under[k - 1].c !== ' ' ? ' ' : '') + l.c).join('');
      if (fold(text).replace(/[^\p{L}\p{N}]/gu, '').length >= 4) add(text);
    }
  });
  return [...words].map(([plain, text]) => ({ text, plain, find: wordFinder(text) }));
}

export interface Left extends Box { text: string }
export interface Check {
  /** Marked words that can still be seen on a page. */
  visible: Left[];
  /** Places inside the file, away from the pages, that still hold a marked word or hidden data. Always a reason to stop. */
  hidden: string[];
}
export interface Redacted { bytes: Uint8Array; pictures: number[]; check: Check }

export interface RedactOptions { color: string; searchable?: string[] }
/**
 * True redaction: every marked page is replaced by a picture with the area painted out, so the text and pictures underneath no
 * longer exist. Other pages are copied without anything that isn't needed to show them, into a new document that never held the original's
 * details, bookmarks, attachments, scripts or earlier versions. The finished file is then opened again and searched.
 */
export async function redact(r: Ready, letters: PageLetters[], marks: Mark[], o: RedactOptions, progress?: Progress): Promise<Redacted> {
  if (!marks.length) throw new UserError('Mark at least one area to redact.');
  const terms = termsOf(letters, marks), base = await loadPdf(r.file), pics = new Set([...marks.map((m) => m.page), ...r.risky]), part = o.searchable ? 0.4 : 0.85;
  const holds = (texts: string[]) => texts.some((t) => { const s = fold(t).replace(/[^\p{L}\p{N}]/gu, ''); return s && terms.some((w) => s.includes(w.plain)); });
  base.getPages().forEach((p, i) => {
    stripPage(base, p.node);
    // Cropped-off text, and marked words in places no page shows, would travel with a copy. A picture leaves them behind.
    if (!pics.has(i) && (letters[i].letters.some((l) => l.c !== ' ' && offPage(letters[i], l)) || [...reach(base, p.node)].some((x) => holds(unseenText(x))))) pics.add(i);
  });
  const out = await PDFDocument.create(), pdf = await openPdf(r.file), keep = base.getPageIndices().filter((i) => !pics.has(i)), copies = keep.length ? await out.copyPages(base, keep) : [];
  try {
    for (let i = 0; i < pdf.numPages; i++) {
      progress?.((i / pdf.numPages) * part, `Page ${i + 1} of ${pdf.numPages}`);
      if (!pics.has(i)) { out.addPage(copies[keep.indexOf(i)]); continue; }
      const page = await pdf.getPage(i + 1), canvas = await renderPage(page, 200 / 72), g = canvas.getContext('2d', { willReadFrequently: true })!, { width: W, height: H } = canvas, v = page.getViewport({ scale: 1 });
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = o.color;
      for (const b of marks) if (b.page === i) { const x = Math.floor(b.x * W), y = Math.floor(b.y * H); g.fillRect(x, y, Math.ceil((b.x + b.w) * W) - x, Math.ceil((b.y + b.h) * H) - y); }
      await placePicture(out, canvas, v.width, v.height);
      canvas.width = 0; page.cleanup(); await breathe();
    }
  } finally { await pdf.destroy(); }
  out.setProducer('Mittenfold'); out.setCreator('Mittenfold');
  dropStrays(out);
  let bytes = await out.save();
  if (o.searchable) {
    // Read from the finished pictures and nothing else, so nothing covered can find its way back.
    const { ocr } = await import('./ocr');
    bytes = (await ocr(new File([bytes as BlobPart], 'redacted.pdf', { type: 'application/pdf' }), o.searchable, (at, label) => progress?.(part + at * 0.5, label), pics)).bytes;
  }
  progress?.(0.95, 'Checking the finished file');
  return { bytes, pictures: [...pics].sort((a, b) => a - b), check: await checkFinished(bytes, letters, marks, terms) };
}

/** Opens the finished file afresh and looks for anything that should be gone. */
export async function checkFinished(bytes: Uint8Array, before: PageLetters[], marks: Mark[], terms: Term[]): Promise<Check> {
  const visible: Left[] = [], hidden: string[] = [], doc = await loadPdf(bytes), left = inventory(doc), after = await readLetters(bytes);
  const covered = (p: PageLetters, l: Letter, page: number) => hiddenShare(p, l, marks.filter((m) => m.page === page)) > 0.85;
  const note = (pages: PageLetters[], t: Term) => {
    for (const h of search(pages, t.find)) {
      const p = pages[h.page], open = h.letters.filter((l) => !offPage(p, l) && !covered(p, l, h.page));
      // Text under a box or off the page is what a finished file must never have.
      if (!open.length) { if (pages === after) hidden.push(`text nobody can see on page ${h.page + 1}`); continue; }
      for (const b of boxesFor(p, h)) if (!visible.some((x) => x.page === b.page && Math.abs(x.x - b.x) < 0.03 && Math.abs(x.y - b.y) < 0.02)) visible.push({ ...b, text: t.text });
    }
  };
  for (const t of terms) { note(before, t); note(after, t); }
  const count = (l: number[]) => l.reduce((a, b) => a + b, 0);
  if (count(left.comments) + count(left.links)) hidden.push('comments or links');
  if (count(left.fields)) hidden.push('form entries');
  if (left.attachments.length) hidden.push('attached files');
  if (left.scripts) hidden.push('scripts');
  if (left.bookmarks) hidden.push('bookmarks');
  if (left.layers) hidden.push('hidden layers');
  if (doc.catalog.has(N('Metadata')) || doc.catalog.has(N('Names'))) hidden.push('hidden details');
  for (const [, x] of doc.context.enumerateIndirectObjects()) {
    const s = unseenText(x).map((t) => fold(t).replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
    if (s.some((t) => terms.some((w) => t.includes(w.plain)))) { hidden.push('text stored away from the pages'); break; }
  }
  return { visible: visible.sort((a, b) => a.page - b.page || a.y - b.y), hidden: [...new Set(hidden)] };
}

// ---- pictures --------------------------------------------------------------

/**
 * Stores a page picture as small as it can be while text stays sharp. Pages of text use few colours, so those are kept exactly as a
 * short list of colours, which is far smaller than a photo format and has no smudges around letters. Photos and scans use JPEG.
 */
async function placePicture(out: PDFDocument, canvas: HTMLCanvasElement, w: number, h: number) {
  const { width: W, height: H } = canvas, px = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
  const sum = new Float64Array(4096 * 3), count = new Uint32Array(4096), total = W * H;
  for (let i = 0; i < px.length; i += 4) { const k = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4); count[k]++; sum[k * 3] += px[i]; sum[k * 3 + 1] += px[i + 1]; sum[k * 3 + 2] += px[i + 2]; }
  const used: number[] = []; for (let k = 0; k < 4096; k++) if (count[k]) used.push(k);
  const page = out.addPage([w, h]);
  let ref: PDFRef | undefined;
  if (used.length <= 256) {
    const index = new Uint8Array(4096), palette = new Uint8Array(used.length * 3);
    used.forEach((k, i) => { index[k] = i; for (let c = 0; c < 3; c++) palette[i * 3 + c] = Math.round(sum[k * 3 + c] / count[k]); });
    const bits = used.length <= 2 ? 1 : used.length <= 4 ? 2 : used.length <= 16 ? 4 : 8, row = Math.ceil((W * bits) / 8), data = new Uint8Array(row * H);
    let off = 0;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
      const n = index[((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4)], bit = x * bits;
      data[y * row + (bit >> 3)] |= n << (8 - bits - (bit & 7));
      if (Math.abs(px[i] - palette[n * 3]) + Math.abs(px[i + 1] - palette[n * 3 + 1]) + Math.abs(px[i + 2] - palette[n * 3 + 2]) > 9) off++;
    }
    if (off < total * 0.12) ref = out.context.register(out.context.flateStream(data, { Type: 'XObject', Subtype: 'Image', Width: W, Height: H, BitsPerComponent: bits, ColorSpace: ['Indexed', 'DeviceRGB', used.length - 1, PDFHexString.of([...palette].map((b) => b.toString(16).padStart(2, '0')).join(''))] }));
  }
  if (!ref) { const img = await out.embedJpg(new Uint8Array(await (await canvasBlob(canvas, 'image/jpeg', 0.8)).arrayBuffer())); page.drawImage(img, { x: 0, y: 0, width: w, height: h }); return; }
  page.node.setXObject(N('Page'), ref);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(w, 0, 0, h, 0, 0), drawObject('Page'), popGraphicsState());
}
