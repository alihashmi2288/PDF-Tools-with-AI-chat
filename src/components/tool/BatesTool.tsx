'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { UserError, pdfBlob } from '@/lib/engine/basics';
import type { BatesJob } from '@/lib/engine/bates';
import type { Field, Opts, Result } from '@/lib/specs';
import { readSaved, writeSaved } from '@/lib/saved';
import { useApp } from '@/components/shell/Providers';
import { FieldInput } from './SimpleTool';
import { FileDrop } from './FileDrop';
import { FileList } from './FileList';
import { FileNotes, Problem, ResultPreview, Results, Working, useFiles, useJob } from './common';

const DEFAULTS: BatesJob = { prefix: 'ABC', suffix: '', start: 1, digits: 6, restart: false, position: 'bottom-right', size: 10, color: '#000000', margin: 10, second: '', secondPosition: 'bottom-left', space: false, merge: false, rangeInName: false };
const NUMBER: Field[] = [
  { key: 'prefix', type: 'text', label: 'Prefix', placeholder: 'ABC' }, { key: 'suffix', type: 'text', label: 'Suffix', placeholder: 'Nothing' },
  { key: 'start', type: 'number', label: 'Start number', min: 0, max: 999_999_999 }, { key: 'digits', type: 'number', label: 'Digits', min: 1, max: 12 },
];
const LOOK: Field[] = [
  { key: 'position', type: 'grid9', label: 'Position of the number' },
  { key: 'size', type: 'range', label: 'Size', min: 6, max: 24, unit: ' pt' }, { key: 'margin', type: 'range', label: 'Distance from the edge', min: 3, max: 30, unit: ' mm' }, { key: 'color', type: 'color', label: 'Colour' },
  { key: 'second', type: 'text', label: 'Second line of text', placeholder: 'For example, CONFIDENTIAL' }, { key: 'secondPosition', type: 'grid9', label: 'Position of the second line', show: (o) => !!o.second.trim() },
  { key: 'space', type: 'check', label: 'Add white space for the numbers', help: 'Makes every page a little taller, so numbers can’t cover what’s there. The page itself isn’t shrunk.' },
];
const SAVE: Field[] = [
  { key: 'restart', type: 'check', label: 'Start again for each file', help: 'Off, so the number runs on from one file to the next.' },
  { key: 'merge', type: 'check', label: 'Join everything into one PDF' }, { key: 'rangeInName', type: 'check', label: 'Put the numbers in the file names' },
];
/** Only these are remembered, and only in the form the page itself could have made. */
const clean = (v: unknown): Partial<BatesJob> => Object.fromEntries(Object.entries(DEFAULTS).filter(([k, d]) => typeof (v as Opts | null)?.[k] === typeof d).map(([k]) => [k, (v as Opts)[k]]));

type Counted = { pages: number } | { error: UserError };
const engine = () => import('@/lib/engine/bates');

export default function BatesTool() {
  const { toast } = useApp();
  const [files, setFiles] = useFiles(), [counts, setCounts] = useState<Map<File, Counted>>(new Map());
  const [o, setO] = useState<BatesJob>(DEFAULTS), [saved, setSaved] = useState(false), [carried, setCarried] = useState<number | null>(null), [mod, setMod] = useState<Awaited<ReturnType<typeof engine>> | null>(null);
  const [look, setLook] = useState<File | null>(null), [end, setEnd] = useState<'first' | 'last'>('first');
  const job = useJob<Result & { upNext: number; upNextLabel: string }>(), { reset } = job;
  useEffect(() => { const s = readSaved<Opts>('bates'); if (s) { const x = { ...DEFAULTS, ...clean(s) }; setO(x); setSaved(true); setCarried(x.start > 1 ? x.start : null); } }, []);
  const change = (p: Opts) => { setO((x) => ({ ...x, ...p })); if (job.error) reset(); };

  // Every file is opened as it is added, so a bad one is known before anything is numbered.
  const seen = useRef(new Set<File>());
  useEffect(() => {
    if (!files.length) return;
    let live = true;
    (async () => {
      const m = await engine(); if (!live) return; setMod(m);
      for (const f of files) if (!seen.current.has(f)) { seen.current.add(f); const r = await m.countPages(f); setCounts((c) => new Map(c).set(f, r)); }
    })();
    return () => { live = false; };
  }, [files]);

  const known = files.map((f) => counts.get(f)), pages = known.map((c) => (c && 'pages' in c ? c.pages : 0)), bad = files.filter((_, i) => known[i] && 'error' in known[i]!), ready = !!mod && known.every(Boolean);
  const plan = useMemo(() => (mod && ready && !bad.length ? mod.batesPlan(pages, o) : null), [mod, ready, bad.length, pages.join(), o]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = look && files.includes(look) ? look : files[0], at = files.indexOf(shown), span = plan?.spans[at];
  const startOver = () => { if (job.result) { const n = job.result.upNext; change({ start: n }); setCarried(n > 1 ? n : null); } reset(); setFiles([]); setCounts(new Map()); seen.current.clear(); };

  if (!files.length) return <FileDrop exts={['pdf']} multiple onFiles={setFiles} />;
  if (job.result) {
    const r = job.result;
    return <Results result={r} slug="bates-numbering" onBack={reset} onReset={startOver}>
      <div className="note grid gap-2"><p><span className="font-semibold">Next number: <span data-testid="next">{r.upNextLabel}</span></span></p>
        <p>These settings are remembered in this browser, so you can carry on from here later. File names aren’t.</p></div>
    </Results>;
  }

  const go = () => job.run(async (p) => {
    const m = await engine(), r = await m.runBates(files, o, p);
    setSaved(writeSaved('bates', { ...o, start: r.next })); // the next visit carries on from here
    const { missingNote } = await import('@/lib/engine/core');
    return { outputs: r.outputs, message: `${r.total} page${r.total === 1 ? '' : 's'} numbered, ${r.from} to ${r.to}.`, warn: missingNote(r.missing), upNext: r.next, upNextLabel: m.batesLabel(r.next, o) };
  });
  const fields = (list: Field[]) => list.filter((f) => !f.show || f.show(o)).map((f) => <FieldInput key={f.key} field={f} opts={o} change={change} />);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid min-w-0 content-start gap-4">
        <FileList files={files} setFiles={setFiles} order buttons note={(f, i) => {
          const c = counts.get(f);
          return <span className="block text-sm" data-testid="range">{!c ? <span className="text-soft">Opening</span> : 'error' in c ? <span className="text-bad">{c.error.message}</span> : plan ? <span className="tabular-nums [overflow-wrap:anywhere]">{plan.spans[i].from} to {plan.spans[i].to}</span> : null}</span>;
        }} />
        <FileDrop compact exts={['pdf']} multiple onFiles={(f) => setFiles([...files, ...f])} />
        {plan && span && <section aria-label="Preview" className="grid gap-3">
          <div className="flex flex-wrap items-end gap-3">
            {files.length > 1 && <label className="grid min-w-0 flex-1 gap-1"><span className="font-semibold">Preview of</span><select className="field" value={at} onChange={(e) => setLook(files[Number(e.target.value)])}>{files.map((f, i) => <option key={i} value={i}>{f.name}</option>)}</select></label>}
            <fieldset className="shrink-0"><legend className="sr-only">Page to preview</legend><div className="seg">{(['first', 'last'] as const).map((x) => <label key={x}><input type="radio" name="end" checked={end === x} onChange={() => setEnd(x)} /><span>{x === 'first' ? 'First page' : 'Last page'}</span></label>)}</div></fieldset>
          </div>
          <ResultPreview deps={[shown, end, span.first, o]} caption={<>{end === 'first' ? 'First' : 'Last'} page of {shown.name}, numbered {end === 'first' ? span.from : span.to}</>} make={async () => {
            const [{ assemble }, { loadPdf }] = await Promise.all([import('@/lib/engine/pages'), import('@/lib/engine/core')]), doc = await loadPdf(shown), index = end === 'first' ? 0 : doc.getPageCount() - 1;
            return { blob: pdfBlob((await mod!.stampBates(await assemble([doc], [{ src: 0, index }]), end === 'first' ? span.first : span.last, o)).bytes) };
          }} />
        </section>}
      </div>
      <div className="sheet grid content-start gap-5 self-start p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
        <div className="grid grid-cols-2 gap-3">{fields(NUMBER)}</div>
        {carried !== null && carried === o.start && <p className="-mt-2 text-sm text-soft">Carrying on from the last time you used this. <button className="underline" onClick={() => { change({ start: 1 }); setCarried(null); }}>Start at 1</button></p>}
        {fields(LOOK)}
        <div className="grid gap-3 border-t border-line pt-5">{fields(SAVE)}</div>
        <FileNotes files={files} />
        {bad.length > 0 && <p role="alert" className="note">{bad.length === 1 ? `“${bad[0].name}” can’t be opened.` : `${bad.length} files can’t be opened.`} Remove or fix {bad.length === 1 ? 'it' : 'them'} first. Numbering the rest now would leave a gap.</p>}
        {plan && <p data-testid="plan" className="[overflow-wrap:anywhere]">{plan.total} page{plan.total === 1 ? '' : 's'}: <span className="font-semibold tabular-nums">{o.restart && files.length > 1 ? `each file starts at ${plan.spans[0].from}` : `${plan.spans[0].from} to ${plan.spans.at(-1)!.to}`}</span></p>}
        {plan?.tooLong && <p role="alert" className="note">These numbers need more than {o.digits} digit{o.digits === 1 ? '' : 's'}, so the longest ones won’t line up with the rest. Choose more digits to keep them all the same length.</p>}
        <Problem error={job.error} files={bad.length ? bad : files} />
        {job.busy ? <Working at={job.at} label={job.label} onCancel={reset} /> : <button className="btn btn-main min-h-12 text-base" disabled={!plan} onClick={go}>{ready || !files.length ? 'Add Bates numbers' : 'Opening the files'}</button>}
        {!job.busy && <div className="flex flex-wrap gap-2"><button className="btn btn-quiet btn-sm" onClick={startOver}>Start over</button>
          {saved && <button className="btn btn-quiet btn-sm" onClick={() => { writeSaved('bates', null); setSaved(false); setO(DEFAULTS); toast('Saved settings cleared.'); }}>Clear saved settings</button>}</div>}
      </div>
    </div>
  );
}
