import { PDFButton, PDFCheckBox, PDFDropdown, PDFFont, PDFName, PDFOptionList, PDFRadioGroup, PDFRef, PDFSignature, PDFTextField } from 'pdf-lib';
import { encodable, getFont, inVisualSpace, loadPdf, prepareText, visualGeometry } from './core';

export interface FormField {
  name: string; label: string; type: 'text' | 'check' | 'select' | 'list' | 'radio';
  value: string | boolean | string[]; options?: string[]; readOnly: boolean; required?: boolean; multiline?: boolean; max?: number;
  places: { page: number; x: number; y: number; w: number; h: number; option?: string; widget: number }[];
}
type Doc = Awaited<ReturnType<typeof loadPdf>>;

export const fieldPlaces = (doc: Doc, field: ReturnType<ReturnType<Doc['getForm']>['getFields']>[number]) => {
  const pages = doc.getPages(), out: FormField['places'] = [];
  const names = field instanceof PDFRadioGroup ? field.getOptions() : [];
  field.acroField.getWidgets().forEach((w, i) => {
    const ref = doc.context.getObjectRef(w.dict);
    let page = pages.findIndex((p) => w.P() === p.ref);
    if (page < 0) page = pages.findIndex((p) => { const a = p.node.Annots(); return !!a && a.asArray().some((x) => x === ref || (x instanceof PDFRef && doc.context.lookup(x) === w.dict)); });
    if (page < 0) return;
    const r = w.getRectangle(), { width, height, matrix: [a, b, c, d, e, f] } = visualGeometry(pages[page]), det = a * d - b * c;
    const inv = (x: number, y: number) => [(d * (x - e) - c * (y - f)) / det, (-b * (x - e) + a * (y - f)) / det];
    const [x1, y1] = inv(r.x, r.y), [x2, y2] = inv(r.x + r.width, r.y + r.height);
    out.push({ page, x: Math.min(x1, x2) / width, y: 1 - Math.max(y1, y2) / height, w: Math.abs(x1 - x2) / width, h: Math.abs(y1 - y2) / height, option: names[i], widget: i });
  });
  return out;
};

export async function readForm(src: Blob): Promise<FormField[]> {
  const doc = await loadPdf(src);
  return doc.getForm().getFields().flatMap((f): FormField[] => {
    if (f instanceof PDFButton || f instanceof PDFSignature) return [];
    const name = f.getName(), tip = f.acroField.dict.lookup(PDFName.of('TU'));
    const label = (tip as { decodeText?: () => string } | undefined)?.decodeText?.() || name.split('.').pop()!.replace(/\[\d+\]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
    const base = { name, label, readOnly: f.isReadOnly(), required: f.isRequired(), places: fieldPlaces(doc, f) };
    if (f instanceof PDFTextField) { let value = ''; try { value = f.getText() ?? ''; } catch { /* rich text */ } return [{ ...base, type: 'text', value, multiline: f.isMultiline(), max: f.getMaxLength() }]; }
    if (f instanceof PDFCheckBox) return [{ ...base, type: 'check', value: f.isChecked() }];
    if (f instanceof PDFRadioGroup) return [{ ...base, type: 'radio', value: f.getSelected() ?? '', options: f.getOptions() }];
    if (f instanceof PDFDropdown) return [{ ...base, type: 'select', value: f.getSelected()[0] ?? '', options: f.getOptions() }];
    if (f instanceof PDFOptionList) return [{ ...base, type: 'list', value: f.getSelected(), options: f.getOptions() }];
    return [];
  });
}

export async function fillForm(src: Blob, vals: Record<string, string | boolean | string[]>, lock: boolean) {
  const doc = await loadPdf(src), form = doc.getForm(), font: PDFFont = await getFont(doc, {});
  const drawn: { text: string; places: FormField['places']; multiline: boolean }[] = [];
  for (const f of form.getFields()) {
    const v = vals[f.getName()];
    if (v === undefined || f.isReadOnly()) continue;
    if (f instanceof PDFTextField) {
      const text = String(v);
      let now: string | undefined; try { now = f.getText(); } catch { /* rich text */ }
      if ((now ?? '') === text) continue;
      if (text && !encodable(font, text.replace(/\n/g, ' '))) {
        // The built-in form font can't show this script, so it is drawn onto the page instead.
        drawn.push({ text, places: fieldPlaces(doc, f), multiline: f.isMultiline() });
        f.setText('');
      } else f.setText(text || undefined);
    } else if (f instanceof PDFCheckBox) { if (v) f.check(); else f.uncheck(); }
    else if (f instanceof PDFRadioGroup) { if (v) f.select(String(v)); else f.clear(); }
    else if (f instanceof PDFDropdown) { if (v) f.select(String(v)); else f.clear(); }
    else if (f instanceof PDFOptionList) { if ((v as string[]).length) f.select(v as string[]); else f.clear(); }
  }
  form.updateFieldAppearances(font);
  if (lock || drawn.length) form.flatten({ updateFieldAppearances: false });
  for (const d of drawn) for (const p of d.places) {
    const page = doc.getPage(p.page), { width: W, height: H } = visualGeometry(page), rtl = /[\u0590-\u08ff\ufb1d-\ufefc]/.test(d.text);
    const lines = d.text.split('\n'), size = d.multiline ? 11 : Math.min(14, p.h * H * 0.6);
    for (const [i, l] of lines.entries()) {
      if (!l.trim()) continue;
      let t = await prepareText(doc, l, { size });
      if (t.width > p.w * W - 4) t = await prepareText(doc, l, { size: (size * (p.w * W - 4)) / t.width });
      const y = d.multiline ? H - p.y * H - size * (1.1 + i * 1.35) : H - (p.y + p.h / 2) * H - size * 0.32;
      await inVisualSpace(page, () => t.draw(page, rtl ? (p.x + p.w) * W - t.width - 2 : p.x * W + 2, y));
    }
  }
  return { bytes: await doc.save(), locked: lock || drawn.length > 0 };
}
