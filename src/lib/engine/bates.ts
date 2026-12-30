import type { PDFPage } from 'pdf-lib';
import { type Output, type Progress, UserError, baseName, breathe, explain, hexColor, inVisualSpace, lettersMissing, loadPdf, pdfBlob, prepareText, visualGeometry } from './core';
import { mergePdfs } from './pages';

export const SPOTS = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'] as const;
export interface BatesOpts {
  prefix: string; suffix: string; start: number; digits: number;
  /** Begin again at the start number in every file. */
  restart: boolean;
  position: string; size: number; color: string;
  /** Distance from the edge of the page, in millimetres. */
  margin: number;
  /** A second line of text, such as CONFIDENTIAL. */
  second: string; secondPosition: string;
  /** Make each page a little taller, so nothing is covered. */
  space: boolean;
}
export const BATES: BatesOpts = { prefix: 'ABC', suffix: '', start: 1, digits: 6, restart: false, position: 'bottom-right', size: 10, color: '#000000', margin: 10, second: '', secondPosition: 'bottom-left', space: false };

export const batesLabel = (n: number, o: Pick<BatesOpts, 'prefix' | 'suffix' | 'digits'>) => `${o.prefix}${String(n).padStart(o.digits, '0')}${o.suffix}`;

export interface Span { first: number; last: number; from: string; to: string }
/** Works out every file's numbers before anything is written. */
export function batesPlan(counts: number[], o: BatesOpts) {
  let n = o.start, top = o.start;
  const spans = counts.map((c): Span => {
    if (o.restart) n = o.start;
    const first = n, last = n + c - 1;
    n += c; top = Math.max(top, last);
    return { first, last, from: batesLabel(first, o), to: batesLabel(last, o) };
  });
  return { spans, next: o.restart ? o.start : n, tooLong: String(top).length > o.digits, total: counts.reduce((a, c) => a + c, 0) };
}

const MM = 72 / 25.4;
/** Makes a page taller as displayed, and covers whatever the page was hiding beyond its old edge. */
function grow(page: PDFPage, top: number, bottom: number) {
  const { width: W, height: H, matrix: [a, b, c, d, e, f] } = visualGeometry(page), at = (x: number, y: number) => [a * x + c * y + e, b * x + d * y + f];
  const [x1, y1] = at(0, -bottom), [x2, y2] = at(W, H + top), x = Math.min(x1, x2), y = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
  const m = page.getMediaBox(), mx = Math.min(m.x, x), my = Math.min(m.y, y);
  page.setMediaBox(mx, my, Math.max(m.x + m.width, x + w) - mx, Math.max(m.y + m.height, y + h) - my);
  page.setCropBox(x, y, w, h);
}

/** Writes the numbers onto one document. */
export async function stampBates(src: Blob | Uint8Array, first: number, o: BatesOpts, progress?: Progress, only?: Set<number>) {
  const doc = await loadPdf(src), pages = doc.getPages(), m = o.margin * MM, line = o.size * 1.35, second = o.second.trim();
  const stacked = !!second && o.secondPosition === o.position;
  const rows = (edge: string) => (o.position.startsWith(edge) ? 1 : 0) + (second && o.secondPosition.startsWith(edge) && !(o.position.startsWith(edge) && !stacked) ? 1 : 0);
  const band = (edge: string) => (o.space && rows(edge) ? m + rows(edge) * line : 0), top = band('top'), bottom = band('bottom');
  const words = second ? await prepareText(doc, second, { size: o.size, color: o.color }) : null;
  for (const [i, page] of pages.entries()) {
    if (only && !only.has(i)) continue;
    const t = await prepareText(doc, batesLabel(first + i, o), { size: o.size, color: o.color });
    if (top || bottom) grow(page, top, bottom);
    await inVisualSpace(page, (W, H) => {
      if (bottom) page.drawRectangle({ x: 0, y: 0, width: W, height: bottom, color: hexColor('#ffffff') });
      if (top) page.drawRectangle({ x: 0, y: H - top, width: W, height: top, color: hexColor('#ffffff') });
      const put = (x: { width: number; draw: typeof t.draw }, where: string, row: number) => {
        const [v, h] = where.split('-');
        x.draw(page, h === 'left' ? m : h === 'right' ? W - m - x.width : (W - x.width) / 2, v === 'top' ? H - m - o.size * 0.72 - row * line : m + row * line);
      };
      // Two lines in one place sit one above the other, and the number is always the lower one.
      const up = o.position.startsWith('bottom');
      put(t, o.position, stacked && !up ? 1 : 0);
      if (words) put(words, o.secondPosition, stacked && up ? 1 : 0);
    });
    if (i % 20 === 19) { progress?.(i / pages.length); await breathe(); }
  }
  return { bytes: await doc.save(), missing: lettersMissing(doc) };
}

/** Opens every file and counts its pages, so a file that can't be used is known before any number is given out. */
export async function countPages(file: File): Promise<{ pages: number } | { error: UserError }> {
  try { return { pages: (await loadPdf(file)).getPageCount() }; } catch (e) { return { error: explain(e) }; }
}

const cell = (v: string | number) => { const s = String(v), safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n']/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
export const batesIndex = (rows: { name: string; span: Span; pages: number }[]) => `\ufeff${[['File name', 'First number', 'Last number', 'Pages'], ...rows.map((r) => [r.name, r.span.from, r.span.to, r.pages])].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;

export interface BatesJob extends BatesOpts { merge: boolean; rangeInName: boolean }
export async function runBates(files: File[], o: BatesJob, progress: Progress): Promise<{ outputs: Output[]; missing: string[]; next: number; from: string; to: string; total: number }> {
  if (!Number.isInteger(o.start) || o.start < 0) throw new UserError('The start number has to be a whole number, 0 or more.');
  const counts: number[] = [];
  for (const [i, f] of files.entries()) {
    progress((i / files.length) * 0.15, `Checking file ${i + 1} of ${files.length}`);
    const r = await countPages(f);
    // Numbering without this file would leave its pages out, so nothing is written at all.
    if ('error' in r) throw new UserError(`“${f.name}” can’t be opened, so nothing was numbered. Remove or fix it, then try again. ${r.error.message}`, r.error.action);
    counts.push(r.pages);
  }
  const { spans, next, total } = batesPlan(counts, o), outputs: Output[] = [], missing = new Set<string>(), used = new Set<string>();
  const nameFor = (f: File, s: Span) => { const base = `${baseName(f.name)}-numbered${o.rangeInName ? `-${s.from}-${s.to}`.replace(/[/\\?%*:|"<>]/g, '_') : ''}`; let n = `${base}.pdf`; for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base}-${i}.pdf`; used.add(n.toLowerCase()); return n; };
  const index: { name: string; span: Span; pages: number }[] = [];
  for (const [i, f] of files.entries()) {
    const label = `Numbering file ${i + 1} of ${files.length}`;
    progress(0.15 + (0.75 * i) / files.length, label);
    const r = await stampBates(f, spans[i].first, o, (v) => progress(0.15 + (0.75 * (i + v)) / files.length, label));
    r.missing.forEach((c) => missing.add(c));
    outputs.push({ name: nameFor(f, spans[i]), blob: pdfBlob(r.bytes) });
    index.push({ name: o.merge ? f.name : outputs[i].name, span: spans[i], pages: counts[i] });
  }
  let done = outputs;
  const all = { from: spans[0].from, to: o.restart ? batesLabel(o.start + Math.max(...counts) - 1, o) : spans.at(-1)!.to };
  if (o.merge) {
    progress(0.92, 'Joining the files');
    const name = files.length === 1 ? outputs[0].name : `numbered${o.rangeInName ? `-${all.from}-${all.to}`.replace(/[/\\?%*:|"<>]/g, '_') : ''}.pdf`;
    done = [files.length === 1 ? outputs[0] : { name, blob: pdfBlob(await mergePdfs(outputs.map((x) => new File([x.blob], x.name)))) }];
  }
  return { outputs: [...done, { name: 'index.csv', blob: new Blob([batesIndex(index)], { type: 'text/csv;charset=utf-8' }) }], missing: [...missing], next, ...all, total };
}
