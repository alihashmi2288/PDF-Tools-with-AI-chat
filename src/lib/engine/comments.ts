import { PDFArray, PDFDict, PDFName, PDFRef } from 'pdf-lib';
import { UserError, loadPdf } from './core';
import { dictOf, look, nameOf, textOf } from './hidden';
import { dropUnreachable } from './pages';

const N = PDFName.of;
export type Kind = 'notes' | 'highlights' | 'boxes' | 'stamps' | 'drawings' | 'files' | 'other';
export const KINDS: Record<Kind, [one: string, many: string]> = { notes: ['note', 'notes'], highlights: ['highlight or underline', 'highlights and underlines'], boxes: ['text box', 'text boxes'], stamps: ['stamp', 'stamps'], drawings: ['drawing or shape', 'drawings and shapes'], files: ['attached file or sound', 'attached files and sounds'], other: ['other mark', 'other marks'] };
const SUBS: Record<string, [Kind, string]> = {
  Text: ['notes', 'Note'], Caret: ['notes', 'Insertion mark'], Highlight: ['highlights', 'Highlight'], Underline: ['highlights', 'Underline'], Squiggly: ['highlights', 'Wavy underline'], StrikeOut: ['highlights', 'Crossed-out text'],
  FreeText: ['boxes', 'Text box'], Stamp: ['stamps', 'Stamp'], Ink: ['drawings', 'Drawing'], Line: ['drawings', 'Line'], Square: ['drawings', 'Rectangle'], Circle: ['drawings', 'Ellipse'], Polygon: ['drawings', 'Shape'], PolyLine: ['drawings', 'Line'],
  FileAttachment: ['files', 'Attached file'], Sound: ['files', 'Sound'], Redact: ['other', 'Redaction that was never applied'], Projection: ['other', 'Mark'],
};
/** Parts of the page's workings, which people don't think of as comments. */
const KEEP = new Set(['Link', 'Widget', 'Watermark', 'PrinterMark', 'TrapNet', 'Screen', 'Movie', 'RichMedia', '3D']);

export interface Comment { page: number; index: number; kind: Kind; type: string; by: string; text: string; reply: boolean }

export async function findComments(src: Blob): Promise<Comment[]> {
  const doc = await loadPdf(src), ctx = doc.context, out: Comment[] = [];
  doc.getPages().forEach((p, page) => p.node.Annots()?.asArray().forEach((r, index) => {
    const a = dictOf(ctx, r), sub = nameOf(ctx, a, 'Subtype');
    if (!a || !sub || sub === 'Popup' || KEEP.has(sub)) return;
    const [kind, type] = SUBS[sub] ?? ['other', 'Mark'], reply = a.has(N('IRT'));
    out.push({ page, index, kind, type: reply && sub === 'Text' ? 'Reply' : type, by: textOf(ctx, a, 'T'), text: (textOf(ctx, a, 'Contents') || (sub === 'FileAttachment' ? textOf(ctx, dictOf(ctx, a.get(N('FS'))), 'UF') || textOf(ctx, dictOf(ctx, a.get(N('FS'))), 'F') : '')).replace(/\s+/g, ' ').trim(), reply });
  }));
  return out;
}

/** Takes the chosen kinds off every page, with their replies and pop-up windows, and out of the file itself. */
export async function removeComments(src: Blob, kinds: Set<Kind>): Promise<{ bytes: Uint8Array; removed: number }> {
  const doc = await loadPdf(src), ctx = doc.context; let removed = 0;
  for (const p of doc.getPages()) {
    const list = p.node.Annots()?.asArray();
    if (!list) continue;
    const info = list.map((r) => { const d = dictOf(ctx, r); return { r, d, sub: nameOf(ctx, d, 'Subtype') }; }), gone = new Set<PDFDict>();
    for (const { d, sub } of info) if (d && sub !== 'Popup' && !KEEP.has(sub) && kinds.has(SUBS[sub]?.[0] ?? 'other')) gone.add(d);
    removed += gone.size;
    // A reply or a pop-up window means nothing without the mark it belongs to.
    for (let more = true; more; ) { more = false; for (const { d, sub } of info) { if (!d || gone.has(d)) continue; const on = dictOf(ctx, d.get(N('IRT'))), up = dictOf(ctx, d.get(N('Parent'))); if ((on && gone.has(on)) || (sub === 'Popup' && ((up && gone.has(up)) || (!up && kinds.size === Object.keys(KINDS).length)))) { gone.add(d); if (sub !== 'Popup') removed++; more = true; } } }
    if (!gone.size) continue;
    const keep = info.filter((x) => !x.d || !gone.has(x.d));
    for (const x of info) if (x.d && gone.has(x.d) && x.r instanceof PDFRef) ctx.delete(x.r);
    if (keep.length) p.node.set(N('Annots'), ctx.obj(keep.map((x) => x.r))); else p.node.delete(N('Annots'));
  }
  if (!removed) throw new UserError('None of the ticked kinds are in this PDF.');
  // The document's outline of itself, used by screen readers, can still point at marks that are gone.
  for (const [, o] of ctx.enumerateIndirectObjects()) {
    if (!(o instanceof PDFDict)) continue;
    const k = look(ctx, o.get(N('K'))), dead = (v: unknown) => { const d = dictOf(ctx, v), t = d?.get(N('Obj')); return !!d && nameOf(ctx, d, 'Type') === 'OBJR' && t instanceof PDFRef && !ctx.lookup(t); };
    if (k instanceof PDFArray) { for (let i = k.size() - 1; i >= 0; i--) if (dead(k.get(i))) k.remove(i); } else if (k instanceof PDFDict && dead(k)) o.delete(N('K'));
  }
  dropUnreachable(doc);
  return { bytes: await doc.save({ updateFieldAppearances: false }), removed };
}
