/// <reference lib="webworker" />
import { UserError } from './basics';
import { type TiffPage, differ, readTiffPage, slim, smooth, tiffPages } from './tiff';

/** Unpacking and packing pictures is heavy work, so it happens here, away from the page. */
const pipe = async (b: Uint8Array, s: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(s as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer());
const inflate = async (b: Uint8Array) => {
  // Reads as far as it can, so that a file cut short still gives its first rows.
  const r = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader(), got: Uint8Array[] = [];
  try { for (;;) { const { done, value } = await r.read(); if (done) break; got.push(value); } } catch { /* what came before is kept */ }
  const o = new Uint8Array(got.reduce((n, g) => n + g.length, 0)); let at = 0; for (const g of got) { o.set(g, at); at += g.length; } return o;
};
const deflate = (b: Uint8Array) => pipe(b, new CompressionStream('deflate'));
export type Packed = Omit<TiffPage, 'data' | 'kind'> & { data: Uint8Array; kind: TiffPage['kind']; /** Rows were noted as differences first. */ rows: boolean };
export type Ask = { do: 'read'; file: ArrayBuffer; exact: boolean } | { do: 'pack'; id: number; w: number; h: number; px: ArrayBuffer };
export type Tell = { count: number } | { page: Packed; at: number } | { done: true } | { failed: string; ours: boolean } | { id: number; kind: 'mono' | 'grey' | 'rgb'; data: Uint8Array };
const tell = (m: Tell, move: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, move);

self.onmessage = async (e: MessageEvent<Ask>) => {
  try {
    if (e.data.do === 'pack') {
      const { id, w, h, px } = e.data, d = new Uint8Array(px), rgb = new Uint8Array(w * h * 3); for (let i = 0, o = 0; i < d.length; i += 4) { rgb[o++] = d[i]; rgb[o++] = d[i + 1]; rgb[o++] = d[i + 2]; }
      const s = slim(rgb, w, h), kind = s.kind as 'mono' | 'grey' | 'rgb', data = await deflate(kind === 'mono' ? s.data : differ(s.data, kind === 'rgb' ? w * 3 : w, kind === 'rgb' ? 3 : 1));
      return tell({ id, kind, data }, [data.buffer]);
    }
    const b = new Uint8Array(e.data.file), dirs = tiffPages(b); tell({ count: dirs.length });
    for (const [at, d] of dirs.entries()) {
      const p = await readTiffPage(b, d, at + 1, inflate); let out: Packed = { ...p, rows: false };
      if (p.kind !== 'jpeg') {
        const parts = { mono: 1, grey: 1, rgb: 3, cmyk: 4 }[p.kind], line = p.kind === 'mono' ? (p.w + 7) >> 3 : p.w * parts, a = await deflate(smooth(p.data, line, parts, p.kind === 'mono'));
        out = { ...p, data: a, rows: true };
        // Drawings and text pack well without loss. A photo doesn't, and becomes a good JPEG unless every dot must stay.
        if (!e.data.exact && a.length > 1_200_000 && (p.kind === 'rgb' || p.kind === 'grey') && typeof OffscreenCanvas !== 'undefined') {
          const c = new OffscreenCanvas(p.w, p.h), g = c.getContext('2d')!, im = g.createImageData(p.w, p.h); for (let i = 0, k = 0; i < im.data.length; i += 4) { im.data[i] = p.data[k]; im.data[i + 1] = p.data[parts === 3 ? k + 1 : k]; im.data[i + 2] = p.data[parts === 3 ? k + 2 : k]; im.data[i + 3] = 255; k += parts; }
          g.putImageData(im, 0, 0); const j = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer());
          if (j[0] === 0xff && j.length < a.length) out = { ...p, kind: 'jpeg', parts: 3, data: j, rows: false };
        }
      }
      tell({ page: out, at }, [out.data.buffer]);
    }
    tell({ done: true });
  } catch (err) { tell({ failed: err instanceof Error ? err.message : String(err), ours: err instanceof UserError }); }
};
