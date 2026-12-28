'use client';
import { useEffect, useRef, useState } from 'react';
import { Search, Undo2, X } from 'lucide-react';
import { UserError, baseName, pdfBlob } from '@/lib/engine/basics';
import type { PageText } from '@/lib/engine/layout';
import type { Box } from '@/lib/engine/pages';
import type { Result } from '@/lib/specs';
import { useApp } from '@/components/shell/Providers';
import { FileDrop } from './FileDrop';
import { FileBar, Opening, PageView, holdTouch, Problem, Results, Working, useFiles, useJob, usePdf, useWidth } from './common';

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const PATTERNS: [string, RegExp][] = [
  ['Email addresses', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  ['Phone numbers', /(?:\+|\b00|\(|\b)\d[\d\s().-]{7,16}\d\b/g],
  ['Card and account numbers', /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}\b|\b\d{4}(?:[ -]?\d{4}){2,4}\b/g],
  ['ID numbers', /\b\d{5}-\d{7}-\d\b|\b\d{3}-\d{2}-\d{4}\b/g],
];

/** Finds text and returns the boxes that cover it. */
function findBoxes(pages: PageText[], test: RegExp): Box[] {
  const out: Box[] = [];
  pages.forEach((p, page) => p.lines.forEach((l) => l.cells.forEach((c) => {
    const per = (c.r - c.x) / Math.max(1, c.text.length);
    for (const m of c.text.matchAll(test)) {
      if (!m[0].trim()) continue;
      // Letter widths vary, so the box is widened a little to be sure nothing shows.
      const x = c.x + m.index * per - l.size * 0.45, r = c.x + (m.index + m[0].length) * per + l.size * 0.45;
      out.push({ page, x: clamp(x / p.width), y: clamp((l.y - l.size) / p.height), w: (r - x) / p.width, h: (l.size * 1.35) / p.height });
    }
  })));
  return out;
}

export default function AreaTool({ slug }: { slug: string }) {
  const crop = slug === 'crop';
  const { toast } = useApp();
  const [files, setFiles] = useFiles();
  const file = files[0];
  const { pdf, error } = usePdf(file);
  const [boxes, setBoxes] = useState<Box[]>([]), [color, setColor] = useState('#000000'), [q, setQ] = useState(''), [all, setAll] = useState(true), [at, setAt] = useState(0), [finding, setFinding] = useState(false), [roam, setRoam] = useState(false);
  const past = useRef<Box[][]>([]), text = useRef<Promise<PageText[]> | null>(null);
  const [ref, avail] = useWidth<HTMLDivElement>();
  const job = useJob<Result>();
  useEffect(() => { text.current = null; past.current = []; setAt(0); setBoxes(crop && pdf ? [{ page: 0, x: 0.08, y: 0.08, w: 0.84, h: 0.84 }] : []); }, [pdf, crop]);
  const set = (b: Box[]) => { past.current.push(boxes); setBoxes(b); if (job.error) job.reset(); };

  const follow = (e: React.PointerEvent, el: HTMLElement, mv: (x: number, y: number) => void, done?: () => void) => {
    e.preventDefault(); e.stopPropagation();
    const f = (ev: PointerEvent) => { const r = el.getBoundingClientRect(); mv(clamp((ev.clientX - r.left) / r.width), clamp((ev.clientY - r.top) / r.height)); };
    const up = () => { window.removeEventListener('pointermove', f); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); done?.(); };
    window.addEventListener('pointermove', f); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  const press = (e: React.PointerEvent<HTMLDivElement>, page: number) => {
    if (e.button || roam) return;
    const el = e.currentTarget, r = el.getBoundingClientRect(), x0 = clamp((e.clientX - r.left) / r.width), y0 = clamp((e.clientY - r.top) / r.height), before = boxes;
    let next: Box | null = null;
    holdTouch(e);
    follow(e, el, (x, y) => { next = { page, x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) }; setBoxes(crop ? [next] : [...before, next]); }, () => {
      if (!next || next.w < 0.005 || next.h < 0.003) setBoxes(before); else past.current.push(before);
    });
  };
  const find = async (re: RegExp, what: string) => {
    setFinding(true);
    try {
      text.current ??= import('@/lib/engine/layout').then((m) => m.readText(file));
      const found = findBoxes(await text.current, re);
      if (found.length) { set([...boxes, ...found]); toast(`Marked ${found.length} ${found.length === 1 ? 'place' : 'places'}. Check each one before saving.`); } else toast(`${what} not found.`, 'bad');
    } catch (e) { text.current = null; job.fail(e); } finally { setFinding(false); }
  };
  const save = () => job.run(async (p) => {
    const { cropPages, redact } = await import('@/lib/engine/pages');
    if (crop) { const b = boxes[0]; if (!b) throw new UserError('Drag a box around the part you want to keep.'); return { outputs: [{ name: `${baseName(file.name)}-cropped.pdf`, blob: pdfBlob(await cropPages(file, b, all ? undefined : at)) }], message: all ? 'Every page cropped.' : `Page ${at + 1} cropped.`, warn: 'Cropping hides the edges; it doesn’t delete them. Use Redact PDF to remove something private.' }; }
    const n = new Set(boxes.map((b) => b.page)).size;
    return { outputs: [{ name: `${baseName(file.name)}-redacted.pdf`, blob: pdfBlob(await redact(file, boxes, color, p)) }], message: `${boxes.length} area${boxes.length === 1 ? '' : 's'} permanently removed.`, warn: `The marked page${n === 1 ? ' is' : 's are'} now an image, so nothing is left underneath to recover. The file’s hidden details were removed too.` };
  });
  const startOver = () => { job.reset(); setFiles([]); };

  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (job.result) return <Results result={job.result} slug={slug} onBack={job.reset} onReset={startOver} />;
  if (error) return <div className="grid gap-4"><Problem error={error} files={files} /><FileDrop exts={['pdf']} onFiles={setFiles} /></div>;
  const n = pdf?.numPages ?? 0, width = Math.min(avail, crop ? 640 : 900), b = boxes[0];
  return (
    <div>
      <FileBar file={file} onReset={startOver} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div ref={ref} className="order-last grid min-w-0 content-start gap-5 lg:order-first">
          {!pdf && <Opening />}
          {pdf && avail > 0 && Array.from({ length: crop ? 1 : n }, (_, i) => {
            const page = crop ? at : i;
            return (
              <PageView key={page} pdf={pdf} index={page} width={width} onPointerDown={(e) => press(e, page)} className="touch-pan-y select-none overflow-hidden" style={{ cursor: roam ? 'default' : 'crosshair', touchAction: roam ? 'auto' : 'pinch-zoom' }}>
                {crop && b && <div data-testid="crop" className="absolute border-2 border-[#2455e6] shadow-[0_0_0_9999px_rgb(20_24_31/.45)]" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, cursor: 'move' }}
                  onPointerDown={(e) => { const el = e.currentTarget.parentElement!, r = el.getBoundingClientRect(), dx = (e.clientX - r.left) / r.width - b.x, dy = (e.clientY - r.top) / r.height - b.y; follow(e, el, (x, y) => setBoxes([{ ...b, x: Math.min(1 - b.w, Math.max(0, x - dx)), y: Math.min(1 - b.h, Math.max(0, y - dy)) }])); }}>
                  {[[0, 0], [1, 0], [0, 1], [1, 1]].map(([cx, cy]) => <span key={`${cx}${cy}`} aria-hidden className="absolute grid size-10 place-items-center" style={{ left: `${cx * 100}%`, top: `${cy * 100}%`, transform: 'translate(-50%,-50%)', cursor: cx === cy ? 'nwse-resize' : 'nesw-resize' }}
                    onPointerDown={(e) => { const el = e.currentTarget.closest<HTMLElement>('[data-page]')!, fx = cx ? b.x : b.x + b.w, fy = cy ? b.y : b.y + b.h; follow(e, el, (x, y) => setBoxes([{ ...b, x: Math.min(x, fx), y: Math.min(y, fy), w: Math.max(0.03, Math.abs(x - fx)), h: Math.max(0.03, Math.abs(y - fy)) }])); }}><span className="size-3.5 rounded-full border-2 border-white bg-[#2455e6]" /></span>)}
                </div>}
                {!crop && boxes.map((x, k) => x.page === page && (
                  <div key={k} data-testid="box" className="group absolute opacity-80" style={{ left: `${x.x * 100}%`, top: `${x.y * 100}%`, width: `${x.w * 100}%`, height: `${x.h * 100}%`, background: color, outline: '1px solid #ffe45c' }}>
                    <button aria-label={`Remove mark ${k + 1} on page ${page + 1}`} className="absolute -right-3 -top-3 grid size-7 place-items-center rounded-full border border-line-strong bg-sheet text-ink opacity-0 focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100" onPointerDown={(e) => e.stopPropagation()} onClick={() => set(boxes.filter((_, m) => m !== k))}><X className="size-4" /></button>
                  </div>
                ))}
              </PageView>
            );
          })}
          {!crop && pdf && <div className="sheet lift sticky bottom-3 z-20 hidden items-center gap-3 p-2 [@media(pointer:coarse)]:flex">
            <div className="seg flex-1" role="group" aria-label="What touching a page does">{([[false, 'Mark'], [true, 'Scroll']] as const).map(([v, name]) => <label key={name}><input type="radio" name="touch" checked={roam === v} onChange={() => setRoam(v)} /><span>{name}</span></label>)}</div>
            <button className="btn btn-main" disabled={job.busy || !boxes.length} onClick={() => { window.scrollTo({ top: 0 }); save(); }}>Redact {boxes.length || ''}</button>
          </div>}
        </div>
        <div className="sheet grid content-start gap-5 self-start p-5 lg:sticky lg:top-20">
          {crop ? <>
            <p>Drag on the page to draw the part to keep, then pull the corners to adjust it.</p>
            {b && <fieldset><legend className="mb-1.5 font-semibold">Trim from each side (%)</legend><div className="grid grid-cols-2 gap-2">
              {(['Left', 'Top', 'Right', 'Bottom'] as const).map((s) => {
                const v = { Left: b.x, Top: b.y, Right: 1 - b.x - b.w, Bottom: 1 - b.y - b.h }[s];
                return <label key={s} className="flex items-center gap-2"><span className="w-14">{s}</span><input type="number" min={0} max={90} className="field !min-h-10" value={Math.round(v * 100)} onChange={(e) => {
                  const p = clamp(Number(e.target.value) / 100), d = p - v, nb = { ...b };
                  if (s === 'Left') { nb.x = p; nb.w -= d; } else if (s === 'Top') { nb.y = p; nb.h -= d; } else if (s === 'Right') nb.w -= d; else nb.h -= d;
                  if (nb.w > 0.03 && nb.h > 0.03) setBoxes([nb]);
                }} /></label>;
              })}</div></fieldset>}
            {n > 1 && <>
              <label className="grid gap-1.5"><span className="font-semibold">Page shown</span><input type="number" min={1} max={n} className="field" value={at + 1} onChange={(e) => { const v = Number(e.target.value); if (v >= 1 && v <= n) setAt(v - 1); }} /></label>
              <label className="flex items-center gap-3"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Crop all {n} pages the same way</label>
            </>}
          </> : <>
            <p>Drag over anything private, or let the search mark it for you.</p>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim()) find(new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'gi'), `“${q.trim()}”`); }}>
              <input className="field" aria-label="Find text to redact" placeholder="Name or phrase" value={q} onChange={(e) => setQ(e.target.value)} /><button className="btn btn-icon shrink-0" aria-label="Mark matches" disabled={finding || !pdf}><Search /></button>
            </form>
            <div className="grid gap-2">{PATTERNS.map(([name, re]) => <button key={name} className="btn btn-sm justify-start" disabled={finding || !pdf} onClick={() => find(re, name)}>{name}</button>)}</div>
            <div className="flex items-center gap-3"><span className="font-semibold">Fill</span>{[['#000000', 'Black'], ['#ffffff', 'White']].map(([c, name]) => <label key={c} className="flex items-center gap-2"><input type="radio" name="fill" checked={color === c} onChange={() => setColor(c)} />{name}</label>)}</div>
            <div className="flex items-center justify-between"><p role="status">{boxes.length} marked</p><button className="btn btn-sm btn-quiet" disabled={!past.current.length} onClick={() => setBoxes(past.current.pop() ?? [])}><Undo2 />Undo</button></div>
          </>}
          <Problem error={job.error} files={files} />
          {job.busy ? <Working at={job.at} label={job.label || (crop ? 'Cropping' : 'Removing')} onCancel={job.reset} /> : <button className="btn btn-main min-h-12 text-base" disabled={!pdf || !boxes.length} onClick={save}>{crop ? 'Crop PDF' : 'Redact PDF'}</button>}
        </div>
      </div>
    </div>
  );
}
