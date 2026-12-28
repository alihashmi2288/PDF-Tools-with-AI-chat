'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight, Bold, Calendar, Check, Circle, Copy, Eraser, Highlighter, ImagePlus, Italic, Minus, MousePointer2, PenLine, Redo2, Signature, Square, Trash2, Type, Undo2, WholeWord, ZoomIn, ZoomOut, type LucideIcon,
} from 'lucide-react';
import { CSS_FAMILY, LINE_HEIGHT, UserError, baseName, pdfBlob, type Family } from '@/lib/engine/basics';
import type { Item } from '@/lib/engine/burn';
import type { PageText } from '@/lib/engine/layout';
import type { Result } from '@/lib/specs';
import { useApp } from '@/components/shell/Providers';
import { FileDrop } from './FileDrop';
import { SignatureDialog } from './SignatureDialog';
import { FileBar, Opening, PageView, holdTouch, Problem, Results, Working, useFiles, useJob, usePdf, useWidth } from './common';

type ToolId = 'select' | 'retype' | Item['type'];
const TOOLS: [ToolId, string, LucideIcon][] = [
  ['select', 'Select', MousePointer2], ['text', 'Text', Type], ['retype', 'Change text', WholeWord], ['highlight', 'Highlight', Highlighter], ['ink', 'Draw', PenLine],
  ['rect', 'Box', Square], ['ellipse', 'Circle', Circle], ['line', 'Line', Minus], ['arrow', 'Arrow', ArrowUpRight], ['cover', 'White out', Eraser],
];
const HINT: Partial<Record<ToolId, string>> = {
  text: 'Click where the text should go.', retype: 'Click a line of text to replace it. The old words are covered, not deleted; use Redact PDF for anything private.', highlight: 'Drag across what matters.',
  ink: 'Draw with your mouse, pen or finger.', cover: 'Drag over something to cover it. It’s hidden, not deleted; use Redact PDF for anything private.', rect: 'Drag to draw.', ellipse: 'Drag to draw.', line: 'Drag to draw.', arrow: 'Drag to where it should point.',
};
let k = 0;
const nid = () => `i${++k}`;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const measure = (() => { let g: CanvasRenderingContext2D | null = null; return (it: Item) => {
  g ??= document.createElement('canvas').getContext('2d')!;
  g.font = `${it.italic ? 'italic ' : ''}${it.bold ? 'bold ' : ''}100px ${CSS_FAMILY[it.family ?? 'sans']}`;
  const lines = (it.text || ' ').split('\n');
  return [Math.max(...lines.map((l) => g!.measureText(l).width)) * (it.size! / 100), lines.length * it.size! * LINE_HEIGHT];
}; })();

export default function EditTool({ slug }: { slug: string }) {
  const signing = slug === 'sign';
  const { toast } = useApp();
  const [files, setFiles] = useFiles();
  const file = files[0];
  const { pdf, error } = usePdf(file);
  const [sizes, setSizes] = useState<[number, number][]>([]);
  const [items, setItemsRaw] = useState<Item[]>([]);
  const past = useRef<Item[][]>([]), future = useRef<Item[][]>([]);
  const [tool, setTool] = useState<ToolId>('select'), [sel, setSel] = useState<string | null>(null), [editing, setEditing] = useState<string | null>(null);
  const [style, setStyle] = useState({ color: '#14181f', stroke: 2, opacity: 1, size: 14, family: 'sans' as Family, bold: false, italic: false });
  const [zoom, setZoom] = useState(1), [dialog, setDialog] = useState(false), [sig, setSig] = useState<{ blob: Blob; src: string; ratio: number } | null>(null);
  const [ref, avail, holder] = useWidth<HTMLDivElement>();
  const picker = useRef<HTMLInputElement>(null), texts = useRef<Promise<PageText[]> | null>(null), current = useRef(0);
  const job = useJob<Result>();
  const width = Math.max(200, Math.min(avail, 900) * zoom);
  const chosen = items.find((i) => i.id === sel);

  useEffect(() => {
    texts.current = null; past.current = []; future.current = []; setItemsRaw([]); setSizes([]); setSel(null); setTool('select');
    if (!pdf) return;
    let live = true;
    Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => { const v = (await pdf.getPage(i + 1)).getViewport({ scale: 1 }); return [v.width, v.height] as [number, number]; })).then((s) => live && setSizes(s)).catch(() => {});
    return () => { live = false; };
  }, [pdf]);
  useEffect(() => {
    if (!items.length || job.result) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [items.length, job.result]);

  const live = useRef(items);
  useEffect(() => { live.current = items; }, [items]);
  const mark = useCallback(() => { past.current = [...past.current.slice(-99), live.current]; future.current = []; }, []);
  const setItems = (f: (i: Item[]) => Item[]) => { live.current = f(live.current); setItemsRaw(live.current); };
  const step = useCallback((from: typeof past, to: typeof past) => { const s = from.current.pop(); if (!s) return; to.current.push(live.current); live.current = s; setItemsRaw(s); setEditing(null); }, []);
  const patch = (id: string, p: Partial<Item>) => setItems((all) => all.map((i) => (i.id === id ? { ...i, ...p } : i)));
  const add = (it: Omit<Item, 'id'>) => { mark(); const id = nid(); setItems((a) => [...a, { ...it, id }]); setSel(id); return id; };
  const fit = (it: Item): Item => { const [W, H] = sizes[it.page], [w, h] = measure(it); return { ...it, w: w / W, h: h / H }; };
  const remove = useCallback((id: string) => { mark(); live.current = live.current.filter((i) => i.id !== id); setItemsRaw(live.current); setSel(null); setEditing(null); }, [mark]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select, dialog')) return;
      const mod = e.ctrlKey || e.metaKey, c = e.key.toLowerCase();
      if (mod && c === 'z') { e.preventDefault(); if (e.shiftKey) step(future, past); else step(past, future); }
      else if (mod && c === 'y') { e.preventDefault(); step(future, past); }
      else if (e.key === 'Escape') { setSel(null); setTool('select'); }
      else if (sel && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); remove(sel); }
      else if (sel && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const it = live.current.find((i) => i.id === sel); if (!it) return;
        const d = e.shiftKey ? 0.02 : 0.002;
        mark(); move(it, it, e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const move = (it: Item, from: Item, dx: number, dy: number) => {
    const x = clamp(from.x + dx, -from.w + 0.02, 0.98), y = clamp(from.y + dy, -from.h + 0.02, 0.98);
    patch(it.id, { x, y, points: from.points?.map(([a, b]) => [a + x - from.x, b + y - from.y]) });
  };
  const point = (e: { clientX: number; clientY: number }, el: HTMLElement): [number, number] => { const r = el.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  /** Follows the pointer until it lifts. */
  const drag = (e: React.PointerEvent, el: HTMLElement, onMove: (p: [number, number], ev: PointerEvent) => void, onEnd?: () => void) => {
    e.preventDefault(); e.stopPropagation(); holdTouch(e);
    (document.activeElement as HTMLElement | null)?.blur?.();
    const mv = (ev: PointerEvent) => onMove(point(ev, el), ev);
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); onEnd?.(); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };

  const press = async (e: React.PointerEvent<HTMLDivElement>, page: number) => {
    if (e.button || !sizes[page]) return;
    current.current = page;
    const el = e.currentTarget, [x, y] = point(e, el), [W, H] = sizes[page];
    if (tool === 'select') { setSel(null); setEditing(null); return; }
    const base = { page, x, y, w: 0, h: 0, color: style.color, stroke: style.stroke, opacity: style.opacity };
    if (tool === 'text') {
      e.preventDefault();
      const id = add(fit({ ...base, id: '', type: 'text', y: y - (style.size * 0.6) / H, text: '', size: style.size, family: style.family, bold: style.bold, italic: style.italic, opacity: 1 }));
      setEditing(id); setTool('select');
      return;
    }
    if (tool === 'retype') return void retype(page, x, y, el);
    if (tool === 'ink') {
      const id = add({ ...base, type: 'ink', points: [[x, y]] });
      setSel(null);
      drag(e, el, (p) => { const it = live.current.find((i) => i.id === id)!; patch(id, { points: [...it.points!, p] }); }, () => {
        const pts = live.current.find((i) => i.id === id)?.points ?? [[x, y]], xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        patch(id, { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
      });
      return;
    }
    const linear = tool === 'line' || tool === 'arrow';
    const id = add({ ...base, type: tool as Item['type'], ...(tool === 'highlight' ? { color: '#ffe45c', opacity: 1 } : tool === 'cover' ? { color: '#ffffff', opacity: 1 } : {}), points: linear ? [[x, y], [x, y]] : undefined });
    drag(e, el, ([px, py]) => {
      px = clamp(px, 0, 1); py = clamp(py, 0, 1);
      patch(id, { x: Math.min(x, px), y: Math.min(y, py), w: Math.abs(px - x), h: Math.abs(py - y), ...(linear ? { points: [[x, y], [px, py]] } : {}) });
    }, () => {
      const it = live.current.find((i) => i.id === id);
      if (it && it.w * W < 3 && it.h * H < 3) { setItems((a) => a.filter((i) => i.id !== id)); past.current.pop(); setSel(null); }
      else if (tool !== 'highlight') setTool('select');
    });
  };

  const retype = async (page: number, x: number, y: number, el: HTMLElement) => {
    texts.current ??= import('@/lib/engine/layout').then((m) => m.readText(file, { styles: true })).catch(() => []);
    const t = (await texts.current)[page];
    if (!t) return toast('There’s no editable text in this PDF. If it’s a scan, run OCR first.', 'bad');
    const px = x * t.width, py = y * t.height;
    const line = t.lines.find((l) => py > l.y - l.size && py < l.y + l.size * 0.35 && px > l.x - 4 && px < l.r + 4);
    const cell = line?.cells.find((c) => px > c.x - 6 && px < c.r + 6) ?? line?.cells[0];
    if (!line || !cell) return toast('No text there. Click directly on a word.', 'bad');
    // Match the paper colour just outside the line, so coloured backgrounds stay intact.
    const cv = el.querySelector('canvas')!, s = cv.width / t.width;
    const d = cv.getContext('2d')!.getImageData(clamp(Math.round((cell.x - 2) * s), 0, cv.width - 1), clamp(Math.round((line.y + line.size * 0.28) * s), 0, cv.height - 1), 1, 1).data;
    const paper = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    mark();
    const size = Math.round(line.size * 10) / 10;
    const text = fit({ id: nid(), page, type: 'text', x: cell.x / t.width, y: (line.y - size * 0.93) / t.height, w: 0, h: 0, color: d[0] + d[1] + d[2] < 330 ? '#ffffff' : '#14181f', stroke: 1, opacity: 1, text: cell.text, size, family: 'sans', bold: line.bold, italic: line.italic });
    setItems((a) => [...a, { id: nid(), page, type: 'cover', x: (cell.x - 1) / t.width, y: (line.y - size * 0.95) / t.height, w: (cell.r - cell.x + 2) / t.width, h: (size * 1.25) / t.height, color: paper, stroke: 0, opacity: 1 }, text]);
    setSel(text.id); setEditing(text.id); setTool('select');
  };

  const image = async (blob: Blob, share: number, page = current.current) => {
    try {
      const bmp = await createImageBitmap(blob), [W, H] = sizes[page], ratio = bmp.height / bmp.width;
      bmp.close();
      const w = Math.min(share, (0.6 * H) / (ratio * W)), h = (w * W * ratio) / H;
      add({ page, type: 'image', x: 0.5 - w / 2, y: signing ? 0.75 - h / 2 : 0.5 - h / 2, w, h, color: '#000000', stroke: 0, opacity: 1, blob, src: URL.createObjectURL(blob) });
      setTool('select');
      return ratio;
    } catch { toast('That picture couldn’t be opened. Try a JPG or PNG.', 'bad'); return 1; }
  };
  const quick = (text: string, size = 14) => { const page = current.current; add(fit({ id: '', page, type: 'text', x: 0.5, y: 0.75, w: 0, h: 0, color: style.color, stroke: 1, opacity: 1, text, size, family: 'sans' })); };
  const seen = useCallback(() => { const mid = window.innerHeight / 2; for (const el of holder?.querySelectorAll<HTMLElement>('[data-page]') ?? []) { const r = el.getBoundingClientRect(); if (r.top <= mid && r.bottom >= mid) current.current = Number(el.dataset.page); } }, [holder]);
  useEffect(() => { window.addEventListener('scroll', seen, { passive: true }); return () => window.removeEventListener('scroll', seen); }, [seen]);

  const restyle = (p: Partial<typeof style>) => {
    setStyle((s) => ({ ...s, ...p }));
    if (chosen) { mark(); const next = { ...chosen, ...p } as Item; if (chosen.type === 'highlight' && 'opacity' in p) delete (next as Partial<Item>).opacity; patch(chosen.id, chosen.type === 'text' ? fit(next) : next); }
  };
  const save = () => { setEditing(null); job.run(async () => {
    const use = live.current.filter((i) => i.type !== 'text' || i.text?.trim());
    if (!use.length) throw new UserError(signing ? 'Add your signature to a page first.' : 'You haven’t added anything yet.');
    return { outputs: [{ name: `${baseName(file.name)}-${signing ? 'signed' : 'edited'}.pdf`, blob: pdfBlob(await (await import('@/lib/engine/burn')).burn(file, use)) }], message: signing ? 'Your PDF is signed.' : 'Your changes are saved in a new copy.', warn: signing ? 'This is a picture of your signature, which most everyday agreements accept. It isn’t a certificate-based digital signature.' : undefined };
  }); };
  const startOver = () => { job.reset(); setFiles([]); };

  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (job.result) return <Results result={job.result} slug={slug} onBack={job.reset} onReset={startOver} />;
  if (error) return <div className="grid gap-4"><Problem error={error} files={files} /><FileDrop exts={['pdf']} onFiles={setFiles} /></div>;
  const texty = chosen ? chosen.type === 'text' : tool === 'text', liney = ['rect', 'ellipse', 'line', 'arrow', 'ink'].includes(chosen?.type ?? tool);
  return (
    <div>
      <FileBar file={file} onReset={startOver} />
      <div className="sheet lift sticky top-[4.5rem] z-20 mb-5 grid grid-cols-[minmax(0,1fr)] gap-2 p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <fieldset disabled={!sizes.length} aria-label="Tools" className="min-w-0 -mx-2 flex w-[calc(100%+1rem)] items-center gap-1.5 overflow-x-auto px-2 py-1 [&>*]:shrink-0 sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:p-0">{signing ? <>
            <button className="btn btn-sm" onClick={() => setDialog(true)}><Signature />{sig ? 'New signature' : 'Add signature'}</button>
            {sig && <button className="btn btn-sm" onClick={() => image(sig.blob, 0.28)}><Copy />Place again</button>}
            <button className="btn btn-sm" aria-pressed={tool === 'text'} onClick={() => setTool('text')}><Type />Text</button>
            <button className="btn btn-sm" onClick={() => quick(new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }), 12)}><Calendar />Date</button>
            <button className="btn btn-sm" onClick={() => quick('✓', 18)}><Check />Tick</button>
          </> : <>
            {TOOLS.map(([t, name, I]) => <button key={t} className="btn btn-sm !px-2.5" aria-pressed={tool === t} title={name} onClick={() => { setTool(t); if (t !== 'select') setSel(null); }}><I /><span className={['rect', 'ellipse', 'line', 'arrow'].includes(t) ? 'sm:sr-only' : 'sm:sr-only xl:not-sr-only'}>{name}</span></button>)}
            <button className="btn btn-sm !px-2.5" title="Picture" onClick={() => picker.current?.click()}><ImagePlus /><span className="sm:sr-only xl:not-sr-only">Picture</span></button>
            <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) image(f, 0.4); e.target.value = ''; }} />
          </>}</fieldset>
          <span className="ml-auto flex items-center gap-1">
            <button className="btn btn-quiet btn-icon" aria-label="Undo" disabled={!past.current.length} onClick={() => step(past, future)}><Undo2 /></button>
            <button className="btn btn-quiet btn-icon" aria-label="Redo" disabled={!future.current.length} onClick={() => step(future, past)}><Redo2 /></button>
            <button className="btn btn-quiet btn-icon" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom(zoom - 0.25)}><ZoomOut /></button>
            <button className="btn btn-quiet btn-icon" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.25)}><ZoomIn /></button>
            <button className="btn btn-main btn-sm" disabled={job.busy || !pdf} onClick={save}>{signing ? 'Finish and sign' : 'Save PDF'}</button>
          </span>
        </div>
        {(texty || liney || chosen) && <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
          {chosen?.type !== 'image' && <input type="color" aria-label="Colour" value={chosen?.color ?? style.color} className="h-9 w-12 rounded border border-line-strong bg-sheet p-0.5" onChange={(e) => restyle({ color: e.target.value })} />}
          {texty && <>
            <select aria-label="Font" className="field !min-h-9 !w-auto !py-1" value={chosen?.family ?? style.family} onChange={(e) => restyle({ family: e.target.value as Family })}><option value="sans">Sans-serif</option><option value="serif">Serif</option><option value="mono">Monospace</option></select>
            <input type="number" aria-label="Text size" min={4} max={200} className="field !min-h-9 !w-20 !py-1" value={chosen?.size ?? style.size} onChange={(e) => { const v = Number(e.target.value); if (v >= 4 && v <= 200) restyle({ size: v }); }} />
            <button className="btn btn-sm btn-icon !min-h-9" aria-label="Bold" aria-pressed={chosen?.bold ?? style.bold} onClick={() => restyle({ bold: !(chosen?.bold ?? style.bold) })}><Bold /></button>
            <button className="btn btn-sm btn-icon !min-h-9" aria-label="Italic" aria-pressed={chosen?.italic ?? style.italic} onClick={() => restyle({ italic: !(chosen?.italic ?? style.italic) })}><Italic /></button>
          </>}
          {liney && <label className="flex items-center gap-2">Thickness<input type="range" className="!w-24" min={0.5} max={16} step={0.5} value={chosen?.stroke ?? style.stroke} onChange={(e) => restyle({ stroke: Number(e.target.value) })} /></label>}
          {chosen && chosen.type !== 'cover' && chosen.type !== 'highlight' && <label className="flex items-center gap-2">Opacity<input type="range" className="!w-24" min={0.1} max={1} step={0.05} value={chosen.opacity} onChange={(e) => restyle({ opacity: Number(e.target.value) })} /></label>}
          {chosen && <>
            <button className="btn btn-sm" onClick={() => add({ ...chosen, x: clamp(chosen.x + 0.02, 0, 0.95), y: clamp(chosen.y + 0.02, 0, 0.95), points: chosen.points?.map(([a, b]) => [a + 0.02, b + 0.02]) })}><Copy />Duplicate</button>
            {signing && sizes.length > 1 && <button className="btn btn-sm" onClick={() => { mark(); setItems((a) => [...a, ...sizes.flatMap((_, page) => (page === chosen.page ? [] : [{ ...chosen, id: nid(), page }]))]); toast(`Added to all ${sizes.length} pages.`); }}>Put on every page</button>}
            <button className="btn btn-sm" onClick={() => remove(chosen.id)}><Trash2 />Delete</button>
          </>}
        </div>}
        {!signing && HINT[tool] && <p className="border-t border-line px-1 pt-2 text-[.9375rem] text-soft">{HINT[tool]}</p>}
      </div>
      <div className="mb-3 empty:hidden"><Problem error={job.error} files={files} /></div>
      {job.busy && <div className="mb-4"><Working at={job.at} label="Saving" onCancel={job.reset} /></div>}
      <div ref={ref} className="overflow-x-auto pb-4">
        {!pdf && <Opening />}
        {pdf && avail > 0 && <div className="grid gap-5">{sizes.map(([W, H], page) => {
          const s = width / W;
          return (
            <PageView key={page} pdf={pdf} index={page} width={width} onPointerDown={(e) => press(e, page)} style={{ cursor: tool === 'select' ? 'default' : tool === 'text' || tool === 'retype' ? 'text' : 'crosshair', touchAction: tool === 'select' ? 'auto' : 'none' }}>
              <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
                {items.filter((i) => i.page === page && !['text', 'image', 'highlight', 'cover'].includes(i.type)).map((i) => <Shape key={i.id} it={i} W={W} H={H} />)}
              </svg>
              {items.filter((i) => i.page === page).map((it) => {
                const on = it.id === sel, linear = !!it.points, pad = linear ? 6 : 0;
                return (
                  <div key={it.id} data-testid={`item-${it.type}`} role="button" tabIndex={0} aria-label={`${it.type === 'text' ? `Text: ${it.text}` : it.type}, ${on ? 'selected' : 'click to select'}`}
                    onFocus={() => { if (tool === 'select') setSel(it.id); }}
                    onDoubleClick={() => it.type === 'text' && setEditing(it.id)}
                    onPointerDown={(e) => {
                      if (tool !== 'select' || editing === it.id) { if (editing === it.id) e.stopPropagation(); return; }
                      if (e.button) return;
                      const el = e.currentTarget.parentElement!, [x0, y0] = point(e, el); let moved = false;
                      setSel(it.id); setEditing(null);
                      drag(e, el, ([x, y]) => { if (!moved) { if (Math.hypot(x - x0, y - y0) < 0.004) return; mark(); moved = true; } move(it, it, x - x0, y - y0); });
                    }}
                    className={`absolute touch-none ${tool === 'select' ? 'cursor-move' : 'pointer-events-none'} ${on ? 'outline outline-2 outline-offset-2 outline-[#2455e6]' : 'outline-none hover:outline hover:outline-1 hover:outline-[#2455e6]/50'}`}
                    style={{ left: `calc(${it.x * 100}% - ${pad}px)`, top: `calc(${it.y * 100}% - ${pad}px)`, width: `calc(${it.w * 100}% + ${pad * 2}px)`, height: `calc(${it.h * 100}% + ${pad * 2}px)`, minWidth: 8, minHeight: 8, ...(it.type === 'highlight' ? { background: it.color, mixBlendMode: 'multiply' } : it.type === 'cover' ? { background: it.color } : {}) }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {it.type === 'image' && <img src={it.src} alt="" draggable={false} className="h-full w-full" style={{ opacity: it.opacity }} />}
                    {it.type === 'text' && (editing === it.id
                      ? <textarea autoFocus dir="auto" aria-label="Text on the page" value={it.text} onFocus={(e) => e.target.select()} onChange={(e) => { const t = fit({ ...it, text: e.target.value }); patch(it.id, t); }}
                          onBlur={() => { setEditing(null); if (!it.text?.trim()) { setItems((a) => a.filter((i) => i.id !== it.id)); setSel(null); } }} onKeyDown={(e) => { if (e.key === 'Escape') e.currentTarget.blur(); }}
                          className="absolute left-0 top-0 resize-none overflow-hidden whitespace-pre bg-[#2455e6]/10 p-0 outline-none" style={{ ...css(it, s), width: `calc(100% + ${it.size! * s}px)`, height: '100%', minWidth: 60 }} />
                      : <div dir="auto" className="whitespace-pre" style={css(it, s)}>{it.text}</div>)}
                    {on && it.type !== 'text' && it.type !== 'ink' && (linear ? [0, 1] : [3]).map((c) => (
                      <span key={c} data-testid="resize" aria-hidden className="absolute grid size-8 touch-none place-items-center" style={{ left: linear ? `${((it.points![c][0] - it.x) / (it.w || 1)) * 100}%` : '100%', top: linear ? `${((it.points![c][1] - it.y) / (it.h || 1)) * 100}%` : '100%', transform: 'translate(-50%,-50%)', cursor: linear ? 'move' : 'nwse-resize' }}
                        onPointerDown={(e) => {
                          mark(); const el = e.currentTarget.closest<HTMLElement>('[data-page]')!;
                          drag(e, el, ([x, y]) => {
                            if (linear) { const p = it.points!.map((q, n) => (n === c ? [x, y] : q)) as [number, number][]; patch(it.id, { points: p, x: Math.min(p[0][0], p[1][0]), y: Math.min(p[0][1], p[1][1]), w: Math.abs(p[0][0] - p[1][0]), h: Math.abs(p[0][1] - p[1][1]) }); return; }
                            const w = Math.max(0.01, x - it.x);
                            patch(it.id, it.type === 'image' ? { w, h: (it.h / it.w) * w } : { w, h: Math.max(0.005, y - it.y) });
                          });
                        }}><span className="size-3.5 rounded-full border-2 border-white bg-[#2455e6] shadow" /></span>
                    ))}
                  </div>
                );
              })}
            </PageView>
          );
        })}</div>}
      </div>
      <SignatureDialog open={dialog} onClose={() => setDialog(false)} onDone={async (blob) => { setDialog(false); const ratio = await image(blob, 0.28); setSig({ blob, src: '', ratio }); }} />
    </div>
  );
}

const css = (it: Item, s: number): React.CSSProperties => ({ fontFamily: CSS_FAMILY[it.family ?? 'sans'], fontSize: it.size! * s, lineHeight: LINE_HEIGHT, color: it.color, opacity: it.opacity, fontWeight: it.bold ? 700 : 400, fontStyle: it.italic ? 'italic' : 'normal', letterSpacing: 0 });

function Shape({ it, W, H }: { it: Item; W: number; H: number }) {
  const p = { stroke: it.color, strokeWidth: it.stroke, opacity: it.opacity, fill: it.fill ?? 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const pts = (it.points ?? []).map(([x, y]) => [x * W, y * H]);
  if (it.type === 'rect') return <rect x={it.x * W} y={it.y * H} width={it.w * W} height={it.h * H} {...p} strokeLinejoin="miter" />;
  if (it.type === 'ellipse') return <ellipse cx={(it.x + it.w / 2) * W} cy={(it.y + it.h / 2) * H} rx={(it.w / 2) * W} ry={(it.h / 2) * H} {...p} />;
  if (it.type === 'ink') return <path d={pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('') + (pts.length === 1 ? 'l.01 0' : '')} {...p} />;
  const [a, b] = pts, t = Math.atan2(b[1] - a[1], b[0] - a[0]), L = 6 + it.stroke * 3;
  const tip = (s: number) => `M${b[0]} ${b[1]}L${b[0] - L * Math.cos(t + s * 0.45)} ${b[1] - L * Math.sin(t + s * 0.45)}`;
  return <path d={`M${a[0]} ${a[1]}L${b[0]} ${b[1]}${it.type === 'arrow' ? tip(1) + tip(-1) : ''}`} {...p} />;
}
