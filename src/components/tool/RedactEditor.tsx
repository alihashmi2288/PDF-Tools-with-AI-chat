'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Search, Undo2, X } from 'lucide-react';
import { OCR_LANGS } from '@/lib/engine/basics';
import type { PageLetters } from '@/lib/engine/letters';
import type { Left, Mark, Ready } from '@/lib/engine/redact';
import { useApp } from '@/components/shell/Providers';
import { Opening, PageView, holdTouch, usePdf, useWidth } from './common';
import { clamp, follow } from './drag';
import { SavedLists } from './SavedLists';

export interface Options { color: string; searchable: boolean; lang: string }
/** One file being redacted. */
export interface Doc { file: File; ready: Ready; letters: PageLetters[] | null; marks: Mark[] }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const total = (l: number[]) => l.reduce((a, b) => a + b, 0);
/** What was found and is taken out, in words. */
export function removedList(r: Ready): string[] {
  const f = r.found, n = (c: number, one: string, many?: string) => (c ? [plural(c, one, many)] : []);
  return [...n(total(f.comments), 'comment or note', 'comments and notes'), ...n(total(f.links), 'link'), ...n(f.attachments.length, 'attached file'), ...n(f.scripts, 'script'), ...n(f.bookmarks, 'bookmark'), ...n(f.layers, 'layer'), ...n(f.details.length, 'hidden detail'), ...n(f.earlier, 'earlier version')];
}

export const goTo = (page: number, y: number) => { const el = document.querySelector<HTMLElement>(`[data-page="${page}"]`); if (el) { const r = el.getBoundingClientRect(); window.scrollBy({ top: r.top + r.height * y - innerHeight * 0.4, behavior: 'smooth' }); } };

export function RedactEditor({ doc, setMarks, options, setOptions, left, disabled, children, finish, finishName = 'Redact' }: {
  doc: Doc; setMarks: (m: Mark[]) => void; options: Options; setOptions: (o: Options) => void; left?: Left[]; disabled?: boolean; children: React.ReactNode; finish: () => void; finishName?: string;
}) {
  const { toast, send } = useApp();
  const { ready, letters, marks, file } = doc;
  const { pdf } = usePdf(ready.file);
  const [q, setQ] = useState(''), [names, setNames] = useState<[string, string][]>([]), [roam, setRoam] = useState(false), [finding, setFinding] = useState(false), [picked, setPicked] = useState(-1);
  const past = useRef<Mark[][]>([]), [steps, setSteps] = useState(0);
  const [ref, avail] = useWidth<HTMLDivElement>();
  useEffect(() => { import('@/lib/engine/patterns').then((m) => setNames(m.PATTERNS.map((p) => [p.id, p.name]))); }, []);
  const set = (m: Mark[]) => { past.current.push(marks); setSteps(past.current.length); setPicked(-1); setMarks(m); };
  const undo = () => { const m = past.current.pop(); setSteps(past.current.length); setPicked(-1); if (m) setMarks(m); };

  const press = (e: React.PointerEvent<HTMLDivElement>, page: number) => {
    if (e.button || roam || disabled) return;
    const el = e.currentTarget, r = el.getBoundingClientRect(), x0 = clamp((e.clientX - r.left) / r.width), y0 = clamp((e.clientY - r.top) / r.height);
    holdTouch(e);
    // The mark counts from the first movement, so it's kept even if the browser never reports the finger or button being lifted.
    let started = false;
    follow(e, el, (x, y) => {
      const d = { page, x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0), kind: 'Marked by hand' }, big = d.w >= 0.005 && d.h >= 0.003;
      if (!started && big) { started = true; past.current.push(marks); setSteps(past.current.length); setPicked(-1); }
      if (started) setMarks(big ? [...marks, d] : marks);
    });
  };
  const find = async (what: ({ word: string } | { pattern: string })[], name: string) => {
    if (!letters) return;
    setFinding(true);
    try {
      const { addMarks, findMarks } = await import('@/lib/engine/redact');
      const next = what.reduce((m, w) => addMarks(m, findMarks(letters, w)), marks), n = next.length - marks.length;
      if (n) { set(next); toast(`Marked ${plural(n, 'place')}. Check each one before saving.`); }
      else if (what.some((w) => findMarks(letters, w).length)) toast(`${name}: already marked.`); else toast(`${name}: nothing found.`, 'bad');
    } finally { setFinding(false); }
  };

  const n = pdf?.numPages ?? 0, width = Math.min(avail, 900), busy = finding || !letters || disabled;
  const scans = useMemo(() => letters?.flatMap((p, i) => (p.letters.length ? [] : [i + 1])) ?? [], [letters]);
  const removed = removedList(ready), fields = total(ready.found.fields);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div ref={ref} className="order-last grid min-w-0 content-start gap-5 lg:order-first">
        {!pdf && <Opening />}
        {pdf && avail > 0 && Array.from({ length: n }, (_, page) => (
          <PageView key={page} pdf={pdf} index={page} width={width} onPointerDown={(e) => press(e, page)} className="touch-pan-y select-none overflow-hidden" style={{ cursor: roam ? 'default' : 'crosshair', touchAction: roam ? 'auto' : 'pinch-zoom' }}>
            {marks.map((x, k) => x.page === page && (
              <div key={k} data-testid="box" title={x.kind} onClick={() => setPicked(k)} className={`group absolute opacity-80 ${picked === k ? 'z-10' : ''}`} style={{ left: `${x.x * 100}%`, top: `${x.y * 100}%`, width: `${x.w * 100}%`, height: `${x.h * 100}%`, background: options.color, outline: '1px solid #ffe45c' }}>
                <button aria-label={`Remove mark ${k + 1} on page ${page + 1}`} className={`absolute -right-4 -top-6 grid size-7 place-items-center rounded-full border border-line-strong bg-sheet text-ink focus:opacity-100 [@media(hover:hover)]:group-hover:opacity-100 ${picked === k ? 'opacity-100' : 'pointer-events-none opacity-0 focus:pointer-events-auto [@media(hover:hover)]:group-hover:pointer-events-auto'}`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); set(marks.filter((_, m) => m !== k)); }}><X className="size-4" /></button>
              </div>
            ))}
            {left?.map((x, k) => x.page === page && <div key={`l${k}`} data-testid="left" className="pointer-events-none absolute outline outline-4 outline-[#b8232c]" style={{ left: `${x.x * 100}%`, top: `${x.y * 100}%`, width: `${x.w * 100}%`, height: `${x.h * 100}%` }} />)}
          </PageView>
        ))}
        {pdf && <div className="sheet lift sticky bottom-3 z-20 hidden items-center gap-3 p-2 [@media(pointer:coarse)]:flex">
          <div className="seg flex-1" role="group" aria-label="What touching a page does">{([[false, 'Mark'], [true, 'Scroll']] as const).map(([v, name]) => <label key={name}><input type="radio" name="touch" checked={roam === v} onChange={() => setRoam(v)} /><span>{name}</span></label>)}</div>
          <button className="btn btn-main" disabled={disabled || !letters || !marks.length} onClick={() => { window.scrollTo({ top: 0 }); finish(); }}>{finishName} {marks.length || ''}</button>
        </div>}
      </div>
      <div className="sheet grid content-start gap-5 self-start p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
        {ready.found.signed && <p className="note"><strong>This PDF is digitally signed.</strong> Redacting it makes that signature invalid.</p>}
        {ready.covered.length > 0 && <p className="note">This PDF had {plural(ready.covered.length, 'area')} covered by a comment box, with the content still underneath. {ready.covered.length === 1 ? 'It’s' : 'They’re'} marked for you.</p>}
        {scans.length > 0 && <div className="note"><p>{scans.length === n ? 'This PDF has' : `Page${scans.length === 1 ? '' : 's'} ${scans.slice(0, 8).join(', ')}${scans.length > 8 ? ' and more' : ''} ${scans.length === 1 ? 'has' : 'have'}`} no readable text, so the search can’t see it. It’s probably a scan. Mark it by hand, or run OCR first.</p><button className="btn btn-sm mt-2" onClick={() => send([file], '/tools/ocr')}>Run OCR</button></div>}
        <p>Drag over anything private, or let the search mark it for you. Click or tap a mark to remove it.</p>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim()) find([{ word: q.trim() }], `“${q.trim()}”`); }}>
          <input className="field" aria-label="Find text to redact" placeholder="Name or phrase" value={q} onChange={(e) => setQ(e.target.value)} /><button className="btn btn-icon shrink-0" aria-label="Mark matches" disabled={busy}><Search /></button>
        </form>
        <fieldset disabled={busy} className="flex flex-wrap gap-2">
          <legend className="mb-1.5 font-semibold">Mark automatically</legend>
          <button className="btn btn-sm" onClick={() => find(names.map(([pattern]) => ({ pattern })), 'Private details')}>All of these</button>
          {names.map(([id, name]) => <button key={id} className="btn btn-sm" onClick={() => find([{ pattern: id }], name)}>{name}</button>)}
        </fieldset>
        <SavedLists busy={busy} onUse={(l) => find([...l.words.map((word) => ({ word })), ...l.patterns.map((pattern) => ({ pattern }))], l.name)} />
        <div className="flex items-center gap-3"><span className="font-semibold">Fill</span>{[['#000000', 'Black'], ['#ffffff', 'White']].map(([c, name]) => <label key={c} className="flex items-center gap-2"><input type="radio" name="fill" checked={options.color === c} onChange={() => setOptions({ ...options, color: c })} />{name}</label>)}</div>
        <div className="grid gap-2">
          <label className="flex items-start gap-3"><input type="checkbox" className="mt-0.5" checked={options.searchable} onChange={(e) => setOptions({ ...options, searchable: e.target.checked })} /><span>Make the text searchable<span className="block text-[.9375rem] text-soft">Reads the finished pages with OCR. Slower, and the first time it downloads language data.</span></span></label>
          {options.searchable && <select className="field" aria-label="Language of the document" value={options.lang} onChange={(e) => setOptions({ ...options, lang: e.target.value })}>{OCR_LANGS.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select>}
        </div>
        {(removed.length > 0 || fields > 0) && <div className="text-[.9375rem]" data-testid="removed">{removed.length > 0 && <p><strong>Will also be removed:</strong> {removed.join(', ')}.</p>}{fields > 0 && <p className="mt-1">{plural(fields, 'form entry is', 'form entries are')} now ordinary page text.</p>}</div>}
        <div className="flex items-center justify-between"><p role="status">{letters ? `${marks.length} marked` : 'Reading the text'}</p><button className="btn btn-sm btn-quiet" disabled={!steps || disabled} onClick={undo}><Undo2 />Undo</button></div>
        <div className="grid gap-4 bg-sheet lg:sticky lg:-bottom-5 lg:-mx-5 lg:-mb-5 lg:border-t lg:border-line lg:p-5">
          <p className="note">Automatic marking can miss things. Check every page.</p>
          {children}
        </div>
      </div>
    </div>
  );
}

/** Shown when a marked word can still be seen somewhere. */
export function StillThere({ left, onMark, onKeep, onBack }: { left: Left[]; onMark: () => void; onKeep: () => void; onBack: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div ref={box} role="alert" data-testid="still" className="grid gap-3 rounded-md border border-bad/40 p-4">
      <p className="font-medium text-bad">{plural(left.length, 'marked word is', 'marked words are')} still in the text.</p>
      <p>{left.length === 1 ? 'It isn’t' : 'They aren’t'} covered by a mark. Press a page below to see where.</p>
      <ul className="grid max-h-40 gap-1 overflow-y-auto">{left.map((l, i) => <li key={i}><button className="btn btn-sm btn-quiet w-full justify-start text-left" onClick={() => goTo(l.page, l.y)}><ArrowDown /><span className="min-w-0 truncate">Page {l.page + 1}: {l.text}</span></button></li>)}</ul>
      <button className="btn btn-main" onClick={onMark}>Mark {left.length === 1 ? 'it' : 'them'} too</button>
      <button className="btn" onClick={onBack}>Go back and check</button>
      <button className="btn btn-quiet" onClick={onKeep}>Leave {left.length === 1 ? 'it' : 'them'}, I meant to</button>
    </div>
  );
}
