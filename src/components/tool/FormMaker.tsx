'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlignLeft, ArrowDown, ArrowUp, Calendar, CheckSquare, CircleDot, Copy, ListChecks, MousePointer2, PenLine, Play, Redo2, SquareChevronDown, TextCursorInput, Trash2, Type, Undo2, Wand2, X, type LucideIcon } from 'lucide-react';
import { baseName, parseRanges, pdfBlob } from '@/lib/engine/basics';
import type { FieldBox, FieldDef, FormPlan, Kind, Suggestion } from '@/lib/engine/makeform';
import type { FormField } from '@/lib/engine/form';
import { readingOrder } from '@/lib/order';
import type { Result } from '@/lib/specs';
import { useApp } from '@/components/shell/Providers';
import { FileDrop } from './FileDrop';
import { FormPages } from './MoreTools';
import { FileBar, FileNotes, Opening, PageView, Problem, Results, Working, holdTouch, useFiles, useJob, usePdf, useWidth } from './common';

const engine = () => import('@/lib/engine/makeform');
const KINDS: [Kind, string, LucideIcon, [number, number]][] = [
  ['text', 'Text', TextCursorInput, [200, 22]], ['long', 'Long text', AlignLeft, [280, 72]], ['check', 'Tick box', CheckSquare, [14, 14]], ['radio', 'Option buttons', CircleDot, [14, 14]],
  ['select', 'Menu', SquareChevronDown, [170, 22]], ['date', 'Date', Calendar, [110, 22]], ['sign', 'Space to sign', PenLine, [220, 60]], ['label', 'Words', Type, [0, 0]],
];
const NAME: Record<Kind, string> = { text: 'Text', long: 'Long text', check: 'Tick box', radio: 'Options', select: 'Menu', date: 'Date', sign: 'Signature', label: 'Words' };
const FORMATS = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'], SIZE: Record<string, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };
const isField = (k: Kind) => k !== 'label' && k !== 'sign', RTL = /[\u0590-\u08ff\ufb1d-\ufefc]/;
const EMPTY: FormPlan = { fields: [], boxes: [], manual: false, extra: [] };
let k = 0;
const nid = () => `n${++k}`;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
let ruler: CanvasRenderingContext2D | null = null;
const labelSize = (f: FieldDef): [number, number] => {
  ruler ??= document.createElement('canvas').getContext('2d')!;
  ruler.font = `${f.bold ? 'bold ' : ''}100px Helvetica, Arial, sans-serif`;
  const lines = (f.value || ' ').split('\n');
  return [Math.max(12, ...lines.map((l) => (ruler!.measureText(l).width * f.size) / 100)), lines.length * f.size * 1.3];
};
/** A name nobody else has: "Text 1", then "Text 2". */
const free = (want: string, fields: FieldDef[], others: string[], not?: string) => {
  const used = new Set([...fields.filter((f) => isField(f.kind) && f.id !== not).map((f) => f.name.trim().toLowerCase()), ...others.map((o) => o.toLowerCase())]), stem = want.replace(/\./g, ' ').trim() || 'Field';
  if (!used.has(stem.toLowerCase())) return stem;
  const base = stem.replace(/ \d+$/, '');
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
};

export default function FormMaker({ slug }: { slug: string }) {
  const { toast } = useApp();
  const [files, setFiles] = useFiles(), file = files[0], { pdf, error } = usePdf(file);
  const [blank, setBlank] = useState(false), [base, setBase] = useState<[number, number][]>([]), [others, setOthers] = useState<string[]>([]);
  const [plan, setPlanRaw] = useState<FormPlan>(EMPTY), [openError, setOpenError] = useState<string>();
  const [kind, setKind] = useState<Kind | null>(null), [sel, setSel] = useState<string[]>([]), [many, setMany] = useState(false), [guides, setGuides] = useState<{ page: number; x?: number; y?: number } | null>(null);
  const [ideas, setIdeas] = useState<Suggestion[] | null>(null), [test, setTest] = useState<File | null>(null);
  const [ref, avail, holder] = useWidth<HTMLDivElement>();
  const past = useRef<FormPlan[]>([]), future = useRef<FormPlan[]>([]), live = useRef(plan), current = useRef(0);
  const job = useJob<Result>(), finder = useJob<Suggestion[]>(), trying = useJob<File>();
  const sizes = useMemo(() => [...base, ...plan.extra], [base, plan.extra]), width = Math.max(200, Math.min(avail, 860));

  const setPlan = (p: FormPlan) => { live.current = p; setPlanRaw(p); };
  const mark = useCallback(() => { past.current = [...past.current.slice(-99), live.current]; future.current = []; }, []);
  /** Changes the plan in one step that can be undone. */
  const change = (f: (p: FormPlan) => FormPlan) => { mark(); setPlan(f(live.current)); };
  const step = useCallback((from: typeof past, to: typeof past) => { const s = from.current.pop(); if (!s) return; to.current.push(live.current); live.current = s; setPlanRaw(s); setSel((x) => x.filter((id) => s.boxes.some((b) => b.id === id))); }, []);

  useEffect(() => {
    past.current = []; future.current = []; live.current = EMPTY; setPlanRaw(EMPTY); setBase([]); setSel([]); setKind(null); setIdeas(null); setTest(null); setOpenError(undefined);
    if (!pdf || !file) return;
    let on = true;
    engine().then((m) => m.openForm(file)).then((r) => { if (!on) return; live.current = r.plan; setPlanRaw(r.plan); setOthers(r.others); setBase(r.sizes); }).catch(async (e) => on && setOpenError((await import('@/lib/engine/basics')).explain(e).message));
    return () => { on = false; };
  }, [pdf, file]);
  const dirty = past.current.length > 0;
  useEffect(() => {
    if (!dirty || job.result) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, job.result]);
  const seen = useCallback(() => { const mid = window.innerHeight / 2; for (const el of holder?.querySelectorAll<HTMLElement>('[data-page]') ?? []) { const r = el.getBoundingClientRect(); if (r.top <= mid && r.bottom >= mid) current.current = Number(el.dataset.page); } }, [holder]);
  useEffect(() => { window.addEventListener('scroll', seen, { passive: true }); return () => window.removeEventListener('scroll', seen); }, [seen]);

  const fieldOf = (b: FieldBox) => plan.fields.find((f) => f.id === b.field)!, chosen = plan.boxes.filter((b) => sel.includes(b.id)), one = chosen.length && chosen.every((b) => b.field === chosen[0].field) ? fieldOf(chosen[0]) : null;

  const make = (kd: Kind, page: number, x: number, y: number, w?: number, h?: number, more?: Partial<FieldDef>) => {
    const p = live.current, [dw, dh] = KINDS.find((q) => q[0] === kd)![3], [W, H] = sizes[page], small = kd === 'check' || kd === 'radio';
    const f: FieldDef = { id: nid(), kind: kd, name: isField(kd) ? free(more?.name || `${NAME[kd]} 1`, p.fields, others) : NAME[kd], help: '', required: false, value: kd === 'label' ? 'Your words' : '', size: kd === 'label' ? 14 : small ? 0 : 11, max: 0, options: kd === 'radio' || kd === 'select' ? ['Choice 1', 'Choice 2'] : [], format: kd === 'date' ? FORMATS[0] : '', border: small || blank || kd === 'sign', caption: blank && kd !== 'label', ...more, ...(more?.name && isField(kd) ? { name: free(more.name, p.fields, others) } : {}) };
    const [fw, fh] = kd === 'label' ? labelSize(f) : [w ?? dw, h ?? dh], n = kd === 'radio' ? f.options.length : 1;
    x = clamp(x, 0, Math.max(0, W - fw)); y = clamp(y, 0, Math.max(0, H - fh - (n - 1) * 22));
    const boxes = Array.from({ length: n }, (_, i): FieldBox => ({ id: nid(), field: f.id, page, x, y: y + i * 22, w: fw, h: fh, option: i }));
    setPlan({ ...p, fields: [...p.fields, f], boxes: [...p.boxes, ...boxes] });
    return boxes.map((b) => b.id);
  };
  const place = (kd: Kind, page: number, x: number, y: number, w?: number, h?: number, more?: Partial<FieldDef>) => { mark(); const ids = make(kd, page, x, y, w, h, more); setSel(ids); setKind(null); };
  const middle = () => { if (!kind) return; const page = current.current, [W, H] = sizes[page] ?? [0, 0]; if (W) place(kind, page, W / 2 - 100, H / 2 - 20); };

  const remove = useCallback((ids: string[]) => {
    if (!ids.length) return;
    mark();
    const p = live.current, left = p.boxes.filter((b) => !ids.includes(b.id));
    // Taking away one option button takes its choice away too.
    const fields = p.fields.filter((f) => left.some((b) => b.field === f.id)).map((f) => (f.kind === 'radio' ? { ...f, options: f.options.filter((_, i) => left.some((b) => b.field === f.id && b.option === i)) } : f));
    const boxes = left.map((b) => { const f = p.fields.find((q) => q.id === b.field)!; return f.kind === 'radio' ? { ...b, option: f.options.slice(0, b.option).filter((_, i) => left.some((q) => q.field === f.id && q.option === i)).length } : b; });
    live.current = { ...p, fields, boxes }; setPlanRaw(live.current); setSel([]);
  }, [mark]);

  const copyTo = (ids: string[], pages: number[], shift: number) => {
    const p = live.current, fields = [...p.fields], boxes = [...p.boxes], made: string[] = [];
    mark();
    for (const page of pages) for (const f of p.fields) {
      const own = p.boxes.filter((b) => b.field === f.id); if (!own.some((b) => ids.includes(b.id))) continue;
      const [W, H] = sizes[page], nf: FieldDef = { ...f, id: nid(), src: undefined, options: [...f.options], name: isField(f.kind) ? free(f.name, fields, others) : f.name };
      fields.push(nf);
      for (const b of own) { const nb = { ...b, id: nid(), field: nf.id, page, x: clamp(b.x + shift, 0, Math.max(0, W - b.w)), y: clamp(b.y + shift, 0, Math.max(0, H - b.h)) }; boxes.push(nb); made.push(nb.id); }
    }
    setPlan({ ...p, fields, boxes });
    return made;
  };
  const duplicate = () => { if (chosen.length) setSel(copyTo(sel, [chosen[0].page], 14)); };

  const nudge = (ids: string[], from: Map<string, FieldBox>, dx: number, dy: number) => {
    const group = [...from.values()], [W, H] = sizes[group[0].page];
    dx = clamp(dx, -Math.min(...group.map((b) => b.x)), W - Math.max(...group.map((b) => b.x + b.w))); dy = clamp(dy, -Math.min(...group.map((b) => b.y)), H - Math.max(...group.map((b) => b.y + b.h)));
    setPlan({ ...live.current, boxes: live.current.boxes.map((b) => (ids.includes(b.id) ? { ...b, x: from.get(b.id)!.x + dx, y: from.get(b.id)!.y + dy } : b)) });
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (test || job.result || (e.target as HTMLElement).closest('input, textarea, select, dialog')) return;
      const mod = e.ctrlKey || e.metaKey, c = e.key.toLowerCase();
      if (mod && c === 'z') { e.preventDefault(); if (e.shiftKey) step(future, past); else step(past, future); }
      else if (mod && c === 'y') { e.preventDefault(); step(future, past); }
      else if (mod && c === 'd' && chosen.length) { e.preventDefault(); duplicate(); }
      else if (e.key === 'Escape') { setSel([]); setKind(null); }
      else if (chosen.length && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); remove(sel); }
      else if (chosen.length && e.key.startsWith('Arrow') && new Set(chosen.map((b) => b.page)).size === 1) {
        e.preventDefault();
        const d = e.shiftKey ? 10 : 1;
        mark(); nudge(sel, new Map(chosen.map((b) => [b.id, b])), e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const point = (e: { clientX: number; clientY: number }, el: HTMLElement, page: number): [number, number] => { const r = el.getBoundingClientRect(), [W, H] = sizes[page]; return [clamp(((e.clientX - r.left) / r.width) * W, 0, W), clamp(((e.clientY - r.top) / r.height) * H, 0, H)]; };
  const follow = (e: React.PointerEvent, el: HTMLElement, page: number, mv: (x: number, y: number, ev: PointerEvent) => void, done?: () => void) => {
    e.preventDefault(); e.stopPropagation(); holdTouch(e);
    (document.activeElement as HTMLElement | null)?.blur?.();
    const f = (ev: PointerEvent) => mv(...point(ev, el, page), ev);
    const up = () => { window.removeEventListener('pointermove', f); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); setGuides(null); done?.(); };
    window.addEventListener('pointermove', f); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  /** Pulls an edge or a middle onto one of the other fields' when they nearly line up. */
  const snap = (page: number, mine: number[], axis: 'x' | 'y', skip: string[]) => {
    const near = 4 * (sizes[page][0] / width); let best: { by: number; at: number } | null = null;
    for (const b of live.current.boxes) if (b.page === page && !skip.includes(b.id)) for (const t of axis === 'x' ? [b.x, b.x + b.w / 2, b.x + b.w] : [b.y, b.y + b.h / 2, b.y + b.h]) for (const m of mine) if (Math.abs(t - m) < near && (!best || Math.abs(t - m) < Math.abs(best.by))) best = { by: t - m, at: t };
    return best;
  };

  const press = (e: React.PointerEvent<HTMLDivElement>, page: number) => {
    if (e.button || !sizes[page]) return;
    current.current = page;
    if (!kind) { setSel([]); return; }
    const el = e.currentTarget, [x0, y0] = point(e, el, page), kd = kind, draws = kd !== 'label' && kd !== 'radio';
    let w = 0, h = 0, x = x0, y = y0;
    const ghost = document.createElement('div');
    ghost.className = 'pointer-events-none absolute border-2 border-dashed border-[#2455e6]'; el.append(ghost);
    follow(e, el, page, (px, py) => { if (!draws) return; x = Math.min(x0, px); y = Math.min(y0, py); w = Math.abs(px - x0); h = Math.abs(py - y0); const [W, H] = sizes[page]; Object.assign(ghost.style, { left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, width: `${(w / W) * 100}%`, height: `${(h / H) * 100}%` }); }, () => {
      ghost.remove();
      const [, dh] = KINDS.find((q) => q[0] === kd)![3];
      if (w < 8 && h < 8) place(kd, page, x0, y0 - Math.min(dh, 22) / 2);
      else if (kd === 'check') { const s = Math.max(8, Math.min(w, h) || Math.max(w, h)); place(kd, page, x, y, s, s); }
      else place(kd, page, x, y, Math.max(24, w), Math.max(12, h));
    });
  };
  const grab = (e: React.PointerEvent<HTMLElement>, b: FieldBox) => {
    if (kind || e.button) return;
    const el = e.currentTarget.closest<HTMLElement>('[data-page]')!, [x0, y0] = point(e, el, b.page), add = e.shiftKey || many;
    current.current = b.page;
    const ids = add ? (sel.includes(b.id) ? sel.filter((i) => i !== b.id) : [...sel, b.id]) : sel.includes(b.id) ? sel : [b.id];
    setSel(ids);
    const group = live.current.boxes.filter((q) => ids.includes(q.id) && q.page === b.page), from = new Map(group.map((q) => [q.id, q])), mine = group.map((q) => q.id);
    if (!group.length) { e.stopPropagation(); return; }
    const X0 = Math.min(...group.map((q) => q.x)), X1 = Math.max(...group.map((q) => q.x + q.w)), Y0 = Math.min(...group.map((q) => q.y)), Y1 = Math.max(...group.map((q) => q.y + q.h));
    let moved = false;
    follow(e, el, b.page, (x, y, ev) => {
      let dx = x - x0, dy = y - y0;
      if (!moved) { if (Math.hypot(dx, dy) < 3) return; mark(); moved = true; }
      const sx = ev.altKey ? null : snap(b.page, [X0 + dx, (X0 + X1) / 2 + dx, X1 + dx], 'x', mine), sy = ev.altKey ? null : snap(b.page, [Y0 + dy, (Y0 + Y1) / 2 + dy, Y1 + dy], 'y', mine);
      dx += sx?.by ?? 0; dy += sy?.by ?? 0;
      setGuides(sx || sy ? { page: b.page, x: sx?.at, y: sy?.at } : null);
      nudge(mine, from, dx, dy);
    });
  };
  const resize = (e: React.PointerEvent<HTMLElement>, b: FieldBox) => {
    const el = e.currentTarget.closest<HTMLElement>('[data-page]')!, square = ['check', 'radio'].includes(fieldOf(b).kind); mark();
    follow(e, el, b.page, (x, y, ev) => {
      const sx = ev.altKey || square ? null : snap(b.page, [x], 'x', [b.id]), sy = ev.altKey || square ? null : snap(b.page, [y], 'y', [b.id]);
      setGuides(sx || sy ? { page: b.page, x: sx?.at, y: sy?.at } : null);
      let w = Math.max(8, x + (sx?.by ?? 0) - b.x), h = Math.max(8, y + (sy?.by ?? 0) - b.y);
      if (square) w = h = Math.min(60, Math.max(w, h));
      setPlan({ ...live.current, boxes: live.current.boxes.map((q) => (q.id === b.id ? { ...q, w, h } : q)) });
    });
  };

  const patch = (id: string, p: Partial<FieldDef>) => change((all) => {
    const fields = all.fields.map((f) => (f.id === id ? { ...f, ...p } : f)), f = fields.find((q) => q.id === id)!;
    let boxes = all.boxes;
    if (f.kind === 'label') { const [w, h] = labelSize(f); boxes = boxes.map((b) => (b.field === id ? { ...b, w, h } : b)); }
    if (f.kind === 'radio' && p.options) {
      const own = boxes.filter((b) => b.field === id), last = own.reduce((a, b) => (b.y > a.y ? b : a), own[0]);
      boxes = boxes.filter((b) => b.field !== id || b.option < p.options!.length);
      for (let i = own.length; i < p.options.length; i++) boxes = [...boxes, { ...last, id: nid(), option: i, y: Math.min(sizes[last.page][1] - last.h, last.y + (i - own.length + 1) * Math.max(22, last.h + 6)) }];
    }
    return { ...all, fields, boxes };
  });
  const align = (how: 'left' | 'right' | 'top' | 'size' | 'spread') => {
    const [a] = chosen, page = chosen.filter((b) => b.page === a.page), byY = [...page].sort((p, q) => p.y - q.y), gap = page.length > 2 ? (byY.at(-1)!.y - byY[0].y) / (page.length - 1) : 0;
    change((p) => ({ ...p, boxes: p.boxes.map((b) => { const i = byY.findIndex((q) => q.id === b.id); if (i < 0) return b; const small = ['check', 'radio', 'label'].includes(fieldOf(b).kind);
      return how === 'left' ? { ...b, x: a.x } : how === 'right' ? { ...b, x: a.x + a.w - b.w } : how === 'top' ? { ...b, y: a.y } : how === 'size' ? (small ? b : { ...b, w: a.w, h: a.h }) : { ...b, y: byY[0].y + i * gap }; }) }));
  };
  const reorder = (list: FieldBox[], i: number, by: number) => change((p) => { const l = [...list]; [l[i], l[i + by]] = [l[i + by], l[i]]; return { ...p, manual: true, boxes: [...l, ...p.boxes.filter((b) => !l.includes(b))] }; });

  const approve = (list: Suggestion[]) => {
    mark();
    for (const s of list) make(s.kind, s.page, s.x, s.y, s.w, s.h, { ...(s.name ? { name: s.name } : {}), border: false, caption: false, size: s.kind === 'check' ? 0 : s.h < 14 ? 9 : 11 });
    setIdeas((x) => { const left = (x ?? []).filter((s) => !list.includes(s)); return left.length ? left : null; }); setSel([]);
  };
  const find = () => finder.run((p) => engine().then((m) => m.findFields(file, live.current.boxes, p)));
  const { result: foundNow, reset: clearFound } = finder;
  useEffect(() => { if (!foundNow) return; clearFound(); if (foundNow.length) { setIdeas(foundNow); setSel([]); } else toast('No blank lines or empty boxes were found.', 'bad'); }, [foundNow, clearFound, toast]);

  const build = async (p?: (v: number, l?: string) => void) => { const r = await (await engine()).makeForm(file, live.current, p); return r; };
  const tryIt = () => trying.run(async (p) => new File([pdfBlob((await build(p)).bytes)], 'try.pdf', { type: 'application/pdf' }));
  const { result: made, reset: clearMade } = trying;
  useEffect(() => { if (made) { setTest(made); clearMade(); window.scrollTo({ top: 0 }); } }, [made, clearMade]);
  const save = () => job.run(async (p) => {
    const r = await build(p), { missingNote } = await import('@/lib/engine/core'), n = live.current.fields.filter((f) => isField(f.kind)).length;
    return { outputs: [{ name: blank ? 'form.pdf' : `${baseName(file.name)}-form.pdf`, blob: pdfBlob(r.bytes) }], message: n ? `Your form is ready, with ${n} field${n === 1 ? '' : 's'}.` : 'Saved. There are no fields to fill in, only words and spaces to sign.', warn: missingNote(r.missing), next: ['form-filler'] };
  });
  const startOver = () => { job.reset(); setFiles([]); setBlank(false); };
  const start = async (paper: 'a4' | 'letter') => { const m = await engine(); setBlank(true); setFiles([new File([pdfBlob(await m.blankPdf(SIZE[paper]))], 'Blank page.pdf', { type: 'application/pdf' })]); };

  if (!file) return (
    <div className="grid gap-4"><FileDrop exts={['pdf']} onFiles={(f) => { setBlank(false); setFiles(f); }} />
      <div className="sheet flex flex-wrap items-center gap-3 p-5"><p className="mr-auto font-semibold">Or start with a blank page</p><button className="btn" onClick={() => start('a4')}>Blank A4 page</button><button className="btn" onClick={() => start('letter')}>Blank Letter page</button></div></div>
  );
  if (job.result) return <Results result={job.result} slug={slug} onBack={job.reset} onReset={startOver} />;
  if (error || openError) return <div className="grid gap-4"><Problem error={error} files={files} />{openError && !error && <p role="alert" className="note">{openError}</p>}<FileDrop exts={['pdf']} onFiles={setFiles} /></div>;
  if (test) return <TryIt file={test} back={() => setTest(null)} save={() => { setTest(null); save(); }} />;

  const flow = plan.manual ? plan.boxes : readingOrder(plan.boxes), tabs = flow.filter((b) => isField(fieldOf(b).kind));
  return (
    <div className={chosen.length ? 'max-lg:pb-[48dvh]' : ''}>
      <FileBar file={file} onReset={startOver} />
      <div className="sheet lift sticky top-[4.5rem] z-20 mb-5 grid grid-cols-[minmax(0,1fr)] gap-2 p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <fieldset disabled={!sizes.length} aria-label="Things to add" className="min-w-0 -mx-2 flex w-[calc(100%+1rem)] items-center gap-1.5 overflow-x-auto px-2 py-1 [&>*]:shrink-0 sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:p-0">
            <button className="btn btn-sm !px-2.5" aria-pressed={!kind} onClick={() => setKind(null)}><MousePointer2 />Select</button>
            {KINDS.map(([t, name, I]) => <button key={t} className="btn btn-sm !px-2.5" aria-pressed={kind === t} onClick={() => { setKind(kind === t ? null : t); setSel([]); }}><I />{name}</button>)}
          </fieldset>
          <span className="ml-auto flex items-center gap-1">
            <button className="btn btn-quiet btn-icon" aria-label="Undo" disabled={!past.current.length} onClick={() => step(past, future)}><Undo2 /></button>
            <button className="btn btn-quiet btn-icon" aria-label="Redo" disabled={!future.current.length} onClick={() => step(future, past)}><Redo2 /></button>
            <button className="btn btn-sm" disabled={!plan.boxes.length || trying.busy || job.busy} onClick={tryIt}><Play />Try it</button>
            <button className="btn btn-main btn-sm" disabled={!sizes.length || job.busy} onClick={save}>Save form</button>
          </span>
        </div>
        {kind && <p className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-1 pt-2 text-[.9375rem] text-soft">{kind === 'label' || kind === 'radio' ? 'Click the page where it should go.' : 'Click the page where it should go, or drag to choose its size.'}<button className="btn btn-sm" onClick={middle}>Put it in the middle of the page</button></p>}
        {ideas && <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2" data-testid="ideas"><p className="mr-auto px-1">{ideas.length} suggestion{ideas.length === 1 ? '' : 's'}. Click the ones that are right, or add them all and delete what’s wrong.</p><button className="btn btn-sm" onClick={() => approve(ideas)}>Add all</button><button className="btn btn-sm btn-quiet" onClick={() => setIdeas(null)}>Dismiss</button></div>}
      </div>
      <div className="mb-3 grid gap-3 empty:hidden"><FileNotes files={blank ? [] : files} /><Problem error={job.error ?? trying.error ?? finder.error} files={files} />
        {job.busy && <Working at={job.at} label="Saving" onCancel={job.reset} />}{finder.busy && <Working at={finder.at} label={finder.label} onCancel={finder.reset} />}{trying.busy && <Working at={trying.at} label="Making the form" onCancel={trying.reset} />}</div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div ref={ref} className="min-w-0">
          {!sizes.length && <Opening />}
          {pdf && avail > 0 && <div className="grid gap-5">{sizes.map(([W, H], page) => {
            const inner = <>
              {plan.boxes.filter((b) => b.page === page).map((b) => {
                const f = fieldOf(b), on = sel.includes(b.id), s = width / W, small = f.kind === 'check' || f.kind === 'radio', words = f.kind === 'radio' ? f.options[b.option] : f.name, tag = `${KINDS.find((q) => q[0] === f.kind)![1]}: ${f.kind === 'label' ? f.value : f.name}${f.kind === 'radio' ? `, ${words}` : ''}`;
                return (
                  <div key={b.id} data-testid={`field-${f.kind}`} role="button" tabIndex={0} aria-pressed={on} aria-label={tag} title={tag} onFocus={(e) => { if (!kind && e.currentTarget.matches(':focus-visible') && !many) { setSel([b.id]); current.current = page; } }} onPointerDown={(e) => grab(e, b)}
                    className={`absolute touch-none text-black ${kind ? 'pointer-events-none' : 'cursor-move'} ${f.kind === 'label' ? '' : f.kind === 'sign' ? `${f.border ? 'border border-slate-500' : ''} bg-amber-100/40` : `border bg-[#e8eefd]/80 ${f.kind === 'radio' ? 'rounded-full' : ''} ${f.required ? 'border-[#c02626]' : 'border-[#2455e6]'}`} ${on ? 'outline outline-2 outline-offset-1 outline-[#2455e6]' : 'outline-none hover:outline hover:outline-1 hover:outline-[#2455e6]/60'}`}
                    style={{ left: `${(b.x / W) * 100}%`, top: `${(b.y / H) * 100}%`, width: `${(b.w / W) * 100}%`, height: `${(b.h / H) * 100}%`, fontFamily: 'Helvetica, Arial, sans-serif' }}>
                    {f.kind === 'label' && <div dir="auto" className="whitespace-pre" style={{ fontSize: f.size * s, lineHeight: 1.3, fontWeight: f.bold ? 700 : 400 }}>{f.value}</div>}
                    {f.kind === 'sign' && <span dir="auto" className="absolute inset-x-[3%] bottom-0 truncate border-t border-slate-500 text-slate-600" style={{ fontSize: 8 * s, height: 15 * s }}>{f.name}</span>}
                    {['text', 'long', 'select', 'date'].includes(f.kind) && <span dir="auto" className="pointer-events-none block h-full overflow-hidden px-[.2em] text-slate-700" style={{ fontSize: Math.min(f.size || 12, b.h * 0.8) * s, lineHeight: f.kind === 'long' ? 1.25 : `${b.h * s - 2}px`, whiteSpace: f.kind === 'long' ? 'pre-wrap' : 'nowrap' }}>{f.value || (f.kind === 'select' ? '▾' : '')}</span>}
                    {small && f.value && (f.kind === 'check' || f.value === words) && <span className="absolute inset-[22%] rounded-full bg-current" />}
                    {f.caption && isField(f.kind) && <span dir="auto" className="pointer-events-none absolute whitespace-nowrap" style={small ? { ...(RTL.test(f.kind === 'radio' ? f.options[0] : words) ? { right: '100%', marginRight: 6 * s } : { left: '100%', marginLeft: 6 * s }), top: '50%', transform: 'translateY(-50%)', fontSize: 11 * s } : { bottom: '100%', marginBottom: 2 * s, [RTL.test(words) ? 'right' : 'left']: 0, fontSize: 10 * s, lineHeight: 1.2 }}>{words}</span>}
                    {f.kind === 'date' && <span className="pointer-events-none absolute left-0 top-full whitespace-nowrap text-slate-600" style={{ fontSize: 7.5 * s }}>{f.format}</span>}
                    {on && chosen.length === 1 && f.kind !== 'label' && <span data-testid="resize" aria-hidden className="absolute grid size-8 touch-none place-items-center" style={{ left: '100%', top: '100%', transform: 'translate(-50%,-50%)', cursor: 'nwse-resize' }} onPointerDown={(e) => resize(e, b)}><span className="size-3.5 rounded-full border-2 border-white bg-[#2455e6] shadow" /></span>}
                  </div>);
              })}
              {ideas?.map((s, i) => s.page === page && <button key={i} type="button" data-testid="idea" title={`Add ${s.name || 'this field'}`} aria-label={`Add suggested ${s.kind === 'check' ? 'tick box' : 'text field'}${s.name ? `: ${s.name}` : ''}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => approve([s])} className="absolute border-2 border-dashed border-[#b45309] bg-amber-200/50 hover:bg-amber-300/70" style={{ left: `${(s.x / W) * 100}%`, top: `${(s.y / H) * 100}%`, width: `${(s.w / W) * 100}%`, height: `${(s.h / H) * 100}%` }} />)}
              {guides?.page === page && <>{guides.x !== undefined && <span className="pointer-events-none absolute inset-y-0 w-px bg-[#d1267d]" style={{ left: `${(guides.x / W) * 100}%` }} />}{guides.y !== undefined && <span className="pointer-events-none absolute inset-x-0 h-px bg-[#d1267d]" style={{ top: `${(guides.y / H) * 100}%` }} />}</>}
            </>, bits = { onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => press(e, page), style: { cursor: kind ? 'crosshair' : 'default', touchAction: kind ? 'none' : 'auto' } as React.CSSProperties };
            return page < base.length ? <PageView key={page} pdf={pdf} index={page} width={width} {...bits}>{inner}</PageView>
              : <div key={page} data-page={page} {...bits} className="relative mx-auto bg-white text-black shadow-[0_0_0_1px_var(--line)]" style={{ width, height: (width * H) / W, ...bits.style }}>{inner}</div>;
          })}
          {sizes.length > 0 && <div className="flex flex-wrap justify-center gap-2"><button className="btn btn-sm" onClick={() => change((p) => ({ ...p, extra: [...p.extra, sizes.at(-1)!] }))}>Add a blank page</button>
            {plan.extra.length > 0 && <button className="btn btn-sm btn-quiet" onClick={() => change((p) => { const boxes = p.boxes.filter((b) => b.page < sizes.length - 1); return { ...p, boxes, fields: p.fields.filter((f) => boxes.some((b) => b.field === f.id)), extra: p.extra.slice(0, -1) }; })}>Remove the last blank page</button>}</div>}</div>}
        </div>
        <aside aria-label="Settings" className={`sheet grid content-start gap-4 self-start p-5 lg:sticky lg:top-44 lg:max-h-[calc(100dvh-12rem)] lg:overflow-y-auto ${chosen.length ? 'lift max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-30 max-lg:max-h-[46dvh] max-lg:overflow-y-auto max-lg:rounded-b-none' : ''}`}>
          {chosen.length > 0 && <>
            <div className="flex items-center justify-between gap-2"><h2 className="text-lg">{one ? KINDS.find((q) => q[0] === one.kind)![1] : `${chosen.length} selected`}</h2><button className="btn btn-quiet btn-icon -m-2" aria-label="Close settings" onClick={() => setSel([])}><X /></button></div>
            {one && <Settings key={one.id} f={one} taken={(n) => plan.fields.some((x) => x.id !== one.id && isField(x.kind) && x.name.trim().toLowerCase() === n.trim().toLowerCase()) || others.some((x) => x.toLowerCase() === n.trim().toLowerCase())} patch={(p) => patch(one.id, p)} />}
            {!one && <div className="flex flex-wrap gap-2"><p className="basis-full text-sm text-soft">Line up with the first one you chose:</p><button className="btn btn-sm" onClick={() => align('left')}>Left edges</button><button className="btn btn-sm" onClick={() => align('right')}>Right edges</button><button className="btn btn-sm" onClick={() => align('top')}>Top edges</button><button className="btn btn-sm" onClick={() => align('size')}>Same size</button>{chosen.length > 2 && <button className="btn btn-sm" onClick={() => align('spread')}>Even spacing</button>}</div>}
            <div className="flex flex-wrap gap-2 border-t border-line pt-4"><button className="btn btn-sm" onClick={duplicate}><Copy />Copy</button><button className="btn btn-sm" onClick={() => remove(sel)}><Trash2 />Delete</button>
              <button className="btn btn-sm" aria-pressed={many} onClick={() => setMany(!many)}><ListChecks />Select several</button></div>
            {sizes.length > 1 && <CopyTo count={sizes.length} from={chosen[0].page} go={(pages) => { const n = copyTo(sel, pages, 0).length; toast(`Copied to ${pages.length} page${pages.length === 1 ? '' : 's'}.`); return n; }} />}
          </>}
          {!chosen.length && <>
            {!blank && <div><button className="btn btn-sm" disabled={finder.busy || !sizes.length} onClick={find}><Wand2 />Find fields</button><p className="mt-2 text-sm text-soft">Suggests fields on blank lines and empty squares. You choose which ones to keep.</p></div>}
            <div className="flex items-baseline justify-between gap-2"><h2 className="text-lg">Tab key order</h2>{plan.manual && tabs.length > 1 && <button className="text-sm underline" onClick={() => change((p) => ({ ...p, manual: false }))}>Use reading order</button>}</div>
            {tabs.length ? <ol className="grid max-h-[50dvh] gap-1 overflow-y-auto" data-testid="tabs">{flow.map((b, i) => { const f = fieldOf(b); if (!isField(f.kind)) return null; const pre = flow.slice(0, i).findLastIndex((q) => q.page === b.page && isField(fieldOf(q).kind)), post = flow.findIndex((q, j) => j > i && q.page === b.page && isField(fieldOf(q).kind)), name = f.kind === 'radio' ? `${f.name}, ${f.options[b.option]}` : f.name;
              return <li key={b.id} className="flex items-center gap-1"><button className="btn btn-quiet btn-sm min-w-0 flex-1 !justify-start" onClick={() => { setSel([b.id]); holder?.querySelector(`[data-page="${b.page}"]`)?.scrollIntoView({ block: 'center' }); }}><span className="truncate">{name}</span></button>
                <button className="btn btn-quiet btn-icon !min-h-9 !w-9" aria-label={`Move ${name} earlier`} disabled={pre < 0} onClick={() => reorder(flow, i, pre - i)}><ArrowUp /></button><button className="btn btn-quiet btn-icon !min-h-9 !w-9" aria-label={`Move ${name} later`} disabled={post < 0} onClick={() => reorder(flow, i, post - i)}><ArrowDown /></button></li>; })}</ol>
              : <p className="text-soft">Choose something to add above, then click the page.</p>}
            {others.length > 0 && <p className="text-sm text-soft">{others.length} other field{others.length === 1 ? '' : 's'} in this PDF, such as buttons, lists or signatures, can’t be edited here and will be kept as {others.length === 1 ? 'it is' : 'they are'}.</p>}
          </>}
        </aside>
      </div>
    </div>
  );
}

function Settings({ f, taken, patch }: { f: FieldDef; taken: (n: string) => boolean; patch: (p: Partial<FieldDef>) => void }) {
  const [name, setName] = useState(f.name), [opts, setOpts] = useState(f.options.join('\n'));
  const last = useRef(f.options.join('\n'));
  // Undo changes these from outside, so follow it.
  useEffect(() => { setName(f.name); }, [f.name]);
  useEffect(() => { const s = f.options.join('\n'); if (s !== last.current) { last.current = s; setOpts(s); } }, [f.options]);
  const group = f.src?.includes('.') ? f.src.slice(0, f.src.lastIndexOf('.') + 1) : '';
  const wrong = !isField(f.kind) ? '' : !name.trim() ? 'Give this field a name.' : taken(name) ? 'Another field already has this name.' : group ? (!name.startsWith(group) || name.slice(group.length).includes('.') || name === group ? `This field belongs to a group, so its name has to start with “${group}” and have no other full stop.` : '') : name.includes('.') ? 'A field name can’t have a full stop in it.' : '';
  const lines = opts.split('\n').map((l) => l.trim()).filter(Boolean), twice = lines.find((l, i) => lines.indexOf(l) !== i), choices = f.kind === 'radio' || f.kind === 'select';
  const text = f.kind === 'text' || f.kind === 'long';
  return <>
    {f.kind === 'label' ? <>
      <label className="grid gap-1"><span className="font-semibold">Words</span><textarea dir="auto" rows={2} className="field" value={f.value} onChange={(e) => patch({ value: e.target.value })} /></label>
      <div className="flex flex-wrap gap-2"><button className="btn btn-sm" aria-pressed={f.size === 20 && !!f.bold} onClick={() => patch({ size: 20, bold: true })}>Heading</button><button className="btn btn-sm" aria-pressed={f.size === 14 && !f.bold} onClick={() => patch({ size: 14, bold: false })}>Label</button></div>
    </> : <div className="grid gap-1"><label className="grid gap-1"><span className="font-semibold">{f.kind === 'sign' ? 'Words under the line' : 'Name'}</span><input dir="auto" className="field" aria-invalid={!!wrong} aria-describedby="name-wrong" value={name} onChange={(e) => { setName(e.target.value); const v = e.target.value; if (f.kind === 'sign' || (v.trim() && !taken(v) && (group ? v.startsWith(group) && v !== group && !v.slice(group.length).includes('.') : !v.includes('.')))) patch({ name: v }); }} onBlur={() => { if (wrong) setName(f.name); }} /></label>
      <span id="name-wrong" role="status" className="text-sm text-bad empty:hidden">{wrong}</span></div>}
    {f.kind === 'sign' && <p className="text-sm text-soft">A drawn box for signing later, on paper or with Sign PDF. It isn’t a digital signature field.</p>}
    {choices && <div className="grid gap-1"><label className="grid gap-1"><span className="font-semibold">Choices, one on each line</span><textarea dir="auto" rows={4} className="field" value={opts} onChange={(e) => { setOpts(e.target.value); const l = [...new Set(e.target.value.split('\n').map((x) => x.trim()).filter(Boolean))]; if (l.length && l.join('\n') !== f.options.join('\n')) { last.current = l.join('\n'); patch({ options: l, ...(l.includes(f.value) ? {} : { value: '' }) }); } }} /></label><span role="status" className="text-sm text-bad empty:hidden">{!lines.length ? 'Add at least one choice.' : twice ? `“${twice}” is there twice, so it’s only used once.` : ''}</span></div>}
    {f.kind === 'date' && <label className="grid gap-1"><span className="font-semibold">Date format</span><select className="field" value={f.format} onChange={(e) => patch({ format: e.target.value })}>{FORMATS.map((x) => <option key={x}>{x}</option>)}</select><span className="text-sm text-soft">Printed under the field. It’s a text field, so the date isn’t checked.</span></label>}
    {text && <label className="grid gap-1"><span className="font-semibold">Starting answer</span>{f.kind === 'long' ? <textarea dir="auto" rows={2} className="field" value={f.value} onChange={(e) => patch({ value: e.target.value })} /> : <input dir="auto" className="field" value={f.value} onChange={(e) => patch({ value: e.target.value })} />}</label>}
    {choices && <label className="grid gap-1"><span className="font-semibold">Starting answer</span><select className="field" value={f.value} onChange={(e) => patch({ value: e.target.value })}><option value="">None</option>{f.options.map((o) => <option key={o}>{o}</option>)}</select></label>}
    {f.kind === 'check' && <label className="flex items-center gap-3"><input type="checkbox" checked={!!f.value} onChange={(e) => patch({ value: e.target.checked ? 'yes' : '' })} />Ticked to start with</label>}
    {isField(f.kind) && <label className="grid gap-1"><span className="font-semibold">Help text</span><input dir="auto" className="field" placeholder="Shown when pointing at the field" value={f.help} onChange={(e) => patch({ help: e.target.value })} /></label>}
    <div className="grid grid-cols-2 gap-3 empty:hidden">
      {f.kind !== 'check' && f.kind !== 'radio' && f.kind !== 'sign' && <label className="grid gap-1"><span className="font-semibold">Text size</span><input type="number" min={f.kind === 'label' ? 5 : 0} max={72} className="field" value={f.size} onChange={(e) => { const v = Number(e.target.value); if (v >= (f.kind === 'label' ? 5 : 0) && v <= 72) patch({ size: v }); }} />{f.kind !== 'label' && <span className="text-sm text-soft">0 fits the box</span>}</label>}
      {text && <label className="grid gap-1"><span className="font-semibold">Most characters</span><input type="number" min={0} max={9999} className="field" value={f.max} onChange={(e) => { const v = Math.floor(Number(e.target.value)); if (v >= 0) patch({ max: v }); }} /><span className="text-sm text-soft">0 is no limit</span></label>}
    </div>
    {isField(f.kind) && <label className="flex items-center gap-3"><input type="checkbox" checked={f.required} onChange={(e) => patch({ required: e.target.checked })} />Must be filled in</label>}
    {f.kind !== 'label' && !f.src && <label className="flex items-center gap-3"><input type="checkbox" checked={f.border} onChange={(e) => patch({ border: e.target.checked })} />Draw a box around it</label>}
    {isField(f.kind) && !f.src && <label className="flex items-center gap-3"><input type="checkbox" checked={f.caption} onChange={(e) => patch({ caption: e.target.checked })} />{f.kind === 'radio' ? 'Write the choices on the page' : 'Write the name on the page'}</label>}
  </>;
}

function CopyTo({ count, from, go }: { count: number; from: number; go: (pages: number[]) => void }) {
  const [text, setText] = useState(''), [bad, setBad] = useState('');
  const run = () => { try { const pages = [...new Set(text.trim() ? parseRanges(text, count).flat() : Array.from({ length: count }, (_, i) => i))].filter((p) => p !== from); if (!pages.length) throw new Error('Choose a different page.'); setBad(''); go(pages); } catch (e) { setBad((e as Error).message); } };
  return <div className="grid gap-1"><label className="grid gap-1"><span className="font-semibold">Copy to other pages</span><span className="flex gap-2"><input className="field min-w-0" placeholder="All, or 2-5" value={text} onChange={(e) => setText(e.target.value)} /><button className="btn" onClick={run}>Copy</button></span></label><span role="status" className="text-sm text-bad empty:hidden">{bad}</span></div>;
}

/** Opens the form exactly as it would be saved, to fill in and check. Nothing typed here is kept. */
function TryIt({ file, back, save }: { file: File; back: () => void; save: () => void }) {
  const { pdf, error } = usePdf(file), [fields, setFields] = useState<FormField[]>(), [vals, setVals] = useState<Record<string, string | boolean | string[]>>({}), [ref, w] = useWidth<HTMLDivElement>();
  useEffect(() => { let on = true; import('@/lib/engine/form').then((m) => m.readForm(file)).then((f) => { if (on) { setFields(f); setVals(Object.fromEntries(f.map((x) => [x.name, x.value]))); } }); return () => { on = false; }; }, [file]);
  const missing = fields?.filter((f) => f.required && !(Array.isArray(vals[f.name]) ? (vals[f.name] as string[]).length : vals[f.name])).length ?? 0;
  return <div>
    <div className="sheet lift sticky top-[4.5rem] z-20 mb-5 flex flex-wrap items-center gap-2 p-3"><p className="mr-auto"><span className="font-semibold">Trying out your form.</span> What you type here isn’t saved.{missing > 0 && <span data-testid="missing"> {missing} field{missing === 1 ? '' : 's'} that must be filled in {missing === 1 ? 'is' : 'are'} empty.</span>}</p><button className="btn btn-sm" onClick={back}>Back to editing</button><button className="btn btn-main btn-sm" onClick={save}>Save form</button></div>
    <Problem error={error} files={[file]} />
    <div ref={ref} className="grid gap-5">{pdf && fields && w > 0 && <FormPages pdf={pdf} fields={fields} vals={vals} set={(n, v) => setVals((x) => ({ ...x, [n]: v }))} width={Math.min(w, 860)} />}</div>
  </div>;
}
