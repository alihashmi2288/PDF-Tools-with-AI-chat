'use client';
import { useEffect } from 'react';
import { SquareDashed } from 'lucide-react';
import type { Problem as Found, Report } from '@/lib/engine/check';
import { useApp } from '@/components/shell/Providers';
import { FileDrop } from './FileDrop';
import { FileBar, Problem, Working, useFiles, useJob } from './common';

const s = (n: number) => (n === 1 ? '' : 's');
function List({ problems }: { problems: Found[] }) {
  return (
    <ul className="grid gap-4">{problems.map((p) => (
      <li key={p.title}>
        <p className="font-semibold">{p.title}{p.count > 1 && <span className="font-normal text-soft"> ({p.count})</span>}</p>
        <p className="text-soft">{p.why}</p>
        {p.found.length > 0 && <ul className="mt-1.5 grid gap-1">{p.found.map((f) => <li key={f} className="break-words border-l-4 border-mark bg-well px-3 py-1 [overflow-wrap:anywhere]" dir="auto">{f}</li>)}{p.count > p.found.length && <li className="px-3 text-[.9375rem] text-soft">and more like this</li>}</ul>}
      </li>))}
    </ul>
  );
}

export default function CheckTool() {
  const { send } = useApp(), [files, setFiles] = useFiles(), file = files[0], job = useJob<Report>(), { run, reset } = job;
  useEffect(() => {
    reset();
    if (file) run(async (p) => (await import('@/lib/engine/check')).checkRedaction(file, p));
  }, [file, run, reset]);

  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (job.error) return <div className="grid gap-4"><Problem error={job.error} files={files} /><FileDrop exts={['pdf']} onFiles={setFiles} /></div>;
  const r = job.result, bad = r?.pages.filter((p) => p.problems.length) ?? [], scans = r?.pages.filter((p) => p.scan).map((p) => p.page + 1) ?? [];
  return (
    <div>
      <FileBar file={file} onReset={() => setFiles([])} />
      {!r ? <div className="sheet p-6"><Working at={job.at} label={job.label || 'Opening the PDF'} onCancel={() => setFiles([])} /></div> : (
        <section data-testid="result" className="sheet lift grid gap-6 p-6 sm:p-8">
          <div className="grid gap-4">
            <h2 className="text-2xl">{r.total ? `We found ${r.total} thing${s(r.total)} to look at` : 'We found no common redaction problems'}</h2>
            <p className="note">This looks for common mistakes only. It can’t tell whether something private is still readable on a page, so look through every page yourself too.{scans.length > 0 && ` ${scans.length === r.pages.length ? 'This PDF has' : `Page${s(scans.length)} ${scans.slice(0, 10).join(', ')}${scans.length > 10 ? ' and more' : ''} ${scans.length === 1 ? 'has' : 'have'}`} no text to check, only pictures or drawings.`}</p>
            {r.total > 0 && <div><button className="btn btn-main min-h-12 px-6 text-base" onClick={() => send([file], '/tools/redact')}><SquareDashed />Open in Redact PDF</button></div>}
          </div>
          {bad.map((p) => <div key={p.page} data-testid="page-report" className="border-t border-line pt-5"><h3 className="mb-3 text-lg">Page {p.page + 1}</h3><List problems={p.problems} /></div>)}
          {r.file.length > 0 && <div data-testid="file-report" className="border-t border-line pt-5"><h3 className="mb-3 text-lg">The whole file</h3><List problems={r.file} /></div>}
        </section>
      )}
    </div>
  );
}
