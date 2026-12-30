'use client';
import { useEffect, useState } from 'react';
import { baseName, formatRanges, parseRanges, pdfBlob } from '@/lib/engine/basics';
import type { HalfOpts } from '@/lib/engine/parts';
import type { Result } from '@/lib/specs';
import { FileDrop } from './FileDrop';
import { FileBar, FileNotes, Opening, PageView, Pager, Problem, Results, Working, holdTouch, useFiles, useJob, usePdf, useWidth } from './common';
import { follow } from './drag';

const START: HalfOpts = { dir: 'across', cut: 0.5, own: {}, swap: false, skip: [], wide: false };
export default function HalfTool({ slug }: { slug: string }) {
  const [files, setFiles] = useFiles(), file = files[0], { pdf, error } = usePdf(file), n = pdf?.numPages ?? 0;
  const [o, setO] = useState<HalfOpts>(START), [sizes, setSizes] = useState<[number, number][]>([]), [at, setAt] = useState(0), [skip, setSkip] = useState(''), [bad, setBad] = useState('');
  const [ref, avail] = useWidth<HTMLDivElement>(), job = useJob<Result>(), { reset } = job;
  useEffect(() => {
    setO(START); setSizes([]); setAt(0); setSkip(''); setBad('');
    if (!pdf) return;
    let live = true;
    Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => { const v = (await pdf.getPage(i + 1)).getViewport({ scale: 1 }); return [v.width, v.height] as [number, number]; })).then((s) => {
      if (!live) return; setSizes(s);
      // A book with a single cover and double pages inside: only the double ones need cutting.
      const wide = s.filter(([w, h]) => w > h).length; if (wide && wide < s.length) { setO((x) => ({ ...x, wide: true })); setAt(s.findIndex(([w, h]) => w > h)); }
    });
    return () => { live = false; };
  }, [pdf]);
  const startOver = () => { reset(); setFiles([]); };
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (job.result) return <Results result={job.result} slug={slug} onBack={reset} onReset={startOver} />;
  if (error) return <div className="grid gap-4"><Problem error={error} files={files} /><FileDrop exts={['pdf']} onFiles={setFiles} /></div>;
  const across = o.dir === 'across', cuts = (i: number) => !o.skip.includes(i) && (!o.wide || (across ? sizes[i][0] > sizes[i][1] : sizes[i][1] > sizes[i][0])), on = sizes[at] && cuts(at), line = o.own[at] ?? o.cut, many = sizes.filter((_, i) => cuts(i)).length;
  const set = (v: number) => { const c = Math.min(0.95, Math.max(0.05, v)); setO((x) => (at in x.own ? { ...x, own: { ...x.own, [at]: c } } : { ...x, cut: c })); };
  const press = (e: React.PointerEvent<HTMLDivElement>) => { if (e.button || !on) return; holdTouch(e); const r = e.currentTarget.getBoundingClientRect(); set(across ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height); follow(e, e.currentTarget, (x, y) => set(across ? x : y)); };
  const leave = (text: string) => { setSkip(text); if (!text.trim()) { setBad(''); setO({ ...o, skip: [] }); return; } try { setO({ ...o, skip: [...new Set(parseRanges(text, n).flat())] }); setBad(''); } catch (e) { setBad((e as Error).message); } };
  const go = () => job.run(async (p) => {
    p(0.2, 'Cutting the pages');
    const r = await (await import('@/lib/engine/parts')).cutInHalf(file, o);
    return { outputs: [{ name: `${baseName(file.name)}-halves.pdf`, blob: pdfBlob(r.bytes) }], message: `${r.cut} page${r.cut === 1 ? '' : 's'} cut in half. The new PDF has ${r.pages} pages.`, warn: 'The other half of each page is hidden, not deleted. Use Redact PDF to remove something private.', next: ['ocr', 'compress', 'redact'] };
  });
  const names = across ? ['Left', 'Right'] : ['Top', 'Bottom'], tag = (k: number) => <span className="absolute grid size-11 place-items-center rounded-full bg-[#2455e6] text-lg font-bold text-white" style={across ? { left: `${(k ? (1 + line) / 2 : line / 2) * 100}%`, top: '50%', transform: 'translate(-50%,-50%)' } : { top: `${(k ? (1 + line) / 2 : line / 2) * 100}%`, left: '50%', transform: 'translate(-50%,-50%)' }}>{(k === 0) !== o.swap ? 1 : 2}</span>;
  return (
    <div><FileBar file={file} onReset={startOver} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 content-start gap-3">
          {n > 1 && <Pager at={at} count={n} set={setAt} />}
          <div ref={ref} className="grid min-w-0">{!sizes.length && <Opening />}
            {pdf && avail > 0 && sizes.length > 0 && <PageView key={at} pdf={pdf} index={at} width={Math.min(avail, 760)} onPointerDown={press} className="select-none" style={{ cursor: on ? (across ? 'ew-resize' : 'ns-resize') : 'default', touchAction: 'pinch-zoom' }}>
              {on ? <>{tag(0)}{tag(1)}<div data-testid="cut" className="absolute bg-[#d1267d]" style={across ? { left: `${line * 100}%`, top: 0, bottom: 0, width: 3, transform: 'translateX(-50%)' } : { top: `${line * 100}%`, left: 0, right: 0, height: 3, transform: 'translateY(-50%)' }} /></>
                : <p className="absolute inset-x-0 bottom-0 bg-black/75 p-2 text-center font-semibold text-white">This page stays whole</p>}
            </PageView>}</div>
        </div>
        <div className="sheet grid content-start gap-5 self-start p-5 lg:sticky lg:top-20">
          <fieldset><legend className="mb-1.5 font-semibold">Halves</legend><div className="seg">{([['across', 'Left and right'], ['down', 'Top and bottom']] as const).map(([v, t]) => <label key={v}><input type="radio" name="dir" checked={o.dir === v} onChange={() => setO({ ...o, dir: v })} /><span>{t}</span></label>)}</div></fieldset>
          <fieldset><legend className="mb-1.5 font-semibold">Which half comes first</legend><div className="seg">{names.map((t, k) => <label key={t}><input type="radio" name="first" checked={o.swap === !!k} onChange={() => setO({ ...o, swap: !!k })} /><span>{t}</span></label>)}</div>{across && <p className="mt-1.5 text-sm text-soft">Choose Right for Urdu, Arabic and other books read from right to left.</p>}</fieldset>
          <label className="grid gap-1.5"><span className="flex justify-between"><span className="font-semibold">Where to cut</span><span className="tabular-nums text-soft">{Math.round(line * 1000) / 10}%</span></span><input type="range" min={5} max={95} step={0.5} value={line * 100} disabled={!on} onChange={(e) => set(Number(e.target.value) / 100)} /></label>
          {n > 1 && <label className="flex items-center gap-3"><input type="checkbox" checked={at in o.own} disabled={!on} onChange={(e) => setO((x) => { const own = { ...x.own }; if (e.target.checked) own[at] = x.cut; else delete own[at]; return { ...x, own }; })} />Move the line on page {at + 1} only</label>}
          {n > 1 && <><div className="grid gap-1"><label className="grid gap-1"><span className="font-semibold">Pages to leave whole</span><input className="field" placeholder="For example, 1, 20" value={skip} aria-invalid={!!bad} onChange={(e) => leave(e.target.value)} /></label><span role="status" className="text-sm text-bad empty:hidden">{bad}</span></div>
            <label className="flex items-center gap-3"><input type="checkbox" checked={o.wide} onChange={(e) => setO({ ...o, wide: e.target.checked })} />{across ? 'Only cut pages wider than they are tall' : 'Only cut pages taller than they are wide'}</label></>}
          {sizes.length > 0 && <p data-testid="plan">{many ? <><span className="font-semibold">{many} of {n} page{n === 1 ? '' : 's'}</span> will be cut, making {n + many} pages.</> : 'No page will be cut with these options.'}{many > 0 && many < n && n - many <= 12 && ` Left whole: ${formatRanges(sizes.map((_, i) => i).filter((i) => !cuts(i)))}.`}</p>}
          <FileNotes files={files} /><Problem error={job.error} files={files} />
          {job.busy ? <Working at={job.at} label={job.label} onCancel={reset} /> : <button className="btn btn-main min-h-12 text-base" disabled={!many || !!bad} onClick={go}>Cut in half</button>}
        </div>
      </div>
    </div>
  );
}
