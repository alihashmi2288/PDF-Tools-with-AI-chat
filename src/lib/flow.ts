import type { PDFDocument } from 'pdf-lib';
import { type Output, type Progress, UserError, baseName, explain, pdfBlob } from './engine/basics';
import type { BatesJob } from './engine/bates';
import { type Field, type Opts, type Result, SPECS } from './specs';

/*
 * Several tools in one go. Every step runs the code of the tool it's named after, so there's only one version of each.
 */
export interface Step { slug: string; opts: Opts }
export interface Flow { name: string; steps: Step[] }
/** `next` carries a running number from one file to the next. */
interface Run { next: number | null }
interface Part { fields: Field[]; defaults: Opts; /** One line shown when the step has nothing to set. */ about?: string; run: (f: File, o: Opts, p: Progress, r: Run) => Promise<{ blob: Blob; warn?: string; said?: string }> }

const BATES_FIELDS: Field[] = [
  { key: 'prefix', type: 'text', label: 'Prefix' }, { key: 'suffix', type: 'text', label: 'Suffix' }, { key: 'start', type: 'number', label: 'Start number', min: 0, max: 999_999_999, help: 'The number runs on from one file to the next.' }, { key: 'digits', type: 'number', label: 'Digits', min: 1, max: 12 },
  { key: 'position', type: 'grid9', label: 'Position' }, { key: 'size', type: 'range', label: 'Size', min: 6, max: 24, unit: ' pt' }, { key: 'color', type: 'color', label: 'Colour' }, { key: 'space', type: 'check', label: 'Add white space for the numbers' },
];
const BATES: BatesJob = { prefix: 'ABC', suffix: '', start: 1, digits: 6, restart: false, position: 'bottom-right', size: 10, color: '#000000', margin: 10, second: '', secondPosition: 'bottom-left', space: false, merge: false, rangeInName: false };

/** A step made from a tool that already works on one file at a time. */
const same = (slug: string, extra: Partial<Part> = {}): Part => ({
  fields: SPECS[slug].fields, defaults: SPECS[slug].defaults, ...extra,
  run: async (f, o, p) => { const s = SPECS[slug], r = await s.run([f], s.prepare && !o.title?.trim() ? { ...o, ...(await s.prepare(f)), ...(o.author ? { author: o.author } : {}) } : o, p); return { blob: r.outputs[0].blob, warn: r.warn }; },
});
export const PARTS: Record<string, Part> = {
  merge: { fields: [], defaults: {}, about: 'Joins every file into one, in the order of the list. Steps above this one run on each file first.', run: async (f) => ({ blob: f }) },
  compress: same('compress'),
  rotate: {
    fields: [{ key: 'turn', type: 'choice', label: 'Turn every page', options: [['90', 'Right'], ['270', 'Left'], ['180', 'Upside down']] }], defaults: { turn: '90' },
    run: async (f, o) => { const [{ assemble }, { loadPdf }] = await Promise.all([import('./engine/pages'), import('./engine/core')]), d: PDFDocument = await loadPdf(f); return { blob: pdfBlob(await assemble([d], d.getPages().map((_, index) => ({ src: 0, index, rotate: Number(o.turn) })))) }; },
  },
  'page-numbers': same('page-numbers'),
  'bates-numbering': {
    fields: BATES_FIELDS, defaults: BATES,
    run: async (f, o, p, r) => { const { runBates } = await import('./engine/bates'), { missingNote } = await import('./engine/core'), x = await runBates([f], { ...BATES, ...o, start: r.next ?? o.start }, p); r.next = x.next; return { blob: x.outputs[0].blob, warn: missingNote(x.missing), said: `${x.from} to ${x.to}` }; },
  },
  watermark: same('watermark'), 'header-footer': same('header-footer'), 'resize-pages': same('resize-pages'), 'grayscale-pdf': same('grayscale-pdf'),
  'remove-comments': { fields: [], defaults: {}, about: 'Takes off every note, highlight, stamp and drawing laid over the pages.', run: async (f) => { const { KINDS, findComments, removeComments } = await import('./engine/comments'); if (!(await findComments(f)).length) return { blob: f }; return { blob: pdfBlob((await removeComments(f, new Set(Object.keys(KINDS) as (keyof typeof KINDS)[]))).bytes) }; } },
  metadata: { fields: [], defaults: {}, about: SPECS.metadata.also!.help, run: async (f, _, p) => { const r = await SPECS.metadata.also!.run([f], p); return { blob: r.outputs[0].blob, warn: r.warn, said: r.list ? `hidden details removed (${r.list.items.join(', ')})` : undefined }; } },
  'flatten-pdf': same('flatten-pdf', { about: 'Makes form entries and comments a fixed part of the page.' }),
  'pdf-to-pdfa': same('pdf-to-pdfa', { defaults: { title: '', author: '' }, fields: SPECS['pdf-to-pdfa'].fields.map((f) => (f.key === 'title' ? { ...f, placeholder: 'The file’s own name' } : f)) }),
  protect: same('protect'),
};
export const STEP_NAMES: Record<string, string> = { 'pdf-to-pdfa': 'Convert to PDF/A', metadata: 'Remove hidden details', rotate: 'Rotate', 'flatten-pdf': 'Flatten', 'grayscale-pdf': 'Black and white', protect: 'Add a password' };
/** Never written down anywhere. */
const SECRET = new Set(['pw', 'pw2']);

export const EXAMPLES: Flow[] = [
  { name: 'Merge, compress and protect', steps: [{ slug: 'merge', opts: {} }, { slug: 'compress', opts: {} }, { slug: 'protect', opts: {} }] },
  { name: 'Clean before sharing', steps: [{ slug: 'remove-comments', opts: {} }, { slug: 'flatten-pdf', opts: {} }, { slug: 'metadata', opts: {} }] },
  { name: 'Number and archive', steps: [{ slug: 'bates-numbering', opts: {} }, { slug: 'pdf-to-pdfa', opts: {} }] },
].map((f) => ({ ...f, steps: f.steps.map(fresh) }));
export function fresh(s: { slug: string; opts?: Opts }): Step { return { slug: s.slug, opts: { ...PARTS[s.slug].defaults, ...s.opts } }; }

/** Why these steps can't run in this order, in one sentence, with the place of the step to move. */
export function orderProblem(steps: Step[]): { at: number; why: string } | null {
  const at = (s: string) => steps.findIndex((x) => x.slug === s), last = steps.length - 1, pw = at('protect'), pa = at('pdf-to-pdfa'), flat = at('flatten-pdf'), notes = at('remove-comments');
  if (pw >= 0 && pa >= 0) return { at: pw, why: 'PDF/A files can’t have a password, so use one or the other.' };
  if (pw >= 0 && pw < last) return { at: pw, why: 'Add a password has to be last, because the other steps can’t change a locked file.' };
  if (pa >= 0 && pa < last) return { at: pa, why: 'Convert to PDF/A has to be last, because any later change could break the PDF/A rules.' };
  if (flat >= 0 && notes > flat) return { at: notes, why: 'Remove comments has to come before Flatten, because Flatten makes comments a fixed part of the page.' };
  return null;
}
/** What still has to be filled in before a run. */
export function missing(steps: Step[], secret: Opts, files: number): string | null {
  for (const { slug, opts } of steps) {
    if (slug === 'merge' && files === 1) return 'Merge needs at least 2 files.';
    if (slug === 'protect') { if (!secret.pw) return 'Type the password for this run.'; if (secret.pw !== secret.pw2) return 'The two passwords don’t match.'; }
    if (slug === 'watermark') { if (opts.kind === 'image' && !opts.image) return 'Choose the picture for the watermark.'; if (opts.kind === 'text' && !String(opts.text).trim()) return 'Type the text for the watermark.'; }
  }
  return null;
}

/** Only known steps and settings, each in a form the page itself could have made. Passwords and pictures are never kept. */
export function cleanFlow(v: unknown): Flow | null {
  const x = v as { name?: unknown; steps?: unknown } | null; if (!x || typeof x !== 'object' || !Array.isArray(x.steps)) return null; const steps: Step[] = [];
  for (const s of x.steps.slice(0, 20) as { slug?: unknown; opts?: unknown }[]) {
    const slug = String(s?.slug); if (!Object.hasOwn(PARTS, slug) || steps.some((t) => t.slug === slug)) continue; const part = PARTS[slug], given = (s.opts && typeof s.opts === 'object' ? s.opts : {}) as Opts, opts: Opts = {};
    for (const f of part.fields) {
      const a = Object.hasOwn(given, f.key) ? given[f.key] : undefined; if (SECRET.has(f.key) || f.type === 'password' || f.type === 'image' || a === undefined) continue;
      const ok = f.type === 'check' ? typeof a === 'boolean' : f.type === 'number' || f.type === 'range' ? typeof a === 'number' && a >= (f.min ?? -Infinity) && a <= (f.max ?? Infinity) : typeof a !== 'string' ? false : f.options ? f.options.some(([k]) => k === a) : f.type === 'color' ? /^#[0-9a-f]{6}$/i.test(a) : f.type === 'grid9' ? /^(top|bottom)-(left|center|right)$/.test(a) : a.length <= 500;
      if (ok) opts[f.key] = a;
    }
    steps.push(fresh({ slug, opts }));
  }
  // Each password box starts empty, whatever a file said.
  for (const s of steps) for (const k of SECRET) delete s.opts[k];
  return steps.length ? { name: (typeof x.name === 'string' ? x.name : '').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 80) || 'Workflow', steps } : null;
}
export const exportFlow = (f: Flow): Output => { const c = cleanFlow(f)!; return { name: `${c.name.replace(/[\\/:*?"<>|]+/g, '-')}.workflow.json`, blob: new Blob([JSON.stringify({ app: 'mittenfold', kind: 'workflow', version: 1, ...c }, null, 2)], { type: 'application/json' }) }; };
export async function importFlow(file: File): Promise<Flow> {
  let v: { kind?: unknown } | null = null; if (file.size < 200_000) try { v = JSON.parse(await file.text()); } catch { /* said below */ }
  const f = v?.kind === 'workflow' ? cleanFlow(v) : null; if (!f) throw new UserError('This isn’t a workflow file from Mittenfold.'); return f;
}

export interface Status { state: 'wait' | 'busy' | 'done' | 'bad'; note: string }
/** Runs every step on every file, one file at a time. Only files that went through every step come back. */
export async function runFlow(files: File[], steps: Step[], secret: Opts, name: (slug: string) => string, progress: Progress, tell: (i: number, s: Status) => void): Promise<Result> {
  const bad = orderProblem(steps); if (bad) throw new UserError(bad.why); if (!steps.length) throw new UserError('Add at least one step.');
  const need = missing(steps, secret, files.length); if (need) throw new UserError(need);
  const cut = steps.findIndex((s) => s.slug === 'merge'), before = cut < 0 ? steps : steps.slice(0, cut), after = cut < 0 ? [] : steps.slice(cut + 1), run: Run = { next: null }, warns = new Map<string, Set<string>>(), said: string[] = [];
  const total = files.length * before.length + (cut < 0 ? 0 : 1 + after.length); let n = 0;
  const one = async (f: File, list: Step[], from: number, tag: string, say: (note: string) => void) => {
    let cur = f; const kept: string[] = [];
    for (const [i, s] of list.entries()) {
      const label = `Step ${from + i + 1} of ${steps.length}, ${name(s.slug)}`; say(label); progress(n / total, `${tag}: ${label}`);
      let r; try { r = await PARTS[s.slug].run(cur, s.slug === 'protect' ? { ...s.opts, ...secret } : s.opts, (v) => progress((n + v) / total, `${tag}: ${label}`), run); }
      catch (e) { progress(n / total); const x = explain(e); throw new UserError(`Stopped at step ${from + i + 1}, ${name(s.slug)}. ${x.message}`); } // progress stops here when cancelled
      if (r.warn) { const k = `${name(s.slug)}: ${r.warn}`; warns.set(k, (warns.get(k) ?? new Set()).add(tag)); } if (r.said) kept.push(r.said);
      cur = new File([r.blob], f.name, { type: 'application/pdf' }); n++;
    }
    said.push(...kept.map((k) => `${tag}: ${k}`)); return cur;
  };
  const finish = (outputs: Output[], message: string, failed: { name: string; why: string }[] = []): Result => ({ outputs, message, failed, list: said.length ? { title: 'What was done', items: said } : undefined, warn: [...warns].map(([k, who]) => (files.length > 1 && who.size < files.length && cut < 0 ? `${k} (${[...who].slice(0, 3).join(', ')}${who.size > 3 ? ` and ${who.size - 3} more` : ''})` : k)).join(' ') || undefined });

  if (cut < 0) {
    const outputs: Output[] = [], failed: { name: string; why: string }[] = [];
    for (const [i, f] of files.entries()) {
      const held = run.next, was = n, talk = said.length;
      try { const r = await one(f, before, 0, f.name, (note) => tell(i, { state: 'busy', note })); outputs.push({ name: `${baseName(f.name)}-done.pdf`, blob: r }); tell(i, { state: 'done', note: 'Done' }); }
      catch (e) { if (!(e instanceof UserError)) throw e; run.next = held; said.length = talk; for (const [k, who] of warns) { who.delete(f.name); if (!who.size) warns.delete(k); } n = was + before.length; failed.push({ name: f.name, why: e.message }); tell(i, { state: 'bad', note: e.message }); }
    }
    if (!outputs.length) throw new UserError(failed.length === 1 ? `“${failed[0].name}”: ${failed[0].why}` : `None of these files could be finished. ${failed.slice(0, 3).map((x) => `“${x.name}”: ${x.why}`).join(' ')}`);
    return finish(outputs, `${outputs.length === files.length ? '' : `${outputs.length} of `}${files.length} file${files.length === 1 ? '' : 's'} went through every step.`, failed);
  }
  // With Merge, a missing file would leave a hole nobody sees, so one failure stops it all.
  const ready: File[] = [];
  for (const [i, f] of files.entries()) {
    // Opened first even when Merge comes straight away, so the message can name the file.
    try { if (!before.length) await (await import('./engine/core')).loadPdf(f); ready.push(await one(f, before, 0, f.name, (note) => tell(i, { state: 'busy', note }))); tell(i, { state: 'done', note: before.length ? 'Ready to merge' : 'Ready' }); }
    catch (e) { if (!(e instanceof UserError)) throw e; const why = before.length ? e.message : `Stopped at step ${cut + 1}, ${name('merge')}. ${e.message}`; tell(i, { state: 'bad', note: why }); throw new UserError(`“${f.name}”: ${why} Nothing was saved, because the merged PDF would be missing this file.`); }
  }
  const label = `Step ${cut + 1} of ${steps.length}, ${name('merge')}`; let whole: File;
  try { const m = await SPECS.merge.run(ready, {}, (v) => progress((n + v) / total, label)); whole = new File([m.outputs[0].blob], 'merged.pdf', { type: 'application/pdf' }); n++; } catch (e) { progress(n / total); throw new UserError(`Stopped at step ${cut + 1}, ${name('merge')}. ${explain(e).message}`); }
  const last = await one(whole, after, cut + 1, 'Merged file', () => {});
  return finish([{ name: 'merged-done.pdf', blob: last }], `${files.length} files became one, and it went through every step.`);
}
