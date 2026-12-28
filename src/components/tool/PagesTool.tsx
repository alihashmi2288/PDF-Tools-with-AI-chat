'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, CopyPlus, FilePlus2, GripVertical, RotateCcw, RotateCw, Trash2, Undo2 } from 'lucide-react';
import { UserError, baseName, formatRanges, parseRanges, pdfBlob } from '@/lib/engine/basics';
import type { Result } from '@/lib/specs';
import { FileDrop } from './FileDrop';
import { FileBar, Opening, Problem, Results, Working, useFiles, useJob, useNear } from './common';

type Mode = 'organize' | 'extract-pages' | 'delete-pages' | 'rearrange-pages' | 'rotate';
interface Card { id: string; src: number | null; index: number; rotate: number }
interface Source { file: File; pdf: PDFDocumentProxy }
let n = 0;
const id = () => `p${++n}`;

const COPY: Record<Mode, { action: string; hint: string }> = {
  organize: { action: 'Save PDF', hint: 'Drag pages to move them. Click pages to select them, then use the buttons above.' },
  'extract-pages': { action: 'Extract pages', hint: 'Click the pages you want to keep. Hold Shift to select a run.' },
  'delete-pages': { action: 'Delete pages', hint: 'Click the pages you want to remove. Hold Shift to select a run.' },
  'rearrange-pages': { action: 'Save new order', hint: 'Drag a page by its handle, or focus the handle and use Space and the arrow keys.' },
  rotate: { action: 'Save rotation', hint: 'Click a page to turn it a quarter turn clockwise.' },
};

export default function PagesTool({ slug }: { slug: string }) {
  const mode = slug as Mode, copy = COPY[mode];
  const organize = mode === 'organize', picks = organize || mode === 'extract-pages' || mode === 'delete-pages', drags = organize || mode === 'rearrange-pages';
  const [files, setFiles] = useFiles();
  const file = files[0];
  const [sources, setSources] = useState<Source[]>([]);
  const [cards, setCardsRaw] = useState<Card[]>([]);
  const [past, setPast] = useState<Card[][]>([]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [range, setRange] = useState(''), [rangeError, setRangeError] = useState(''), [separate, setSeparate] = useState(false);
  const anchor = useRef<number>(0), opened = useRef<PDFDocumentProxy[]>([]);
  const job = useJob<Result>();
  const { fail, reset } = job;

  const setCards = (next: Card[]) => { setPast((p) => [...p.slice(-49), cards]); setCardsRaw(next); if (job.error) reset(); };
  const open = useCallback(async (f: File, at: number) => {
    const { openPdf } = await import('@/lib/engine/pdfjs');
    const pdf = await openPdf(f);
    opened.current.push(pdf);
    return { source: { file: f, pdf }, cards: Array.from({ length: pdf.numPages }, (_, index): Card => ({ id: id(), src: at, index, rotate: 0 })) };
  }, []);

  useEffect(() => {
    if (!file) return;
    let live = true;
    open(file, 0).then((r) => { if (live) { setSources([r.source]); setCardsRaw(r.cards); setPast([]); setSel(new Set()); setRange(''); } }).catch((e) => live && fail(e));
    return () => { live = false; opened.current.forEach((p) => p.destroy()); opened.current = []; };
  }, [file, open, fail]);

  const add = async (fs: File[]) => {
    try {
      const src = [...sources]; let next = cards;
      for (const f of fs) { const r = await open(f, src.length); src.push(r.source); next = [...next, ...r.cards]; }
      setSources(src); setCards(next);
    } catch (e) { fail(e); }
  };
  const select = (next: Set<string>) => { setSel(next); if (!organize) { setRange(formatRanges(cards.flatMap((c, i) => (next.has(c.id) ? [i] : [])))); setRangeError(''); } if (job.error) reset(); };
  const typeRange = (t: string) => {
    setRange(t);
    try { setSel(new Set(parseRanges(t, cards.length).flat().map((i) => cards[i].id))); setRangeError(''); } catch (e) { setRangeError((e as Error).message); }
  };
  const click = (i: number, shift: boolean) => {
    if (mode === 'rotate') return turn(90, new Set([cards[i].id]));
    if (!picks) return;
    const next = new Set(sel);
    if (shift) for (let k = Math.min(anchor.current, i); k <= Math.max(anchor.current, i); k++) next.add(cards[k].id);
    else { if (!next.delete(cards[i].id)) next.add(cards[i].id); anchor.current = i; }
    select(next);
  };
  const turn = (by: number, which = sel) => setCards(cards.map((c) => (which.has(c.id) || !which.size ? { ...c, rotate: (c.rotate + by + 360) % 360 } : c)));

  const save = () => job.run(async () => {
    const { assemble } = await import('@/lib/engine/pages');
    const chosen = mode === 'extract-pages' ? cards.filter((c) => sel.has(c.id)) : mode === 'delete-pages' ? cards.filter((c) => !sel.has(c.id)) : cards;
    if (rangeError) throw new UserError(rangeError);
    if (picks && !organize && !sel.size) throw new UserError('Click at least one page first.');
    if (!chosen.length) throw new UserError('That would leave no pages. Keep at least one.');
    if (mode === 'rotate' && cards.every((c) => !c.rotate)) throw new UserError('Turn at least one page first.');
    const { loadPdf } = await import('@/lib/engine/core');
    const docs = await Promise.all(sources.map((s) => loadPdf(s.file)));
    const first = docs[0].getPage(0).getCropBox();
    const pick = (c: Card) => ({ src: c.src, index: c.index, rotate: c.rotate, size: [first.width, first.height] as [number, number] });
    const base = baseName(file.name), count = `${chosen.length} page${chosen.length === 1 ? '' : 's'}`;
    if (mode === 'extract-pages' && separate) {
      const outputs = [];
      for (const c of chosen) outputs.push({ name: `${base}-page-${cards.indexOf(c) + 1}.pdf`, blob: pdfBlob(await assemble(docs, [pick(c)])) });
      return { outputs, message: `Saved ${count} as separate files.` };
    }
    const out = { name: `${base}${{ organize: '-organized', 'extract-pages': '-extract', 'delete-pages': '-trimmed', 'rearrange-pages': '-reordered', rotate: '-rotated' }[mode]}.pdf`, blob: pdfBlob(await assemble(docs, chosen.map(pick))) };
    return { outputs: [out], message: { organize: `Saved ${count}.`, 'extract-pages': `Extracted ${count}.`, 'delete-pages': `Removed ${sel.size} page${sel.size === 1 ? '' : 's'}, kept ${chosen.length}.`, 'rearrange-pages': 'Pages saved in the new order.', rotate: 'Rotation saved.' }[mode] };
  });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const keys = useMemo(() => cards.map((c) => c.id), [cards]);
  const startOver = () => { reset(); setFiles([]); setSources([]); setCardsRaw([]); setSel(new Set()); };

  if (job.result) return <Results result={job.result} slug={slug} onBack={reset} onReset={startOver} />;
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  const some = sel.size > 0;
  return (
    <div>
      <FileBar file={file} onReset={startOver} />
      <div className="sheet lift sticky top-[4.5rem] z-20 mb-5 flex flex-wrap items-center gap-2 p-2">
        <div className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-1.5 overflow-x-auto px-2 py-1 [&>*]:shrink-0 sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:p-0">
        {(organize || mode === 'rotate') && <>
          <button className="btn btn-sm" onClick={() => turn(-90)}><RotateCcw />{mode === 'rotate' || !some ? 'Turn all left' : 'Turn left'}</button>
          <button className="btn btn-sm" onClick={() => turn(90)}><RotateCw />{mode === 'rotate' || !some ? 'Turn all right' : 'Turn right'}</button>
        </>}
        {organize && <>
          <button className="btn btn-sm" disabled={!some} onClick={() => setCards(cards.flatMap((c) => (sel.has(c.id) ? [c, { ...c, id: id() }] : [c])))}><CopyPlus />Duplicate</button>
          <button className="btn btn-sm" disabled={!some} onClick={() => { setCards(cards.filter((c) => !sel.has(c.id))); setSel(new Set()); }}><Trash2 />Delete</button>
          <button className="btn btn-sm" onClick={() => { const at = some ? Math.max(...cards.map((c, i) => (sel.has(c.id) ? i : -1))) + 1 : cards.length; setCards([...cards.slice(0, at), { id: id(), src: null, index: 0, rotate: 0 }, ...cards.slice(at)]); }}><FilePlus2 />Blank page</button>
          <FileDrop compact exts={['pdf']} multiple label="Add another PDF" onFiles={add} />
        </>}
        {mode === 'rearrange-pages' && <button className="btn btn-sm" onClick={() => setCards([...cards].reverse())}>Reverse order</button>}
        {(mode === 'extract-pages' || mode === 'delete-pages') && <label className="flex items-center gap-2 font-medium">Pages<input className="field !min-h-9 !w-40" value={range} placeholder="1-3, 7" aria-invalid={!!rangeError} onChange={(e) => typeRange(e.target.value)} /></label>}
        {picks && <button className="btn btn-sm btn-quiet" onClick={() => select(some ? new Set() : new Set(keys))}>{some ? `Clear ${sel.size} selected` : 'Select all'}</button>}
        {mode === 'extract-pages' && <label className="flex items-center gap-2"><input type="checkbox" checked={separate} onChange={(e) => setSeparate(e.target.checked)} />One file per page</label>}
        {(drags || mode === 'rotate') && <button className="btn btn-sm btn-quiet" disabled={!past.length} onClick={() => { setCardsRaw(past.at(-1)!); setPast(past.slice(0, -1)); }}><Undo2 />Undo</button>}
        </div>
        <button className="btn btn-main btn-sm ml-auto" disabled={job.busy || !cards.length} onClick={save}>{copy.action}</button>
      </div>
      {rangeError && <p role="alert" className="mb-3 text-bad">{rangeError}</p>}
      <div className="mb-3 empty:hidden"><Problem error={job.error} files={files} /></div>
      {job.busy ? <Working at={job.at} label="Saving" onCancel={reset} /> : <p className="mb-4 text-soft">{copy.hint}</p>}
      {!cards.length && !job.error && <Opening />}
      <DndContext id="pages" sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => { if (over && active.id !== over.id) setCards(arrayMove(cards, keys.indexOf(String(active.id)), keys.indexOf(String(over.id)))); }}>
        <SortableContext items={keys} strategy={rectSortingStrategy}>
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-4 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]">
            {cards.map((c, i) => <PageCard key={c.id} card={c} at={i} pdf={c.src === null ? null : sources[c.src]?.pdf} mode={mode} selected={sel.has(c.id)} drags={drags} onClick={(e) => click(i, e.shiftKey)} />)}
          </ol>
        </SortableContext>
      </DndContext>
    </div>
  );
}

function PageCard({ card, at, pdf, mode, selected, drags, onClick }: { card: Card; at: number; pdf: PDFDocumentProxy | null; mode: Mode; selected: boolean; drags: boolean; onClick: (e: React.MouseEvent) => void }) {
  const s = useSortable({ id: card.id, disabled: !drags });
  const [ref, near] = useNear<HTMLDivElement>();
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!near || !pdf) return;
    let live = true, url: string | undefined;
    import('@/lib/engine/pdfjs').then(async ({ thumbnail }) => { url = await thumbnail(await pdf.getPage(card.index + 1), 260); if (live) setSrc(url); else URL.revokeObjectURL(url); }).catch(() => {});
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [near, pdf, card.index]);
  const del = mode === 'delete-pages' && selected;
  const name = card.src === null ? 'Blank page' : `Page ${at + 1}`;
  return (
    <li ref={s.setNodeRef} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }} className={`relative ${s.isDragging ? 'z-10' : ''}`}>
      <button type="button" data-testid="page" aria-pressed={mode === 'rotate' || mode === 'rearrange-pages' ? undefined : selected} aria-label={mode === 'rotate' ? `Turn ${name.toLowerCase()}, now at ${card.rotate} degrees` : name} onClick={onClick}
        className={`sheet block w-full p-2 text-center ${selected ? (del ? '!border-bad ring-2 ring-bad' : '!border-blue ring-2 ring-blue') : 'hover:border-line-strong'} ${s.isDragging ? 'lift' : ''} ${mode === 'rearrange-pages' ? 'cursor-default' : ''}`}>
        <div ref={ref} className="grid aspect-square place-items-center overflow-hidden rounded-sm bg-well">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {src ? <img src={src} alt="" draggable={false} className={`max-h-full max-w-full border border-line transition-transform ${del ? 'opacity-35' : ''}`} style={{ transform: `rotate(${card.rotate}deg)` }} />
            : <span className={`block aspect-[1/1.41] h-full border border-line bg-white ${card.src === null ? '' : 'opacity-40'}`} />}
        </div>
        <span className="mt-1 block tabular-nums">{card.src === null ? 'Blank' : at + 1}</span>
      </button>
      {selected && <span aria-hidden className={`absolute right-3 top-3 grid size-7 place-items-center rounded-full ${del ? 'bg-bad text-white dark:text-black' : 'bg-blue text-white'}`}>{del ? <Trash2 className="size-4" /> : <Check className="size-4" />}</span>}
      {drags && <button type="button" {...s.attributes} {...s.listeners} aria-label={`Move ${name.toLowerCase()}`} className="absolute left-1 top-1 grid size-10 cursor-grab touch-none place-items-center rounded-md border border-line bg-sheet/90 active:cursor-grabbing"><GripVertical className="size-5" /></button>}
    </li>
  );
}
