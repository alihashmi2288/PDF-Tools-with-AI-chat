'use client';
import { useEffect, useMemo, useState } from 'react';
import { ArrowDownUp } from 'lucide-react';
import { baseName, pdfBlob } from '@/lib/engine/basics';
import type { MixOpts } from '@/lib/engine/parts';
import type { Result } from '@/lib/specs';
import { FileNotes, FileSlot, Problem, Results, Thumb, Working, useFiles, useJob, usePdf } from './common';

export default function MixTool({ slug }: { slug: string }) {
  const [files, setFiles] = useFiles(), [a, b] = files, A = usePdf(a), B = usePdf(b), na = A.pdf?.numPages ?? 0, nb = B.pdf?.numPages ?? 0;
  const [o, setO] = useState<MixOpts>({ a: 1, b: 1, reverseB: false, rest: 'add' }), [mod, setMod] = useState<typeof import('@/lib/engine/parts') | null>(null), [all, setAll] = useState(false);
  const job = useJob<Result>(), { reset } = job;
  useEffect(() => { if (a && b) import('@/lib/engine/parts').then(setMod); }, [a, b]);
  const put = (i: number, f?: File) => { reset(); const n = [...files]; if (f) n[i] = f; else delete n[i]; setFiles(n); };
  const order = useMemo(() => (mod && na && nb ? mod.mixOrder(na, nb, o) : []), [mod, na, nb, o]);
  const left = na + nb - order.length, turns = [Math.ceil(na / o.a), Math.ceil(nb / o.b)], uneven = na > 0 && nb > 0 && turns[0] !== turns[1];
  const startOver = () => { reset(); setFiles([]); setO({ a: 1, b: 1, reverseB: false, rest: 'add' }); };
  if (job.result) return <Results result={job.result} slug={slug} onBack={reset} onReset={startOver} />;
  const go = () => job.run(async (p) => {
    p(0.2, 'Mixing the pages');
    const [{ loadPdf }, m] = await Promise.all([import('@/lib/engine/core'), import('@/lib/engine/parts')]);
    return { outputs: [{ name: `${baseName(a.name)}-mixed.pdf`, blob: pdfBlob(await m.assembleLinked([await loadPdf(a), await loadPdf(b)], order)) }], message: `${order.length} pages, taken in turn from both files.`, next: ['ocr', 'compress'] };
  });
  const count = (key: 'a' | 'b', name: string) => <label className="grid gap-1.5"><span className="font-semibold">Pages at a time from the {name}</span><input type="number" min={1} max={500} className="field" value={o[key]} onChange={(e) => { const v = Math.floor(Number(e.target.value)); if (v >= 1 && v <= 500) setO({ ...o, [key]: v }); }} /></label>;
  const shown = all ? order : order.slice(0, 60);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid min-w-0 content-start gap-5">
        <div className="grid gap-5 sm:grid-cols-2"><FileSlot title="First file, such as the fronts" file={a} onFile={(f) => put(0, f)} onClear={() => put(0)} /><FileSlot title="Second file, such as the backs" file={b} onFile={(f) => put(1, f)} onClear={() => put(1)} /></div>
        <Problem error={A.error ?? B.error} files={[A.error ? a : b].filter(Boolean)} />
        {order.length > 0 && <section aria-label="Final order"><h2 className="mb-3 text-lg">Final order</h2>
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-3" data-testid="order">{shown.map((p, i) => <li key={`${p.src}-${p.index}`} className="sheet p-2 text-center text-sm"><div className="aspect-square overflow-hidden rounded-sm bg-well"><Thumb pdf={p.src ? B.pdf : A.pdf} index={p.index} size={160} /></div><span className="mt-1 block font-semibold tabular-nums">{i + 1}</span><span className={`block rounded-sm ${p.src ? 'bg-mark/40' : 'bg-well'}`}>{p.src ? 'Second' : 'First'}, page {p.index + 1}</span></li>)}</ol>
          {shown.length < order.length && <button className="btn btn-sm mt-3" onClick={() => setAll(true)}>Show all {order.length} pages</button>}</section>}
      </div>
      <div className="sheet grid content-start gap-5 self-start p-5 lg:sticky lg:top-20">
        <label className="flex items-start gap-3"><input type="checkbox" className="mt-1" checked={o.reverseB} onChange={(e) => setO({ ...o, reverseB: e.target.checked })} /><span>Reverse the second file<span className="block text-sm text-soft">For backs that were scanned from last to first.</span></span></label>
        {count('a', 'first file')}{count('b', 'second file')}
        <button className="btn btn-sm justify-self-start" disabled={!a && !b} onClick={() => { reset(); const n: File[] = []; if (b) n[0] = b; if (a) n[1] = a; setFiles(n); }}><ArrowDownUp />Swap the files</button>
        {uneven && <div className="note grid gap-2" role="status" data-testid="uneven"><p>The first file has {na} page{na === 1 ? '' : 's'} and the second has {nb}, so they don’t pair up.</p><fieldset><legend className="mb-1.5 font-semibold">The pages left over</legend><div className="seg">{([['add', 'Add at the end'], ['stop', 'Leave out']] as const).map(([v, n]) => <label key={v}><input type="radio" name="rest" checked={o.rest === v} onChange={() => setO({ ...o, rest: v })} /><span>{n}</span></label>)}</div></fieldset>{o.rest === 'stop' && left > 0 && <p>{left} page{left === 1 ? '' : 's'} will be left out.</p>}</div>}
        <FileNotes files={files.filter(Boolean)} />
        <Problem error={job.error} files={files.filter(Boolean)} />
        {job.busy ? <Working at={job.at} label={job.label} onCancel={reset} /> : <button className="btn btn-main min-h-12 text-base" disabled={!order.length} onClick={go}>Mix the pages</button>}
      </div>
    </div>
  );
}
