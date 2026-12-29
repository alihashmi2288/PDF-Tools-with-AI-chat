'use client';
import { useEffect, useState } from 'react';
import { ArrowLeft, Download, Package, X } from 'lucide-react';
import { type Output, baseName, explain, formatSize, pdfBlob, zip } from '@/lib/engine/basics';
import type { PageLetters } from '@/lib/engine/letters';
import type { Left, Mark, Ready } from '@/lib/engine/redact';
import type { ReportFile } from '@/lib/engine/report';
import { toWords } from '@/lib/lists';
import { useApp } from '@/components/shell/Providers';
import { Problem, Working, download, useJob } from './common';
import { type Options, RedactEditor, StillThere } from './RedactEditor';
import { ReportButtons, checkWords } from './ReportButtons';
import { SavedLists, type Wanted, WantedForm } from './SavedLists';

type Status = 'waiting' | 'review' | 'checked' | 'done' | 'failed';
const SAYS: Record<Status, string> = { waiting: 'Waiting', review: 'Needs review', checked: 'Checked', done: 'Done', failed: 'Failed' };
interface Item { id: number; file: File; status: Status; note?: string; ready?: Ready; marks: Mark[]; scans?: number; left?: Left[]; bytes?: Uint8Array; kept?: boolean }
const s = (n: number) => (n === 1 ? '' : 's');
const engine = () => import('@/lib/engine/redact');

export default function BatchRedact({ files, badge, onReset }: { files: File[]; badge: React.ReactNode; onReset: () => void }) {
  const { toast } = useApp();
  const [items, setItems] = useState<Item[]>(() => files.map((file, id) => ({ id, file, status: 'waiting', marks: [] })));
  const [wanted, setWanted] = useState<Wanted>({ words: '', patterns: [] }), [options, setOptions] = useState<Options>({ color: '#000000', searchable: false, lang: 'eng' });
  const [open, setOpen] = useState<number | null>(null), [now, setNow] = useState<number | null>(null), [letters, setLetters] = useState<PageLetters[] | null>(null), [packing, setPacking] = useState(false);
  const job = useJob<string>();
  const put = (id: number, more: Partial<Item>) => setItems((all) => all.map((x) => (x.id === id ? { ...x, ...more } : x)));
  const cancel = () => { job.reset(); setNow(null); };

  const item = items.find((x) => x.id === open), ready = item?.ready;
  // Letters are read again for each file as it's opened, so a long list doesn't fill the memory.
  useEffect(() => {
    setLetters(null);
    if (!ready) return;
    let live = true;
    engine().then((m) => m.readReady(ready)).then((l) => { if (live) setLetters(l); }).catch((e) => { console.error(e); if (live) toast(explain(e).message, 'bad'); });
    window.scrollTo({ top: 0 });
    return () => { live = false; };
  }, [ready, toast]);

  /** Opens every unfinished file in turn and marks what was asked for. */
  const findAll = () => job.run(async (p) => {
    const words = toWords(wanted.words), what = [...words.map((word) => ({ word })), ...wanted.patterns.map((pattern) => ({ pattern }))];
    const { addMarks, findMarks, prepare, readReady } = await engine(), todo = items.filter((x) => x.status !== 'done' && x.status !== 'failed');
    let found = 0, bad = 0;
    try {
      for (const [i, x] of todo.entries()) {
        const label = `File ${i + 1} of ${todo.length}: ${x.file.name}`;
        p(i / todo.length, label); setNow(x.id);
        try {
          const r = x.ready ?? (await prepare(x.file)); p((i + 0.3) / todo.length, label);
          const l = await readReady(r, (at) => p((i + 0.3 + at * 0.6) / todo.length, label)), before = x.ready ? x.marks : r.covered, marks = what.reduce((m, w) => addMarks(m, findMarks(l, w)), before);
          p((i + 1) / todo.length, label); found += marks.length - before.length;
          const same = marks.length === before.length && x.ready;
          put(x.id, { ready: r, marks, scans: l.filter((q) => !q.letters.length).length, status: same ? x.status : 'review', ...(same ? {} : { left: undefined, bytes: undefined, kept: false }) });
        } catch (e) {
          p(i / todo.length, label); // stops here if this was cancelled
          bad++; put(x.id, { status: 'failed', note: explain(e).message });
        }
      }
      return `${found} place${s(found)} marked.${bad ? ` ${bad} file${s(bad)} couldn’t be opened.` : ''} Now open and check each file.`;
    } finally { setNow(null); }
  });

  /** Writes and checks every file a person has approved. */
  const finish = () => job.run(async (p) => {
    const { readReady, redact } = await engine(), todo = items.filter((x) => x.status === 'checked' && x.ready);
    let done = 0;
    try {
      for (const [i, x] of todo.entries()) {
        const label = `File ${i + 1} of ${todo.length}: ${x.file.name}`;
        p(i / todo.length, label); setNow(x.id);
        try {
          const l = await readReady(x.ready!), r = await redact(x.ready!, l, x.marks, { color: options.color, searchable: options.searchable ? [options.lang] : undefined }, (at) => p((i + at) / todo.length, label));
          p((i + 1) / todo.length, label);
          if (r.check.hidden.length) put(x.id, { status: 'failed', note: `The final check failed, so it can’t be downloaded: the finished file still holds ${r.check.hidden.join(', ')}.` });
          else if (r.check.visible.length) put(x.id, { status: 'review', left: r.check.visible, bytes: r.bytes });
          else { done++; put(x.id, { status: 'done', bytes: r.bytes }); }
        } catch (e) {
          p(i / todo.length, label);
          put(x.id, { status: 'failed', note: explain(e).message });
        }
      }
      return `${done} file${s(done)} finished.${done < todo.length ? ' Look at the others in the list.' : ''}`;
    } finally { setNow(null); }
  });

  const setMarks = (id: number) => (marks: Mark[]) => put(id, { marks, status: 'review', left: undefined, bytes: undefined, kept: false });
  const count = (st: Status) => items.filter((x) => x.status === st).length;

  if (item?.ready) {
    const at = items.indexOf(item), next = items.find((x, i) => i > at && x.status === 'review') ?? items.find((x) => x.id !== item.id && x.status === 'review');
    const approve = () => { if (item.status !== 'done') put(item.id, { status: 'checked', note: undefined }); setOpen(next ? next.id : null); };
    return (
      <div data-testid="review">
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button className="btn btn-sm" onClick={() => setOpen(null)}><ArrowLeft />All files</button>
          <p className="min-w-0 max-w-full truncate font-semibold">{item.file.name}</p><span className="text-soft">File {at + 1} of {items.length}</span>{badge}
        </div>
        <RedactEditor key={item.id} doc={{ file: item.file, ready: item.ready, letters, marks: item.marks }} setMarks={setMarks(item.id)} options={options} setOptions={setOptions} left={item.left} finish={approve} finishName="Checked">
          {item.left?.length ? <StillThere left={item.left} onBack={() => put(item.id, { left: undefined, bytes: undefined })} onKeep={() => { put(item.id, { status: 'done', kept: true, left: undefined }); setOpen(null); }}
            onMark={async () => { const { addMarks } = await engine(); setMarks(item.id)(addMarks(item.marks, item.left!.map((l) => ({ page: l.page, x: l.x, y: l.y, w: l.w, h: l.h, kind: 'Word or phrase', word: l.text })))); }} />
            : <>
              <button className="btn btn-main min-h-12 text-base" disabled={!letters || !item.marks.length} onClick={approve}>{next ? 'Checked, open the next file' : 'Checked'}</button>
              {!item.marks.length && <p className="text-[.9375rem] text-soft">Nothing is marked in this file. Mark something, or go back and take it off the list.</p>}
            </>}
        </RedactEditor>
      </div>
    );
  }

  const names = new Set<string>(), nameFor = (x: Item) => { const base = `${baseName(x.file.name)}-redacted`; let n = `${base}.pdf`; for (let i = 2; names.has(n.toLowerCase()); i++) n = `${base}-${i}.pdf`; names.add(n.toLowerCase()); return n; };
  const outputs = items.flatMap((x): (Output & { id: number })[] => (x.status === 'done' && x.bytes ? [{ id: x.id, name: nameFor(x), blob: pdfBlob(x.bytes) }] : []));
  const report: ReportFile[] = items.map((x) => ({ name: x.file.name, marks: x.status === 'done' ? x.marks : [], check: x.status === 'done' ? checkWords(!!x.kept) : x.status === 'failed' ? `Not finished. ${x.note ?? ''}`.trim() : 'Not finished yet.' }));
  const checked = count('checked'), unfinished = items.length - count('done') - count('failed'), fresh = items.every((x) => x.status === 'waiting'), empty = !wanted.words.trim() && !wanted.patterns.length;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2"><p className="font-semibold">{items.length} files</p>{badge}<button className="btn btn-sm btn-quiet ml-auto" onClick={onReset}>Use other files</button></div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="order-last grid min-w-0 grid-cols-1 content-start gap-5 lg:order-first">
          {outputs.length > 0 && !job.busy && <section data-testid="result" className="sheet lift grid gap-5 p-6">
            <h2 className="text-2xl"><span className="hl">Done.</span> {outputs.length} file{s(outputs.length)} passed the final check.</h2>
            <p className="note">Only files that passed are in the ZIP.{unfinished + count('failed') > 0 ? ` ${unfinished + count('failed')} ${unfinished + count('failed') === 1 ? 'isn’t' : 'aren’t'} in it.` : ''} Look through the files yourself before you share them.</p>
            <div><button className="btn btn-main min-h-12 px-6 text-base" disabled={packing} onClick={async () => { setPacking(true); try { download(await zip(outputs, 'mittenfold-redacted.zip')); } catch (e) { toast(explain(e).message, 'bad'); } finally { setPacking(false); } }}><Package />{packing ? 'Packing' : 'Download all as a ZIP'}</button></div>
            <ReportButtons files={report} />
          </section>}
          <ul className="sheet divide-y divide-line" aria-label="Files">
            {items.map((x) => { const out = outputs.find((o) => o.id === x.id); return (
              <li key={x.id} data-testid="item" className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                <div className="min-w-0 flex-1 basis-56"><p className="truncate font-medium" title={x.file.name}>{x.file.name}</p>
                  <p className="text-[.9375rem] text-soft">{x.status === 'failed' ? <span className="text-bad">{x.note}</span> : x.ready ? <>{x.marks.length ? `${x.marks.length} marked` : 'Nothing marked'}{x.scans ? `, ${x.scans} page${s(x.scans)} without readable text` : ''}{x.ready.found.signed ? ', digitally signed' : ''}{x.left?.length ? <span className="text-bad">, marked words are still in the text</span> : ''}</> : formatSize(x.file.size)}</p></div>
                <span data-testid="status" className={`rounded-sm px-2 py-0.5 text-[.9375rem] font-medium ${x.status === 'failed' ? 'bg-well text-bad' : x.status === 'checked' || x.status === 'done' ? 'bg-blue-wash text-blue-text' : 'bg-well'}`}>{now === x.id ? 'Working' : SAYS[x.status]}</span>
                {x.ready && <button className={`btn btn-sm ${x.status === 'review' ? 'btn-main' : ''}`} disabled={job.busy} aria-label={`Review ${x.file.name}`} onClick={() => setOpen(x.id)}>Review</button>}
                {out && <button className="btn btn-sm btn-icon" aria-label={`Download ${out.name}`} onClick={() => download(out)}><Download /></button>}
                <button className="btn btn-sm btn-quiet btn-icon" disabled={job.busy} aria-label={`Take ${x.file.name} off the list`} onClick={() => { const rest = items.filter((q) => q.id !== x.id); if (rest.length) setItems(rest); else onReset(); }}><X /></button>
              </li>); })}
          </ul>
        </div>
        <div className="sheet grid content-start gap-5 self-start p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
          <p>{fresh ? 'Choose what to look for in all of these files. You check each file before anything is saved.' : 'Open each file, check its marks, then finish them together.'}</p>
          <WantedForm value={wanted} onChange={setWanted} disabled={job.busy} />
          <SavedLists busy={job.busy} current={wanted} onUse={(l) => { setWanted({ words: toWords([wanted.words, ...l.words].join('\n')).join('\n'), patterns: [...new Set([...wanted.patterns, ...l.patterns])] }); toast(`“${l.name}” added. Press the button below to mark the files.`); }} />
          <div className="grid gap-4 bg-sheet lg:sticky lg:-bottom-5 lg:-mx-5 lg:-mb-5 lg:border-t lg:border-line lg:p-5">
            <Problem error={job.error} />
            {job.result && <p role="status">{job.result}</p>}
            {job.busy ? <Working at={job.at} label={job.label || 'Starting'} onCancel={cancel} /> : <>
              {!fresh && <p className="note">Automatic marking can miss things. Check every page.</p>}
              {checked > 0 && <button className="btn btn-main min-h-12 text-base" onClick={finish}>Redact {checked} checked file{s(checked)}</button>}
              {unfinished > 0 && <button className={`btn min-h-12 ${checked ? '' : fresh ? 'btn-main text-base' : ''}`} onClick={findAll}>{fresh && empty ? `Open ${items.length} files to mark by hand` : `Mark in ${unfinished === items.length ? 'all files' : `${unfinished} unfinished file${s(unfinished)}`}`}</button>}
            </>}
          </div>
        </div>
      </div>
    </div>
  );
}
