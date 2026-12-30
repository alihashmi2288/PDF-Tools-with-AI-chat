'use client';
import { useEffect, useRef, useState } from 'react';
import { baseName } from '@/lib/engine/basics';
import type { PageLetters } from '@/lib/engine/letters';
import type { Part, TextRule } from '@/lib/engine/parts';
import type { Result } from '@/lib/specs';
import { AreaPage, type Area } from './AreaPage';
import { FileDrop } from './FileDrop';
import { FileBar, FileNotes, Opening, Pager, Problem, Results, Thumb, Working, useFiles, useJob, usePdf, useWidth } from './common';

const engine = () => import('@/lib/engine/parts');
const START: TextRule = { mode: 'find', phrase: '', caps: false, whole: true, area: null, names: 'number' };
export default function TextSplitTool({ slug }: { slug: string }) {
  const [files, setFiles] = useFiles(), file = files[0], { pdf, error } = usePdf(file), n = pdf?.numPages ?? 0;
  const [r, setR] = useState<TextRule>(START), [area, setArea] = useState<Area | null>(null), [limit, setLimit] = useState(false), [at, setAt] = useState(0), [plan, setPlan] = useState<Part[] | null>(null), [hits, setHits] = useState(0), [seen, setSeen] = useState('');
  const letters = useRef<Promise<PageLetters[]> | null>(null), [ref, avail] = useWidth<HTMLDivElement>();
  const look = useJob<{ parts: Part[]; hits: number }>(), job = useJob<Result>(), { reset } = job;
  useEffect(() => { letters.current = null; setR(START); setArea(null); setLimit(false); setAt(0); setPlan(null); setSeen(''); }, [file]);
  const uses = r.mode === 'change' || limit;
  const { result: found, reset: clear } = look;
  useEffect(() => { if (found) { setPlan(found.parts); setHits(found.hits); clear(); } }, [found, clear]);
  // Shows the words the box is over, so it can be placed exactly.
  useEffect(() => {
    setSeen('');
    if (!uses || !area || !file) return;
    let live = true;
    const t = setTimeout(async () => { const [{ readLetters }, m] = await Promise.all([import('@/lib/engine/letters'), engine()]); const p = letters.current ? (await letters.current)[at] : (await readLetters(file, undefined, new Set([at])))[at]; if (live) setSeen(m.linesOf(p, area).join(' ') || '–'); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [uses, area, at, file]);

  const startOver = () => { reset(); clear(); setFiles([]); };
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (job.result) return <Results result={job.result} slug={slug} onBack={reset} onReset={startOver} />;
  if (error) return <div className="grid gap-4"><Problem error={error} files={files} /><FileDrop exts={['pdf']} onFiles={setFiles} /></div>;
  const find = () => look.run(async (p) => {
    const [{ readLetters }, m, { NO_TEXT }] = await Promise.all([import('@/lib/engine/letters'), engine(), import('@/lib/engine/layout')]);
    letters.current ??= readLetters(file, p);
    let all: PageLetters[]; try { all = await letters.current; } catch (e) { letters.current = null; throw e; }
    if (!all.some((x) => x.letters.length)) throw NO_TEXT();
    const got = m.textPlan(all, { ...r, area: uses ? area : null }, baseName(file.name));
    if (!got.hits) { const { UserError } = await import('@/lib/engine/basics'); throw new UserError(r.mode === 'find' ? `“${r.phrase.trim()}” wasn’t found on any page${uses && area ? ' inside the box' : ''}. Check the spelling, or the options below it.` : 'There’s no text inside the box on any page. Move it over the text to watch.'); }
    return got;
  });
  const save = () => job.run(async (p) => { const outputs = await (await engine()).savePartsOf(file, plan!, p); return { outputs, message: `Split into ${outputs.length} file${outputs.length === 1 ? '' : 's'}.` }; });
  const set = (x: Partial<TextRule>) => { setR({ ...r, ...x }); look.reset(); };

  if (plan) {
    const end = (i: number) => (plan[i + 1]?.start ?? n) - 1, cut = (start: number) => setPlan([...plan, { start, name: `${baseName(file.name)}-page-${start + 1}` }].sort((a, b) => a.start - b.start));
    return (
      <div className="grid gap-4"><FileBar file={file} onReset={startOver}><button className="btn btn-sm" onClick={() => { setPlan(null); reset(); }}>Change what to look for</button></FileBar>
        <p className="note" data-testid="plan"><span className="font-semibold">{plan.length} file{plan.length === 1 ? '' : 's'}</span> from {n} pages. {r.mode === 'find' ? `The text was found on ${hits} page${hits === 1 ? '' : 's'}.` : ''} Check them below. You can rename a file, join it to the one above, or start a new file at any page.</p>
        <FileNotes files={files} />
        <ol className="grid gap-3">{plan.map((p, i) => (
          <li key={p.start} className="sheet grid gap-3 p-4" data-testid="part"><div className="flex flex-wrap items-end gap-3"><label className="grid min-w-48 flex-1 gap-1"><span className="text-sm text-soft">File {i + 1}, {end(i) === p.start ? `page ${p.start + 1}` : `pages ${p.start + 1} to ${end(i) + 1}`}</span><input dir="auto" aria-label={`Name of file ${i + 1}`} className="field" value={p.name} onChange={(e) => setPlan(plan.map((q, k) => (k === i ? { ...q, name: e.target.value } : q)))} /></label>{i > 0 && <button className="btn btn-sm" onClick={() => setPlan(plan.filter((_, k) => k !== i))}>Join to the file above</button>}</div>
            <Pages pdf={pdf} from={p.start} to={end(i)} cut={cut} /></li>))}</ol>
        <Problem error={job.error} files={files} />
        <div className="sticky bottom-3 z-10">{job.busy ? <div className="sheet lift p-4"><Working at={job.at} label={job.label} onCancel={reset} /></div> : <button className="btn btn-main lift min-h-12 text-base" onClick={save}>Split into {plan.length} file{plan.length === 1 ? '' : 's'}</button>}</div>
      </div>
    );
  }
  const side = (label: string, key: keyof Area) => <label className="grid gap-1"><span className="text-sm">{label} (%)</span><input type="number" min={0} max={100} className="field !min-h-10" value={Math.round((area?.[key] ?? 0) * 100)} onChange={(e) => { const v = Math.min(1, Math.max(0, Number(e.target.value) / 100)), a = { ...(area ?? { x: 0.5, y: 0.05, w: 0.4, h: 0.1 }), [key]: v }; setArea({ x: Math.min(a.x, 0.99), y: Math.min(a.y, 0.99), w: Math.max(0.01, Math.min(a.w, 1 - a.x)), h: Math.max(0.01, Math.min(a.h, 1 - a.y)) }); }} /></label>;
  return (
    <div><FileBar file={file} onReset={startOver} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="order-last grid min-w-0 content-start gap-3 lg:order-first">
          {n > 1 && <Pager at={at} count={n} set={setAt} />}
          <div ref={ref}>{!pdf && <Opening />}{pdf && avail > 0 && <AreaPage key={at} pdf={pdf} at={at} width={Math.min(avail, 700)} b={uses ? area : null} setB={(a) => { if (uses) setArea(a); }} dim={false} />}</div>
        </div>
        <div className="sheet grid content-start gap-5 self-start p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
          <fieldset><legend className="mb-1.5 font-semibold">Start a new file</legend><div className="seg">{([['find', 'At certain words'], ['change', 'When text changes']] as const).map(([v, t]) => <label key={v}><input type="radio" name="mode" checked={r.mode === v} onChange={() => set({ mode: v })} /><span>{t}</span></label>)}</div></fieldset>
          {r.mode === 'find' && <>
            <label className="grid gap-1.5"><span className="font-semibold">Words on the first page of each file</span><input dir="auto" className="field" placeholder="For example, Invoice No" value={r.phrase} onChange={(e) => set({ phrase: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && r.phrase.trim()) find(); }} /></label>
            <label className="flex items-center gap-3"><input type="checkbox" checked={r.caps} onChange={(e) => set({ caps: e.target.checked })} />Match capital letters</label>
            <label className="flex items-center gap-3"><input type="checkbox" checked={r.whole} onChange={(e) => set({ whole: e.target.checked })} />Whole words only</label>
            <label className="flex items-center gap-3"><input type="checkbox" checked={limit} onChange={(e) => { setLimit(e.target.checked); look.reset(); }} />Only look in one part of the page</label>
          </>}
          {uses && <div className="grid gap-3"><p className="text-soft">{r.mode === 'change' ? 'Drag a box on the page around the text to watch, such as a customer number. Each time it changes, a new file starts.' : 'Drag a box on the page around the part to look in.'}</p>
            <div className="grid grid-cols-2 gap-2">{side('Left', 'x')}{side('Top', 'y')}{side('Width', 'w')}{side('Height', 'h')}</div>
            {area && <p className="[overflow-wrap:anywhere]" data-testid="seen"><span className="font-semibold">In the box on this page: </span><span dir="auto">{seen}</span></p>}</div>}
          <fieldset><legend className="mb-1.5 font-semibold">Name the files</legend><div className="seg">{([['number', 'With numbers'], ['text', 'From the text']] as const).map(([v, t]) => <label key={v}><input type="radio" name="names" checked={r.names === v} onChange={() => set({ names: v })} /><span>{t}</span></label>)}</div>{r.names === 'text' && <p className="mt-1.5 text-sm text-soft">{r.mode === 'find' ? 'Uses the words you typed and what comes straight after them, such as “Invoice No 1042”.' : 'Uses the text inside the box.'}</p>}</fieldset>
          <Problem error={look.error} files={files} />
          {look.busy ? <Working at={look.at} label={look.label} onCancel={() => { letters.current = null; look.reset(); }} /> : <button className="btn btn-main min-h-12 text-base" disabled={!pdf || (r.mode === 'find' ? !r.phrase.trim() : !area)} onClick={find}>Show the files</button>}
        </div>
      </div>
    </div>
  );
}

function Pages({ pdf, from, to, cut }: { pdf: ReturnType<typeof usePdf>['pdf']; from: number; to: number; cut: (page: number) => void }) {
  const [all, setAll] = useState(false), count = to - from + 1, shown = all ? count : Math.min(count, 8);
  return <div><ul className="flex flex-wrap gap-2">{Array.from({ length: shown }, (_, i) => from + i).map((p) => <li key={p} className="w-24 text-center text-sm"><div className="aspect-square rounded-sm bg-well p-1"><Thumb pdf={pdf} index={p} size={160} /></div><span className="tabular-nums">{p + 1}</span>{p > from && <button className="block w-full underline" aria-label={`Start a new file at page ${p + 1}`} onClick={() => cut(p)}>New file</button>}</li>)}</ul>{shown < count && <button className="btn btn-sm mt-2" onClick={() => setAll(true)}>Show {count - shown} more page{count - shown === 1 ? '' : 's'}</button>}</div>;
}
