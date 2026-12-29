'use client';
import { useEffect, useState } from 'react';
import { UserError, baseName, pdfBlob } from '@/lib/engine/basics';
import type { Result } from '@/lib/specs';
import { FileDrop } from './FileDrop';
import { FileBar, Opening, PageView, holdTouch, Problem, Results, Working, useFiles, useJob, usePdf, useWidth } from './common';
import { clamp, follow } from './drag';

type Area = { x: number; y: number; w: number; h: number };
export default function CropTool() {
  const [files, setFiles] = useFiles();
  const file = files[0];
  const { pdf, error } = usePdf(file);
  const [b, setB] = useState<Area | null>(null), [all, setAll] = useState(true), [at, setAt] = useState(0);
  const [ref, avail] = useWidth<HTMLDivElement>();
  const job = useJob<Result>();
  useEffect(() => { setAt(0); setB(pdf ? { x: 0.08, y: 0.08, w: 0.84, h: 0.84 } : null); }, [pdf]);

  const press = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button) return;
    const el = e.currentTarget, r = el.getBoundingClientRect(), x0 = clamp((e.clientX - r.left) / r.width), y0 = clamp((e.clientY - r.top) / r.height), before = b;
    let next: Area | null = null;
    holdTouch(e);
    follow(e, el, (x, y) => { next = { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) }; setB(next); }, () => { if (!next || next.w < 0.005 || next.h < 0.003) setB(before); });
  };
  const save = () => job.run(async () => {
    if (!b) throw new UserError('Drag a box around the part you want to keep.');
    const { cropPages } = await import('@/lib/engine/pages');
    return { outputs: [{ name: `${baseName(file.name)}-cropped.pdf`, blob: pdfBlob(await cropPages(file, b, all ? undefined : at)) }], message: all ? 'Every page cropped.' : `Page ${at + 1} cropped.`, warn: 'Cropping hides the edges; it doesn’t delete them. Use Redact PDF to remove something private.' };
  });
  const startOver = () => { job.reset(); setFiles([]); };

  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (job.result) return <Results result={job.result} slug="crop" onBack={job.reset} onReset={startOver} />;
  if (error) return <div className="grid gap-4"><Problem error={error} files={files} /><FileDrop exts={['pdf']} onFiles={setFiles} /></div>;
  const n = pdf?.numPages ?? 0;
  return (
    <div>
      <FileBar file={file} onReset={startOver} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div ref={ref} className="order-last grid min-w-0 content-start gap-5 lg:order-first">
          {!pdf && <Opening />}
          {pdf && avail > 0 && <PageView key={at} pdf={pdf} index={at} width={Math.min(avail, 640)} onPointerDown={press} className="touch-pan-y select-none overflow-hidden" style={{ cursor: 'crosshair', touchAction: 'pinch-zoom' }}>
            {b && <div data-testid="crop" className="absolute border-2 border-[#2455e6] shadow-[0_0_0_9999px_rgb(20_24_31/.45)]" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, cursor: 'move' }}
              onPointerDown={(e) => { const el = e.currentTarget.parentElement!, r = el.getBoundingClientRect(), dx = (e.clientX - r.left) / r.width - b.x, dy = (e.clientY - r.top) / r.height - b.y; follow(e, el, (x, y) => setB({ ...b, x: Math.min(1 - b.w, Math.max(0, x - dx)), y: Math.min(1 - b.h, Math.max(0, y - dy)) })); }}>
              {[[0, 0], [1, 0], [0, 1], [1, 1]].map(([cx, cy]) => <span key={`${cx}${cy}`} aria-hidden className="absolute grid size-10 place-items-center" style={{ left: `${cx * 100}%`, top: `${cy * 100}%`, transform: 'translate(-50%,-50%)', cursor: cx === cy ? 'nwse-resize' : 'nesw-resize' }}
                onPointerDown={(e) => { const el = e.currentTarget.closest<HTMLElement>('[data-page]')!, fx = cx ? b.x : b.x + b.w, fy = cy ? b.y : b.y + b.h; follow(e, el, (x, y) => setB({ x: Math.min(x, fx), y: Math.min(y, fy), w: Math.max(0.03, Math.abs(x - fx)), h: Math.max(0.03, Math.abs(y - fy)) })); }}><span className="size-3.5 rounded-full border-2 border-white bg-[#2455e6]" /></span>)}
            </div>}
          </PageView>}
        </div>
        <div className="sheet grid content-start gap-5 self-start p-5 lg:sticky lg:top-20">
          <p>Drag on the page to draw the part to keep, then pull the corners to adjust it.</p>
          {b && <fieldset><legend className="mb-1.5 font-semibold">Trim from each side (%)</legend><div className="grid grid-cols-2 gap-2">
            {(['Left', 'Top', 'Right', 'Bottom'] as const).map((s) => {
              const v = { Left: b.x, Top: b.y, Right: 1 - b.x - b.w, Bottom: 1 - b.y - b.h }[s];
              return <label key={s} className="flex items-center gap-2"><span className="w-14">{s}</span><input type="number" min={0} max={90} className="field !min-h-10" value={Math.round(v * 100)} onChange={(e) => {
                const p = clamp(Number(e.target.value) / 100), d = p - v, nb = { ...b };
                if (s === 'Left') { nb.x = p; nb.w -= d; } else if (s === 'Top') { nb.y = p; nb.h -= d; } else if (s === 'Right') nb.w -= d; else nb.h -= d;
                if (nb.w > 0.03 && nb.h > 0.03) setB(nb);
              }} /></label>;
            })}</div></fieldset>}
          {n > 1 && <>
            <label className="grid gap-1.5"><span className="font-semibold">Page shown</span><input type="number" min={1} max={n} className="field" value={at + 1} onChange={(e) => { const v = Number(e.target.value); if (v >= 1 && v <= n) setAt(v - 1); }} /></label>
            <label className="flex items-center gap-3"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Crop all {n} pages the same way</label>
          </>}
          <Problem error={job.error} files={files} />
          {job.busy ? <Working at={job.at} label={job.label || 'Cropping'} onCancel={job.reset} /> : <button className="btn btn-main min-h-12 text-base" disabled={!pdf || !b} onClick={save}>Crop PDF</button>}
        </div>
      </div>
    </div>
  );
}
