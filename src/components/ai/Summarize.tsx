'use client';
import { useEffect, useRef, useState } from 'react';
import { Download, MessageSquare, X } from 'lucide-react';
import { useApp } from '@/components/shell/Providers';
import { FileDrop } from '@/components/tool/FileDrop';
import { CopyButton, FileBar, PageView, Pager, Problem, Working, download, useFiles, useJob, usePdf, useWidth } from '@/components/tool/common';
import { LANGS } from '@/lib/langs';
import { SECTIONS, WARN, asText, gaps, summarize, summaryFile, type Length, type Summary } from '@/lib/summary';
import { Notice, Seg } from './AiTools';

export function Summarize() {
  const { send } = useApp();
  const [files, setFiles] = useFiles(), file = files[0], { pdf, error } = usePdf(file);
  const [length, setLength] = useState<Length>('medium'), [lang, setLang] = useState(''), [at, setAt] = useState<number | null>(null);
  const job = useJob<Summary>(), save = useJob<true>(), r = job.result;
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles}><Notice /></FileDrop>;
  const startOver = () => { job.reset(); save.reset(); setAt(null); setFiles([]); };
  if (!r) return (
    <div className="max-w-xl"><FileBar file={file} onReset={startOver} /><div className="sheet grid gap-5 p-5">
      <Seg name="len" label="Length" value={length} set={setLength} options={[['short', '5 points'], ['medium', 'Medium'], ['long', 'Detailed']]} />
      <label className="grid gap-1.5"><span className="font-semibold">Language of the summary</span><select className="field" value={lang} onChange={(e) => setLang(e.target.value)}><option value="">Same as the document</option>{LANGS.map((l) => <option key={l}>{l}</option>)}</select></label>
      <Notice />
      <Problem error={error ?? job.error} files={files} />
      {job.busy ? <Working at={job.at} label={job.label} onCancel={job.reset} /> : <button className="btn btn-main min-h-12" disabled={!pdf} onClick={() => job.run((p) => summarize(file, length, lang, p))}>Summarize</button>}
    </div></div>
  );
  const get = (kind: 'pdf' | 'docx' | 'txt') => save.run(async (p) => { download(await summaryFile(file.name, r, kind, p)); return true; });
  return (
    <div className="max-w-3xl"><FileBar file={file} onReset={startOver}><button className="btn btn-sm" onClick={job.reset}>Change options</button></FileBar>
      <article className="sheet lift grid gap-6 p-6 sm:p-8" data-testid="summary">
        <p dir="auto" className="text-lg font-medium">{r.overview}</p>
        {SECTIONS.map(([k, title]) => r[k].length > 0 && <section key={k}><h2 className="mb-3 text-xl">{title}</h2>
          <ul className="grid gap-3">{r[k].map((f, i) => <li key={i} dir="auto" className="border-s-2 border-line ps-4">{f.text}{' '}
            {f.page > 0 ? <button className="rounded-sm bg-well px-1.5 py-0.5 text-sm font-semibold underline underline-offset-2" aria-label={`Open page ${f.page}`} onClick={() => setAt(f.page - 1)}>page {f.page}</button> : <span className="text-sm text-soft">page not confirmed</span>}</li>)}</ul></section>)}
        {gaps(r).map((g) => <p key={g} className="note">{g}</p>)}
        <p className="text-soft">{WARN} Open the pages to check anything that matters.</p>
        <Problem error={save.error} files={files} />
        <div className="flex flex-wrap gap-2 border-t border-line pt-5"><CopyButton text={asText(file.name, r)} />{([['pdf', 'PDF'], ['docx', 'Word'], ['txt', 'TXT']] as const).map(([k, n]) => <button key={k} className="btn btn-sm" disabled={save.busy} onClick={() => get(k)}><Download />{n}</button>)}
          <button className="btn btn-sm" onClick={() => send([file], '/chat')}><MessageSquare />Ask a question</button></div>
      </article>
      <PageDialog pdf={pdf} at={at} set={setAt} />
    </div>
  );
}

function PageDialog({ pdf, at, set }: { pdf: ReturnType<typeof usePdf>['pdf']; at: number | null; set: (n: number | null) => void }) {
  const box = useRef<HTMLDialogElement>(null), [ref, w] = useWidth<HTMLDivElement>(), open = at !== null && !!pdf;
  useEffect(() => { if (open) { if (!box.current!.open) box.current!.showModal(); } else box.current?.close(); }, [open]);
  return (
    <dialog ref={box} onClose={() => set(null)} aria-label="Page from the document" className="m-auto w-[min(48rem,calc(100vw-1.5rem))] rounded-lg border border-line bg-sheet p-4 text-ink backdrop:bg-black/50">
      <div className="mb-3 flex items-center justify-between gap-3">{open && <Pager at={at!} count={pdf!.numPages} set={set} />}<button className="btn btn-quiet btn-icon" aria-label="Close" onClick={() => box.current?.close()}><X /></button></div>
      <div ref={ref} className="max-h-[75dvh] overflow-y-auto">{open && w > 0 && <PageView key={at} pdf={pdf!} index={at!} width={w} />}</div>
    </dialog>
  );
}
