'use client';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { WifiOff } from 'lucide-react';
import { baseName, pdfBlob } from '@/lib/engine/basics';
import type { Mark, Redacted } from '@/lib/engine/redact';
import type { Result } from '@/lib/specs';
import { saveForOffline } from '@/lib/offline';
import { FileDrop } from './FileDrop';
import { FileBar, Problem, Results, Working, useFiles, useJob } from './common';
import { ReportButtons, checkWords } from './ReportButtons';
import { type Doc, type Options, RedactEditor, StillThere, removedList } from './RedactEditor';

const Batch = dynamic(() => import('./BatchRedact'), { ssr: false, loading: () => <div aria-busy className="sheet lift min-h-72" /> });
const engine = () => import('@/lib/engine/redact');
/** Loads every part of the tool now instead of when it's first needed. */
const everything = () => Promise.all([engine(), import('@/lib/engine/patterns'), import('@/lib/engine/letters'), import('@/lib/engine/pages'), import('@/lib/engine/report'), import('jszip'), import('./BatchRedact'), import('@/lib/engine/pdfjs').then((m) => m.getPdfjs())]);

export function useOffline() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    // Waits for the page to settle, so saving files doesn't slow the first look at it.
    const t = setTimeout(() => saveForOffline(everything).then((ok) => live && setReady(ok)).catch(() => {}), 1200);
    return () => { live = false; clearTimeout(t); };
  }, []);
  return ready;
}

export default function RedactTool() {
  const [files, setFiles] = useFiles(), offline = useOffline(), startOver = () => setFiles([]);
  const badge = offline && <p role="status" className="flex items-center gap-1.5 text-[.9375rem] text-soft"><WifiOff aria-hidden className="size-4" />Ready to use offline</p>;
  if (files.length > 1) return <Batch files={files} badge={badge} onReset={startOver} />;
  if (files.length) return <OneFile file={files[0]} badge={badge} onReset={startOver} onFiles={setFiles} />;
  return <>{badge && <div className="mb-3">{badge}</div>}<FileDrop exts={['pdf']} multiple onFiles={setFiles} /></>;
}

function OneFile({ file, badge, onReset, onFiles }: { file: File; badge: React.ReactNode; onReset: () => void; onFiles: (f: File[]) => void }) {
  const [doc, setDoc] = useState<Doc | null>(null), [options, setOptions] = useState<Options>({ color: '#000000', searchable: false, lang: 'eng' });
  const [kept, setKept] = useState(false);
  const opening = useJob<null>(), job = useJob<Redacted>();
  const { run: open, reset: close } = opening;

  useEffect(() => {
    setDoc(null); setKept(false); close();
    let live = true;
    open(async () => {
      const { addMarks, prepare, readReady } = await engine(), ready = await prepare(file);
      if (live) setDoc({ file, ready, letters: null, marks: ready.covered });
      const letters = await readReady(ready);
      if (live) setDoc((d) => d && { ...d, letters, marks: addMarks(d.marks, ready.covered) });
      return null;
    });
    return () => { live = false; };
  }, [file, open, close]);

  const setMarks = (marks: Mark[]) => { setDoc((d) => d && { ...d, marks }); setKept(false); job.reset(); };
  const save = () => { if (!doc?.letters) return; const { ready, letters, marks } = doc; job.run(async (p) => (await engine()).redact(ready, letters, marks, { color: options.color, searchable: options.searchable ? [options.lang] : undefined }, p)); };
  if (opening.error) return <div className="grid gap-4"><Problem error={opening.error} files={[file]} /><FileDrop exts={['pdf']} multiple onFiles={onFiles} /></div>;
  const r = job.result, stuck = r?.check.hidden ?? [], left = !stuck.length && !kept ? r?.check.visible ?? [] : [];
  if (doc && r && !stuck.length && !left.length) {
    const pics = r.pictures.length, extra = pics - new Set(doc.marks.map((m) => m.page)).size, removed = removedList(doc.ready);
    const result: Result = {
      outputs: [{ name: `${baseName(file.name)}-redacted.pdf`, blob: pdfBlob(r.bytes) }],
      message: `${doc.marks.length} area${doc.marks.length === 1 ? '' : 's'} permanently removed.`,
      warn: `Final check: ${kept ? 'passed, except for the words you chose to leave.' : 'none of the marked words were found in the finished file.'} The marked page${pics - extra === 1 ? ' is' : 's are'} now ${pics - extra === 1 ? 'an image' : 'images'}.${extra ? ` So ${extra === 1 ? 'is 1 other page' : `are ${extra} other pages`} that held hidden content.` : ''}${removed.length ? ` Also removed: ${removed.join(', ')}.` : ''} Look through the file yourself before you share it.`,
    };
    return <Results result={result} slug="redact" onBack={() => { setKept(false); job.reset(); }} onReset={onReset}>
      <ReportButtons files={[{ name: file.name, marks: doc.marks, check: checkWords(kept) }]} />
    </Results>;
  }
  return (
    <div>
      <FileBar file={file} onReset={onReset}>{badge}</FileBar>
      {!doc ? <div className="sheet p-6"><Working at={0} label="Opening the PDF" onCancel={onReset} /></div> : (
        <RedactEditor key={doc.ready.name + doc.ready.file.size} doc={doc} setMarks={setMarks} options={options} setOptions={(o) => { setOptions(o); job.reset(); }} left={left} disabled={job.busy} finish={save}>
          <Problem error={job.error} files={[file]} />
          {stuck.length > 0 && <div role="alert" className="rounded-md border border-bad/40 p-4"><p className="font-medium text-bad">The download is blocked because the final check failed.</p><p className="mt-1">The finished file still holds {stuck.join(', ')}. Nothing was saved. Mark the whole of each page that has private details, then try again.</p></div>}
          {left.length > 0 ? <StillThere left={left} onBack={job.reset} onKeep={() => setKept(true)} onMark={async () => { const { addMarks } = await engine(); setMarks(addMarks(doc.marks, left.map((l) => ({ page: l.page, x: l.x, y: l.y, w: l.w, h: l.h, kind: 'Word or phrase', word: l.text })))); }} />
            : job.busy ? <Working at={job.at} label={job.label || 'Removing'} onCancel={job.reset} /> : <button className="btn btn-main min-h-12 text-base" disabled={!doc.letters || !doc.marks.length} onClick={save}>Redact PDF</button>}
        </RedactEditor>
      )}
    </div>
  );
}
