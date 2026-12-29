import { PDFArray, PDFDict, PDFName, PDFNumber, PDFObject, PDFRawStream, PDFStream } from 'pdf-lib';
import { loadPdf } from './core';
import { dictOf, inventory, look, nameOf } from './hidden';
import { dropUnreachable } from './pages';

const N = PDFName.of, s = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Takes out everything a document carries besides what's on its pages, and says what that was. Form entries, links and bookmarks stay. */
export async function removeHidden(file: Blob): Promise<{ bytes: Uint8Array; found: string[]; signed: boolean }> {
  const raw = new Uint8Array(await file.arrayBuffer()), doc = await loadPdf(raw), ctx = doc.context, cat = doc.catalog, had = inventory(doc, raw);
  let photos = 0;
  (ctx.trailerInfo as { Info?: unknown }).Info = undefined;
  cat.delete(N('Collection'));
  const names = dictOf(ctx, cat.get(N('Names')));
  names?.delete(N('EmbeddedFiles')); names?.delete(N('JavaScript'));

  // Everything laid over a page goes, apart from the boxes of a form and links.
  for (const p of doc.getPages()) {
    const list = p.node.Annots();
    if (!list) continue;
    const keep = list.asArray().filter((r) => ['Widget', 'Link'].includes(nameOf(ctx, dictOf(ctx, r), 'Subtype')));
    if (keep.length < list.size()) { if (keep.length) p.node.set(N('Annots'), ctx.obj(keep)); else p.node.delete(N('Annots')); }
  }

  // Details, attachments and scripts can hang off any object, so every one is looked at.
  const isScript = (o: unknown) => { const d = dictOf(ctx, o); return !!d && (nameOf(ctx, d, 'S') === 'JavaScript' || (d.has(N('JS')) && !d.has(N('S')))); };
  const clean = (o: PDFObject | undefined, depth = 0) => {
    if (o instanceof PDFStream) o = o.dict;
    if (depth > 16) return;
    if (o instanceof PDFDict) {
      for (const k of ['Metadata', 'PieceInfo', 'AF']) o.delete(N(k));
      if (nameOf(ctx, o, 'S') === 'Rendition') o.delete(N('JS'));
      for (const [k, v] of o.entries()) if (isScript(v)) o.delete(k); else clean(v, depth + 1);
    } else if (o instanceof PDFArray) {
      for (let i = o.size() - 1; i >= 0; i--) if (isScript(o.get(i))) o.remove(i); else clean(o.get(i), depth + 1);
    }
  };
  for (const [ref, o] of ctx.enumerateIndirectObjects()) {
    clean(o);
    if (!(o instanceof PDFRawStream) || nameOf(ctx, o.dict, 'Subtype') !== 'Image') continue;
    const f = look(ctx, o.dict.get(N('Filter'))), only = f instanceof PDFArray && f.size() === 1 ? look(ctx, f.get(0)) : f;
    if (only !== N('DCTDecode')) continue;
    const plain = bare(o.contents);
    if (plain) { o.dict.set(N('Length'), PDFNumber.of(plain.length)); ctx.assign(ref, PDFRawStream.of(o.dict, plain)); photos++; }
  }
  dropUnreachable(doc);

  const pinned = had.attachments.length, notes = had.comments.reduce((a, n) => a + n, 0), found = had.details.map(([k, v]) => `${k}: ${v}`);
  if (notes) found.push(s(notes, 'comment or marking').replace('comment or markings', 'comments or markings'));
  if (pinned) found.push(...had.attachments.map((n) => `Attached file: ${n}`));
  if (had.scripts) found.push(s(had.scripts, 'script'));
  if (photos) found.push(`Camera or editing details inside ${s(photos, 'picture')}`);
  if (had.earlier) found.push(s(had.earlier, 'earlier version') + ' of the document');
  return { bytes: await doc.save(), found, signed: had.signed };
}

/** A JPEG without the notes cameras and editors leave in it, such as where it was taken. Null when there are none. */
function bare(b: Uint8Array): Uint8Array | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const keep: Uint8Array[] = [b.subarray(0, 2)]; let i = 2, cut = false;
  while (i + 4 <= b.length && b[i] === 0xff && b[i + 1] !== 0xda) {
    const end = i + 2 + (b[i + 2] << 8) + b[i + 3];
    if (end > b.length) return null;
    if ([0xe1, 0xed, 0xfe].includes(b[i + 1])) cut = true; else keep.push(b.subarray(i, end));
    i = end;
  }
  if (!cut) return null;
  keep.push(b.subarray(i));
  const out = new Uint8Array(keep.reduce((a, p) => a + p.length, 0)); let at = 0;
  for (const p of keep) { out.set(p, at); at += p.length; }
  return out;
}
