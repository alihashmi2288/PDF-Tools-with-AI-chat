import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { UserError, canvasBlob, explain } from './core';

export const PDFJS_ASSETS = {
  cMapUrl: '/vendor/pdfjs/cmaps/',
  cMapPacked: true,
  standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
};

export async function getPdfjs() {
  const { pdfjs } = await import('react-pdf');
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
  return pdfjs;
}

/** Opens a PDF for reading. Always hands pdf.js its own copy: it detaches the buffer it is given. */
export async function openPdf(src: Blob | Uint8Array, extra: Record<string, unknown> = {}): Promise<PDFDocumentProxy> {
  const pdfjs = await getPdfjs();
  const data = src instanceof Uint8Array ? src.slice() : new Uint8Array(await src.arrayBuffer());
  try {
    return (await pdfjs.getDocument({ data, isEvalSupported: false, ...PDFJS_ASSETS, ...extra }).promise) as unknown as PDFDocumentProxy;
  } catch (e) {
    throw explain(e);
  }
}

/** Browsers refuse very large canvases, so scale is capped rather than failing. */
const MAX_PIXELS = 40_000_000;

export async function renderPage(page: PDFPageProxy, scale: number, opts: { background?: string; annotations?: boolean; before?: (g: CanvasRenderingContext2D) => void } = {}) {
  const base = page.getViewport({ scale: 1 });
  const s = Math.min(scale, Math.sqrt(MAX_PIXELS / (base.width * base.height)));
  const viewport = page.getViewport({ scale: s });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new UserError('Your browser couldn’t create a drawing surface. Close some tabs and try again.');
  opts.before?.(ctx);
  await page.render({ canvasContext: ctx, viewport, background: opts.background ?? '#ffffff', annotationMode: opts.annotations === false ? 0 : 1 }).promise;
  return canvas;
}

export async function thumbnail(page: PDFPageProxy, maxWidth: number): Promise<string> {
  const v = page.getViewport({ scale: 1 });
  const canvas = await renderPage(page, maxWidth / v.width);
  const blob = await canvasBlob(canvas, 'image/jpeg', 0.82);
  canvas.width = 0;
  return URL.createObjectURL(blob);
}
