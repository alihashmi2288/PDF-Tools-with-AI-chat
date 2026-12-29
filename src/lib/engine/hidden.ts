import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFObject, PDFRawStream, PDFRef, PDFStream, PDFString, decodePDFRawStream } from 'pdf-lib';

const N = PDFName.of;
type Ctx = PDFDocument['context'];
export const look = (ctx: Ctx, o: unknown) => (o instanceof PDFRef ? ctx.lookup(o) : o);
export const dictOf = (ctx: Ctx, o: unknown) => { const d = look(ctx, o); return d instanceof PDFDict ? d : d instanceof PDFStream ? d.dict : undefined; };
export const nameOf = (ctx: Ctx, d: PDFDict | undefined, key: string) => { const n = look(ctx, d?.get(N(key))); return n instanceof PDFName ? n.asString().slice(1) : ''; };
export const textOf = (ctx: Ctx, d: PDFDict | undefined, key: string) => { const s = look(ctx, d?.get(N(key))); return s instanceof PDFString || s instanceof PDFHexString ? s.decodeText() : ''; };

/** What a document carries besides its pages. */
export interface Hidden {
  /** Comments, notes, highlights, stamps and drawings, by page. */
  comments: number[]; links: number[]; fields: number[];
  attachments: string[]; scripts: number; bookmarks: number; layers: number;
  /** Title, author and so on: name and value. */
  details: [string, string][];
  signed: boolean;
  /** How many earlier versions are still stored in the file. */
  earlier: number;
}

/** Names stored in one of the document's name trees. */
function treeNames(ctx: Ctx, node: unknown, seen = new Set<PDFDict>()): string[] {
  const d = dictOf(ctx, node), out: string[] = [];
  if (!d || seen.has(d)) return out;
  seen.add(d);
  const names = look(ctx, d.get(N('Names'))), kids = look(ctx, d.get(N('Kids')));
  if (names instanceof PDFArray) for (let i = 0; i + 1 < names.size(); i += 2) { const k = look(ctx, names.get(i)), f = dictOf(ctx, names.get(i + 1)); out.push(textOf(ctx, f, 'UF') || textOf(ctx, f, 'F') || (k instanceof PDFString || k instanceof PDFHexString ? k.decodeText() : 'unnamed')); }
  if (kids instanceof PDFArray) kids.asArray().forEach((k) => out.push(...treeNames(ctx, k, seen)));
  return out;
}

export function inventory(doc: PDFDocument, raw?: Uint8Array): Hidden {
  const ctx = doc.context, cat = doc.catalog, names = dictOf(ctx, cat.get(N('Names')));
  const h: Hidden = { comments: [], links: [], fields: [], attachments: treeNames(ctx, names?.get(N('EmbeddedFiles'))), scripts: 0, bookmarks: 0, layers: 0, details: [], signed: false, earlier: 0 };
  for (const p of doc.getPages()) {
    let comments = 0, links = 0, fields = 0;
    for (const r of p.node.Annots()?.asArray() ?? []) {
      const a = dictOf(ctx, r), sub = nameOf(ctx, a, 'Subtype');
      if (sub === 'Widget') fields++; else if (sub === 'Link') links++; else if (sub && sub !== 'Popup') comments++;
      if (sub === 'FileAttachment') h.attachments.push(textOf(ctx, dictOf(ctx, a?.get(N('FS'))), 'F') || 'unnamed');
    }
    h.comments.push(comments); h.links.push(links); h.fields.push(fields);
  }
  // Scripts can hang off almost anything, so look at every object rather than the usual places.
  const visit = (o: PDFObject | undefined, depth = 0) => {
    if (depth > 12) return;
    if (o instanceof PDFStream) o = o.dict;
    if (o instanceof PDFDict) {
      if (nameOf(ctx, o, 'S') === 'JavaScript' || (o.has(N('JS')) && !o.has(N('S')))) h.scripts++;
      if ((nameOf(ctx, o, 'Type') === 'Sig' || nameOf(ctx, o, 'FT') === 'Sig') && (o.has(N('ByteRange')) || o.has(N('V')))) h.signed = true;
      for (const v of o.values()) if (!(v instanceof PDFRef)) visit(v, depth + 1);
    } else if (o instanceof PDFArray) for (const v of o.asArray()) if (!(v instanceof PDFRef)) visit(v, depth + 1);
  };
  for (const [, o] of ctx.enumerateIndirectObjects()) visit(o);
  const seen = new Set<PDFDict>();
  const walk = (o: unknown) => { for (let d = dictOf(ctx, o); d && !seen.has(d); d = dictOf(ctx, d.get(N('Next')))) { seen.add(d); h.bookmarks++; walk(d.get(N('First'))); } };
  walk(dictOf(ctx, cat.get(N('Outlines')))?.get(N('First')));
  const ocgs = look(ctx, dictOf(ctx, cat.get(N('OCProperties')))?.get(N('OCGs')));
  if (ocgs instanceof PDFArray) h.layers = ocgs.size();
  const info = dictOf(ctx, ctx.trailerInfo.Info);
  for (const [k] of info?.entries() ?? []) { const key = k.asString().slice(1), v = textOf(ctx, info, key); if (v.trim() && key !== 'Trapped') h.details.push([({ CreationDate: 'Created', ModDate: 'Changed', Creator: 'Made with', Producer: 'Saved with' } as Record<string, string>)[key] ?? key, /Date$/.test(key) ? v.replace(/^D:(\d{4})(\d\d)?(\d\d)?.*/, (_, y, m, d) => [y, m, d].filter(Boolean).join('-')) : v]); }
  if (cat.has(N('Metadata'))) h.details.push(['More details', 'a second copy of these details, in XML']);
  if (raw) h.earlier = Math.max(0, countOf(raw, '%%EOF') - 1 - (countOf(raw.subarray(0, 2048), '/Linearized') ? 1 : 0));
  return h;
}

export function countOf(b: Uint8Array, word: string) {
  const w = [...word].map((c) => c.charCodeAt(0)); let n = 0;
  for (let i = b.indexOf(w[0]); i >= 0; i = b.indexOf(w[0], i + 1)) if (w.every((c, k) => b[i + k] === c)) n++;
  return n;
}

const UNSEEN = ['Metadata', 'PieceInfo', 'AF', 'AA', 'StructParents', 'StructParent', 'LastModified', 'OPI', 'Alternates', 'Thumb', 'B', 'ID', 'Measure', 'PtData', 'Dur', 'Trans', 'Tabs', 'TemplateInstantiated', 'PresSteps', 'VP', 'DPart', 'SeparationInfo', 'PZ', 'Annots'];
/** Takes everything off a page, and off the pictures and drawings in it, that isn't needed to show it. */
export function stripPage(doc: PDFDocument, page: PDFDict) {
  const ctx = doc.context, seen = new Set<PDFDict>();
  const clean = (d: PDFDict) => {
    if (seen.has(d)) return;
    seen.add(d);
    UNSEEN.forEach((k) => d.delete(N(k)));
    const res = dictOf(ctx, d.get(N('Resources')));
    for (const kind of ['XObject', 'Pattern']) for (const v of dictOf(ctx, res?.get(N(kind)))?.values() ?? []) { const x = dictOf(ctx, v); if (x) clean(x); }
    for (const v of dictOf(ctx, res?.get(N('Font')))?.values() ?? []) { const x = dictOf(ctx, v); if (x && nameOf(ctx, x, 'Subtype') === 'Type3') clean(x); }
  };
  clean(page);
}

/** Text in a content stream that isn't drawn but can still be read, such as alternative text. */
const asides = (s: string) => {
  const out: string[] = [];
  for (const m of s.matchAll(/\/(?:ActualText|Alt|E|T|Contents|Title)\s*(\((?:\\[^]|[^\\)])*\)|<[0-9A-Fa-f\s]*>)/g)) {
    const v = m[1];
    out.push(v[0] === '<' ? PDFHexString.of(v.slice(1, -1).replace(/\s/g, '')).decodeText() : PDFString.of(v.slice(1, -1)).decodeText());
  }
  return out;
};

/** Every piece of text an object holds that a page doesn't show. Text drawn on pages is checked by reading the pages. */
export function unseenText(o: PDFObject | undefined, depth = 0): string[] {
  if (!o || depth > 16) return [];
  if (o instanceof PDFString || o instanceof PDFHexString) { const t = o.decodeText(); return /^D:\d{4}/.test(t) || t === 'Mittenfold' ? [] : [t]; }
  if (o instanceof PDFArray) return o.asArray().flatMap((v) => unseenText(v, depth + 1));
  if (o instanceof PDFDict) return o.entries().flatMap(([k, v]) => (['/ColorSpace', '/CIDSystemInfo'].includes(k.asString()) ? [] : unseenText(v, depth + 1)));
  if (o instanceof PDFStream) {
    const own = unseenText(o.dict, depth + 1), sub = o.dict.get(N('Subtype'))?.toString();
    if (!(o instanceof PDFRawStream) || sub === '/Image' || o.dict.has(N('Length1')) || /^\/(Type1C|CIDFontType0C|OpenType)$/.test(sub ?? '')) return own;
    let s = '';
    try { s = new TextDecoder('latin1').decode(decodePDFRawStream(o).decode()); } catch { return own; }
    if (s.startsWith('/CIDInit') || /^%!PS|begincmap/.test(s)) return own;
    // Page content is only read for its asides. Anything else, such as XML, is read whole.
    return [...own, ...(/\b(?:BT|Do|re|BDC|cm|gs)\b/.test(s) ? asides(s) : [s])];
  }
  return [];
}

/** Everything a page depends on, without the rest of the document. */
export function* reach(doc: PDFDocument, start: PDFDict): Generator<PDFObject> {
  const seen = new Set<string>(), stack: PDFObject[] = [start];
  while (stack.length) {
    const o = stack.pop()!, d = o instanceof PDFStream ? o.dict : o;
    yield o;
    const inner = (v: PDFObject | undefined, k = 0): void => {
      if (v instanceof PDFRef) { if (!seen.has(v.tag)) { seen.add(v.tag); const t = doc.context.lookup(v); if (t) stack.push(t); } }
      else if (k < 12 && v instanceof PDFDict) v.entries().forEach(([key, x]) => { if (key.asString() !== '/Parent') inner(x, k + 1); });
      else if (k < 12 && v instanceof PDFArray) v.asArray().forEach((x) => inner(x, k + 1));
    };
    inner(d);
  }
}
