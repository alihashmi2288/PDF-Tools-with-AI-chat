import { PDFArray, PDFDict, type PDFDocument, PDFName, PDFPage, PDFRef } from 'pdf-lib';
import { type Output, type Progress, UserError, baseName, breathe, formatSize, loadPdf, pdfBlob, safeName, visualGeometry, visualRectToUser } from './core';
import { fold, type Letter, type PageLetters, arrange, write } from './letters';
import { assemble, type PagePick } from './pages';

const N = PDFName.of;
export const pagesName = (a: number, b: number) => (a === b ? `page-${a + 1}` : `pages-${a + 1}-${b + 1}`);

// ---- by size -------------------------------------------------------------------

export interface SizePart { from: number; to: number; bytes: Uint8Array; over: boolean }
/** Fills each part with as many pages as fit, by saving it and looking at the real size. */
export async function splitBySize(src: Blob, most: number, progress: Progress): Promise<SizePart[]> {
  const doc = await loadPdf(src), n = doc.getPageCount(), out: SizePart[] = [];
  const make = async (from: number, to: number) => { await breathe(); progress(from / n, `Measuring pages ${from + 1} to ${to + 1} of ${n}`); return assemble([doc], Array.from({ length: to - from + 1 }, (_, k) => ({ src: 0, index: from + k }))); };
  let guess = Math.max(1, Math.floor((n * most * 0.95) / src.size));
  for (let at = 0; at < n; ) {
    // `good` is the most pages known to fit, and `bad` the fewest known not to.
    let good = 0, bad = n - at + 1, best: Uint8Array | null = null, one: Uint8Array | null = null, count = Math.min(guess, n - at);
    while (bad - good > 1) {
      count = Math.max(good + 1, Math.min(count, bad - 1));
      const bytes = await make(at, at + count - 1);
      if (count === 1) one = bytes;
      if (bytes.length <= most) { good = count; best = bytes; } else bad = count;
      // Aim by the size just seen, but always at least halve what is left to search.
      const aim = Math.floor((count * most) / bytes.length), mid = Math.floor((good + bad) / 2);
      count = Math.abs(aim - mid) * 2 < bad - good ? aim : mid;
    }
    const over = !good, take = Math.max(1, good);
    out.push({ from: at, to: at + take - 1, bytes: over ? one! : best!, over });
    at += take; guess = take;
  }
  return out;
}

export async function sizeOutputs(file: File, mb: number, progress: Progress) {
  if (!(mb > 0)) throw new UserError('Type a size in MB, such as 10.');
  const most = Math.floor(mb * 1e6);
  if (file.size <= most) throw new UserError(`This PDF is ${formatSize(file.size)}, which is already under ${mb} MB. There’s nothing to split.`);
  const parts = await splitBySize(file, most, progress), pad = String(parts.length).length;
  const outputs: Output[] = parts.map((p, i) => ({ name: `${baseName(file.name)}-part-${String(i + 1).padStart(pad, '0')}-${pagesName(p.from, p.to)}.pdf`, blob: pdfBlob(p.bytes) }));
  return { outputs, over: parts.filter((p) => p.over).map((p) => p.from + 1), parts };
}

// ---- by text -------------------------------------------------------------------

export interface Area { x: number; y: number; w: number; h: number }
const inside = (l: Letter, p: PageLetters, a: Area) => { const x = (l.core[0] + l.core[2]) / 2 / p.width, y = (l.core[1] + l.core[3]) / 2 / p.height; return x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h; };
/** The words of a page, or of one area of it, line by line. */
export function linesOf(p: PageLetters, area?: Area | null): string[] {
  const use = area ? arrange({ width: p.width, height: p.height, lines: [], letters: p.letters.filter((l) => inside(l, p, area)).map((l) => ({ ...l })) }) : p;
  return use.lines.map((l) => write([l]).text.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

export interface TextRule { mode: 'find' | 'change'; phrase: string; caps: boolean; whole: boolean; area?: Area | null; names: 'number' | 'text' }
export interface Part { start: number; name: string }
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'), LETTER = '\\p{L}\\p{N}\\p{M}';

/** Works out where each file starts, and what to call it. The first page always starts one. */
export function textPlan(pages: PageLetters[], r: TextRule, base: string): { parts: Part[]; hits: number } {
  const parts: Part[] = []; let hits = 0;
  if (r.mode === 'find') {
    const norm = (s: string) => (r.caps ? s.normalize('NFKC') : fold(s)), query = norm(r.phrase).trim().split(/\s+/).map(escape).join('\\s+');
    if (!query) throw new UserError('Type the words that mark the start of each document, such as “Invoice No”.');
    const find = new RegExp(r.whole ? `(?<![${LETTER}])${query}(?![${LETTER}])` : query, 'u');
    pages.forEach((p, i) => {
      const lines = linesOf(p, r.area), text = lines.join('\n'), hit = find.test(norm(text));
      if (!hit && i) return;
      if (hit) hits++;
      let name = '';
      if (hit && r.names === 'text') {
        // The first run of words after the phrase, on its own line or, failing that, at the start of the next.
        const at = lines.findIndex((l) => find.test(norm(l))), line = at < 0 ? '' : norm(lines[at]) === lines[at] || norm(lines[at]).length === lines[at].length ? lines[at].slice(find.exec(norm(lines[at]))!.index + find.exec(norm(lines[at]))![0].length) : '';
        const value = (s: string) => s.replace(/^[\s.:#№=\-–]+/, '').split(/\s/)[0]?.replace(/[,;.]+$/, '') ?? '';
        name = value(line) || value(lines[at + 1] ?? '');
        name = name ? `${r.phrase.trim()} ${name}` : '';
      }
      parts.push({ start: i, name: name || (hit ? '' : `${base}-before-first-match`) });
    });
  } else {
    if (!r.area) throw new UserError('Draw a box on the page around the text to watch, such as the customer number.');
    let last: string | null = null;
    pages.forEach((p, i) => {
      const text = linesOf(p, r.area).join(' ').trim(), key = fold(text).replace(/\s+/g, ' ');
      if (text) hits++;
      // A page with nothing in the area, such as the back of a letter, stays with the one before.
      if (i && (!key || key === last)) return;
      if (key) last = key;
      parts.push({ start: i, name: r.names === 'text' ? text : '' });
    });
  }
  parts.forEach((p, i) => { p.name = p.name ? safeName(p.name).slice(0, 80) : `${base}-${String(i + 1).padStart(String(parts.length).length, '0')}`; });
  return { parts: unique(parts), hits };
}
/** Files in one folder can't share a name, so a repeated one gets a number. */
export function unique(parts: Part[]): Part[] {
  const used = new Set<string>();
  return parts.map((p) => { const base = safeName(p.name).replace(/\.pdf$/i, '') || 'part'; let name = base; for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base}-${i}`; used.add(name.toLowerCase()); return { ...p, name }; });
}
export async function savePartsOf(file: File, parts: Part[], progress: Progress): Promise<Output[]> {
  const doc = await loadPdf(file), n = doc.getPageCount(), out: Output[] = [];
  for (const [i, p] of unique(parts).entries()) {
    progress(i / parts.length, `Saving file ${i + 1} of ${parts.length}`);
    const end = parts[i + 1]?.start ?? n;
    out.push({ name: `${p.name}.pdf`, blob: pdfBlob(await assemble([doc], Array.from({ length: end - p.start }, (_, k) => ({ src: 0, index: p.start + k })))) });
    await breathe();
  }
  return out;
}

// ---- in half -------------------------------------------------------------------

export interface HalfOpts { /** 'across' makes left and right halves; 'down' makes top and bottom ones. */ dir: 'across' | 'down'; cut: number; own: Record<number, number>; swap: boolean; skip: number[]; wide: boolean }
export const isCut = (o: HalfOpts, i: number, w: number, h: number) => !o.skip.includes(i) && (!o.wide || (o.dir === 'across' ? w > h : h > w));

/** Shows each page twice, one half at a time. Nothing is redrawn, so text and links keep working. */
export async function cutInHalf(src: Blob | Uint8Array, o: HalfOpts): Promise<{ bytes: Uint8Array; cut: number; pages: number }> {
  const doc = await loadPdf(src), pages = doc.getPages(); let cut = 0;
  for (let i = pages.length - 1; i >= 0; i--) {
    const page = pages[i], { width, height } = visualGeometry(page);
    if (!isCut(o, i, width, height)) continue;
    cut++;
    const at = Math.min(0.95, Math.max(0.05, o.own[i] ?? o.cut)), one = o.dir === 'across' ? { x: 0, y: 0, w: at, h: 1 } : { x: 0, y: 0, w: 1, h: at }, two = o.dir === 'across' ? { x: at, y: 0, w: 1 - at, h: 1 } : { x: 0, y: at, w: 1, h: 1 - at };
    const order = (o.swap ? [two, one] : [one, two]).map((r) => visualRectToUser(page, r));
    const node = page.node.clone(doc.context) as typeof page.node, other = PDFPage.of(node, doc.context.register(node), doc);
    // What a page takes from the tree above it has to be written on the copy.
    for (const [k, v] of [['Resources', page.node.Resources()], ['Rotate', doc.context.obj(page.getRotation().angle)]] as const) if (v) node.set(N(k), v);
    const marks = page.node.Annots()?.asArray() ?? [];
    order.forEach((r, k) => {
      const p = k ? other : page;
      p.setMediaBox(r.x, r.y, r.width, r.height); p.setCropBox(r.x, r.y, r.width, r.height);
      for (const b of ['TrimBox', 'BleedBox', 'ArtBox']) p.node.delete(N(b));
      // Each link and field stays with the half it is on.
      const mine = marks.filter((a) => { const d = doc.context.lookup(a), box = d instanceof PDFDict ? d.lookup(N('Rect')) : null; if (!(box instanceof PDFArray)) return !k; const q = box.asRectangle(), x = q.x + q.width / 2, y = q.y + q.height / 2; const here = x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height; const there = order[1 - k]; return here || (!k && !(x >= there.x && x <= there.x + there.width && y >= there.y && y <= there.y + there.height)); });
      p.node.set(N('Annots'), doc.context.obj(mine));
      if (k) for (const a of mine) { const d = doc.context.lookup(a); if (d instanceof PDFDict && d.has(N('P'))) d.set(N('P'), p.ref); }
    });
    doc.insertPage(i + 1, other);
    if (i % 10 === 0) await breathe();
  }
  if (!cut) throw new UserError(o.wide ? `No page is ${o.dir === 'across' ? 'wider than it is tall' : 'taller than it is wide'}, so nothing would be cut. Untick that option to cut them anyway.` : 'Every page is left whole, so nothing would be cut.');
  return { bytes: await doc.save({ updateFieldAppearances: false }), cut, pages: doc.getPageCount() };
}

// ---- mixed ---------------------------------------------------------------------

export interface MixOpts { a: number; b: number; reverseB: boolean; rest: 'add' | 'stop' }
/** Takes pages in turn. `src` 0 is the first file and 1 the second. */
export function mixOrder(na: number, nb: number, o: MixOpts): { src: number; index: number }[] {
  const A = Array.from({ length: na }, (_, i) => i), B = Array.from({ length: nb }, (_, i) => i), out: { src: number; index: number }[] = [];
  if (o.reverseB) B.reverse();
  const a = Math.max(1, Math.floor(o.a)), b = Math.max(1, Math.floor(o.b));
  while (A.length && B.length) { for (const index of A.splice(0, a)) out.push({ src: 0, index }); for (const index of B.splice(0, b)) out.push({ src: 1, index }); }
  if (o.rest === 'add') out.push(...A.map((index) => ({ src: 0, index })), ...B.map((index) => ({ src: 1, index })));
  return out;
}

/** Joins pages like `assemble`, and also points links between pages at the copies. */
export async function assembleLinked(docs: PDFDocument[], picks: PagePick[]) {
  const MARK = N('MittenfoldPage');
  const each = (d: PDFDocument, fn: (hold: PDFDict, key: PDFName, dest: PDFArray) => void) => d.getPages().forEach((p) => p.node.Annots()?.asArray().forEach((a) => {
    const an = d.context.lookup(a); if (!(an instanceof PDFDict) || an.lookup(N('Subtype')) !== N('Link')) return;
    const act = an.lookup(N('A')), hold = an.has(N('Dest')) ? an : act instanceof PDFDict && act.lookup(N('S')) === N('GoTo') ? act : null, key = hold === an ? N('Dest') : N('D');
    const dest = hold?.lookup(key); if (hold && dest instanceof PDFArray) fn(hold, key, dest);
  }));
  docs.forEach((d, s) => { const at = new Map(d.getPages().map((p, i) => [p.ref.tag, i])); each(d, (hold, _, dest) => { const f = dest.get(0), i = f instanceof PDFRef ? at.get(f.tag) : undefined; if (i === undefined) return; hold.set(MARK, d.context.obj([s, i])); dest.set(0, d.context.obj(null)); }); });
  const out = await loadPdf(await assemble(docs, picks)), now = new Map<string, PDFRef>();
  picks.forEach((p, i) => { const k = `${p.src}:${p.index}`; if (!now.has(k)) now.set(k, out.getPage(i).ref); });
  each(out, (hold, key, dest) => { const m = hold.lookup(MARK); if (!(m instanceof PDFArray)) return; const to = now.get(m.asArray().join(':')); hold.delete(MARK); if (to) dest.set(0, to); else hold.delete(key); });
  return out.save({ updateFieldAppearances: false });
}
