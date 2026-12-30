'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Download, FolderOpen, LoaderCircle, Save, Trash2, X } from 'lucide-react';
import { explain } from '@/lib/engine/basics';
import { EXAMPLES, type Flow, PARTS, STEP_NAMES, type Status, type Step, cleanFlow, exportFlow, fresh, importFlow, missing, orderProblem, runFlow } from '@/lib/flow';
import type { Opts, Result } from '@/lib/specs';
import { readSaved, writeSaved } from '@/lib/saved';
import { toolBySlug } from '@/lib/tools';
import { useApp } from '@/components/shell/Providers';
import { ToolIcon } from '@/components/shell/ToolIcon';
import { FieldInput } from './SimpleTool';
import { FileDrop } from './FileDrop';
import { FileList } from './FileList';
import { FileNotes, Problem, Results, Working, download, useFiles, useJob } from './common';

const nameOf = (slug: string) => STEP_NAMES[slug] ?? toolBySlug(slug)!.name;
const load = (): Flow[] => { const v = readSaved<unknown[]>('workflows'); return Array.isArray(v) ? v.slice(0, 50).flatMap((x) => cleanFlow(x) ?? []) : []; };
const NONE: Opts = { pw: '', pw2: '' };

export default function WorkflowTool({ slug }: { slug: string }) {
  const { toast } = useApp();
  const [files, setFiles] = useFiles(), [steps, setSteps] = useState<Step[]>([]), [name, setName] = useState(''), [saved, setSaved] = useState<Flow[]>([]), [open, setOpen] = useState<string | null>(null), [oops, setOops] = useState('');
  // The password lives here and nowhere else. It's forgotten after each run.
  const [secret, setSecret] = useState<Opts>(NONE), [status, setStatus] = useState<Status[]>([]);
  const job = useJob<Result>(), { reset } = job, pick = useRef<HTMLInputElement>(null), list = useRef<HTMLOListElement>(null);
  useEffect(() => setSaved(load()), []);
  const change = (s: Step[]) => { setSteps(s); if (job.error) reset(); setStatus([]); };
  const pickFlow = (f: Flow, own = false) => { change(f.steps.map((s) => ({ ...s, opts: { ...s.opts } }))); setName(own ? f.name : ''); setOpen(null); setSecret(NONE); setOops(''); };
  const move = (i: number, by: number) => { const s = [...steps]; [s[i], s[i + by]] = [s[i + by], s[i]]; change(s); setTimeout(() => { const row = list.current?.children[i + by], b = row?.querySelector<HTMLButtonElement>(`[data-move="${by}"]:not(:disabled)`) ?? row?.querySelector<HTMLButtonElement>('[data-move]:not(:disabled)'); b?.focus(); }); };
  const keep = (f: Flow[]) => { if (writeSaved('workflows', f.map((x) => cleanFlow(x)))) { setSaved(f); return true; } toast('This browser won’t let the page save anything.'); return false; };
  const save = () => { const c = cleanFlow({ name: name.trim() || steps.map((s) => nameOf(s.slug)).join(', '), steps })!; if (keep([...saved.filter((x) => x.name !== c.name), c])) { setName(c.name); toast(`Saved “${c.name}” in this browser.`); } };
  const startOver = () => { reset(); setFiles([]); setStatus([]); setSecret(NONE); };
  if (job.result) return <Results result={job.result} slug={slug} onBack={() => { reset(); setStatus([]); }} onReset={startOver} />;

  const wrong = orderProblem(steps), need = steps.length && files.length ? missing(steps, secret, files.length) : null, left = Object.keys(PARTS).filter((k) => !steps.some((s) => s.slug === k));
  const go = (e: React.FormEvent) => {
    e.preventDefault(); if (job.busy || wrong || need || !steps.length || !files.length) return; const pw = secret; setStatus(files.map(() => ({ state: 'wait', note: 'Waiting' })));
    job.run(async (p) => { try { return await runFlow(files, steps, pw, nameOf, p, (i, s) => setStatus((x) => x.map((y, k) => (k === i ? s : y)))); } finally { setSecret(NONE); } });
  };
  return (
    <form onSubmit={go} className="grid gap-6 lg:grid-cols-2">
      <section aria-labelledby="wf-steps" className="grid min-w-0 content-start gap-4">
        <h2 id="wf-steps" className="text-2xl">1. Steps</h2>
        <fieldset disabled={job.busy} className="grid min-w-0 gap-4">
          {!steps.length && <div className="grid gap-2"><p className="font-semibold">Start from an example, or add your own steps below.</p><div className="flex flex-wrap gap-2">{EXAMPLES.map((f) => <button type="button" key={f.name} className="btn btn-sm" onClick={() => pickFlow(f)}>{f.name}</button>)}</div></div>}
          {steps.length > 0 && <ol ref={list} className="grid gap-2" data-testid="steps">{steps.map((s, i) => {
            const part = PARTS[s.slug], fields = part.fields.filter((f) => !f.show || f.show(s.opts)), title = nameOf(s.slug), always = s.slug === 'protect' || (s.slug === 'watermark' && s.opts.kind === 'image' && !s.opts.image), shown = always || open === s.slug;
            return <li key={s.slug} className={`sheet grid min-w-0 gap-3 p-3 ${wrong?.at === i ? 'border-bad' : ''}`}>
              <div className="flex items-center gap-2"><span aria-hidden className="w-5 shrink-0 text-center font-semibold tabular-nums">{i + 1}</span><ToolIcon name={toolBySlug(s.slug)!.icon} /><h3 className="min-w-0 flex-1 text-base">{title}</h3>
                <button type="button" data-move="-1" className="btn btn-quiet btn-icon" aria-label={`Move ${title} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp /></button><button type="button" data-move="1" className="btn btn-quiet btn-icon" aria-label={`Move ${title} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}><ArrowDown /></button>
                <button type="button" className="btn btn-quiet btn-icon" aria-label={`Remove ${title}`} onClick={() => { if (s.slug === 'protect') setSecret(NONE); change(steps.filter((_, k) => k !== i)); }}><X /></button></div>
              {wrong?.at === i && <p role="alert" className="text-bad">{wrong.why}</p>}
              {part.about && !fields.length && <p className="text-sm text-soft">{part.about}</p>}
              {fields.length > 0 && !always && <button type="button" className="btn btn-sm justify-self-start" aria-expanded={shown} aria-label={`${shown ? 'Hide settings' : 'Settings'} for ${title}`} onClick={() => setOpen(shown ? null : s.slug)}>{shown ? 'Hide settings' : 'Settings'}</button>}
              {shown && fields.length > 0 && <div className="grid gap-4 border-t border-line pt-3">{fields.map((f) => { const hidden = f.type === 'password'; return <FieldInput key={f.key} field={f.key === 'pw' ? { ...f, help: 'You type this again for every run. It’s never saved, and there’s no way to recover it.' } : f} opts={hidden ? secret : s.opts} change={(o) => { if (hidden) { setSecret((x) => ({ ...x, ...o })); if (job.error) reset(); } else change(steps.map((x, k) => (k === i ? { ...x, opts: { ...x.opts, ...o } } : x))); }} />; })}</div>}
            </li>;
          })}</ol>}
          {left.length > 0 && <label className="grid gap-1.5"><span className="font-semibold">Add a step</span><select className="field" value="" onChange={(e) => { if (e.target.value) { const s = fresh({ slug: e.target.value }), end = steps.at(-1)?.slug; change(end === 'protect' || end === 'pdf-to-pdfa' ? [...steps.slice(0, -1), s, steps.at(-1)!] : [...steps, s]); } }}><option value="">Choose a tool</option>{left.map((k) => <option key={k} value={k}>{nameOf(k)}</option>)}</select></label>}
          {steps.length > 0 && <div className="grid gap-3 border-t border-line pt-4">
            <label className="grid gap-1.5"><span className="font-semibold">Name</span><input className="field" dir="auto" maxLength={80} value={name} placeholder="For example, Monthly report" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!wrong) save(); } }} /></label>
            <div className="flex flex-wrap gap-2"><button type="button" className="btn btn-sm" disabled={!!wrong} onClick={save}><Save />Save in this browser</button><button type="button" className="btn btn-sm" disabled={!!wrong} onClick={() => download(exportFlow({ name: name || 'workflow', steps }))}><Download />Save as a file</button><button type="button" className="btn btn-quiet btn-sm" onClick={() => { change([]); setName(''); setSecret(NONE); }}>Clear steps</button></div>
          </div>}
          <section aria-labelledby="wf-saved" className="grid gap-2 border-t border-line pt-4"><h3 id="wf-saved" className="text-base">Saved workflows</h3>
            {saved.length > 0 && <ul className="grid gap-1" data-testid="saved">{saved.map((f) => <li key={f.name} className="flex items-center gap-2"><button type="button" dir="auto" className="btn btn-quiet min-w-0 flex-1 justify-start text-left [overflow-wrap:anywhere]" onClick={() => pickFlow(f, true)}>{f.name}</button><button type="button" className="btn btn-quiet btn-icon" aria-label={`Delete ${f.name}`} onClick={() => keep(saved.filter((x) => x !== f))}><Trash2 /></button></li>)}</ul>}
            <p className="text-sm text-soft">Saved workflows stay in this browser, so other people who use it can see them. Passwords, pictures and files are never saved.</p>
            <input ref={pick} type="file" accept=".json,application/json" className="hidden" aria-label="Workflow file" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { pickFlow(await importFlow(f), true); } catch (x) { setOops(explain(x).message); } }} />
            <button type="button" className="btn btn-sm justify-self-start" onClick={() => pick.current?.click()}><FolderOpen />Open a workflow file</button>{oops && <p role="alert" className="text-bad">{oops}</p>}
          </section>
        </fieldset>
      </section>
      <section aria-labelledby="wf-files" className="grid min-w-0 content-start gap-4">
        <h2 id="wf-files" className="text-2xl">2. Files</h2>
        {files.length > 0 && <fieldset disabled={job.busy} className="min-w-0"><FileList files={files} setFiles={(f) => { setFiles(f); setStatus([]); if (job.error) reset(); }} order={!job.busy} buttons note={(_, i) => { const s = status[i]; return s ? <span data-testid="status" className={`flex items-start gap-1.5 text-sm ${s.state === 'bad' ? 'text-bad' : 'text-soft'}`}>{s.state === 'done' ? <Check className="mt-0.5 size-4 shrink-0" /> : s.state === 'busy' && job.busy ? <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none" /> : null}<span className="[overflow-wrap:anywhere]">{s.note}</span></span> : null; }} /></fieldset>}
        {!job.busy && <FileDrop compact={files.length > 0} exts={['pdf']} multiple onFiles={(f) => { setFiles([...files, ...f]); setStatus([]); if (job.error) reset(); }} />}
        <FileNotes files={files} />
        <Problem error={job.error} files={files} />
        {job.busy ? <Working at={job.at} label={job.label} onCancel={() => { reset(); setStatus([]); }} /> : <button className="btn btn-main min-h-12 text-base" disabled={!steps.length || !files.length || !!wrong || !!need}>Run {steps.length > 1 ? `all ${steps.length} steps` : 'the steps'}</button>}
        {!job.busy && <p className="text-soft" data-testid="need">{!steps.length ? 'Add at least one step.' : !files.length ? 'Choose your PDFs.' : wrong ? 'Fix the order of the steps first.' : need ?? ''}</p>}
        {!job.busy && files.length > 0 && <button type="button" className="btn btn-quiet btn-sm justify-self-start" onClick={startOver}>Start over</button>}
      </section>
    </form>
  );
}
