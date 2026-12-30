'use client';
import { useEffect, useState } from 'react';
import { UserError, baseName, pdfBlob } from '@/lib/engine/basics';
import type { Result } from '@/lib/specs';
import { FileDrop } from './FileDrop';
import { AreaPage, type Area } from './AreaPage';
import { FileBar, Opening, Problem, Results, Working, useFiles, useJob, usePdf, useWidth } from './common';
import { clamp } from './drag';

export default function CropTool() {
  const [files, setFiles] = useFiles();
  const file = files[0];
  const { pdf, error } = usePdf(file);
  const [b, setB] = useState<Area | null>(null), [all, setAll] = useState(true), [at, setAt] = useState(0);
  const [ref, avail] = useWidth<HTMLDivElement>();
  const job = useJob<Result>();
  useEffect(() => { setAt(0); setB(pdf ? { x: 0.08, y: 0.08, w: 0.84, h: 0.84 } : null); }, [pdf]);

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
          {pdf && avail > 0 && <AreaPage key={at} pdf={pdf} at={at} width={Math.min(avail, 640)} b={b} setB={setB} />}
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
