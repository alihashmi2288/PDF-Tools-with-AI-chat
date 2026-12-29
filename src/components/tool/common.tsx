'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Check, Copy, Download, FileText, Package } from 'lucide-react';
import { Output, Progress, UserError, explain, formatSize, zip } from '@/lib/engine/basics';
import { extOf, toolBySlug, toolPath, toolsFor } from '@/lib/tools';
import { useApp } from '@/components/shell/Providers';
import { ToolIcon } from '@/components/shell/ToolIcon';
import type { Result } from '@/lib/specs';

export function download(o: Output) {
  const url = URL.createObjectURL(o.blob), a = document.createElement('a');
  a.href = url; a.download = o.name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Files a tool is working on, starting with any handed over from another page. */
export function useFiles() {
  const { take } = useApp();
  const [files, setFiles] = useState<File[]>([]);
  useEffect(() => { const f = take(); if (f.length) setFiles(f); }, [take]);
  return [files, setFiles] as const;
}

class Cancelled extends Error {}

/** Runs one job at a time with progress, cancel and readable errors. */
export function useJob<T>() {
  const [state, setState] = useState<{ busy: boolean; at: number; label: string; error: UserError | null; result: T | null }>({ busy: false, at: 0, label: '', error: null, result: null });
  const token = useRef(0);
  useEffect(() => () => { token.current++; }, []);
  const run = useCallback(async (fn: (p: Progress) => Promise<T>) => {
    const mine = ++token.current;
    const alive = () => mine === token.current;
    setState({ busy: true, at: 0, label: '', error: null, result: null });
    await new Promise((r) => setTimeout(r, 30)); // let the progress bar paint
    try {
      const result = await fn((at, label) => { if (!alive()) throw new Cancelled(); setState((s) => ({ ...s, at, label: label ?? s.label })); });
      if (alive()) setState({ busy: false, at: 1, label: '', error: null, result });
    } catch (e) {
      if (!alive() || e instanceof Cancelled) return;
      if (!(e instanceof UserError)) console.error(e);
      setState({ busy: false, at: 0, label: '', error: explain(e), result: null });
    }
  }, []);
  const reset = useCallback(() => { token.current++; setState({ busy: false, at: 0, label: '', error: null, result: null }); }, []);
  const fail = useCallback((e: unknown) => setState((s) => ({ ...s, busy: false, error: explain(e) })), []);
  return { ...state, run, reset, fail };
}

export function Problem({ error, files = [] }: { error: UserError | null; files?: File[] }) {
  const { send } = useApp();
  if (!error) return null;
  return (
    <div role="alert" className="rounded-md border border-bad/40 bg-sheet p-4">
      <p className="font-medium text-bad">{error.message}</p>
      {error.action && <button className="btn btn-sm mt-3" onClick={() => send(files, error.action!.href)}>{error.action.label}</button>}
    </div>
  );
}

export function Working({ at, label, onCancel }: { at: number; label: string; onCancel: () => void }) {
  const pct = Math.round(Math.min(1, at) * 100);
  return (
    <div className="grid gap-2">
      <div className="flex items-baseline justify-between gap-3"><p role="status" className="font-medium">{label || 'Working'}</p>{pct > 0 && <span className="tabular-nums text-soft">{pct}%</span>}</div>
      <div role="progressbar" aria-label="Progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-3 overflow-hidden rounded-sm bg-well ring-1 ring-line">
        <div className={`h-full bg-mark transition-[width] ${pct ? '' : 'w-1/4 animate-pulse'}`} style={pct ? { width: `${pct}%` } : undefined} />
      </div>
      <button className="btn btn-sm justify-self-start" onClick={onCancel}>Cancel</button>
    </div>
  );
}

export function CopyButton({ text, label = 'Copy text' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const { toast } = useApp();
  return <button className="btn btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1800); } catch { toast('Copying is blocked in this browser. Select the text and copy it instead.', 'bad'); } }}>{done ? <Check /> : <Copy />}{done ? 'Copied' : label}</button>;
}

function Preview({ output }: { output: Output }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let url: string | undefined, live = true;
    (async () => {
      const ext = extOf(output.name);
      if (['jpg', 'png', 'webp', 'svg'].includes(ext)) url = URL.createObjectURL(output.blob);
      else if (ext === 'pdf') {
        const { openPdf, thumbnail } = await import('@/lib/engine/pdfjs');
        const pdf = await openPdf(output.blob);
        url = await thumbnail(await pdf.getPage(1), 480);
        await pdf.destroy();
      }
      if (live) setSrc(url); else if (url) URL.revokeObjectURL(url);
    })().catch(() => {});
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [output]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt={`First page of ${output.name}`} className="max-h-96 max-w-full border border-line bg-white" /> : <FileText aria-hidden className="size-16 text-soft" strokeWidth={1} />;
}

const NEXT = ['compress', 'merge', 'edit', 'sign', 'page-numbers', 'protect', 'organize', 'pdf-to-docx', 'redact', 'ocr'];
export function Results({ result, slug, onBack, onReset, children }: { result: Result; slug: string; onBack?: () => void; onReset: () => void; children?: React.ReactNode }) {
  const { send } = useApp();
  const { outputs, message, warn, text, list } = result;
  const [all, setAll] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus(); }, []);
  const first = outputs[0];
  const next = first ? toolsFor(first.name).filter((t) => t.slug !== slug && NEXT.includes(t.slug)).sort((a, b) => NEXT.indexOf(a.slug) - NEXT.indexOf(b.slug)).slice(0, 6) : [];
  return (
    <section data-testid="result" className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="sheet lift grid content-start gap-5 p-6 sm:p-8">
        <h2 ref={head} tabIndex={-1} className="text-2xl outline-none"><span className="hl">Done.</span> {message}</h2>
        {warn && <p className="note">{warn}</p>}
        {list && <div><h3 className="mb-2 text-base">{list.title}</h3><ul className="list-disc space-y-1 pl-5">{list.items.map((t, i) => <li key={i} dir="auto" className="[overflow-wrap:anywhere]">{t}</li>)}</ul></div>}
        <div className="flex flex-wrap gap-3">
          {outputs.length === 1 ? <button className="btn btn-main min-h-12 px-6 text-base" onClick={() => download(first)}><Download />Download</button>
            : outputs.length > 1 && <button className="btn btn-main min-h-12 px-6 text-base" disabled={all} onClick={async () => { setAll(true); try { download(await zip(outputs, `mittenfold-${slug}.zip`)); } finally { setAll(false); } }}><Package />{all ? 'Packing' : 'Download all as a ZIP'}</button>}
          {onBack && <button className="btn min-h-12" onClick={onBack}>Change options</button>}
          <button className="btn btn-quiet min-h-12" onClick={onReset}>Start over</button>
        </div>
        {children}
        <ul className="divide-y divide-line border-y border-line">
          {outputs.slice(0, 200).map((o, i) => (
            <li key={i} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1 truncate" title={o.name}>{o.name}</span><span className="shrink-0 tabular-nums text-soft">{formatSize(o.blob.size)}</span>
              {outputs.length > 1 && <button className="btn btn-quiet btn-icon" aria-label={`Download ${o.name}`} onClick={() => download(o)}><Download /></button>}
            </li>
          ))}
          {outputs.length > 200 && <li className="py-2 text-soft">and {outputs.length - 200} more in the ZIP</li>}
        </ul>
        {text !== undefined && <div className="grid gap-2"><textarea readOnly dir="auto" aria-label="Text" value={text.slice(0, 200_000)} className="field h-72" /><div><CopyButton text={text} /></div></div>}
        {next.length > 0 && (
          <div>
            <h3 className="mb-2 text-base">Keep working on {outputs.length > 1 ? 'these' : 'this file'}</h3>
            <div className="flex flex-wrap gap-2">{next.map((t) => (
              <button key={t.slug} className="btn btn-sm" onClick={() => send(outputs.map((o) => new File([o.blob], o.name, { type: o.blob.type })).slice(0, ['merge', 'compress'].includes(t.slug) ? 100 : 1), toolPath(t))}><ToolIcon name={t.icon} />{t.name}</button>
            ))}</div>
          </div>
        )}
      </div>
      {first && <div className="order-first grid place-items-center self-start lg:order-none lg:pt-4"><Preview output={first} /></div>}
    </section>
  );
}

/** Opens a PDF for on-screen use and closes it again. */
export function usePdf(file: File | null | undefined) {
  const [state, set] = useState<{ pdf: PDFDocumentProxy | null; error: UserError | null }>({ pdf: null, error: null });
  useEffect(() => {
    set({ pdf: null, error: null });
    if (!file) return;
    let live = true, opened: PDFDocumentProxy | undefined;
    import('@/lib/engine/pdfjs').then(({ openPdf }) => openPdf(file)).then((pdf) => { opened = pdf; if (live) set({ pdf, error: null }); else pdf.destroy(); }).catch((e) => live && set({ pdf: null, error: explain(e) }));
    return () => { live = false; opened?.destroy(); };
  }, [file]);
  return state;
}

/** True once the element has come near the viewport. */
export function useNear<T extends HTMLElement>(margin = '600px', once = true) {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); if (once) o.disconnect(); } else if (!once) setNear(false); }, { rootMargin: margin });
    o.observe(ref.current);
    return () => o.disconnect();
  }, [margin, once]);
  return [ref, near] as const;
}

/** One page, drawn when it scrolls into view, with anything layered over it. */
export function PageView({ pdf, index, width, children, ...rest }: { pdf: PDFDocumentProxy; index: number; width: number } & React.HTMLAttributes<HTMLDivElement>) {
  const [ref, near] = useNear<HTMLDivElement>('800px', false);
  const holder = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<[number, number]>([1, 1.414]);
  useEffect(() => { let live = true; pdf.getPage(index + 1).then((p) => { const v = p.getViewport({ scale: 1 }); if (live) setSize([v.width, v.height]); }).catch(() => {}); return () => { live = false; }; }, [pdf, index]);
  useEffect(() => {
    if (!near || width < 10) return;
    let live = true, task: { cancel: () => void; promise: Promise<void> } | undefined;
    (async () => {
      const p = await pdf.getPage(index + 1);
      const c = holder.current;
      if (!live || !c) return;
      const v = p.getViewport({ scale: (width / p.getViewport({ scale: 1 }).width) * Math.min(2, window.devicePixelRatio || 1) });
      const off = document.createElement('canvas');
      off.width = Math.round(v.width); off.height = Math.round(v.height);
      task = p.render({ canvasContext: off.getContext('2d')!, viewport: v, background: '#ffffff' });
      await task.promise;
      if (!live) return;
      c.width = off.width; c.height = off.height;
      c.getContext('2d')!.drawImage(off, 0, 0);
    })().catch(() => {});
    return () => { live = false; task?.cancel(); };
  }, [near, pdf, index, width]);
  return (
    <div ref={ref} data-page={index} {...rest} style={{ width, height: (width * size[1]) / size[0], ...rest.style }} className={`relative mx-auto bg-white text-black shadow-[0_0_0_1px_var(--line)] ${rest.className ?? ''}`}>
      <canvas ref={holder} className="absolute inset-0 h-full w-full" />
      {children}
    </div>
  );
}

/** Width available to an element, kept up to date. */
export function useWidth<T extends HTMLElement>() {
  // The element often appears later (once a file is chosen), so it is held in state, not a plain ref.
  const [el, setEl] = useState<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!el) return;
    const o = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    o.observe(el);
    return () => o.disconnect();
  }, [el]);
  return [setEl, w, el] as const;
}

export function FileBar({ file, onReset, children }: { file: File; onReset: () => void; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className="min-w-0 max-w-full truncate font-semibold">{file.name}</p><span className="text-soft">{formatSize(file.size)}</span>{children}
      <button className="btn btn-sm btn-quiet ml-auto" onClick={onReset}>Use another file</button>
    </div>
  );
}
/** Call as a finger starts drawing. Otherwise the browser reads the end of the stroke as a scroll flick and swallows the next tap. */
export function holdTouch(e: { pointerType: string }) {
  if (e.pointerType !== 'touch') return;
  const stop = (m: TouchEvent) => { if (m.cancelable && m.touches.length < 2) m.preventDefault(); };
  const end = () => { window.removeEventListener('touchmove', stop); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); };
  window.addEventListener('touchmove', stop, { passive: false }); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
}
export const Opening = () => <p role="status" className="py-16 text-center text-soft">Opening the PDF</p>;
export const nameOf = (slug: string) => toolBySlug(slug)?.name ?? slug;
