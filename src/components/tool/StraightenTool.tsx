'use client';
import { useEffect, useRef, useState } from 'react';
import { baseName, pdfBlob } from '@/lib/engine/basics';
import type { Result } from '@/lib/specs';
import { FileDrop } from './FileDrop';
import { FileBar, FileNotes, Opening, PageView, Pager, Problem, Results, Thumb, Working, useFiles, useJob, usePdf, useWidth } from './common';

/** What was found on a page: a number of degrees, null when it can't be told, and nothing yet when undefined. */
type Found = (number | null | undefined)[];
const say = (a: number) => (Math.abs(a) < 0.05 ? 'No turn' : `${Math.abs(a).toFixed(1)}° ${a > 0 ? 'to the right' : 'to the left'}`);
export default function StraightenTool({ slug }: { slug: string }) {
  const [files, setFiles] = useFiles(), file = files[0], { pdf, error } = usePdf(file), n = pdf?.numPages ?? 0;
  const [found, setFound] = useState<Found>([]), [own, setOwn] = useState<Record<number, number>>({}), [at, setAt] = useState(0), [grid, setGrid] = useState(true), [all, setAll] = useState(false);
  const [ref, w] = useWidth<HTMLDivElement>(), chose = useRef(false);
  const look = useJob<boolean>(), job = useJob<Result>(), { reset } = job, { run: runLook, reset: stopLook } = look;
  useEffect(() => {
    setFound([]); setOwn({}); setAt(0); setAll(false); chose.current = false; stopLook();
    if (!file || !pdf) return;
    let live = true;
    runLook(async (p) => {
      const { findTilt } = await import('@/lib/engine/tilt');
      await findTilt(file, (v, l) => { if (!live) throw new Error('stopped'); p(v, l); }, (i, a) => { if (!live) return; setFound((f) => { const g = [...f]; g[i] = a; return g; }); if (a && !chose.current) { chose.current = true; setAt(i); } });
      return true;
    });
    return () => { live = false; };
  }, [file, pdf, runLook, stopLook]);
  const startOver = () => { reset(); setFiles([]); };
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (job.result) return <Results result={job.result} slug={slug} onBack={reset} onReset={startOver} />;
  if (error) return <div className="grid gap-4"><Problem error={error} files={files} /><FileDrop exts={['pdf']} onFiles={setFiles} /></div>;
  const angle = (i: number) => own[i] ?? found[i] ?? 0, turned = Array.from({ length: n }, (_, i) => i).filter((i) => Math.abs(angle(i)) >= 0.05), unsure = found.flatMap((a, i) => (a === null && !(i in own) ? [i] : []));
  const set = (v: number) => { if (Number.isFinite(v)) setOwn({ ...own, [at]: Math.min(15, Math.max(-15, Math.round(v * 10) / 10)) }); };
  const note = (i: number) => (i in own ? `Set by you: ${say(own[i]).toLowerCase()}` : found[i] === undefined ? 'Not checked yet' : found[i] === null ? 'Not clear, left alone' : found[i] === 0 ? 'Already straight' : say(found[i]!));
  const save = () => job.run(async (p) => {
    p(0.3, 'Turning the pages');
    const r = await (await import('@/lib/engine/tilt')).straighten(file, new Map(turned.map((i) => [i, angle(i)])));
    return { outputs: [{ name: `${baseName(file.name)}-straight.pdf`, blob: pdfBlob(r.bytes) }], message: `${r.turned} of ${n} page${n === 1 ? '' : 's'} straightened. The others weren’t changed.`, next: ['ocr', 'crop', 'compress'] };
  });
  const half = w > 640 ? (w - 16) / 2 : w, a = angle(at), shown = all ? n : Math.min(n, 60);
  const lines = grid && <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgb(36_85_230/.35)_1px,transparent_1px)] bg-[length:100%_6%]" />;
  return (
    <div><FileBar file={file} onReset={startOver} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 content-start gap-4">
          {n > 1 && <Pager at={at} count={n} set={setAt} />}
          <div ref={ref} className="grid min-w-0 gap-4 sm:grid-cols-2">{!pdf && <Opening />}{pdf && w > 0 && <>
            <figure><figcaption className="mb-1.5 font-semibold">Before</figcaption><div className="overflow-hidden"><PageView key={at} pdf={pdf} index={at} width={half}>{lines}</PageView></div></figure>
            <figure><figcaption className="mb-1.5 font-semibold">After</figcaption><div className="relative overflow-hidden bg-white shadow-[0_0_0_1px_var(--line)]" data-testid="after"><div style={{ transform: `rotate(${a}deg)` }}><PageView key={at} pdf={pdf} index={at} width={half} className="!shadow-none" /></div>{lines}</div></figure></>}</div>
          {n > 1 && <section aria-label="Pages"><ol className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3">{Array.from({ length: shown }, (_, i) => <li key={i}><button aria-current={i === at} onClick={() => setAt(i)} className={`sheet w-full p-2 text-center text-sm ${i === at ? 'outline-2 outline-[#2455e6]' : ''}`}><span className="block aspect-square"><Thumb pdf={pdf} index={i} size={160} style={{ transform: `rotate(${angle(i)}deg)` }} /></span><span className="mt-1 block font-semibold tabular-nums">{i + 1}</span><span data-testid="note" className="block text-soft">{note(i)}</span></button></li>)}</ol>{shown < n && <button className="btn btn-sm mt-3" onClick={() => setAll(true)}>Show all {n} pages</button>}</section>}
        </div>
        <div className="sheet grid content-start gap-5 self-start p-5 lg:sticky lg:top-20">
          {look.busy && <Working at={look.at} label={look.label} onCancel={stopLook} />}<Problem error={look.error} files={files} />
          <div className="grid gap-1.5"><label htmlFor="turn" className="flex justify-between"><span className="font-semibold">Turn page {at + 1}</span><span className="tabular-nums text-soft" data-testid="turn">{say(a)}</span></label>
            <input id="turn" type="range" min={-15} max={15} step={0.1} value={a} onChange={(e) => set(Number(e.target.value))} />
            <div className="flex items-center gap-2"><button className="btn btn-sm" aria-label="A little to the left" onClick={() => set(a - 0.1)}>−0.1°</button><button className="btn btn-sm" aria-label="A little to the right" onClick={() => set(a + 0.1)}>+0.1°</button><button className="btn btn-sm" disabled={!a} onClick={() => set(0)}>Leave as it is</button></div>
            <p className="text-sm text-soft">{note(at)}</p></div>
          <label className="flex items-center gap-3"><input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />Show guide lines</label>
          {!look.busy && found.length > 0 && <p data-testid="plan"><span className="font-semibold">{turned.length} of {n} page{n === 1 ? '' : 's'}</span> will be turned.{unsure.length > 0 && ` The angle of ${unsure.length === 1 ? `page ${unsure[0] + 1}` : `${unsure.length} pages`} wasn’t clear, so ${unsure.length === 1 ? 'it’s' : 'they’re'} left alone. You can turn ${unsure.length === 1 ? 'it' : 'them'} yourself.`}</p>}
          <FileNotes files={files} /><Problem error={job.error} files={files} />
          {job.busy ? <Working at={job.at} label={job.label} onCancel={reset} /> : <button className="btn btn-main min-h-12 text-base" disabled={look.busy || !turned.length} onClick={save}>Straighten {turned.length || ''} page{turned.length === 1 ? '' : 's'}</button>}
        </div>
      </div>
    </div>
  );
}
