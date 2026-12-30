'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ClipboardPaste, IndentDecrease, IndentIncrease, Plus, Trash2, Undo2, Wand2 } from 'lucide-react';
import { baseName, pdfBlob } from '@/lib/engine/basics';
import type { Mark } from '@/lib/engine/outline';
import type { Result } from '@/lib/specs';
import { FileDrop } from './FileDrop';
import { FileBar, FileNotes, Opening, PageView, Pager, Problem, Results, Working, useFiles, useJob, usePdf, useWidth } from './common';

const engine = () => import('@/lib/engine/outline');
let k = 0;
const nid = () => `m${++k}`;
/** A bookmark and everything that belongs to it. */
const family = (l: Mark[], i: number) => { let end = i + 1; while (end < l.length && l[end].level > l[i].level) end++; return end; };
const tidy = (l: Mark[]) => { let last = -1; return l.map((m) => { const level = Math.max(0, Math.min(m.level, last + 1)); last = level; return level === m.level ? m : { ...m, level }; }); };
type Idea = { title: string; page: number; y: number; level: number };

export default function BookmarkTool({ slug }: { slug: string }) {
  const [files, setFiles] = useFiles(), file = files[0], { pdf, error } = usePdf(file), n = pdf?.numPages ?? 0;
  const [list, setListRaw] = useState<Mark[] | null>(null), [sel, setSel] = useState<string | null>(null), [at, setAt] = useState(0);
  const [panel, setPanel] = useState<'paste' | 'ideas' | null>(null), [ideas, setIdeas] = useState<Idea[]>([]), [off, setOff] = useState<Set<number>>(new Set()), [text, setText] = useState(''), [bad, setBad] = useState<{ line: number; text: string; why: string }[]>([]);
  const [ref, w] = useWidth<HTMLDivElement>(), past = useRef<Mark[][]>([]);
  const job = useJob<Result>(), finder = useJob<Idea[]>(), { reset, fail } = job;
  useEffect(() => {
    setListRaw(null); past.current = []; setSel(null); setAt(0); setPanel(null); setIdeas([]); setBad([]); setText('');
    if (!file || !pdf) return;
    let live = true;
    engine().then((m) => m.readMarks(file)).then((l) => live && setListRaw(l)).catch((e) => live && fail(e));
    return () => { live = false; };
  }, [file, pdf, fail]);
  const setList = useCallback((f: (l: Mark[]) => Mark[]) => setListRaw((l) => { past.current = [...past.current.slice(-99), l ?? []]; return tidy(f(l ?? [])); }), []);
  const { result: found, reset: clearFound } = finder;
  useEffect(() => { if (found) { setIdeas(found); setOff(new Set()); setPanel('ideas'); clearFound(); } }, [found, clearFound]);
  const dirty = past.current.length > 0;
  useEffect(() => { if (!dirty || job.result) return; const warn = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [dirty, job.result]);

  const startOver = () => { reset(); setFiles([]); };
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (job.result) return <Results result={job.result} slug={slug} onBack={reset} onReset={startOver} />;
  if (error) return <div className="grid gap-4"><Problem error={error} files={files} /><FileDrop exts={['pdf']} onFiles={setFiles} /></div>;

  const i = list?.findIndex((m) => m.id === sel) ?? -1, cur = i >= 0 ? list![i] : null;
  const show = (m: Mark) => { setSel(m.id); if (m.page !== null) setAt(m.page); };
  const add = () => { const m: Mark = { id: nid(), title: '', level: cur?.level ?? 0, page: at }; setList((l) => { const p = i >= 0 ? family(l, i) : l.length; return [...l.slice(0, p), m, ...l.slice(p)]; }); setSel(m.id); setTimeout(() => document.getElementById(`t-${m.id}`)?.focus(), 30); };
  /** Moves a bookmark, with those under it, past its neighbour on the same level. */
  const move = (by: -1 | 1) => setList((l) => {
    const end = family(l, i), own = l.slice(i, end), rest = [...l.slice(0, i), ...l.slice(end)];
    if (by > 0) { if (end >= l.length || l[end].level < l[i].level) return l; const p = family(l, end) - own.length; return [...rest.slice(0, p), ...own, ...rest.slice(p)]; }
    let p = i - 1; while (p >= 0 && l[p].level > l[i].level) p--;
    if (p < 0 || l[p].level < l[i].level) return l;
    return [...rest.slice(0, p), ...own, ...rest.slice(p)];
  });
  const nest = (by: -1 | 1) => setList((l) => { const end = family(l, i); return l.map((m, x) => (x >= i && x < end ? { ...m, level: m.level + by } : m)); });
  const remove = () => { setList((l) => l.filter((_, x) => x !== i)); setSel(null); };
  const put = (id: string, p: Partial<Mark>) => setList((l) => l.map((m) => (m.id === id ? { ...m, ...p, ...('page' in p ? { note: undefined, y: undefined } : {}) } : m)));
  const append = (l: { title: string; page: number; level: number; y?: number }[]) => { setList((old) => { const all = [...old, ...l.map((m) => ({ ...m, id: nid() }))]; return all; }); };
  const paste = async () => { const r = (await engine()).parseList(text, n); setBad(r.bad); if (r.marks.length) append(r.marks); setText(r.bad.map((b) => b.text).join('\n')); if (!r.bad.length) setPanel(null); };
  const save = () => job.run(async () => ({ outputs: [{ name: `${baseName(file.name)}-bookmarks.pdf`, blob: pdfBlob(await (await engine()).saveMarks(file, list!)) }], message: list!.length ? `Saved with ${list!.length} bookmark${list!.length === 1 ? '' : 's'}.` : 'Saved without bookmarks.', next: ['split-by-bookmarks'] }));

  const can = { up: false, down: false, in: false, out: false };
  if (cur && list) { const end = family(list, i); let p = i - 1; while (p >= 0 && list[p].level > cur.level) p--; can.up = p >= 0 && list[p].level === cur.level; can.down = end < list.length && list[end].level === cur.level; can.in = i > 0 && list[i - 1].level >= cur.level; can.out = cur.level > 0; }
  return (
    <div><FileBar file={file} onReset={startOver} />
      <div className="mb-3 grid gap-3 empty:hidden"><FileNotes files={files} /><Problem error={job.error ?? finder.error} files={files} />{finder.busy && <Working at={finder.at} label={finder.label} onCancel={finder.reset} />}</div>
      {!list && !job.error && <Opening />}
      {list && <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid min-w-0 content-start gap-3">
          <div className="sheet lift sticky top-[4.5rem] z-20 flex flex-wrap items-center gap-1.5 p-2">
            <button className="btn btn-sm" onClick={add}><Plus />Add</button>
            <button className="btn btn-quiet btn-icon" aria-label="Move up" disabled={!can.up} onClick={() => move(-1)}><ArrowUp /></button><button className="btn btn-quiet btn-icon" aria-label="Move down" disabled={!can.down} onClick={() => move(1)}><ArrowDown /></button>
            <button className="btn btn-quiet btn-icon" aria-label="Put under the one above" disabled={!can.in} onClick={() => nest(1)}><IndentIncrease /></button><button className="btn btn-quiet btn-icon" aria-label="Move out a level" disabled={!can.out} onClick={() => nest(-1)}><IndentDecrease /></button>
            <button className="btn btn-quiet btn-icon" aria-label="Delete bookmark" disabled={!cur} onClick={remove}><Trash2 /></button>
            <button className="btn btn-quiet btn-icon" aria-label="Undo" disabled={!past.current.length} onClick={() => setListRaw(past.current.pop()!)}><Undo2 /></button>
            {job.busy ? <span className="ml-auto text-soft">Saving</span> : <button className="btn btn-main btn-sm ml-auto" disabled={!past.current.length} onClick={save}>Save PDF</button>}
          </div>
          <div className="flex flex-wrap gap-2"><button className="btn btn-sm" aria-expanded={panel === 'paste'} onClick={() => setPanel(panel === 'paste' ? null : 'paste')}><ClipboardPaste />Paste a list</button><button className="btn btn-sm" disabled={finder.busy} onClick={() => finder.run((p) => engine().then((m) => m.suggestMarks(file, p)))}><Wand2 />Suggest from headings</button></div>
          {panel === 'paste' && <div className="sheet grid gap-3 p-4"><label className="grid gap-1"><span className="font-semibold">One bookmark on each line: its name, a comma, then the page</span><textarea dir="auto" rows={7} className="field font-mono" value={text} placeholder={'Chapter 1, 1\n  First section, 3\nChapter 2, 9'} onChange={(e) => setText(e.target.value)} /></label>
            <p className="text-sm text-soft">Spaces in front put a line under the one above it.</p>
            {bad.length > 0 && <div role="alert" className="note"><p className="font-semibold">{bad.length === 1 ? 'One line' : `${bad.length} lines`} couldn’t be read. {bad.length === 1 ? 'It’s' : 'They’re'} still in the box, so you can fix {bad.length === 1 ? 'it' : 'them'}.</p><ul className="mt-1 list-disc pl-5">{bad.map((b) => <li key={b.line}>Line {b.line}, “{b.text}”: {b.why}</li>)}</ul></div>}
            <div className="flex gap-2"><button className="btn btn-main btn-sm" disabled={!text.trim()} onClick={paste}>Add these</button><button className="btn btn-quiet btn-sm" onClick={() => setPanel(null)}>Close</button></div></div>}
          {panel === 'ideas' && <div className="sheet grid gap-3 p-4" data-testid="ideas"><p className="font-semibold">{ideas.length} heading{ideas.length === 1 ? '' : 's'} found. Untick any that aren’t headings.</p>
            <ul className="max-h-80 overflow-y-auto">{ideas.map((m, x) => <li key={x}><label className="flex items-center gap-3 py-1.5" style={{ paddingInlineStart: m.level * 20 }}><input type="checkbox" checked={!off.has(x)} onChange={() => { const s = new Set(off); if (!s.delete(x)) s.add(x); setOff(s); }} /><span dir="auto" className="min-w-0 flex-1 truncate">{m.title}</span><button type="button" className="text-sm underline" onClick={() => setAt(m.page)}>page {m.page + 1}</button></label></li>)}</ul>
            <div className="flex flex-wrap gap-2"><button className="btn btn-main btn-sm" disabled={off.size === ideas.length} onClick={() => { append(ideas.filter((_, x) => !off.has(x))); setPanel(null); }}>Add {ideas.length - off.size}</button><button className="btn btn-quiet btn-sm" onClick={() => setPanel(null)}>Cancel</button></div></div>}
          {list.length ? <ul className="sheet divide-y divide-line" data-testid="marks">{list.map((m) => (
            <li key={m.id} data-level={m.level} className={`flex items-center gap-2 p-1.5 ${m.id === sel ? 'bg-well' : ''}`} style={{ paddingInlineStart: `${0.4 + Math.min(m.level, 6) * 1.4}rem` }} onFocus={() => { if (m.id !== sel) show(m); }} onPointerDown={() => show(m)}>
              <input id={`t-${m.id}`} dir="auto" aria-label="Bookmark name" className="field !min-h-10 min-w-0 flex-1" placeholder="Name" value={m.title} onChange={(e) => put(m.id, { title: e.target.value })} />
              <label className="flex shrink-0 items-center gap-1.5"><span className="text-sm text-soft">{m.page === null ? '' : 'page'}</span><PageBox page={m.page} count={n} set={(page) => { put(m.id, { page }); setAt(page); }} title={m.title} /></label>
              {m.note && <span className="max-w-32 shrink-0 truncate text-sm text-soft" title={m.note}>{m.note}</span>}
            </li>))}</ul> : <p className="note">This PDF has no bookmarks yet. Add one for the page shown, paste a list, or let the headings suggest some.</p>}
        </div>
        <div className="grid content-start gap-3 self-start lg:sticky lg:top-20">
          <div className="flex flex-wrap items-center gap-2"><Pager at={at} count={n} set={setAt} />{cur && cur.page !== at && <button className="btn btn-sm" onClick={() => put(cur.id, { page: at })}>Use this page</button>}</div>
          <div ref={ref}>{pdf && w > 0 && <PageView key={at} pdf={pdf} index={at} width={w} />}</div>
        </div>
      </div>}
    </div>
  );
}

function PageBox({ page, count, set, title }: { page: number | null; count: number; set: (p: number) => void; title: string }) {
  const [raw, setRaw] = useState<string | null>(null);
  return <input type="number" min={1} max={count} aria-label={`Page for ${title || 'this bookmark'}`} className="field !min-h-10 !w-20" value={raw ?? (page === null ? '' : page + 1)} onChange={(e) => { const v = Number(e.target.value); if (Number.isInteger(v) && v >= 1 && v <= count) { setRaw(null); set(v - 1); } else setRaw(e.target.value); }} onBlur={() => setRaw(null)} />;
}
