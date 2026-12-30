import { PDFArray, PDFBool, PDFCheckBox, type PDFDocument, PDFDropdown, PDFHexString, PDFName, PDFPage, PDFRadioGroup, PDFRef, PDFString, PDFTextField, type PDFField, type PDFWidgetAnnotation, rgb } from 'pdf-lib';
import { CSS_FAMILY, type Progress, UserError, breathe, encodable, getFont, inVisualSpace, lettersMissing, loadPdf, prepareText, visualGeometry, visualRectToUser } from './core';
import { fieldPlaces } from './form';
import { readingOrder } from '../order';

/** Everything that can be put on a page. A label and a signature space are drawn on the page; the rest are real form fields. */
export type Kind = 'text' | 'long' | 'check' | 'radio' | 'select' | 'date' | 'sign' | 'label';
export interface FieldDef {
  id: string; kind: Kind; name: string; help: string; required: boolean;
  /** The answer to start with, or the words of a label. A tick box holds 'yes' or nothing. */
  value: string;
  /** Points; 0 means as large as fits. */
  size: number;
  max: number; options: string[]; format: string;
  border: boolean;
  /** Write the name (or the choices) on the page beside the field. */
  caption: boolean;
  bold?: boolean;
  /** The name this field had in the PDF it came from. */
  src?: string;
}
/** Where a field is: points from the top left of the page as displayed. Option buttons have one box for each choice. */
export interface FieldBox { id: string; field: string; page: number; x: number; y: number; w: number; h: number; option: number }
export interface FormPlan { fields: FieldDef[]; boxes: FieldBox[]; /** Tab order was set by hand, so it is the order of the boxes. */ manual: boolean; /** Blank pages added at the end. */ extra: [number, number][] }

export const FORMATS = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'];
export const PAPER_SIZES: Record<string, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };
export const isField = (k: Kind) => k !== 'label' && k !== 'sign';
const N = PDFName.of, RTL = /[\u0590-\u08ff\ufb1d-\ufefc]/;

const textOf = (o: unknown) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : '');
const sizeOf = (f: PDFField) => Number(/([\d.]+)\s+Tf/.exec(f.acroField.getDefaultAppearance() ?? '')?.[1] ?? 0);

/** The fields a PDF already has. The kinds this page can't edit are left exactly as they are, and only counted. */
function scan(doc: PDFDocument): { plan: FormPlan; others: string[]; own: Map<string, PDFField> } {
  const fields: FieldDef[] = [], boxes: FieldBox[] = [], others: string[] = [], own = new Map<string, PDFField>(), pages = doc.getPages();
  if (!doc.catalog.lookup(N('AcroForm'))) return { plan: { fields, boxes, manual: false, extra: [] }, others, own };
  doc.getForm().getFields().forEach((f, i) => {
    const name = f.getName(), places = fieldPlaces(doc, f), id = `f${i}`;
    const base = { id, name, src: name, help: textOf(f.acroField.dict.lookup(N('TU'))), required: f.isRequired(), size: sizeOf(f), max: 0, options: [] as string[], format: '', border: false, caption: false };
    let def: FieldDef | null = null;
    if (f instanceof PDFTextField) { let value = ''; try { value = f.getText() ?? ''; } catch { others.push(name); return; } def = { ...base, kind: f.isMultiline() ? 'long' : 'text', value, max: f.getMaxLength() ?? 0 }; }
    else if (f instanceof PDFCheckBox) def = { ...base, kind: 'check', value: f.isChecked() ? 'yes' : '' };
    else if (f instanceof PDFDropdown) def = { ...base, kind: 'select', options: f.getOptions(), value: f.getSelected()[0] ?? '' };
    else if (f instanceof PDFRadioGroup && f.getOptions().length === places.length) def = { ...base, kind: 'radio', options: f.getOptions(), value: f.getSelected() ?? '' };
    if (!def || !places.length) { others.push(name); return; }
    own.set(name, f); fields.push(def);
    for (const p of places) { const { width: W, height: H } = visualGeometry(pages[p.page]); boxes.push({ id: `${id}-${p.widget}`, field: id, page: p.page, x: p.x * W, y: p.y * H, w: p.w * W, h: p.h * H, option: def.kind === 'radio' ? p.widget : 0 }); }
  });
  // Tab order as the file has it: the order of the annotations on each page.
  const at = new Map<string, number>(); let n = 0;
  for (const p of pages) for (const a of p.node.Annots()?.asArray() ?? []) at.set(String(a), n++);
  const place = (b: FieldBox) => { const f = own.get(fields.find((d) => d.id === b.field)!.src!)!, w = f.acroField.getWidgets()[Number(b.id.split('-')[1])]; return at.get(String(doc.context.getObjectRef(w.dict))) ?? 1e9; };
  return { plan: { fields, boxes: boxes.map((b) => [place(b), b] as const).sort((a, b) => a[0] - b[0]).map(([, b]) => b), manual: fields.length > 0, extra: [] }, others, own };
}

export async function openForm(src: Blob): Promise<{ plan: FormPlan; others: string[]; sizes: [number, number][] }> {
  const doc = await loadPdf(src), { plan, others } = scan(doc);
  return { plan, others, sizes: doc.getPages().map((p) => { const g = visualGeometry(p); return [g.width, g.height]; }) };
}

export async function blankPdf(size: [number, number]): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib'), doc = await PDFDocument.create();
  doc.addPage(size);
  return doc.save();
}

/** Takes a field and its boxes out of the document. */
function detach(doc: PDFDocument, f: PDFField) {
  const refs = new Set([doc.context.getObjectRef(f.acroField.dict), ...f.acroField.getWidgets().map((w) => doc.context.getObjectRef(w.dict))].filter(Boolean).map(String));
  const drop = (a: PDFArray | undefined) => { if (a) for (let i = a.size() - 1; i >= 0; i--) if (refs.has(String(a.get(i)))) a.remove(i); };
  for (const p of doc.getPages()) drop(p.node.Annots());
  const parent = f.acroField.getParent();
  drop(parent ? parent.dict.lookupMaybe(N('Kids'), PDFArray) : doc.getForm().acroForm.dict.lookupMaybe(N('Fields'), PDFArray));
}

let ruler: CanvasRenderingContext2D | null = null;
export function textWidth(text: string, size: number, bold = false) {
  ruler ??= document.createElement('canvas').getContext('2d')!;
  ruler.font = `${bold ? 'bold ' : ''}100px ${CSS_FAMILY.sans}`;
  return (ruler.measureText(text).width * size) / 100;
}

/** Helvetica can't show every script, so the starting answer is drawn as a picture while the real words stay in the field. */
async function picture(doc: PDFDocument, w: PDFWidgetAnnotation, text: string, size: number, long: boolean, turn: number) {
  const r = w.getRectangle(), sideways = turn === 90 || turn === 270, W = sideways ? r.height : r.width, H = sideways ? r.width : r.height;
  let s = size || Math.min(12, H * 0.6), lines = [text];
  if (long) {
    lines = text.split('\n').flatMap((l) => { const out: string[] = []; let cur = ''; for (const word of l.split(' ')) { const next = cur ? `${cur} ${word}` : word; if (cur && textWidth(next, s) > W - 6) { out.push(cur); cur = word; } else cur = next; } return [...out, cur]; });
  } else if (!size) s = Math.min(s, (s * (W - 6)) / Math.max(1, textWidth(text, s)));
  const page = PDFPage.create(doc);
  page.setSize(W, H);
  const look = w.getAppearanceCharacteristics(), back = look?.getBackgroundColor(), edge = look?.getBorderColor(), bw = w.getBorderStyle()?.getWidth() ?? 0, grey = (c?: number[]) => (c?.length === 3 ? rgb(c[0], c[1], c[2]) : c?.length === 1 ? rgb(c[0], c[0], c[0]) : undefined);
  if (grey(back) || (grey(edge) && bw)) page.drawRectangle({ x: bw / 2, y: bw / 2, width: W - bw, height: H - bw, color: grey(back), borderColor: grey(edge), borderWidth: grey(edge) ? bw : 0 });
  for (const [i, l] of lines.entries()) if (l.trim()) {
    const t = await prepareText(doc, l, { size: s });
    t.draw(page, RTL.test(l) ? W - t.width - 3 : 3, long ? H - s * (1.15 + i * 1.3) : (H - s * 0.72) / 2);
  }
  const m = ({ 0: [1, 0, 0, 1, 0, 0], 90: [0, 1, -1, 0, 0, 0], 180: [-1, 0, 0, -1, 0, 0], 270: [0, -1, 1, 0, 0, 0] } as Record<number, [number, number, number, number, number, number]>)[turn];
  const form = await doc.embedPage(page, { left: 0, bottom: 0, right: W, top: H }, m);
  w.dict.set(N('AP'), doc.context.obj({ N: form.ref }));
}

const turnOf = (p: PDFPage) => (((Math.round(p.getRotation().angle / 90) * 90) % 360) + 360) % 360;
const comparable = (f: FieldDef, b: FieldBox[]) => JSON.stringify([f.kind, f.name, f.help, f.required, f.value, f.size, f.max, f.options, f.border, b.map((x) => [x.page, x.option, ...[x.x, x.y, x.w, x.h].map((v) => Math.round(v * 20))])]);
const LINE = rgb(0.45, 0.48, 0.54), HINT = '#5b6472';

/** What is wrong with a plan, in words, or nothing. */
export function planProblem(p: FormPlan): string | null {
  if (!p.boxes.length) return 'You haven’t added anything yet.';
  const seen = new Set<string>();
  for (const f of p.fields) {
    if (!isField(f.kind)) continue;
    const n = f.name.trim().toLowerCase();
    if (!n) return 'Every field needs a name.';
    if (seen.has(n)) return `Two fields are called “${f.name}”. Give one of them another name.`;
    seen.add(n);
    if ((f.kind === 'select' || f.kind === 'radio') && !f.options.length) return `“${f.name}” has no choices yet. Add at least one.`;
    if (f.max && f.value.length > f.max && (f.kind === 'text' || f.kind === 'long')) return `The starting answer of “${f.name}” is longer than its limit of ${f.max} characters.`;
  }
  return null;
}

export async function makeForm(src: Blob | Uint8Array, plan: FormPlan, progress?: Progress) {
  const problem = planProblem(plan);
  if (problem) throw new UserError(problem);
  const doc = await loadPdf(src);
  for (const s of plan.extra) doc.addPage(s);
  const { plan: before, own } = scan(doc), form = doc.getForm(), pages = doc.getPages(), font = await getFont(doc, {});
  const boxesOf = new Map<string, FieldBox[]>(); for (const b of plan.boxes) boxesOf.set(b.field, [...(boxesOf.get(b.field) ?? []), b].sort((a, c) => a.option - c.option));
  const oldBoxes = (id: string) => before.boxes.filter((b) => b.field === id).sort((a, c) => a.option - c.option);
  const widgets = new Map<string, PDFRef>(); // box id → its annotation
  const kept = new Set(plan.fields.map((f) => f.src).filter(Boolean));
  for (const d of before.fields) if (!kept.has(d.src)) detach(doc, own.get(d.src!)!);

  const canShow = (s: string) => encodable(font, s.replace(/\n/g, ' '));
  const place = (w: PDFWidgetAnnotation, b: FieldBox) => {
    const page = pages[b.page], { width: W, height: H } = visualGeometry(page), turn = turnOf(page);
    w.setRectangle(visualRectToUser(page, { x: b.x / W, y: b.y / H, w: b.w / W, h: b.h / H }));
    if (turn || w.getAppearanceCharacteristics()?.getRotation()) w.getOrCreateAppearanceCharacteristics().setRotation(turn);
  };
  const settings = (f: FieldDef, field: PDFField) => {
    if (f.required) field.enableRequired(); else field.disableRequired();
    const help = [f.help.trim() || f.name, f.kind === 'date' && !f.help.includes(f.format) ? `(${f.format})` : ''].filter(Boolean).join(' ');
    if (!f.src || f.help.trim()) field.acroField.dict.set(N('TU'), PDFHexString.fromText(help)); else field.acroField.dict.delete(N('TU'));
  };
  const value = (f: FieldDef, field: PDFField) => {
    if (field instanceof PDFTextField) {
      field.setMaxLength(undefined);
      if (f.value) field.acroField.setValue(PDFHexString.fromText(f.value)); else field.setText(undefined);
      if (f.kind === 'date') field.setMaxLength(f.format.length); else if (f.max) field.setMaxLength(f.max);
    } else if (field instanceof PDFDropdown) { if (f.value && f.options.includes(f.value)) field.select(f.value); else field.clear(); }
    else if (field instanceof PDFRadioGroup) { if (f.value && f.options.includes(f.value)) field.select(f.value); else field.clear(); }
    else if (field instanceof PDFCheckBox) { if (f.value) field.check(); else field.uncheck(); }
  };
  const looks = async (f: FieldDef, field: PDFField, boxes: FieldBox[]) => {
    if (field instanceof PDFTextField || field instanceof PDFDropdown) {
      const da = field.acroField.getDefaultAppearance();
      if (!da) field.acroField.setDefaultAppearance(`0 0 0 rg /${font.name} 0 Tf`);
      field.setFontSize(f.size || 0);
      if (f.value && !canShow(f.value)) for (const [i, w] of field.acroField.getWidgets().entries()) await picture(doc, w, f.value, f.size, f.kind === 'long', turnOf(pages[boxes[i]?.page ?? 0]));
      else field.updateAppearances(font);
    } else if (field instanceof PDFCheckBox || field instanceof PDFRadioGroup) field.updateAppearances();
  };

  for (const [k, f] of plan.fields.entries()) {
    progress?.(k / plan.fields.length, 'Adding the fields');
    if (k % 20 === 19) await breathe();
    const boxes = boxesOf.get(f.id) ?? [];
    if (!boxes.length) { if (f.src) detach(doc, own.get(f.src)!); continue; }
    if (f.kind === 'label') {
      for (const b of boxes) for (const [i, l] of f.value.split('\n').entries()) if (l.trim()) {
        const t = await prepareText(doc, l, { size: f.size, bold: f.bold });
        await inVisualSpace(pages[b.page], (_, H) => t.draw(pages[b.page], RTL.test(l) ? b.x + b.w - t.width : b.x, H - b.y - f.size * (0.95 + i * 1.3)));
      }
      continue;
    }
    if (f.kind === 'sign') {
      for (const b of boxes) {
        const t = await prepareText(doc, f.name, { size: 8, color: HINT }), page = pages[b.page];
        await inVisualSpace(page, (_, H) => {
          if (f.border) page.drawRectangle({ x: b.x, y: H - b.y - b.h, width: b.w, height: b.h, borderColor: LINE, borderWidth: 0.75 });
          const y = H - b.y - b.h + 15;
          page.drawLine({ start: { x: b.x + 8, y }, end: { x: b.x + b.w - 8, y }, thickness: 0.75, color: LINE });
          t.draw(page, RTL.test(f.name) ? b.x + b.w - 8 - t.width : b.x + 8, y - 10);
        });
      }
      continue;
    }
    const was = f.src ? before.fields.find((x) => x.src === f.src) : undefined;
    let field: PDFField | undefined = f.src ? own.get(f.src) : undefined;
    if (was && field && comparable(f, boxes) === comparable(was, oldBoxes(was.id))) {
      for (const b of boxes) { const ref = doc.context.getObjectRef(field.acroField.getWidgets()[Number(b.id.split('-')[1])].dict); if (ref) widgets.set(b.id, ref); }
      continue; // nothing about it was changed, so it isn't touched
    }
    const same = was && field && boxes.length === field.acroField.getWidgets().length && boxes.every((b) => oldBoxes(was.id).some((o) => o.id === b.id && o.page === b.page && o.option === b.option)) && (f.kind !== 'radio' || f.options.join('\n') === was.options.join('\n'));
    if (field && !same) { detach(doc, field); field = undefined; }
    if (!field) {
      const look = (b: FieldBox) => ({ ...visualRectToUser(pages[b.page], { x: 0, y: 0, w: 0.1, h: 0.1 }), textColor: rgb(0, 0, 0), backgroundColor: undefined, borderColor: f.border ? LINE : undefined, borderWidth: f.border ? 1 : 0, font: undefined });
      const make = <T extends PDFField>(fn: () => T): T => { try { return fn(); } catch { throw new UserError(`The PDF already uses the name “${f.name}” in a way that can’t be shared. Give this field another name.`); } };
      if (f.kind === 'check') { const c = make(() => form.createCheckBox(f.name)); for (const b of boxes) c.addToPage(pages[b.page], look(b)); field = c; }
      else if (f.kind === 'radio') { const r = make(() => form.createRadioGroup(f.name)); for (const b of boxes) r.addOptionToPage(f.options[b.option], pages[b.page], look(b)); field = r; }
      else if (f.kind === 'select') { const s = make(() => form.createDropdown(f.name)); s.setOptions(f.options); for (const b of boxes) s.addToPage(pages[b.page], look(b)); field = s; }
      else { const t = make(() => form.createTextField(f.name)); if (f.kind === 'long') t.enableMultiline(); for (const b of boxes) t.addToPage(pages[b.page], look(b)); field = t; }
    } else {
      if (f.name !== f.src) field.acroField.setPartialName(f.name.slice(f.name.lastIndexOf('.') + 1));
      if (field instanceof PDFDropdown && f.options.join('\n') !== was!.options.join('\n')) field.setOptions(f.options);
    }
    const ws = field.acroField.getWidgets(), order = same ? boxes.map((b) => Number(b.id.split('-')[1])) : boxes.map((_, i) => i);
    boxes.forEach((b, i) => { const w = ws[order[i]]; place(w, b); w.dict.set(N('F'), doc.context.obj(4)); const ref = doc.context.getObjectRef(w.dict); if (ref) widgets.set(b.id, ref); });
    settings(f, field); value(f, field); await looks(f, field, ws.map((_, i) => boxes[order.indexOf(i)]));
    for (const b of boxes) await writeAround(doc, pages[b.page], f, b);
  }

  // Tab order is the order of the annotations, so only the fields change places, each into a slot a field already had.
  const order = plan.manual ? plan.boxes : readingOrder(plan.boxes);
  for (const [i, page] of pages.entries()) {
    const mine = order.filter((b) => b.page === i).map((b) => widgets.get(b.id)).filter((r): r is PDFRef => !!r), list = page.node.Annots();
    if (!mine.length || !list) continue;
    const set = new Set(mine.map(String)), queue = [...mine], next = list.asArray().map((a) => (set.has(String(a)) ? queue.shift()! : a));
    page.node.set(N('Annots'), doc.context.obj([...next, ...queue]));
    page.node.delete(N('Tabs'));
  }
  form.acroForm.dict.set(N('NeedAppearances'), PDFBool.False);
  return { bytes: await doc.save({ updateFieldAppearances: false }), missing: lettersMissing(doc) };
}

/** The name or the choice beside a field, and the format of a date under it. */
async function writeAround(doc: PDFDocument, page: PDFPage, f: FieldDef, b: FieldBox) {
  const small = f.kind === 'check' || f.kind === 'radio', words = f.caption ? (f.kind === 'radio' ? f.options[b.option] : f.name) : '';
  if (words) {
    const t = await prepareText(doc, words, { size: small ? 11 : 10 }), rtl = RTL.test(f.kind === 'radio' ? f.options[0] : words);
    await inVisualSpace(page, (_, H) => (small ? t.draw(page, rtl ? b.x - 6 - t.width : b.x + b.w + 6, H - b.y - b.h / 2 - 3.8) : t.draw(page, rtl ? b.x + b.w - t.width : b.x, H - b.y + 4)));
  }
  if (f.kind === 'date') { const t = await prepareText(doc, f.format, { size: 7.5, color: HINT }); await inVisualSpace(page, (_, H) => t.draw(page, b.x, H - b.y - b.h - 9)); }
}

// ---- suggestions -----------------------------------------------------------

export interface Suggestion { page: number; kind: 'text' | 'long' | 'check'; x: number; y: number; w: number; h: number; name: string }

/** Looks at the drawn page for blank lines, empty boxes and empty squares. Works on scans as well. */
export async function findFields(src: Blob, taken: FieldBox[], progress: Progress): Promise<Suggestion[]> {
  const [{ openPdf, renderPage }, { readText }] = await Promise.all([import('./pdfjs'), import('./layout')]);
  const pdf = await openPdf(src), words = await readText(src).catch(() => []), out: Suggestion[] = [];
  try {
    for (let n = 0; n < pdf.numPages; n++) {
      progress(n / pdf.numPages, `Looking at page ${n + 1} of ${pdf.numPages}`);
      const page = await pdf.getPage(n + 1), vp = page.getViewport({ scale: 1 }), scale = Math.min(2, 2400 / Math.max(vp.width, vp.height));
      const c = await renderPage(page, scale), px = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
      const found = marksOn(px.data, c.width, c.height, scale);
      c.width = 0; page.cleanup();
      const cells = (words[n]?.lines ?? []).flatMap((l) => l.cells.map((x) => ({ text: x.text, x: x.x, r: x.r, y: l.y, size: l.size })));
      const label = (f: Omit<Suggestion, 'name' | 'page'>) => {
        const clean = (s: string) => s.replace(/[_.…]{2,}/g, ' ').replace(/[:*\s]+$/, '').trim().slice(0, 60), mid = f.y + f.h / 2, good = cells.filter((x) => /[\p{L}\p{N}]/u.test(clean(x.text)));
        const best = (list: typeof good, far: (x: (typeof good)[number]) => number) => list.sort((a, b) => far(a) - far(b))[0];
        const band = good.filter((x) => x.y > f.y && x.y - x.size * 0.6 < f.y + f.h && (f.kind !== 'check' || Math.abs(x.y - x.size * 0.3 - mid) < f.h));
        const right = best(band.filter((x) => x.x >= f.x + f.w - 2 && x.x - f.x - f.w < 30), (x) => x.x), left = best(band.filter((x) => x.x < f.x - 4 && f.x - x.r < 160), (x) => -Math.min(x.r, f.x));
        const over = best(good.filter((x) => x.y <= f.y + 3 && f.y - x.y < 16 && x.x < f.x + f.w && x.r > f.x), (x) => -x.y), under = best(good.filter((x) => x.y > f.y + f.h && x.y - x.size - f.y - f.h < 10 && x.x < f.x + f.w && x.r > f.x), (x) => x.y);
        const pick = f.kind === 'check' ? right ?? left : left ?? over ?? under;
        return pick ? clean(pick.text) : '';
      };
      for (const f of found) if (!taken.some((b) => b.page === n && b.x < f.x + f.w && b.x + b.w > f.x && b.y < f.y + f.h && b.y + b.h > f.y)) out.push({ ...f, page: n, name: label(f) });
      await breathe();
    }
  } finally { await pdf.destroy(); }
  return out;
}

export function marksOn(d: Uint8ClampedArray, W: number, H: number, k: number): Omit<Suggestion, 'name' | 'page'>[] {
  const dark = new Uint8Array(W * H), out: Omit<Suggestion, 'name' | 'page'>[] = [];
  for (let i = 0, j = 0; i < dark.length; i++, j += 4) dark[i] = d[j] * 0.3 + d[j + 1] * 0.59 + d[j + 2] * 0.11 < 165 ? 1 : 0;
  // Running totals make "how much ink is in this rectangle" a single step.
  const sum = new Uint32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += dark[y * W + x]; sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + row; } }
  const ink = (x0: number, y0: number, x1: number, y1: number) => { x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(W, Math.round(x1)); y1 = Math.min(H, Math.round(y1)); return x1 <= x0 || y1 <= y0 ? 0 : sum[y1 * (W + 1) + x1] - sum[y0 * (W + 1) + x1] - sum[y1 * (W + 1) + x0] + sum[y0 * (W + 1) + x0]; };

  // Empty squares: a shape of its own with four straight sides and nothing inside.
  const seen = new Uint8Array(W * H), stack: number[] = [];
  for (let s = 0; s < dark.length; s++) {
    if (!dark[s] || seen[s]) continue;
    let x0 = W, x1 = 0, y0 = H, y1 = 0; stack.push(s); seen[s] = 1;
    while (stack.length) {
      const p = stack.pop()!, x = p % W, y = (p - x) / W;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const [q, ok] of [[p - 1, x > 0], [p + 1, x < W - 1], [p - W, y > 0], [p + W, y < H - 1]] as const) if (ok && dark[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w < 6.5 * k || h < 6.5 * k || w > 24 * k || h > 24 * k || w / h > 1.25 || h / w > 1.25) continue;
    const t = Math.max(1, Math.round(1.2 * k)), side = (a: number, b: number, c: number, e: number, len: number) => { let hit = 0; const across = c - a > e - b; for (let i = 0; i < len; i++) if (across ? ink(a + i, b, a + i + 1, e) : ink(a, b + i, c, b + i + 1)) hit++; return hit / len; };
    if (Math.min(side(x0, y0, x1 + 1, y0 + t, w), side(x0, y1 + 1 - t, x1 + 1, y1 + 1, w), side(x0, y0, x0 + t, y1 + 1, h), side(x1 + 1 - t, y0, x1 + 1, y1 + 1, h)) < 0.97) continue;
    const m = 2.2 * k;
    if (ink(x0 + m, y0 + m, x1 + 1 - m, y1 + 1 - m)) continue;
    out.push({ kind: 'check', x: x0 / k, y: y0 / k, w: w / k, h: h / k });
  }

  // Blank lines and empty boxes: a long thin line with clear paper above it.
  const gap = Math.round(3.2 * k), least = 40 * k, rows: { x0: number; x1: number; y0: number; y1: number }[] = [];
  for (let y = 0; y < H; y++) {
    let from = -1, last = -1;
    const end = () => {
      if (from >= 0 && last - from >= least && ink(from, y, last + 1, y + 1) > (last - from) * 0.18) { const r = rows.find((q) => q.y1 >= y - 1 && Math.abs(q.x0 - from) < 6 * k && Math.abs(q.x1 - last) < 6 * k); if (r) r.y1 = y; else rows.push({ x0: from, x1: last, y0: y, y1: y }); }
      from = -1;
    };
    for (let x = 0; x < W; x++) if (dark[y * W + x]) { if (from >= 0 && x - last > gap) end(); if (from < 0) from = x; last = x; }
    end();
  }
  for (const r of rows) {
    if (r.y1 - r.y0 + 1 > 3 * k) continue;
    const top = r.y0 - 1, need = 11 * k, under = r.y1 + 2;
    const wallIn = (x0: number, x1: number, y: number) => { for (let x = Math.floor(x0); x <= x1; x++) if (ink(x, y, x + 1, y + need) >= need * 0.95) return true; return false; }, wall = (x: number, y: number) => wallIn(x - 2.5 * k, x + 2.5 * k, y);
    // The top of a table or a box has walls below it and none above. It isn't somewhere to write.
    if (wall(r.x0, under) && wall(r.x1, under) && !wall(r.x0, top - need) && !wall(r.x1, top - need)) continue;
    // The clear stretches along the line: words, and the sides of boxes, break it up.
    let from = -1;
    const spans: [number, number][] = [];
    for (let x = r.x0; x <= r.x1 + 1; x++) {
      const clear = x <= r.x1 && !ink(x, top - need, x + 1, top);
      if (clear && from < 0) from = x;
      if (!clear && from >= 0) { spans.push([from, x]); from = -1; }
    }
    for (let [a, b] of spans) {
      const wallL = wallIn(a - 2.5 * k, a, top - need), wallR = wallIn(b - 1, b + 2.5 * k, top - need);
      if (!wallL && a > r.x0 + 1) a += 3 * k; // a little room after the words
      if (!wallR && b < r.x1 - 1) b -= 3 * k;
      if (b - a < least) continue;
      let h = need; while (h < 140 * k && top - h > 0 && !ink(a + 2, top - h - 1, b - 2, top - h)) h++;
      const boxed = wallL && wallR && ink(a, top - h - 1.5 * k, b, top - h + 0.5) > (b - a) * 0.8;
      if (!wallL && a > r.x0 + 4 * k) {
        // Words stand before the clear part. Tall ones are an underlined heading.
        const row = (up: number) => ink(r.x0 + 2 * k, top - up - 1, a - 3 * k, top - up);
        let low = 0; while (low < need && !row(low)) low++;
        let high = low; while (high < 40 * k && row(high)) high++;
        if (high - low > 12.5 * k) continue;
        // A cell with words in it above an empty one is the heading of a column.
        if (wallR && wall(b, under) && !ink(Math.max(r.x0 + 3 * k, a - 30 * k), under, b - 3 * k, under + need)) continue;
      }
      // A rule right across the page with nothing close above it divides the page. It isn't an answer line.
      if (!boxed && b - a > W * 0.7 && h > 30 * k) continue;
      if (!boxed) h = Math.min(h - 1, 19 * k); else h -= 1.5 * k;
      const box = { kind: (boxed && h > 34 * k ? 'long' : 'text') as 'long' | 'text', x: (a + (wallL ? 1.5 * k : 0)) / k, y: (top - h) / k, w: (b - a - (wallL ? 1.5 * k : 0) - (wallR ? 1.5 * k : 0)) / k, h: h / k };
      if (!out.some((o) => o.x < box.x + box.w - 3 && o.x + o.w > box.x + 3 && o.y < box.y + box.h - 3 && o.y + o.h > box.y + 3)) out.push(box);
    }
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}
