'use client';
import { useEffect, useState } from 'react';
import { UserError, baseName, pdfBlob, safeName } from '@/lib/engine/basics';
import type { Chapter } from '@/lib/engine/pages';
import type { FormField } from '@/lib/engine/form';
import type { Result } from '@/lib/specs';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { FileDrop } from './FileDrop';
import { FileBar, Opening, PageView, Problem, Results, Working, useFiles, useJob, usePdf, useWidth } from './common';

export function ChaptersTool({ slug }: { slug: string }) {
  const [files, setFiles] = useFiles();
  const file = files[0];
  const [list, setList] = useState<Chapter[] | null>(null), [off, setOff] = useState<Set<number>>(new Set());
  const job = useJob<Result>();
  const { fail, reset } = job;
  useEffect(() => {
    setList(null); setOff(new Set()); reset();
    if (!file) return;
    let live = true;
    import('@/lib/engine/pages').then((m) => m.readChapters(file)).then((c) => live && setList(c)).catch((e) => live && fail(e));
    return () => { live = false; };
  }, [file, fail, reset]);
  const startOver = () => { reset(); setFiles([]); };
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (job.result) return <Results result={job.result} slug={slug} onBack={reset} onReset={startOver} />;
  const go = () => job.run(async (p) => {
    const { assemble } = await import('@/lib/engine/pages');
    const { loadPdf } = await import('@/lib/engine/core');
    const doc = await loadPdf(file), use = list!.filter((_, i) => !off.has(i));
    if (!use.length) throw new UserError('Tick at least one chapter.');
    const outputs = [];
    for (const [i, c] of use.entries()) {
      p(i / use.length, `Saving “${c.title}”`);
      outputs.push({ name: `${String(i + 1).padStart(2, '0')} ${safeName(c.title)}.pdf`, blob: pdfBlob(await assemble([doc], Array.from({ length: c.end - c.start + 1 }, (_, k) => ({ src: 0, index: c.start + k })))) });
    }
    return { outputs, message: `Saved ${outputs.length} chapter${outputs.length === 1 ? '' : 's'}.` };
  });
  return (
    <div className="max-w-3xl"><FileBar file={file} onReset={startOver} />
      <Problem error={job.error} files={files} />
      {!list && !job.error && <Opening />}
      {list && !list.length && <p className="note">This PDF has no bookmarks to split by. Use Split PDF and type the page ranges instead.</p>}
      {list && list.length > 0 && <>
        <ul className="sheet divide-y divide-line">{list.map((c, i) => <li key={i}><label className="flex items-center gap-3 p-3"><input type="checkbox" checked={!off.has(i)} onChange={() => { const n = new Set(off); if (!n.delete(i)) n.add(i); setOff(n); }} /><span className="min-w-0 flex-1 truncate" dir="auto">{c.title}</span><span className="shrink-0 tabular-nums text-soft">{c.start === c.end ? `page ${c.start + 1}` : `pages ${c.start + 1} to ${c.end + 1}`}</span></label></li>)}</ul>
        <div className="mt-5">{job.busy ? <Working at={job.at} label={job.label} onCancel={reset} /> : <button className="btn btn-main min-h-12" onClick={go}>Split into {list.length - off.size} files</button>}</div>
      </>}
    </div>
  );
}

type Vals = Record<string, string | boolean | string[]>;
/** One field of a form, on the page or in a list. */
function FormInput({ f, vals, set, onPage }: { f: FormField; vals: Vals; set: (n: string, v: Vals[string]) => void; onPage: boolean }) {
  const c = onPage ? 'h-full w-full border border-[#2455e6]/60 bg-[#e8eefd]/80 px-1 text-black focus:bg-white' : 'field', v = vals[f.name], common = { 'aria-label': f.label, disabled: f.readOnly };
  if (f.type === 'check') return <input type="checkbox" {...common} className={onPage ? '!h-full !w-full' : ''} checked={!!v} onChange={(e) => set(f.name, e.target.checked)} />;
  if (f.type === 'select' || (f.type === 'radio' && !onPage)) return <select {...common} className={c} value={String(v ?? '')} onChange={(e) => set(f.name, e.target.value)}><option value="">Choose</option>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>;
  if (f.type === 'list') return <select multiple {...common} className={c} value={v as string[]} onChange={(e) => set(f.name, [...e.target.selectedOptions].map((o) => o.value))}>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>;
  if (f.type === 'text') return f.multiline ? <textarea {...common} dir="auto" className={`${c} resize-none`} maxLength={f.max} value={String(v ?? '')} onChange={(e) => set(f.name, e.target.value)} /> : <input {...common} dir="auto" className={c} maxLength={f.max} value={String(v ?? '')} onChange={(e) => set(f.name, e.target.value)} />;
  return null;
}
/** Every page with its fields laid over it, ready to fill in. */
export function FormPages({ pdf, fields, vals, set, width }: { pdf: PDFDocumentProxy; fields: FormField[]; vals: Vals; set: (n: string, v: Vals[string]) => void; width: number }) {
  return Array.from({ length: pdf.numPages }, (_, p) => (
    <PageView key={p} pdf={pdf} index={p} width={width}>{fields.flatMap((f) => f.places.filter((x) => x.page === p).map((x, i) => (
      <div key={f.name + i} className="absolute" style={{ left: `${x.x * 100}%`, top: `${x.y * 100}%`, width: `${x.w * 100}%`, height: `${x.h * 100}%`, fontSize: f.multiline ? width / 50 : Math.min(18, x.h * width * 0.9) }}>
        {f.type === 'radio' ? <input type="radio" name={f.name} aria-label={`${f.label}: ${x.option}`} className="!h-full !w-full" checked={vals[f.name] === x.option} onChange={() => set(f.name, x.option!)} /> : <FormInput f={f} vals={vals} set={set} onPage />}
      </div>)))}</PageView>));
}

export function FormTool({ slug }: { slug: string }) {
  const [files, setFiles] = useFiles();
  const file = files[0];
  const { pdf } = usePdf(file);
  const [fields, setFields] = useState<FormField[] | null>(null), [vals, setVals] = useState<Vals>({}), [flat, setFlat] = useState(false);
  const [ref, w] = useWidth<HTMLDivElement>();
  const job = useJob<Result>();
  const { fail, reset } = job;
  useEffect(() => {
    setFields(null); reset();
    if (!file) return;
    let live = true;
    import('@/lib/engine/form').then((m) => m.readForm(file)).then((f) => { if (live) { setFields(f); setVals(Object.fromEntries(f.map((x) => [x.name, x.value]))); } }).catch((e) => live && fail(e));
    return () => { live = false; };
  }, [file, fail, reset]);
  const startOver = () => { reset(); setFiles([]); };
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (job.result) return <Results result={job.result} slug={slug} onBack={reset} onReset={startOver} />;
  const set = (n: string, v: Vals[string]) => setVals((x) => ({ ...x, [n]: v }));
  const go = () => job.run(async () => {
    const r = await (await import('@/lib/engine/form')).fillForm(file, vals, flat);
    return { outputs: [{ name: `${baseName(file.name)}-filled.pdf`, blob: pdfBlob(r.bytes) }], message: 'Form saved.', warn: r.locked && !flat ? 'Some answers use a script PDF forms can’t store, so all the answers were made a permanent part of the page.' : undefined };
  });
  const width = Math.min(w, 860);
  return (
    <div><FileBar file={file} onReset={startOver} />
      <div className="mb-4 empty:hidden"><Problem error={job.error} files={files} /></div>
      {!fields && !job.error && <Opening />}
      {fields && !fields.length && <div className="note">This PDF has no fillable fields. Use Edit PDF to type on top of it instead.</div>}
      {fields && fields.length > 0 && <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div ref={ref} className="grid min-w-0 content-start gap-5">{pdf && w > 0 && <FormPages pdf={pdf} fields={fields} vals={vals} set={set} width={width} />}</div>
        <div className="sheet grid content-start gap-4 self-start p-5 lg:sticky lg:top-20">
          <details><summary className="font-semibold">Fill in as a list</summary><div className="mt-3 grid max-h-[45dvh] gap-3 overflow-y-auto p-1">{fields.map((f) => <label key={f.name} className={f.type === 'check' ? 'flex items-center gap-3' : 'grid gap-1'}><span className="order-last [overflow-wrap:anywhere] only:order-none">{f.type === 'check' && f.label}</span>{f.type !== 'check' && <span className="font-medium [overflow-wrap:anywhere]">{f.label}</span>}<FormInput f={f} vals={vals} set={set} onPage={false} /></label>)}</div></details>
          <label className="flex items-center gap-3"><input type="checkbox" checked={flat} onChange={(e) => setFlat(e.target.checked)} />Lock the answers so they can’t be edited</label>
          {job.busy ? <Working at={0} label="Saving" onCancel={reset} /> : <button className="btn btn-main min-h-12" onClick={go}>Save form</button>}
        </div>
      </div>}
    </div>
  );
}
