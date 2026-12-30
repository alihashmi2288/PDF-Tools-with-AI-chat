'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { SPECS, type Field, type Opts, type Result } from '@/lib/specs';
import { OCR_LANGS, explain } from '@/lib/engine/basics';
import { takes, toolBySlug } from '@/lib/tools';
import { FileDrop } from './FileDrop';
import { FileList } from './FileList';
import { FileNotes, Problem, Results, Working, useFiles, useJob } from './common';

export default function SimpleTool({ slug }: { slug: string }) {
  const spec = SPECS[slug], tool = toolBySlug(slug)!;
  const [files, setFiles] = useFiles();
  const [opts, setOpts] = useState<Opts>(spec.defaults);
  const job = useJob<Result>();
  const { reset, fail } = job;
  const min = spec.min ?? 1;
  const typed = min === 0;
  const [first] = files;
  const touched = useRef(new Set<string>()), [readFrom, setReadFrom] = useState<File>();
  const reading = !!spec.prepare && !!first && readFrom !== first && !job.error; // saving now would blank details not read yet

  useEffect(() => {
    reset(); touched.current.clear();
    if (!first || !spec.prepare) return;
    let live = true;
    spec.prepare(first).then((o) => {
      if (!live) return;
      const mine = touched.current; // whatever was typed while the file was being read wins
      setOpts((p) => ({ ...p, ...Object.fromEntries(Object.entries(o).filter(([k]) => !mine.has(k))) })); setReadFrom(first);
    }).catch((e) => live && fail(e));
    return () => { live = false; };
  }, [first, spec, reset, fail]);

  const change = (o: Opts) => { Object.keys(o).forEach((k) => touched.current.add(k)); setOpts((p) => ({ ...p, ...o })); if (job.error) reset(); };
  const startOver = () => { reset(); setFiles([]); setOpts(spec.defaults); };
  const go = (e?: React.FormEvent) => { e?.preventDefault(); if (!job.busy && !reading) job.run((p) => spec.run(files, opts, p)); };

  if (job.result) return <Results result={job.result} slug={slug} onBack={spec.fields.length ? reset : undefined} onReset={startOver} />;
  if (!files.length && !typed) return <FileDrop exts={takes(tool)} multiple={spec.multiple} onFiles={setFiles} />;

  const shown = spec.fields.filter((f) => !f.show || f.show(opts));
  const wide = shown.find((f) => f.type === 'textarea');
  const side = shown.filter((f) => f !== wide);
  const short = files.length < min;
  return (
    <form onSubmit={go} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid min-w-0 content-start gap-4">
        {wide && <FieldInput field={wide} opts={opts} change={change} />}
        {files.length > 0 && <FileList files={files} setFiles={setFiles} order={!!spec.multiple} />}
        {(spec.multiple || typed) && <FileDrop compact exts={takes(tool)} multiple={spec.multiple} label={typed ? 'Open a file' : undefined} onFiles={(f) => setFiles(spec.multiple ? [...files, ...f] : f)} />}
        {spec.preview && first && <LivePreview slug={slug} file={first} opts={opts} />}
      </div>
      <div className="sheet grid content-start gap-5 self-start p-5 lg:sticky lg:top-20">
        {side.map((f) => <FieldInput key={f.key} field={f} opts={opts} change={change} />)}
        {spec.sample && !files.length && <button type="button" className="btn btn-sm justify-self-start" onClick={() => change(spec.sample!.opts)}>{spec.sample.label}</button>}
        {spec.careful && <FileNotes files={files} />}
        <Problem error={job.error} files={files} />
        {job.busy ? <Working at={job.at} label={job.label} onCancel={reset} /> : <button className="btn btn-main min-h-12 text-base" disabled={short || reading}>{spec.action}</button>}
        {spec.also && !job.busy && files.length > 0 && <div className="grid gap-1.5 border-t border-line pt-5"><button type="button" className="btn min-h-12" onClick={() => job.run((p) => spec.also!.run(files, p))}>{spec.also.action}</button><p className="text-sm text-soft">{spec.also.help}</p></div>}
        {short && <p className="text-soft">Add at least {min} files.</p>}
        {!job.busy && files.length > 0 && <button type="button" className="btn btn-quiet btn-sm" onClick={startOver}>Start over</button>}
      </div>
    </form>
  );
}

export function FieldInput({ field: f, opts, change }: { field: Field; opts: Opts; change: (o: Opts) => void }) {
  const id = useId();
  const [see, setSee] = useState(false);
  const v = opts[f.key];
  const set = (x: unknown) => change({ [f.key]: x });
  const options = f.type === 'select' && !f.options?.length ? (f.key === 'lang2' ? [['', 'None'], ...OCR_LANGS] : OCR_LANGS) as [string, string][] : f.options;
  const help = f.help && <p id={`${id}-h`} className="mt-1.5 text-sm text-soft">{f.help}</p>;
  const described = f.help ? `${id}-h` : undefined;
  const label = <label htmlFor={id} className="mb-1.5 block font-semibold">{f.label}</label>;
  switch (f.type) {
    case 'check': return <div><label className="flex items-center gap-3"><input type="checkbox" checked={!!v} aria-describedby={described} onChange={(e) => set(e.target.checked)} />{f.label}</label>{help}</div>;
    case 'choice': return (
      <fieldset aria-describedby={described}><legend className="mb-1.5 font-semibold">{f.label}</legend>
        <div className="seg">{options!.map(([val, name]) => <label key={val}><input type="radio" name={id} checked={v === val} onChange={() => set(val)} /><span>{name}</span></label>)}</div>{help}</fieldset>);
    case 'grid9': return (
      <fieldset><legend className="mb-1.5 font-semibold">{f.label}</legend>
        <div className="grid aspect-[4/3] w-44 grid-cols-3 grid-rows-[1fr_2fr_1fr] rounded border border-line-strong bg-well p-1">
          {['top-left', 'top-center', 'top-right', '', '', '', 'bottom-left', 'bottom-center', 'bottom-right'].map((p, i) => p ? (
            <label key={p} className="relative grid place-items-center"><input type="radio" name={id} className="!size-5" checked={v === p} aria-label={p.replace('-', ' ')} onChange={() => set(p)} /></label>) : <span key={i} />)}
        </div></fieldset>);
    case 'select': return <div>{label}<select id={id} className="field" value={v} aria-describedby={described} onChange={(e) => set(e.target.value)}>{options!.map(([val, name]) => <option key={val} value={val}>{name}</option>)}</select>{help}</div>;
    case 'range': return <div><div className="flex justify-between"><label htmlFor={id} className="font-semibold">{f.label}</label><output className="tabular-nums text-soft">{v}{f.unit}</output></div><input id={id} type="range" min={f.min} max={f.max} step={f.step ?? 1} value={v} onChange={(e) => set(Number(e.target.value))} />{help}</div>;
    case 'color': return <div className="flex items-center justify-between"><label htmlFor={id} className="font-semibold">{f.label}</label><input id={id} type="color" value={v} className="h-11 w-16 rounded border border-line-strong bg-sheet p-1" onChange={(e) => set(e.target.value)} /></div>;
    case 'number': return <div>{label}<NumberInput id={id} f={f} value={v} set={set} />{help}</div>;
    case 'textarea': return <div>{label}<textarea id={id} className="field min-h-80 font-mono" spellCheck={false} placeholder={f.placeholder} value={v} aria-describedby={described} onChange={(e) => set(e.target.value)} />{help}</div>;
    case 'image': return <div>{label}<input id={id} type="file" accept="image/*" className="field file:mr-3 file:border-0 file:bg-transparent file:font-semibold file:text-blue-text" onChange={(e) => set(e.target.files?.[0])} /></div>;
    case 'password': return <div>{label}<div className="relative"><input id={id} type={see ? 'text' : 'password'} autoComplete={f.key === 'pw2' ? 'off' : 'new-password'} className="field pr-12" value={v} aria-describedby={described} onChange={(e) => set(e.target.value)} />
      <button type="button" className="btn btn-quiet btn-icon absolute right-0.5 top-0.5" aria-label={see ? 'Hide' : 'Show'} aria-pressed={see} onClick={() => setSee(!see)}>{see ? <EyeOff /> : <Eye />}</button></div>{help}</div>;
    default: return <div>{label}<input id={id} dir="auto" className="field" placeholder={f.placeholder} value={v ?? ''} aria-describedby={described} onChange={(e) => set(e.target.value)} />{help}</div>;
  }
}

/** Lets the box be empty while typing, and settles to a valid number on leaving it. */
function NumberInput({ id, f, value, set }: { id: string; f: Field; value: number; set: (n: number) => void }) {
  const [raw, setRaw] = useState(String(value));
  useEffect(() => { setRaw((r) => (Number(r) === value && r !== '' ? r : String(value))); }, [value]);
  const clamp = (n: number) => Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, n));
  return <input id={id} type="number" {...(Number.isInteger(f.min ?? 0) ? { inputMode: 'numeric' } : { step: 'any', inputMode: 'decimal' })} className="field" min={f.min} max={f.max} value={raw}
    onChange={(e) => { setRaw(e.target.value); const n = parseFloat(e.target.value); if (Number.isFinite(n) && clamp(n) === n) set(n); }}
    onBlur={() => { const n = parseFloat(raw), ok = Number.isFinite(n) ? clamp(n) : value; set(ok); setRaw(String(ok)); }} />;
}

/** Runs the real tool on the document and shows the page that comes out, so there are no surprises. */
function LivePreview({ slug, file, opts }: { slug: string; file: File; opts: Opts }) {
  const [src, setSrc] = useState<string>(), [stale, setStale] = useState(true), [note, setNote] = useState('');
  const base = useRef<{ file: File; small: File; pages: number } | null>(null);
  const last = useRef<string | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setStale(true);
    const t = setTimeout(async () => {
      try {
        const [{ loadPdf, pdfBlob }, { assemble }, { openPdf, thumbnail }] = await Promise.all([import('@/lib/engine/core'), import('@/lib/engine/pages'), import('@/lib/engine/pdfjs')]);
        if (base.current?.file !== file) {
          const doc = await loadPdf(file), n = doc.getPageCount();
          const keep = slug === 'grayscale-pdf' ? 1 : n <= 40 && file.size < 8e6 ? n : 9;
          base.current = { file, pages: n, small: keep >= n ? file : new File([pdfBlob(await assemble([doc], Array.from({ length: Math.min(n, keep) }, (_, index) => ({ src: 0, index }))))], file.name) };
        }
        const r = await SPECS[slug].run([base.current.small], opts, () => { if (!live) throw new Error('stop'); });
        const pdf = await openPdf(r.outputs[0].blob);
        const url = await thumbnail(await pdf.getPage(opts.skipFirst && pdf.numPages > 1 ? 2 : 1), 900);
        await pdf.destroy();
        if (!live) return URL.revokeObjectURL(url);
        if (last.current) URL.revokeObjectURL(last.current);
        last.current = url;
        setSrc(url); setNote(''); setStale(false);
      } catch (e) { if (live) { setNote(explain(e).message); setStale(false); } }
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [slug, file, opts]);
  useEffect(() => () => { if (last.current) URL.revokeObjectURL(last.current); }, []);
  return (
    <figure className="grid justify-items-center gap-2 rounded-md bg-well p-4">
      {note ? <p className="py-10 text-soft">{note}</p> : src
        // eslint-disable-next-line @next/next/no-img-element
        ? <img data-testid="preview" src={src} alt="Preview of the result" className={`max-h-[70dvh] max-w-full border border-line bg-white transition-opacity ${stale ? 'opacity-60' : ''}`} />
        : <p className="py-24 text-soft">Drawing a preview</p>}
      {src && !note && <figcaption className="text-sm text-soft">This is the {opts.skipFirst ? 'second' : 'first'} page of the finished file.</figcaption>}
    </figure>
  );
}
