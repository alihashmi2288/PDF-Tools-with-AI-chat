'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { Mark, comparePdfs } from '@/lib/engine/compare';
import { FileDrop } from './FileDrop';
import { PageView, Problem, Working, useFiles, useJob, usePdf, useWidth } from './common';

type Diff = Awaited<ReturnType<typeof comparePdfs>>;
export default function CompareTool() {
  const [files, setFiles] = useFiles();
  const [a, b] = files;
  const job = useJob<Diff>();
  const { run, reset } = job;
  useEffect(() => { if (a && b) run(async () => (await import('@/lib/engine/compare')).comparePdfs(a, b)); else reset(); }, [a, b, run, reset]);
  const put = (i: number, f: File[]) => { const n = [...files]; if (f.length > 1) return setFiles(f.slice(0, 2)); n[i] = f[0]; setFiles(n); };
  if (!a || !b) return (
    <div className="grid gap-6 md:grid-cols-2">{['The earlier version', 'The newer version'].map((t, i) => (
      <section key={t}><h2 className="mb-3 text-lg">{t}</h2>{files[i] ? <div className="sheet lift grid min-h-72 place-items-center p-6 text-center"><div><p className="font-semibold [overflow-wrap:anywhere]">{files[i].name}</p><button className="btn btn-sm mt-3" onClick={() => { const n = [...files]; delete n[i]; setFiles(n); }}>Choose another</button></div></div> : <FileDrop exts={['pdf']} multiple={i === 0} label="Choose a file" onFiles={(f) => put(i, f)} />}</section>
    ))}</div>
  );
  if (job.busy) return <div className="sheet p-6"><Working at={0} label="Comparing every word" onCancel={() => setFiles([])} /></div>;
  if (job.error) return <div className="grid gap-4"><Problem error={job.error} files={files} /><button className="btn justify-self-start" onClick={() => setFiles([])}>Choose other files</button></div>;
  return job.result ? <View a={a} b={b} diff={job.result} onReset={() => setFiles([])} onSwap={() => setFiles([b, a])} /> : null;
}

function View({ a, b, diff, onReset, onSwap }: { a: File; b: File; diff: Diff; onReset: () => void; onSwap: () => void }) {
  const { changes, marksA, marksB } = diff;
  const [at, setAt] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const go = (i: number) => {
    setAt(i);
    for (const [side, page] of [['a', changes[i].pageA], ['b', changes[i].pageB]] as const) {
      const pane = root.current?.querySelector<HTMLElement>(`[data-side=${side}]`), pg = pane?.querySelector<HTMLElement>(`[data-page="${page}"]`);
      if (!pane || !pg) continue;
      const m = (side === 'a' ? marksA : marksB).find((x) => x.change === i);
      pane.scrollTo({ top: pg.offsetTop + (m ? m.y * pg.offsetHeight : 0) - pane.clientHeight / 3, behavior: 'smooth' });
    }
    root.current?.querySelector(`#c-${i}`)?.scrollIntoView({ block: 'nearest' });
  };
  const pane = (side: 'a' | 'b', file: File, marks: Mark[]) => <Pane side={side} file={file} marks={marks} at={at} onPick={go} />;
  return (
    <div ref={root} className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="text-xl font-bold">{changes.length ? <><span className="hl">{changes.length}</span> change{changes.length === 1 ? '' : 's'} in the text</> : diff.noText ? 'Nothing to compare' : 'The text is identical'}</p>
        {changes.length > 0 && <><button className="btn btn-sm" onClick={() => go(at === null ? changes.length - 1 : (at + changes.length - 1) % changes.length)}><ArrowUp />Previous</button><button className="btn btn-sm" onClick={() => go(at === null ? 0 : (at + 1) % changes.length)}><ArrowDown />Next</button></>}
        <span className="ml-auto flex gap-2"><button className="btn btn-sm btn-quiet" onClick={onSwap}>Swap sides</button><button className="btn btn-sm btn-quiet" onClick={onReset}>Compare others</button></span>
      </div>
      {diff.noText && <p className="note">One of these files has no selectable text, probably because it’s a scan. Run OCR on it first.</p>}
      <div className="grid gap-4 md:grid-cols-2">{pane('a', a, marksA)}{pane('b', b, marksB)}</div>
      {changes.length > 0 && <ol className="sheet max-h-96 divide-y divide-line overflow-y-auto" data-testid="changes">{changes.slice(0, 500).map((c, i) => (
        <li key={c.id} id={`c-${i}`}><button className={`grid w-full gap-1 p-3 text-left hover:bg-well sm:grid-cols-[6rem_1fr] ${at === i ? 'bg-blue-wash' : ''}`} onClick={() => go(i)}>
          <span className="text-soft">Page {c.pageB + 1}</span>
          <span className="[overflow-wrap:anywhere]" dir="auto">{c.removed && <del className="rounded-sm bg-red-200 px-1 text-red-950">{cut(c.removed)}</del>} {c.added && <ins className="rounded-sm bg-green-200 px-1 text-green-950 no-underline">{cut(c.added)}</ins>}</span>
        </button></li>))}</ol>}
    </div>
  );
}
const cut = (s: string) => (s.length > 400 ? `${s.slice(0, 400)}…` : s);

function Pane({ side, file, marks, at, onPick }: { side: 'a' | 'b'; file: File; marks: Mark[]; at: number | null; onPick: (i: number) => void }) {
  const { pdf } = usePdf(file);
  const [ref, w] = useWidth<HTMLDivElement>();
  return (
    <section className="min-w-0"><h2 className="mb-2 truncate text-base">{side === 'a' ? 'Earlier' : 'Newer'}: {file.name}</h2>
      <div data-side={side} tabIndex={0} aria-label={side === 'a' ? 'Earlier version' : 'Newer version'} className="relative h-[70dvh] overflow-y-auto rounded-md border border-line bg-well p-2"><div ref={ref} className="grid gap-3">
        {pdf && w > 0 && Array.from({ length: pdf.numPages }, (_, i) => (
          <PageView key={i} pdf={pdf} index={i} width={w}>{marks.filter((m) => m.page === i).map((m, k) => <span key={k} data-testid={`mark-${side}`} onClick={() => onPick(m.change)} className="absolute cursor-pointer" style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.w * 100}%`, height: `${m.h * 100}%`, background: side === 'a' ? 'rgb(220 38 38 / .28)' : 'rgb(22 163 74 / .28)', outline: at === m.change ? '2px solid #14181f' : undefined }} />)}</PageView>
        ))}</div></div>
    </section>
  );
}
