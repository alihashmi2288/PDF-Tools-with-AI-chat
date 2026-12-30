'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, CameraOff, Check, ImagePlus, RotateCcw, RotateCw, ScanLine, Trash2 } from 'lucide-react';
import { UserError, explain } from '@/lib/engine/basics';
import type { Look, Quad } from '@/lib/engine/scan';
import type { Photo, ScanPage, Scanner } from '@/lib/engine/scanpdf';
import type { Field, Opts, Result } from '@/lib/specs';
import { FieldInput } from './SimpleTool';
import { Problem, Results, Working, useFiles, useJob } from './common';
import { follow } from './drag';

const engine = () => import('@/lib/engine/scanpdf');
const WHOLE: Quad = [[0, 0], [1, 0], [1, 1], [0, 1]], CORNERS = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
interface Page extends ScanPage { id: number; /** The photo itself. */ url: string; /** Whether edges were found, or the person set them. */ found: boolean }
const FIELDS: Field[] = [
  { key: 'look', type: 'choice', label: 'Look', options: [['colour', 'Colour'], ['grey', 'Grey'], ['mono', 'Black and white']] },
  { key: 'even', type: 'check', label: 'Even out shadows', help: 'Turn this off if a photo on the page looks wrong.', show: (o) => o.look !== 'mono' },
  { key: 'paper', type: 'choice', label: 'Paper', options: [['a4', 'A4'], ['letter', 'Letter'], ['own', 'Its own shape']] },
];
const REFUSED: Record<string, string> = {
  NotAllowedError: 'This page isn’t allowed to use the camera. You can allow it in your browser’s settings for this site, or take or choose photos below.', NotFoundError: 'No camera was found on this device. You can choose photos instead.', NotReadableError: 'Another app is using the camera. Close it and try again, or take or choose photos below.',
};
let seq = 0;

/** The camera is only on while the person can see this. */
function Viewfinder({ scanner, onShot, onClose, count, retake }: { scanner: () => Promise<Scanner>; onShot: (p: Photo) => Promise<void>; onClose: (why?: string) => void; count: number; retake: boolean }) {
  const box = useRef<HTMLElement>(null), video = useRef<HTMLVideoElement>(null), [ready, setReady] = useState(false), [quad, setQuad] = useState<Quad | null>(null), [shape, setShape] = useState(3 / 4), [busy, setBusy] = useState(false), close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    let stream: MediaStream | null = null, live = true, timer = 0;
    const off = () => { live = false; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); stream = null; if (video.current) video.current.srcObject = null; };
    const gone = () => { if (document.hidden) { off(); close.current('The camera was turned off because you left this page. Start it again to carry on.'); } }, bye = () => off();
    document.addEventListener('visibilitychange', gone); window.addEventListener('pagehide', bye);
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError');
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3264 }, height: { ideal: 2448 } } });
        if (!live) { s.getTracks().forEach((t) => t.stop()); return; } // left while the question was open
        stream = s; s.getVideoTracks()[0].addEventListener('ended', () => { if (live) { off(); close.current('The camera stopped. Start it again to carry on.'); } });
        const v = video.current!; v.srcObject = s; await v.play().catch(() => {});
        const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!, w = await scanner();
        const look = async () => { if (!live) return; const W = v.videoWidth, H = v.videoHeight; if (W && H) { setReady(true); setShape(W / H); const k = 380 / Math.max(W, H); c.width = Math.round(W * k); c.height = Math.round(H * k); g.drawImage(v, 0, 0, c.width, c.height); const q = await w.find(g.getImageData(0, 0, c.width, c.height)).catch(() => null); if (live) setQuad(q); } timer = window.setTimeout(look, 350); };
        look();
      } catch (e) { if (live) { off(); close.current(REFUSED[(e as Error).name] ?? 'The camera couldn’t be started. You can take or choose photos below.'); } }
    })();
    return () => { document.removeEventListener('visibilitychange', gone); window.removeEventListener('pagehide', bye); off(); };
  }, [scanner]);
  useEffect(() => { if (ready) box.current?.scrollIntoView({ block: 'start' }); }, [ready]);
  const shoot = async () => { const v = video.current; if (!v?.videoWidth || busy) return; setBusy(true); try { await onShot(await (await engine()).takePhoto(v, v.videoWidth, v.videoHeight)); } finally { setBusy(false); } };
  return <section ref={box} aria-label="Camera" className="sheet scroll-mt-20 grid justify-items-center gap-4 p-3">
    <div className="relative w-full overflow-hidden rounded bg-black" style={{ aspectRatio: shape, maxWidth: `calc((100dvh - 15rem) * ${shape})` }}>
      <video ref={video} playsInline muted autoPlay className="absolute inset-0 size-full" />
      {!ready && <p className="absolute inset-0 grid place-items-center p-6 text-center text-white">Starting the camera. Your browser may ask you first.</p>}
      {quad && <svg aria-hidden viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 size-full"><polygon data-testid="outline" points={quad.map((p) => p.join(',')).join(' ')} fill="rgb(255 213 61 / .2)" stroke="#ffd53d" strokeWidth={3} vectorEffect="non-scaling-stroke" /></svg>}
    </div>
    <p className="text-sm text-soft" role="status">{ready ? (quad ? 'Paper found. Hold still and take the picture.' : 'Fit the whole page in the picture, on a darker surface if you can.') : ''}</p>
    <div className="flex flex-wrap justify-center gap-3"><button type="button" className="btn btn-main min-h-14 px-8 text-base" disabled={!ready || busy} onClick={shoot}><Camera />{retake ? 'Take it again' : 'Take picture'}</button><button type="button" className="btn min-h-14" onClick={() => onClose()}><CameraOff />{count ? 'Done' : 'Stop camera'}</button></div>
  </section>;
}

/** The photo with four corners that can be dragged, or moved with the arrow keys. */
function Corners({ page, set }: { page: Page; set: (q: Quad) => void }) {
  const box = useRef<HTMLDivElement>(null), [held, setHeld] = useState<number | null>(null), q = page.quad;
  const put = (i: number, x: number, y: number) => set(q.map((p, n) => (n === i ? [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))] : p)) as Quad);
  return <div ref={box} className="relative mx-auto w-full touch-none select-none bg-well" style={{ aspectRatio: page.w / page.h, maxWidth: `calc(62dvh * ${page.w / page.h})` }}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={page.url} alt="Your photo" draggable={false} className="absolute inset-0 size-full" />
    <svg aria-hidden viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 size-full"><path d={`M0 0H1V1H0Z M${q.map((p) => p.join(' ')).join('L')}Z`} fillRule="evenodd" fill="rgb(0 0 0 / .4)" /><polygon points={q.map((p) => p.join(',')).join(' ')} fill="none" stroke="#2455e6" strokeWidth={3} vectorEffect="non-scaling-stroke" /></svg>
    {q.map(([x, y], i) => <button key={i} type="button" aria-label={`${CORNERS[i]} corner`} aria-describedby="corner-help" className="absolute grid size-11 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none place-items-center rounded-full" style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
      onPointerDown={(e) => { setHeld(i); (e.currentTarget as HTMLElement).focus(); follow(e, box.current!, (a, b) => put(i, a, b), () => setHeld(null)); }}
      onKeyDown={(e) => { const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]; if (!d) return; e.preventDefault(); const s = e.shiftKey ? 0.02 : 0.003; put(i, x + d[0] * s, y + d[1] * s); }}><span className="size-6 rounded-full border-[3px] border-white bg-blue shadow-[0_0_0_1.5px_#0008]" /></button>)}
    {/* A finger hides the corner it's on, so a larger view shows in the far corner. */}
    {held !== null && <div aria-hidden className="pointer-events-none absolute size-28 overflow-hidden rounded-full border-2 border-white bg-black shadow-lg" style={{ [q[held][0] < 0.5 ? 'right' : 'left']: 8, [q[held][1] < 0.5 ? 'bottom' : 'top']: 8, backgroundImage: `url(${page.url})`, backgroundSize: `${400}% auto`, ...lens(q[held], page) }}><span className="absolute left-1/2 top-0 h-full w-px bg-blue" /><span className="absolute left-0 top-1/2 h-px w-full bg-blue" /></div>}
  </div>;
}
const lens = ([x, y]: [number, number], p: Photo): React.CSSProperties => { const W = 112 * 9, H = (W * p.h) / p.w; return { backgroundSize: `${W}px ${H}px`, backgroundPosition: `${56 - x * W}px ${56 - y * H}px`, backgroundRepeat: 'no-repeat' }; };

export default function ScanTool({ slug }: { slug: string }) {
  const [handed, setHanded] = useFiles(), [pages, setPages] = useState<Page[]>([]), [at, setAt] = useState<number | null>(null), [cam, setCam] = useState(false), [note, setNote] = useState(''), [again, setAgain] = useState<number | null>(null), [opening, setOpening] = useState(0);
  const [o, setO] = useState<Opts>({ look: 'colour', even: true, paper: 'a4' }), [views, setViews] = useState<Map<number, { key: string; url: string }>>(new Map()), [touch, setTouch] = useState(true), [here, setHere] = useState('');
  const job = useJob<Result>(), { reset } = job, worker = useRef<Scanner | null>(null), photos = useRef<HTMLInputElement>(null), snap = useRef<HTMLInputElement>(null), list = useRef(pages), seen = useRef(views), said = useRef<HTMLParagraphElement>(null);
  useEffect(() => { list.current = pages; seen.current = views; });
  const scanner = useCallback(async () => { const { Scanner } = await engine(); return (worker.current ??= new Scanner()); }, []);
  useEffect(() => () => { worker.current?.stop(); worker.current = null; list.current.forEach((p) => URL.revokeObjectURL(p.url)); seen.current.forEach((v) => URL.revokeObjectURL(v.url)); }, []);
  useEffect(() => {
    setTouch(matchMedia('(pointer: coarse)').matches); setHere(location.host + location.pathname);
    // The camera is allowed on this address only. Coming here by a link inside the site keeps the last page's rule, so the page is loaded once more.
    const rule = (document as Document & { featurePolicy?: { allowsFeature: (f: string) => boolean } }).featurePolicy, first = performance.getEntriesByType('navigation')[0]?.name;
    if (rule && !rule.allowsFeature('camera') && first && new URL(first).pathname !== location.pathname && !handedOver.current) location.reload();
  }, []);
  const handedOver = useRef(false); if (handed.length) handedOver.current = true;

  const add = useCallback(async (p: Photo, swap: number | null) => {
    const m = await engine(), s = await scanner(), q = await s.find(await m.pixels(p, 1200)).catch(() => null), page: Page = { ...p, id: ++seq, url: URL.createObjectURL(p.blob), quad: q ?? WHOLE, turn: 0, found: !!q };
    setPages((l) => { const i = l.findIndex((x) => x.id === swap); if (i < 0) return [...l, page]; URL.revokeObjectURL(l[i].url); return l.map((x, n) => (n === i ? page : x)); });
    return page.id;
  }, [scanner]);
  const open = useCallback(async (files: File[], swap: number | null) => {
    setNote(''); const bad: string[] = [], m = await engine(); setOpening(files.length); let last = swap;
    for (const [i, f] of (swap === null ? files : files.slice(0, 1)).entries()) { try { last = await add(await m.openPhoto(f), i ? null : swap); } catch (e) { bad.push(explain(e).message); } setOpening((n) => n - 1); }
    setOpening(0); if (swap !== null && last !== swap) setAt(last); if (bad.length) setNote(bad.join(' '));
  }, [add]);
  useEffect(() => { if (handed.length) { const f = handed; setHanded([]); open(f, null); } }, [handed, setHanded, open]);

  // Small finished views, made again only for pages that changed.
  const keyOf = (p: Page) => JSON.stringify([p.quad, p.turn, o.look, o.even]);
  useEffect(() => {
    if (!pages.length) return;
    let live = true;
    const t = setTimeout(async () => { const m = await engine(), s = await scanner(), sort = [...pages].sort((a, b) => Number(b.id === at) - Number(a.id === at)); for (const p of sort) { const key = keyOf(p); if (seen.current.get(p.id)?.key === key) continue; const d = await s.flatten(p, { look: o.look, even: o.even, most: 900 }).catch(() => null); if (!live) return; if (!d) continue; const url = URL.createObjectURL(await m.picture(d)); if (!live) return URL.revokeObjectURL(url); setViews((v) => { const n = new Map(v), old = n.get(p.id); if (old) setTimeout(() => URL.revokeObjectURL(old.url), 500); n.set(p.id, { key, url }); return n; }); } }, 120);
    return () => { live = false; clearTimeout(t); };
  }, [pages, o.look, o.even, at, scanner]); // eslint-disable-line react-hooks/exhaustive-deps

  const edit = (id: number, c: Partial<Page>) => setPages((l) => l.map((p) => (p.id === id ? { ...p, ...c } : p)));
  const move = (i: number, by: number) => setPages((l) => { const n = [...l]; [n[i], n[i + by]] = [n[i + by], n[i]]; return n; });
  const drop = (id: number) => { const i = pages.findIndex((p) => p.id === id); URL.revokeObjectURL(pages[i].url); setPages(pages.filter((p) => p.id !== id)); if (at === id) setAt(null); };
  const startOver = () => { reset(); pages.forEach((p) => URL.revokeObjectURL(p.url)); views.forEach((v) => URL.revokeObjectURL(v.url)); setPages([]); setViews(new Map()); setAt(null); setNote(''); setCam(false); };
  const start = (swap: number | null = null) => { setAgain(swap); setNote(''); setCam(true); };
  const go = () => job.run(async (p) => {
    const m = await engine(), { usable } = await import('@/lib/engine/scan'), odd = pages.findIndex((x) => !usable(x.quad)); if (odd >= 0) { setAt(pages[odd].id); throw new UserError(`The corners of page ${odd + 1} cross over. Drag them back into the shape of the page.`); }
    const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, blob = await m.scansToPdf(await scanner(), pages, o as { paper: 'a4'; look: Look; even: boolean }, p);
    return { outputs: [{ name: `scan-${day}.pdf`, blob }], message: `${pages.length} page${pages.length === 1 ? '' : 's'} scanned.`, warn: 'These pages are pictures, so their words can’t be selected or searched yet. OCR adds that.', next: ['ocr', 'compress', 'organize'] };
  });
  if (job.result) return <Results result={job.result} slug={slug} onBack={reset} onReset={startOver} />;

  const page = pages.find((p) => p.id === at), n = page ? pages.indexOf(page) : -1, pick = (multi: boolean) => <>
    <input ref={photos} data-testid="file" type="file" accept="image/*,.heic,.heif" multiple={multi} hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) open(f, again); setAgain(null); }} />
    <input ref={snap} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) open(f, again); setAgain(null); }} /></>;
  const buttons = <div className="flex flex-wrap justify-center gap-3">
    <button type="button" className={`btn min-h-12 ${pages.length ? '' : 'btn-main text-base'}`} onClick={() => start()}><Camera />{pages.length ? 'Scan more pages' : 'Start camera'}</button>
    {touch && note && <button type="button" className="btn min-h-12" onClick={() => { setAgain(null); snap.current?.click(); }}><Camera />Take a photo</button>}
    <button type="button" className="btn min-h-12" onClick={() => { setAgain(null); photos.current?.click(); }}><ImagePlus />Choose photos</button></div>;
  return <div className="grid gap-6">{pick(again === null)}
    <p ref={said} role="status" className="sr-only">{opening ? 'Opening photos' : pages.length ? `${pages.length} page${pages.length === 1 ? '' : 's'} so far` : ''}</p>
    {cam && <Viewfinder scanner={scanner} count={pages.length} retake={again !== null} onClose={(why) => { setCam(false); setAgain(null); if (why) setNote(why); }} onShot={async (p) => { try { const id = await add(p, again); if (again !== null) { setAt(id); setAgain(null); setCam(false); } } catch (e) { setNote(explain(e).message); } }} />}
    {note && <p role="alert" className="note">{note}</p>}
    {!cam && !pages.length && <div className="sheet grid justify-items-center gap-5 px-5 py-12 text-center">
      <ScanLine className="size-12 text-blue-text" aria-hidden /><p className="max-w-md">{opening ? 'Opening your photos' : 'Point your camera at a page. Its edges are found for you, and you can move the corners yourself.'}</p>{!opening && buttons}
      {!touch && here && <p className="max-w-md text-soft">A phone works better for this. Open <span className="font-semibold text-ink [overflow-wrap:anywhere]">{here}</span> on your phone.</p>}
    </div>}
    {cam && pages.length > 0 && <ol className="flex gap-2 overflow-x-auto pb-2" aria-label="Pages so far">{pages.map((p, i) => <li key={p.id} className="shrink-0"><Small url={views.get(p.id)?.url} name={`Page ${i + 1}`} className="h-24" /></li>)}</ol>}
    {!cam && pages.length > 0 && <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid min-w-0 content-start gap-5">
        {page ? <section aria-label={`Page ${n + 1}`} className="sheet grid gap-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl">Page {n + 1}</h2><button type="button" className="btn btn-sm" onClick={() => setAt(null)}><Check />Done with this page</button></div>
          {!page.found && page.quad === WHOLE && <p className="note">The edges weren’t clear, so the whole photo is used. Drag the corners if you want less.</p>}
          <div className="grid gap-4 xl:grid-cols-2"><Corners page={page} set={(quad) => edit(page.id, { quad, found: true })} /><figure className="grid content-start justify-items-center gap-2"><Small url={views.get(page.id)?.url} name={`Page ${n + 1}, finished`} className={`max-h-[62dvh] ${views.get(page.id)?.key === keyOf(page) ? '' : 'opacity-60'}`} /><figcaption className="text-sm text-soft">How it will look</figcaption></figure></div>
          <p id="corner-help" className="text-sm text-soft">Drag the corners, or select one and use the arrow keys.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm" onClick={() => edit(page.id, { turn: (page.turn + 270) % 360 })}><RotateCcw />Turn left</button><button type="button" className="btn btn-sm" onClick={() => edit(page.id, { turn: (page.turn + 90) % 360 })}><RotateCw />Turn right</button>
            <button type="button" className="btn btn-sm" onClick={() => edit(page.id, { quad: WHOLE, found: true })}>Use the whole photo</button>
            <button type="button" className="btn btn-sm" onClick={async () => { const m = await engine(), q = await (await scanner()).find(await m.pixels(page, 1200)); edit(page.id, { quad: q ?? WHOLE, found: !!q }); }}><ScanLine />Find edges</button>
            <button type="button" className="btn btn-sm" onClick={() => start(page.id)}><Camera />Retake</button><button type="button" className="btn btn-sm" onClick={() => { setAgain(page.id); setTimeout(() => photos.current?.click()); }}><ImagePlus />Swap for a photo</button><button type="button" className="btn btn-quiet btn-sm" onClick={() => drop(page.id)}><Trash2 />Delete</button>
          </div></section>
          : <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="pages">{pages.map((p, i) => <li key={p.id} className="sheet grid min-w-0 content-between gap-2 p-2">
            <button type="button" aria-label={`Edit page ${i + 1}`} className="relative block aspect-[3/4] w-full rounded bg-well" onClick={() => setAt(p.id)}><Small url={views.get(p.id)?.url} name="" className="absolute inset-0 m-auto max-h-[calc(100%-.5rem)] max-w-[calc(100%-.5rem)]" /></button>
            <div className="flex items-center justify-between"><button type="button" className="btn btn-quiet btn-icon" aria-label={`Move page ${i + 1} earlier`} disabled={!i} onClick={() => move(i, -1)}><ArrowLeft /></button><span className="text-sm tabular-nums">{i + 1}</span><button type="button" className="btn btn-quiet btn-icon" aria-label={`Move page ${i + 1} later`} disabled={i === pages.length - 1} onClick={() => move(i, 1)}><ArrowRight /></button><button type="button" className="btn btn-quiet btn-icon" aria-label={`Delete page ${i + 1}`} onClick={() => drop(p.id)}><Trash2 /></button></div></li>)}
            {opening > 0 && <li className="sheet grid aspect-[3/4] place-items-center text-soft">Opening</li>}</ol>}
        {!page && buttons}
      </div>
      <div className="sheet grid content-start gap-5 self-start p-5 lg:sticky lg:top-20">
        {FIELDS.filter((f) => !f.show || f.show(o)).map((f) => <FieldInput key={f.key} field={f} opts={o} change={(c) => { setO((x) => ({ ...x, ...c })); if (job.error) reset(); }} />)}
        <Problem error={job.error} />
        {job.busy ? <Working at={job.at} label={job.label} onCancel={reset} /> : <button className="btn btn-main min-h-12 text-base" disabled={opening > 0} onClick={go}>Save {pages.length} page{pages.length === 1 ? '' : 's'} as a PDF</button>}
        {!job.busy && <button type="button" className="btn btn-quiet btn-sm" onClick={startOver}>Start over</button>}
      </div>
    </div>}
  </div>;
}
// eslint-disable-next-line @next/next/no-img-element
const Small = ({ url, name, className }: { url?: string; name: string; className: string }) => (url ? <img src={url} alt={name} className={`max-w-full border border-line bg-white object-contain ${className}`} /> : <span className={`grid aspect-[3/4] place-items-center text-sm text-soft ${className}`}>Working</span>);
