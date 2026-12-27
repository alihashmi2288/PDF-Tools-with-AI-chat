'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ChevronDown, ChevronUp, Download, Maximize, PanelLeft, Printer, Search, ZoomIn, ZoomOut } from 'lucide-react';
import { useApp } from '@/components/shell/Providers';
import { FileDrop } from './FileDrop';
import { FileBar, Opening, PageView, Problem, download, useFiles, useNear, usePdf, useWidth } from './common';

export default function ReaderTool() {
  const [files, setFiles] = useFiles(), file = files[0];
  const { send, toast } = useApp();
  const { pdf, error } = usePdf(file);
  const [zoom, setZoom] = useState(1), [at, setAt] = useState(1), [side, setSide] = useState(false), [typed, setTyped] = useState('1');
  const [q, setQ] = useState(''), [hits, setHits] = useState<{ page: number; n: number }[]>([]), [hit, setHit] = useState(-1), [busy, setBusy] = useState(false);
  const [ref, avail] = useWidth<HTMLDivElement>(), scroller = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null), texts = useRef<string[][] | null>(null);
  const width = Math.max(200, Math.min(avail, 920) * zoom), n = pdf?.numPages ?? 0;
  useEffect(() => { texts.current = null; setHits([]); setHit(-1); setQ(''); setAt(1); }, [pdf]);
  useEffect(() => { setSide(window.innerWidth > 1100); }, []);
  useEffect(() => { setTyped(String(at)); }, [at]);

  const goto = useCallback((p: number, part = 0) => { const el = scroller.current?.querySelector<HTMLElement>(`[data-page="${p - 1}"]`); if (el) scroller.current!.scrollTo({ top: el.offsetTop + part * el.offsetHeight - 12 }); }, []);
  const scrolled = () => { const s = scroller.current; if (!s) return; const mid = s.scrollTop + s.clientHeight / 3; for (const el of s.querySelectorAll<HTMLElement>('[data-page]')) if (el.offsetTop + el.offsetHeight >= mid) { setAt(Number(el.dataset.page) + 1); return; } };

  const find = async () => {
    const needle = q.trim().toLowerCase();
    if (!pdf || !needle) { setHits([]); return; }
    setBusy(true);
    try {
      texts.current ??= await Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => (await (await pdf.getPage(i + 1)).getTextContent()).items.map((x) => ('str' in x ? x.str : ''))));
      const found = texts.current.flatMap((items, page) => { let c = 0; for (const s of items) for (let p = s.toLowerCase().indexOf(needle); p >= 0; p = s.toLowerCase().indexOf(needle, p + needle.length)) c++; return Array.from({ length: c }, (_, k) => ({ page: page + 1, n: k })); });
      setHits(found); setHit(found.length ? 0 : -1);
      if (found.length) goto(found[0].page); else toast(texts.current.flat().join('').trim() ? `“${q}” isn’t in this document.` : 'This PDF is a scan, so there’s no text to search. Run OCR on it first.', 'bad');
    } finally { setBusy(false); }
  };
  const step = (d: number) => { const i = (hit + d + hits.length) % hits.length; setHit(i); goto(hits[i].page); };
  const print = () => {
    const url = URL.createObjectURL(file), f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; f.src = url;
    f.onload = () => { try { f.contentWindow!.focus(); f.contentWindow!.print(); } catch { window.open(url); } };
    document.body.append(f); setTimeout(() => { f.remove(); URL.revokeObjectURL(url); }, 300_000);
  };
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (error) return <div className="grid gap-4"><Problem error={error} files={files} /><FileDrop exts={['pdf']} onFiles={setFiles} /></div>;
  const mark = hit >= 0 ? hits[hit] : null;
  return (
    <div ref={root} className="bg-desk [&:fullscreen]:overflow-hidden [&:fullscreen]:p-3">
      <FileBar file={file} onReset={() => setFiles([])}>{(['edit', 'sign', 'chat'] as const).map((s) => <button key={s} className="btn btn-sm" onClick={() => send([file], s === 'chat' ? '/chat' : `/tools/${s}`)}>{{ edit: 'Edit', sign: 'Sign', chat: 'Ask AI' }[s]}</button>)}</FileBar>
      <div className="sheet mb-3 flex flex-wrap items-center gap-1 p-2">
        <button className="btn btn-quiet btn-icon" aria-label="Page thumbnails" aria-pressed={side} onClick={() => setSide(!side)}><PanelLeft /></button>
        <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); const p = Math.min(n, Math.max(1, parseInt(typed) || 1)); goto(p); setTyped(String(p)); }}><input aria-label="Page" inputMode="numeric" className="field !min-h-10 !w-14 !px-1 text-center" value={typed} onChange={(e) => setTyped(e.target.value)} /><span className="whitespace-nowrap px-1 text-soft">{n ? `of ${n}` : ''}</span></form>
        <button className="btn btn-quiet btn-icon" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom(Math.max(0.5, zoom - 0.25))}><ZoomOut /></button><span className="w-12 text-center tabular-nums">{Math.round(zoom * 100)}%</span><button className="btn btn-quiet btn-icon" aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setZoom(Math.min(4, zoom + 0.25))}><ZoomIn /></button>
        <form role="search" className="flex min-w-48 flex-1 items-center gap-1 sm:max-w-sm" onSubmit={(e) => { e.preventDefault(); if (hits.length && !busy && texts.current) step(1); else find(); }}><input className="field !min-h-10" aria-label="Search this document" disabled={!pdf} placeholder="Search" value={q} onChange={(e) => { setQ(e.target.value); setHits([]); setHit(-1); }} />
          {hits.length > 0 ? <><span role="status" className="whitespace-nowrap px-1 tabular-nums">{hit + 1}/{hits.length}</span><button type="button" className="btn btn-quiet btn-icon" aria-label="Previous match" onClick={() => step(-1)}><ChevronUp /></button><button className="btn btn-quiet btn-icon" aria-label="Next match"><ChevronDown /></button></> : <button className="btn btn-quiet btn-icon" aria-label="Search" disabled={busy}><Search /></button>}</form>
        <span className="ml-auto flex"><button className="btn btn-quiet btn-icon" aria-label="Full screen" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen?.().catch(() => {}))}><Maximize /></button><button className="btn btn-quiet btn-icon" aria-label="Print" onClick={print}><Printer /></button><button className="btn btn-quiet btn-icon" aria-label="Download" onClick={() => download({ name: file.name, blob: file })}><Download /></button></span>
      </div>
      <div className="flex h-[calc(100dvh-9rem)] min-h-96 gap-3">
        {side && pdf && <nav aria-label="Pages" className="hidden w-36 shrink-0 overflow-y-auto rounded-md border border-line bg-well p-2 sm:block">{Array.from({ length: n }, (_, i) => <Thumb key={i} pdf={pdf} index={i} on={at === i + 1} go={() => goto(i + 1)} />)}</nav>}
        <div ref={scroller} onScroll={scrolled} tabIndex={0} aria-label="Document" className="relative min-w-0 flex-1 overflow-auto rounded-md border border-line bg-well p-3"><div ref={ref} className="grid gap-4">
          {!pdf && <Opening />}
          {pdf && avail > 0 && Array.from({ length: n }, (_, i) => <PageView key={i} pdf={pdf} index={i} width={width}><TextLayer pdf={pdf} index={i} width={width} q={hits.length ? q.trim() : ''} now={mark?.page === i + 1 ? mark.n : -1} /></PageView>)}
        </div></div>
      </div>
    </div>
  );
}

function Thumb({ pdf, index, on, go }: { pdf: PDFDocumentProxy; index: number; on: boolean; go: () => void }) {
  const [ref, near] = useNear<HTMLButtonElement>('400px');
  const [src, setSrc] = useState<string>();
  useEffect(() => { if (!near) return; let live = true, url = ''; import('@/lib/engine/pdfjs').then(async ({ thumbnail }) => { url = await thumbnail(await pdf.getPage(index + 1), 200); if (live) setSrc(url); }).catch(() => {}); return () => { live = false; if (url) URL.revokeObjectURL(url); }; }, [near, pdf, index]);
  useEffect(() => { if (on) ref.current?.scrollIntoView({ block: 'nearest' }); }, [on, ref]);
  // eslint-disable-next-line @next/next/no-img-element
  return <button ref={ref} aria-current={on ? 'page' : undefined} aria-label={`Go to page ${index + 1}`} onClick={go} className="mb-2 block w-full rounded p-1 aria-[current]:bg-blue-wash aria-[current]:ring-2 aria-[current]:ring-blue">{src ? <img src={src} alt="" className="w-full border border-line" /> : <span className="block aspect-[1/1.41] bg-white" />}<span className="tabular-nums">{index + 1}</span></button>;
}

function TextLayer({ pdf, index, width, q, now }: { pdf: PDFDocumentProxy; index: number; width: number; q: string; now: number }) {
  const [ref, near] = useNear<HTMLDivElement>('800px', false);
  const layer = useRef<HTMLDivElement>(null), [drawn, setDrawn] = useState(0);
  useEffect(() => {
    const el = layer.current;
    if (!near || !el) return;
    let live = true, t: { cancel: () => void } | undefined;
    (async () => {
      const [{ getPdfjs }, page] = await Promise.all([import('@/lib/engine/pdfjs'), pdf.getPage(index + 1)]);
      const pdfjs = await getPdfjs(), scale = width / page.getViewport({ scale: 1 }).width, viewport = page.getViewport({ scale });
      if (!live) return;
      el.replaceChildren(); el.style.setProperty('--scale-factor', String(scale));
      const task = new pdfjs.TextLayer({ textContentSource: await page.getTextContent(), container: el, viewport: viewport as never });
      t = task; await task.render();
      if (live) setDrawn((x) => x + 1);
    })().catch(() => {});
    return () => { live = false; t?.cancel(); };
  }, [near, pdf, index, width]);
  useEffect(() => {
    const el = layer.current;
    if (!el) return;
    el.querySelectorAll('mark').forEach((m) => { const p = m.parentElement!; m.replaceWith(m.textContent!); p.normalize(); });
    if (!q) return;
    let k = 0; const needle = q.toLowerCase();
    for (const s of el.querySelectorAll('span')) {
      const text = s.textContent ?? '', low = text.toLowerCase();
      if (s.children.length || !low.includes(needle)) continue;
      const out: (string | Node)[] = []; let from = 0;
      for (let p = low.indexOf(needle); p >= 0; p = low.indexOf(needle, from)) { const m = document.createElement('mark'); m.textContent = text.slice(p, p + needle.length); if (k++ === now) m.className = 'now'; out.push(text.slice(from, p), m); from = p + needle.length; }
      s.replaceChildren(...out, text.slice(from));
    }
    el.querySelector('.now')?.scrollIntoView({ block: 'nearest' });
  }, [q, now, drawn]);
  return <div ref={ref} className="absolute inset-0"><div ref={layer} className="textLayer" /></div>;
}
