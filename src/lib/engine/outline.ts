import { PDFArray, PDFDict, type PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString, type PDFObject } from 'pdf-lib';
import { type Progress, UserError, loadPdf, visualGeometry } from './core';
import { NO_TEXT, readText, type Line } from './layout';

/** One bookmark. The tree is kept as a flat list, where a deeper level belongs to the nearest shallower one above. */
export interface Mark {
  id: string; title: string; level: number;
  /** Counted from 0. Null when it opens nothing in this file, such as a web address. */
  page: number | null;
  /** Points from the top of the page, when it should open part way down. */
  y?: number;
  /** The bookmark this came from, whose exact place, colour and style are kept unless its page is changed. */
  from?: { ref: string; page: number | null };
  /** Where it goes, when that isn't a page here. */
  note?: string;
}
const N = PDFName.of;
const words = (o: unknown) => { try { return o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : ''; } catch { return ''; } };

/** Finds the page a destination names, through named destinations if it has to. */
function places(doc: PDFDocument) {
  const pages = new Map(doc.getPages().map((p, i) => [p.ref.tag, i])), names = new Map<string, PDFObject>(), get = (o: unknown) => (o instanceof PDFRef ? doc.context.lookup(o) : o) as PDFObject | undefined;
  const walk = (o: unknown, deep: number) => {
    const d = get(o); if (!(d instanceof PDFDict) || deep > 40) return;
    const list = get(d.get(N('Names'))); if (list instanceof PDFArray) for (let i = 0; i + 1 < list.size(); i += 2) names.set(words(get(list.get(i))), list.get(i + 1));
    const kids = get(d.get(N('Kids'))); if (kids instanceof PDFArray) for (const k of kids.asArray()) walk(k, deep + 1);
  };
  const tree = get(doc.catalog.get(N('Names'))); if (tree instanceof PDFDict) walk(tree.get(N('Dests')), 0);
  const old = get(doc.catalog.get(N('Dests'))); if (old instanceof PDFDict) for (const [k, v] of old.entries()) names.set(k.decodeText(), v);
  const page = (dest: unknown, deep = 0): number | null => {
    let d = get(dest); if (deep > 5) return null;
    if (d instanceof PDFDict) d = get(d.get(N('D')));
    if (d instanceof PDFName) return names.has(d.decodeText()) ? page(names.get(d.decodeText()), deep + 1) : null;
    if (d instanceof PDFString || d instanceof PDFHexString) return names.has(words(d)) ? page(names.get(words(d)), deep + 1) : null;
    if (!(d instanceof PDFArray) || !d.size()) return null;
    const first = d.get(0);
    if (first instanceof PDFRef) return pages.get(first.tag) ?? null;
    if (first instanceof PDFNumber) return first.asNumber() < pages.size ? first.asNumber() : null;
    return null;
  };
  return { get, page };
}

function read(doc: PDFDocument): Mark[] {
  const { get, page } = places(doc), out: Mark[] = [], seen = new Set<string>(), root = get(doc.catalog.get(N('Outlines')));
  const walk = (first: unknown, level: number) => {
    for (let ref = first; ref instanceof PDFRef && !seen.has(ref.tag) && level < 30; ) {
      seen.add(ref.tag);
      const d = get(ref); if (!(d instanceof PDFDict)) break;
      const act = get(d.get(N('A'))), kind = act instanceof PDFDict ? get(act.get(N('S'))) : undefined, at = d.has(N('Dest')) ? page(d.get(N('Dest'))) : act instanceof PDFDict && kind === N('GoTo') ? page(act.get(N('D'))) : null;
      const uri = act instanceof PDFDict && kind === N('URI') ? words(get(act.get(N('URI')))) : '';
      out.push({ id: ref.tag, title: words(get(d.get(N('Title')))), level, page: at, from: { ref: ref.tag, page: at }, note: at === null ? uri || 'nowhere in this file' : undefined });
      walk(d.get(N('First')), level + 1);
      ref = d.get(N('Next')) as PDFRef;
    }
  };
  if (root instanceof PDFDict) walk(root.get(N('First')), 0);
  return out;
}

export const readMarks = async (src: Blob) => read(await loadPdf(src));

/** No level may be more than one deeper than the one above it. */
export const tidy = (l: Mark[]): Mark[] => { let last = -1; return l.map((m) => { const level = Math.max(0, Math.min(m.level, last + 1)); last = level; return level === m.level ? m : { ...m, level }; }); };

/** Writes a list of bookmarks into an open document, in place of the ones it has. */
export function putMarks(doc: PDFDocument, list: Mark[]) {
  const ctx = doc.context, marks = tidy(list), pages = doc.getPages();
  if (!marks.length) { doc.catalog.delete(N('Outlines')); return; }
  const refs = marks.map(() => ctx.nextRef()), root = ctx.nextRef(), dicts = marks.map((m) => {
    const old = m.from && find(doc, m.from.ref), d = ctx.obj({}) as PDFDict;
    if (old) for (const [k, v] of old.entries()) if (!['Title', 'Parent', 'Prev', 'Next', 'First', 'Last', 'Count'].includes(k.decodeText())) d.set(k, v);
    d.set(N('Title'), PDFHexString.fromText(m.title.trim() || 'Untitled'));
    if (m.page !== null && (!m.from || !old || m.page !== m.from.page)) {
      d.delete(N('A'));
      const p = pages[m.page], { height: H, matrix: [, , c, d2, e, f] } = visualGeometry(p), top = H - Math.max(0, m.y ?? 0);
      // The top left corner as displayed, whichever way round the page is stored.
      d.set(N('Dest'), ctx.obj([p.ref, 'XYZ', c * top + e, d2 * top + f, null]));
    }
    return d;
  });
  const kids = (parent: number, level: number) => { const out: number[] = []; for (let i = parent + 1; i < marks.length && marks[i].level > level - 1; i++) if (marks[i].level === level) out.push(i); return out; };
  const join = (parent: PDFDict, parentRef: PDFRef, own: number[]) => {
    if (!own.length) return;
    parent.set(N('First'), refs[own[0]]); parent.set(N('Last'), refs[own.at(-1)!]);
    own.forEach((i, n) => { dicts[i].set(N('Parent'), parentRef); if (n) dicts[i].set(N('Prev'), refs[own[n - 1]]); if (n < own.length - 1) dicts[i].set(N('Next'), refs[own[n + 1]]); });
  };
  const top = ctx.obj({ Type: 'Outlines' }) as PDFDict, first = kids(-1, 0);
  join(top, root, first);
  marks.forEach((m, i) => {
    const own = kids(i, m.level + 1); join(dicts[i], refs[i], own);
    // Closed to start with below the second level, so a long list stays readable.
    if (own.length) dicts[i].set(N('Count'), PDFNumber.of(m.level ? -own.length : own.length));
  });
  top.set(N('Count'), PDFNumber.of(first.reduce((s, i) => s + 1 + kids(i, 1).length, 0)));
  dicts.forEach((d, i) => ctx.assign(refs[i], d)); ctx.assign(root, top);
  doc.catalog.set(N('Outlines'), root);
  if (!doc.catalog.has(N('PageMode'))) doc.catalog.set(N('PageMode'), N('UseOutlines'));
}
const find = (doc: PDFDocument, tag: string) => { const m = /^(\d+) (\d+) R$/.exec(tag), d = m && doc.context.lookup(PDFRef.of(Number(m[1]), Number(m[2]))); return d instanceof PDFDict ? d : undefined; };

export async function saveMarks(src: Blob, list: Mark[]): Promise<Uint8Array> {
  const doc = await loadPdf(src);
  putMarks(doc, list);
  return doc.save({ updateFieldAppearances: false });
}

// ---- a pasted list -----------------------------------------------------------

const ZEROS = [0x660, 0x6f0, 0x966];
const digits = (s: string) => [...s].map((c) => { const n = c.charCodeAt(0), z = ZEROS.find((z) => n >= z && n < z + 10); return z ? String(n - z) : c; }).join('');
/** Reads lines such as "Chapter 1, 5". Spaces in front make a line belong to the one above. */
export function parseList(text: string, total: number): { marks: { title: string; page: number; level: number }[]; bad: { line: number; text: string; why: string }[] } {
  const marks: { title: string; page: number; level: number }[] = [], bad: { line: number; text: string; why: string }[] = [], steps: number[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const m = /^(\s*)(.+?)\s*(?:[,;،؛\t]|\.{2,}|…+|\s{2,})[\s.…]*([\d\u0660-\u0669\u06f0-\u06f9\u0966-\u096f]+)\s*$/.exec(raw), fail = (why: string) => bad.push({ line: i + 1, text: raw.trim(), why });
    if (!m) return fail('No page number was found after a comma.');
    const page = Number(digits(m[3]));
    if (page < 1 || page > total) return fail(`There is no page ${page}. This PDF has ${total}.`);
    const lead = m[1].replace(/\t/g, '    ').length;
    while (steps.length && steps.at(-1)! >= lead) steps.pop();
    steps.push(lead);
    marks.push({ title: m[2].trim(), page: page - 1, level: steps.length - 1 });
  });
  return { marks, bad };
}

// ---- suggestions -------------------------------------------------------------

/** Lines that stand out by their size or weight. Titles repeated at the top of page after page are left out. */
export async function suggestMarks(src: Blob, progress?: Progress): Promise<{ title: string; page: number; y: number; level: number }[]> {
  const pages = await readText(src, { styles: true }, progress), size = new Map<number, number>(), often = new Map<string, number>();
  if (!pages.some((p) => p.lines.length)) throw NO_TEXT();
  for (const p of pages) for (const t of new Set(p.lines.map((l) => l.text.replace(/\d+/g, '#')))) often.set(t, (often.get(t) ?? 0) + 1);
  for (const p of pages) for (const l of p.lines) size.set(l.size, (size.get(l.size) ?? 0) + l.text.length);
  const body = [...size].sort((a, b) => b[1] - a[1])[0][0], found: { l: Line; page: number; text: string }[] = [];
  pages.forEach((p, page) => {
    let last: { l: Line; at: number } | null = null;
    // Some fonts give marks that stand for nothing readable; those neither count as a line nor belong in a name.
    p.lines.filter((l) => /[^\s\p{C}]/u.test(l.text)).forEach((l, at) => {
      const text = l.text.replace(/\p{C}/gu, '').replace(/\s+/g, ' ').trim(), big = l.size >= body * 1.15, heavy = l.bold && l.size >= body * 0.98;
      if ((!big && !heavy) || l.cells.length > 2 || text.length > 140 || !/\p{L}/u.test(text) || (!big && /[.,;:]$/.test(text)) || (pages.length > 3 && (often.get(l.text.replace(/\d+/g, '#')) ?? 0) > Math.max(2, pages.length * 0.3) && !/\d/.test(text))) { last = null; return; }
      // Letters of one line can stand at different heights, as they do in Nastaliq.
      if (last && last.at === at - 1 && last.l.size === l.size && Math.abs(l.y - last.l.y) < l.size * 0.6) { const f = found.at(-1)!, before = l.rtl ? l.x > last.l.x : l.x < last.l.x; f.text = before ? `${text} ${f.text}` : `${f.text} ${text}`; last = { l, at }; return; }
      // A heading that runs onto a second line is one heading.
      if (last && last.at === at - 1 && last.l.size === l.size && last.l.bold === l.bold && l.y - last.l.y < l.size * 1.6) { found.at(-1)!.text += ` ${text}`; last = { l, at }; return; }
      found.push({ l, page, text }); last = { l, at };
    });
  });
  // Each heading belongs to the nearest one above it that is clearly bigger. Bold ones no bigger than the text come last.
  const over: number[] = [], out = found.map((f) => {
    const size = f.l.size >= body * 1.15 ? f.l.size : 0;
    while (over.length && over.at(-1)! <= size * 1.06) over.pop();
    over.push(size);
    return { title: f.text.slice(0, 200), page: f.page, y: Math.max(0, f.l.y - f.l.size * 1.4), level: Math.min(2, over.length - 1) };
  });
  if (!out.length) throw new UserError('No headings stood out in this PDF. Add the bookmarks yourself, or paste a list.');
  return out;
}
