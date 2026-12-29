import { PDFArray, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { Progress, breathe, loadPdf } from './core';
import { dictOf, inventory, look, nameOf, textOf } from './hidden';
import { Letter, PageLetters, boxedOver, hiddenShare, offPage, onPicture, readLetters, runsOf } from './letters';
import { openPdf, renderPage } from './pdfjs';
import { rects, solid, toBox } from './redact';

export interface Problem {
  title: string;
  /** What it means, and why it matters. */
  why: string;
  /** Some of what was found, so a person can judge it. */
  found: string[];
  count: number;
}
export interface PageReport { page: number; problems: Problem[]; scan: boolean }
export interface Report { pages: PageReport[]; file: Problem[]; total: number }

const N = PDFName.of;
const short = (s: string) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > 90 ? `${t.slice(0, 88)}…` : t; };
const many = (list: string[]) => [...new Set(list.map(short).filter(Boolean))].slice(0, 5);

/** Tells whether a letter can be told apart from what's around it on the finished page. */
function eyeFor(canvas: HTMLCanvasElement, p: PageLetters) {
  const { width: W, height: H } = canvas, px = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data, kx = W / p.width, ky = H / p.height;
  return (l: Letter): 'seen' | 'dark' | 'faint' => {
    const x0 = Math.max(0, Math.floor(l.core[0] * kx)), x1 = Math.min(W - 1, Math.ceil(l.core[2] * kx)), y0 = Math.max(0, Math.floor(l.core[1] * ky)), y1 = Math.min(H - 1, Math.ceil(l.core[3] * ky));
    let lo = 255, hi = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0, i = (y * W + x0) * 4; x <= x1; x++, i += 4) { const v = 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]; if (v < lo) lo = v; if (v > hi) hi = v; }
    return hi < 110 && hi - lo < 60 ? 'dark' : hi - lo < 12 ? 'faint' : 'seen';
  };
}

/** Looks for the usual ways a redacted PDF still gives away what it was meant to hide. Everything happens on this device. */
export async function checkRedaction(file: Blob, progress?: Progress): Promise<Report> {
  const raw = new Uint8Array(await file.arrayBuffer()), doc = await loadPdf(raw), have = inventory(doc, raw), pages: PageReport[] = [];
  const letters = await readLetters(raw, (at) => progress?.(at * 0.35, 'Reading the text')), pdf = await openPdf(raw);
  try {
    for (const [i, page] of doc.getPages().entries()) {
      progress?.(0.35 + (0.6 * i) / letters.length, `Checking page ${i + 1} of ${letters.length}`);
      const p = letters[i], problems: Problem[] = [], annots = (page.node.Annots()?.asArray() ?? []).flatMap((r) => { const a = dictOf(doc.context, r); return a ? [{ a, sub: nameOf(doc.context, a, 'Subtype') }] : []; });
      const covers = annots.flatMap(({ a, sub }) => (solid(doc, a, sub) ? rects(doc, a, sub).map((b) => ({ ...toBox(page, b), page: i })) : []));
      const add = (title: string, why: string, list: string[], count = list.length) => { if (count) problems.push({ title, why, found: many(list), count }); };

      const at = await pdf.getPage(i + 1), canvas = p.letters.length ? await renderPage(at, 2) : null, eye = canvas ? eyeFor(canvas, p) : () => 'seen' as const;
      const dark = (l: Letter) => !offPage(p, l) && (boxedOver(p, l) || eye(l) === 'dark' || (covers.length > 0 && hiddenShare(p, l, covers) > 0.7));
      const under = runsOf(p, i, dark, 2);
      add('Text under a black box or dark highlight', 'The words are covered, but they’re still in the file. Anyone can select and copy them.', under.map((h) => h.text));
      // Text behind a scan is there on purpose, so that it can be searched. It only counts when it's under something dark.
      add('Text that can’t be seen', 'These words are the same colour as what’s behind them, or lie under something. They can still be selected and copied.', runsOf(p, i, (l) => !offPage(p, l) && !dark(l) && eye(l) === 'faint' && !(l.ghost && onPicture(p, l))).map((h) => h.text));
      add('Text outside the visible page', 'These words were cropped off or placed beyond the edge. They’re still in the file.', runsOf(p, i, (l) => offPage(p, l)).map((h) => h.text));
      if (canvas) canvas.width = 0;
      at.cleanup();

      // A box drawn over a scan hides nothing: the picture underneath is still whole.
      const over = (p.boxes ?? []).filter((b) => p.pictures?.some((q) => q.n < b.n && q.box[0] <= b.box[0] + 1 && q.box[1] <= b.box[1] + 1 && q.box[2] >= b.box[2] - 1 && q.box[3] >= b.box[3] - 1)).length
        + covers.filter((b) => p.pictures?.some((q) => q.box[0] <= b.x * p.width + 1 && q.box[1] <= b.y * p.height + 1 && q.box[2] >= (b.x + b.w) * p.width - 1 && q.box[3] >= (b.y + b.h) * p.height - 1)).length;
      add('A dark box on top of a picture', 'The box is a separate object. The picture or scan under it may still be complete, and the box can be taken off.', [], over);

      const notes = annots.filter(({ sub }) => sub && !['Widget', 'Link', 'Popup'].includes(sub));
      add('Comments or markings', 'Comments, notes and highlights can hold text and the name of the person who made them.', notes.map(({ a }) => textOf(doc.context, a, 'Contents') || textOf(doc.context, a, 'T')), notes.length);
      const filled = annots.filter(({ sub }) => sub === 'Widget').map(({ a }) => value(doc, a)).filter(Boolean);
      add('Form entries', 'What was typed into these fields is stored in the file, even where a box covers it.', filled);
      const mail = annots.filter(({ sub }) => sub === 'Link').map(({ a }) => textOf(doc.context, dictOf(doc.context, a.get(N('A'))), 'URI')).filter((u) => /^(mailto|tel|sms):/i.test(u));
      add('Email or phone links', 'The address or number is kept inside the link, even if the text over it is gone.', mail.map((u) => u.replace(/^\w+:/, '')));
      pages.push({ page: i, problems, scan: !p.letters.length });
      if (i % 4 === 3) await breathe();
    }
  } finally { await pdf.destroy(); }

  const whole: Problem[] = [], add = (title: string, why: string, found: string[], count = found.length) => { if (count) whole.push({ title, why, found: many(found), count }); };
  add('Attached files', 'These files travel with the PDF, and may hold the original details.', have.attachments);
  const details = have.details.filter(([k]) => !['Created', 'Changed', 'Made with', 'Saved with', 'More details'].includes(k)).map(([k, v]) => `${k}: ${v}`);
  add('Hidden details about the document', 'The title, author and similar details are kept apart from the pages. They often include a name or the old file name.', [...details, ...(details.length ? [] : inXml(doc))]);
  add('Bookmarks', 'Bookmarks repeat headings from the pages, which can include names.', titles(doc), have.bookmarks);
  add('Scripts', 'The file has small programs inside it. They can hold text, and a shared document rarely needs them.', [], have.scripts);
  add('Layers that are switched off', 'What’s on a hidden layer doesn’t show, but anyone can switch it on.', offLayers(doc));
  add('Earlier versions of the document', 'The file was changed by adding to the end of it. What it said before may still be inside.', [], have.earlier);
  return { pages, file: whole, total: whole.length + pages.reduce((a, p) => a + p.problems.length, 0) };
}

/** What a form field holds. The value may be kept on the field the box belongs to. */
function value(doc: PDFDocument, a: ReturnType<typeof dictOf>): string {
  for (let d = a, i = 0; d && i < 8; d = dictOf(doc.context, d.get(N('Parent'))), i++) {
    const t = textOf(doc.context, d, 'V'), v = look(doc.context, d.get(N('V')));
    if (t.trim()) return t;
    if (v instanceof PDFArray) return v.asArray().map((_, k) => { const x = look(doc.context, v.get(k)); return x && 'decodeText' in (x as object) ? (x as { decodeText: () => string }).decodeText() : ''; }).filter(Boolean).join(', ');
  }
  return '';
}
function titles(doc: PDFDocument) {
  const ctx = doc.context, out: string[] = [], seen = new Set<unknown>();
  const walk = (o: unknown) => { for (let d = dictOf(ctx, o); d && !seen.has(d) && out.length < 40; d = dictOf(ctx, d.get(N('Next')))) { seen.add(d); out.push(textOf(ctx, d, 'Title')); walk(d.get(N('First'))); } };
  walk(dictOf(ctx, doc.catalog.get(N('Outlines')))?.get(N('First')));
  return out;
}
function offLayers(doc: PDFDocument) {
  const ctx = doc.context, props = dictOf(ctx, doc.catalog.get(N('OCProperties'))), d = dictOf(ctx, props?.get(N('D'))), all = look(ctx, props?.get(N('OCGs'))), off = look(ctx, d?.get(N(nameOf(ctx, d, 'BaseState') === 'OFF' ? 'ON' : 'OFF')));
  const named = (a: unknown) => (a instanceof PDFArray ? a.asArray().map((r) => ({ tag: String(r), name: textOf(ctx, dictOf(ctx, r), 'Name') || 'Unnamed layer' })) : []);
  if (nameOf(ctx, d, 'BaseState') !== 'OFF') return named(off).map((l) => l.name);
  const on = new Set(named(off).map((l) => l.tag));
  return named(all).filter((l) => !on.has(l.tag)).map((l) => l.name);
}
/** The same details are often kept a second time, as XML. */
function inXml(doc: PDFDocument) {
  const m = look(doc.context, doc.catalog.get(N('Metadata')));
  if (!(m instanceof PDFRawStream)) return [];
  try {
    const s = new TextDecoder().decode(decodePDFRawStream(m).decode());
    return [...s.matchAll(/<(dc:title|dc:creator|dc:description|dc:subject|pdf:Keywords)\b[^>]*>([^]*?)<\/\1>/g)].flatMap(([, k, v]) => { const t = v.replace(/<[^>]+>/g, ' ').trim(); return t ? [`${({ 'dc:title': 'Title', 'dc:creator': 'Author', 'dc:description': 'Subject' } as Record<string, string>)[k] ?? 'Keywords'}: ${t}`] : []; });
  } catch { return []; }
}
