'use client';
import { useEffect, useMemo, useState } from 'react';
import { baseName, parseRanges, pdfBlob } from '@/lib/engine/basics';
import type { OverlayOpts } from '@/lib/engine/layers';
import type { Result } from '@/lib/specs';
import { FileNotes, FileSlot, Pager, Problem, ResultPreview, Results, Working, useFiles, useJob, usePdf } from './common';

const engine = () => import('@/lib/engine/layers');
const START = { front: false, opacity: 100, size: 100, place: 'middle-center', pages: '', rest: 'last' as OverlayOpts['rest'], multiply: false };
const PLACES = ['top', 'middle', 'bottom'].flatMap((r) => ['left', 'center', 'right'].map((c) => `${r}-${c}`));
export default function OverlayTool({ slug }: { slug: string }) {
  const [files, setFiles] = useFiles(), [a, b] = files, A = usePdf(a), B = usePdf(b), n = A.pdf?.numPages ?? 0, m = B.pdf?.numPages ?? 0;
  const [o, setO] = useState(START), [at, setAt] = useState(0), [solid, setSolid] = useState({ a: false, b: false });
  const job = useJob<Result>(), { reset } = job;
  useEffect(() => { setAt(0); let live = true; Promise.all([a, b].map((f) => (f ? engine().then((e) => e.isSolid(f)).catch(() => false) : false))).then(([x, y]) => live && setSolid({ a: x, b: y })); return () => { live = false; }; }, [a, b]);
  const put = (i: number, f?: File) => { reset(); const l = [...files]; if (f) l[i] = f; else delete l[i]; setFiles(l); };
  const only = useMemo(() => { if (!o.pages.trim() || !n) return { set: null, bad: '' }; try { return { set: new Set(parseRanges(o.pages, n).flat()), bad: '' }; } catch (e) { return { set: null, bad: (e as Error).message }; } }, [o.pages, n]);
  const opts = (): OverlayOpts => ({ front: o.front, opacity: o.opacity / 100, size: o.size, place: o.place, only: only.set, rest: o.rest, multiply: o.multiply });
  const startOver = () => { reset(); setFiles([]); setO(START); };
  if (job.result) return <Results result={job.result} slug={slug} onBack={reset} onReset={startOver} />;
  const go = () => job.run(async (p) => { const r = await (await engine()).overlay(a, b, opts(), p); return { outputs: [{ name: `${baseName(a.name)}-overlay.pdf`, blob: pdfBlob(r.bytes) }], message: `“${b.name}” was added to ${r.used} page${r.used === 1 ? '' : 's'}.`, next: ['compress', 'flatten-pdf', 'protect'] }; });
  const set = (x: Partial<typeof o>) => setO({ ...o, ...x }), ready = n > 0 && m > 0, hides = ready && !o.multiply && (o.front ? solid.b && o.opacity > 90 && o.size > 60 : solid.a), used = only.set?.size ?? n;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid min-w-0 content-start gap-5">
        <div className="grid gap-5 sm:grid-cols-2"><FileSlot title="Your document" file={a} onFile={(f) => put(0, f)} onClear={() => put(0)} /><FileSlot title="The overlay, such as a letterhead" file={b} onFile={(f) => put(1, f)} onClear={() => put(1)} /></div>
        <Problem error={A.error ?? B.error} files={[A.error ? a : b].filter(Boolean)} />
        {ready && <><Pager at={at} count={n} set={setAt} /><ResultPreview deps={[a, b, at, JSON.stringify(o)]} caption={`Page ${at + 1} as it will look`} make={async () => (only.bad ? null : { blob: pdfBlob((await (await engine()).overlay(a, b, opts())).bytes), page: at })} /></>}
      </div>
      <div className="sheet grid content-start gap-5 self-start p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
        <fieldset><legend className="mb-1.5 font-semibold">Put the overlay</legend><div className="seg">{([[false, 'Behind'], [true, 'In front']] as const).map(([v, t]) => <label key={t}><input type="radio" name="front" checked={o.front === v} onChange={() => set({ front: v })} /><span>{t}</span></label>)}</div></fieldset>
        {hides && <div className="note grid gap-2" role="status" data-testid="hides"><p>{o.front ? 'The overlay has a solid background, so it hides your page.' : 'Your pages have a solid background, so the overlay is hidden behind it.'} Blending the two lets both show.</p><button className="btn btn-sm justify-self-start" onClick={() => set({ multiply: true })}>Blend them</button></div>}
        <label className="flex items-start gap-3"><input type="checkbox" className="mt-1" checked={o.multiply} onChange={(e) => set({ multiply: e.target.checked })} /><span>Blend, so white lets the other show through<span className="block text-sm text-soft">For scans and other pages with a solid white background.</span></span></label>
        <label className="grid gap-1.5"><span className="flex justify-between"><span className="font-semibold">Strength</span><span className="tabular-nums text-soft">{o.opacity}%</span></span><input type="range" min={5} max={100} step={5} value={o.opacity} onChange={(e) => set({ opacity: Number(e.target.value) })} /></label>
        <label className="grid gap-1.5"><span className="flex justify-between"><span className="font-semibold">Size</span><span className="tabular-nums text-soft">{o.size}% of the page</span></span><input type="range" min={5} max={100} step={1} value={o.size} onChange={(e) => set({ size: Number(e.target.value) })} /></label>
        <fieldset><legend className="mb-1.5 font-semibold">Position</legend><div className="grid w-32 grid-cols-3 gap-1.5">{PLACES.map((p) => <label key={p} className="relative grid aspect-square cursor-pointer place-items-center rounded-sm border border-line has-[:checked]:border-[#2455e6] has-[:checked]:bg-[#2455e6] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2"><input type="radio" name="place" className="absolute inset-0 cursor-pointer opacity-0" aria-label={p.replace('-', ' ')} checked={o.place === p} onChange={() => set({ place: p })} /></label>)}</div></fieldset>
        <div className="grid gap-1"><label className="grid gap-1"><span className="font-semibold">Pages of your document</span><input className="field" placeholder="All, or for example 1, 3-5" value={o.pages} aria-invalid={!!only.bad} onChange={(e) => set({ pages: e.target.value })} /></label><span role="status" className="text-sm text-bad empty:hidden">{only.bad}</span></div>
        {ready && m < used && <fieldset data-testid="rest"><legend className="mb-1.5 font-semibold">The overlay has only {m} page{m === 1 ? '' : 's'}</legend><div className="grid gap-2">{([['last', m === 1 ? 'Use it on every page' : 'Repeat its last page'], ...(m > 1 ? [['all', 'Repeat all of it, from the start']] : []), ['once', `Use it once, on the first ${m === 1 ? 'page' : `${m} pages`}`]] as [OverlayOpts['rest'], string][]).map(([v, t]) => <label key={v} className="flex items-center gap-3"><input type="radio" name="rest" checked={o.rest === v} onChange={() => set({ rest: v })} />{t}</label>)}</div></fieldset>}
        <FileNotes files={files.filter(Boolean)} /><Problem error={job.error} files={files.filter(Boolean)} />
        {job.busy ? <Working at={job.at} label={job.label} onCancel={reset} /> : <button className="btn btn-main min-h-12 text-base" disabled={!ready || !!only.bad} onClick={go}>Put them together</button>}
      </div>
    </div>
  );
}
