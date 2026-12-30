'use client';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { PageView, holdTouch } from './common';
import { clamp, follow } from './drag';

/** Part of a page, as fractions of it from the top left. */
export type Area = { x: number; y: number; w: number; h: number };
/** A page with one box on it, drawn, moved and resized by dragging. */
export function AreaPage({ pdf, at, width, b, setB, dim = true, children }: { pdf: PDFDocumentProxy; at: number; width: number; b: Area | null; setB: (a: Area | null) => void; dim?: boolean; children?: React.ReactNode }) {
  const press = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button) return;
    const el = e.currentTarget, r = el.getBoundingClientRect(), x0 = clamp((e.clientX - r.left) / r.width), y0 = clamp((e.clientY - r.top) / r.height), before = b;
    let next: Area | null = null;
    holdTouch(e);
    follow(e, el, (x, y) => { next = { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) }; setB(next); }, () => { if (!next || next.w < 0.005 || next.h < 0.003) setB(before); });
  };
  return (
    <PageView pdf={pdf} index={at} width={width} onPointerDown={press} className="touch-pan-y select-none overflow-hidden" style={{ cursor: 'crosshair', touchAction: 'pinch-zoom' }}>
        {b && <div data-testid="crop" className={`absolute border-2 border-[#2455e6] ${dim ? 'shadow-[0_0_0_9999px_rgb(20_24_31/.45)]' : 'bg-[#2455e6]/10'}`} style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, cursor: 'move' }}
          onPointerDown={(e) => { const el = e.currentTarget.parentElement!, r = el.getBoundingClientRect(), dx = (e.clientX - r.left) / r.width - b.x, dy = (e.clientY - r.top) / r.height - b.y; follow(e, el, (x, y) => setB({ ...b, x: Math.min(1 - b.w, Math.max(0, x - dx)), y: Math.min(1 - b.h, Math.max(0, y - dy)) })); }}>
          {[[0, 0], [1, 0], [0, 1], [1, 1]].map(([cx, cy]) => <span key={`${cx}${cy}`} aria-hidden className="absolute grid size-10 place-items-center" style={{ left: `${cx * 100}%`, top: `${cy * 100}%`, transform: 'translate(-50%,-50%)', cursor: cx === cy ? 'nwse-resize' : 'nesw-resize' }}
            onPointerDown={(e) => { const el = e.currentTarget.closest<HTMLElement>('[data-page]')!, fx = cx ? b.x : b.x + b.w, fy = cy ? b.y : b.y + b.h; follow(e, el, (x, y) => setB({ x: Math.min(x, fx), y: Math.min(y, fy), w: Math.max(0.03, Math.abs(x - fx)), h: Math.max(0.03, Math.abs(y - fy)) })); }}><span className="size-3.5 rounded-full border-2 border-white bg-[#2455e6]" /></span>)}
        </div>}
      {children}</PageView>
  );
}
