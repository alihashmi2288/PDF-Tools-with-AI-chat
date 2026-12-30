'use client';
import { useEffect, useState } from 'react';
import { baseName, pdfBlob } from '@/lib/engine/basics';
import type { Comment, Kind } from '@/lib/engine/comments';
import type { Result } from '@/lib/specs';
import { FileDrop } from './FileDrop';
import { FileBar, FileNotes, Opening, Pager, Problem, ResultPreview, Results, Working, useFiles, useJob, usePdf } from './common';

const engine = () => import('@/lib/engine/comments');
type Engine = Awaited<ReturnType<typeof engine>>;
export default function CommentsTool({ slug }: { slug: string }) {
  const [files, setFiles] = useFiles(), file = files[0], { pdf, error } = usePdf(file), n = pdf?.numPages ?? 0;
  const [list, setList] = useState<Comment[] | null>(null), [off, setOff] = useState<Set<Kind>>(new Set()), [at, setAt] = useState(0), [names, setNames] = useState<Engine['KINDS'] | null>(null), [all, setAll] = useState(false);
  const job = useJob<Result>(), { reset, fail } = job;
  useEffect(() => {
    setList(null); setOff(new Set()); setAt(0); setAll(false);
    if (!file) return;
    let live = true;
    engine().then(async (m) => { const l = await m.findComments(file); if (!live) return; setNames(m.KINDS); setList(l); if (l.length) setAt(l[0].page); }).catch((e) => live && fail(e));
    return () => { live = false; };
  }, [file, fail]);
  const startOver = () => { reset(); setFiles([]); };
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (job.result) return <Results result={job.result} slug={slug} onBack={reset} onReset={startOver} />;
  if (error) return <div className="grid gap-4"><Problem error={error} files={files} /><FileDrop exts={['pdf']} onFiles={setFiles} /></div>;
  const kinds = names && list ? (Object.keys(names) as Kind[]).filter((k) => list.some((c) => c.kind === k)) : [], use = new Set(kinds.filter((k) => !off.has(k))), count = list?.filter((c) => use.has(c.kind)).length ?? 0;
  // Every kind there is counts as "all", so that pop-up windows left behind by another program go too.
  const chosen = () => (use.size === kinds.length ? new Set(Object.keys(names!) as Kind[]) : use);
  const go = () => job.run(async (p) => {
    p(0.3, 'Removing');
    const m = await engine(), r = await m.removeComments(file, chosen()), left = await m.findComments(pdfBlob(r.bytes));
    return { outputs: [{ name: `${baseName(file.name)}-no-comments.pdf`, blob: pdfBlob(r.bytes) }], message: `${r.removed} comment${r.removed === 1 ? '' : 's'} and marks removed. ${left.length ? `${left.length} of the kinds you kept are still there.` : 'The saved file was checked, and none are left.'}`, next: ['redact', 'flatten-pdf'] };
  });
  const shown = all ? list : list?.slice(0, 100);
  return (
    <div><FileBar file={file} onReset={startOver} />
      {!list && !job.error && <Opening />}
      <Problem error={!list ? job.error : null} files={files} />
      {list && !list.length && <div className="note max-w-2xl" data-testid="none"><p className="font-semibold">This PDF has no comments or marks that can be taken off.</p><p>If you can see some, they’re already part of the page, as they are in a scan or a flattened PDF.</p></div>}
      {list && list.length > 0 && names && <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="order-last grid min-w-0 content-start gap-3 lg:order-first">
          {n > 1 && <Pager at={at} count={n} set={setAt} />}
          <ResultPreview deps={[file, at, [...use].join()]} make={async () => ({ blob: use.size ? pdfBlob((await (await engine()).removeComments(file, chosen())).bytes) : file, page: at })} caption={`Page ${at + 1} as it will look`} alt={`Page ${at + 1} without the chosen marks`} />
        </div>
        <div className="grid content-start gap-5 self-start">
          <div className="sheet grid gap-4 p-5">
            <fieldset><legend className="mb-2 font-semibold">Remove</legend><div className="grid gap-2">{kinds.map((k) => { const c = list.filter((x) => x.kind === k).length; return <label key={k} className="flex items-center gap-3"><input type="checkbox" checked={!off.has(k)} onChange={() => { const s = new Set(off); if (!s.delete(k)) s.add(k); setOff(s); }} />{c} {names[k][c === 1 ? 0 : 1]}</label>; })}</div></fieldset>
            <p className="text-sm text-soft">Links and form boxes stay. Some programs store typed text and drawn signatures as text boxes or stamps too, so check the preview.</p>
            <FileNotes files={files} /><Problem error={job.error} files={files} />
            {job.busy ? <Working at={job.at} label={job.label} onCancel={reset} /> : <button className="btn btn-main min-h-12 text-base" disabled={!count} onClick={go}>Remove {count}</button>}
          </div>
          <section className="sheet p-5"><h2 className="mb-2 text-lg">What was found</h2><ul className="max-h-96 divide-y divide-line overflow-y-auto" data-testid="found">{shown!.map((c) => <li key={`${c.page}-${c.index}`}><button className={`w-full py-2 text-left ${off.has(c.kind) ? 'text-soft' : ''}`} onClick={() => setAt(c.page)}><span className="font-medium">Page {c.page + 1}, {c.type.toLowerCase()}</span>{c.by && <span className="text-soft"> by <bdi>{c.by}</bdi></span>}{c.text && <span dir="auto" className="line-clamp-2 text-sm [overflow-wrap:anywhere]">{c.text}</span>}</button></li>)}</ul>{shown!.length < list.length && <button className="btn btn-sm mt-3" onClick={() => setAll(true)}>Show all {list.length}</button>}</section>
        </div>
      </div>}
    </div>
  );
}
