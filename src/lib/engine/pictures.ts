import type { PDFPageProxy } from 'pdfjs-dist';
import { canvasBlob } from './core';
import { renderPage } from './pdfjs';

/** A picture as it looks on the page. Places are in points from the top left. */
export interface Picture { x0: number; y0: number; x1: number; y1: number; data: Uint8Array; type: 'png' | 'jpg' }
type Area = [number, number, number, number];

const nothing = () => {};
const OFF_TEXT = ['fillText', 'strokeText'], OFF_ALL = [...OFF_TEXT, 'fill', 'stroke', 'fillRect', 'strokeRect'];
const mute = (names: string[]) => (g: CanvasRenderingContext2D) => { for (const n of names) (g as unknown as Record<string, unknown>)[n] = nothing; };

/** Joins areas that touch, since one photo is often stored as many strips. */
export function join(list: Area[]): Area[] {
  const out: Area[] = [];
  for (let a of list) {
    for (let i = 0; i < out.length;) {
      const b = out[i];
      if (a[0] <= b[2] + 0.75 && b[0] <= a[2] + 0.75 && a[1] <= b[3] + 0.75 && b[1] <= a[3] + 0.75) { a = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; out.splice(i, 1); i = 0; }
      else i++;
    }
    out.push(a);
  }
  return out;
}

/** The pictures on a page, cut out as they're shown: cropped, turned and with anything drawn over them, but without text. */
export async function picturesOn(page: PDFPageProxy, areas: Area[], hasText: boolean): Promise<{ pictures: Picture[]; behind: number }> {
  const { width, height } = page.getViewport({ scale: 1 }), whole = (a: Area) => (a[2] - a[0]) * (a[3] - a[1]) > width * height * 0.8;
  const inside = areas.map((a): Area => [Math.max(0, a[0]), Math.max(0, a[1]), Math.min(width, a[2]), Math.min(height, a[3])]).filter((a) => a[2] > a[0] && a[3] > a[1]);
  // A picture filling a page of text is a background or a scan. Its words are carried over already.
  const some = join(inside.filter((a) => !hasText || !whole(a))), wanted = some.filter((a) => a[2] - a[0] >= 10 && a[3] - a[1] >= 10 && (!hasText || !whole(a)));
  const behind = hasText && (inside.some(whole) || some.some(whole)) ? 1 : 0;
  if (!wanted.length) return { pictures: [], behind };

  const scale = 200 / 72, only = await renderPage(page, scale, { annotations: false, before: mute(OFF_ALL) }), full = await renderPage(page, scale, { annotations: false, before: mute(OFF_TEXT) });
  const kx = full.width / width, ky = full.height / height, seen = only.getContext('2d', { willReadFrequently: true })!, pictures: Picture[] = [];
  for (const a of wanted) {
    // Pictures are often cropped by the page, so the edges come from what really shows.
    const X = Math.floor(a[0] * kx), Y = Math.floor(a[1] * ky), W = Math.min(only.width - X, Math.ceil((a[2] - a[0]) * kx)), H = Math.min(only.height - Y, Math.ceil((a[3] - a[1]) * ky));
    if (W < 1 || H < 1) continue;
    const px = seen.getImageData(X, Y, W, H).data; let l = W, t = H, r = -1, b = -1;
    for (let y = 0; y < H; y++) for (let x = 0, i = y * W * 4 + 3; x < W; x++, i += 4) if (px[i] > 8) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; }
    const w = r - l + 1, h = b - t + 1;
    if (w < 10 * kx || h < 10 * ky) continue;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d')!.drawImage(full, X + l, Y + t, w, h, 0, 0, w, h);
    const png = await canvasBlob(c, 'image/png'), jpg = await canvasBlob(c, 'image/jpeg', 0.9), sharp = png.size < jpg.size * 1.3;
    c.width = 0;
    pictures.push({ x0: (X + l) / kx, y0: (Y + t) / ky, x1: (X + l + w) / kx, y1: (Y + t + h) / ky, data: new Uint8Array(await (sharp ? png : jpg).arrayBuffer()), type: sharp ? 'png' : 'jpg' });
  }
  only.width = 0; full.width = 0;
  return { pictures, behind };
}

export interface Place { x: number; r: number; top: number; bottom: number }
/** Where among a page's blocks a picture belongs: next to the nearest one above or below it, in the same column if there is one. */
export function spotFor(p: Pick<Picture, 'x0' | 'x1' | 'y0' | 'y1'>, blocks: (Place | undefined)[]): number {
  let best = -1, gap = Infinity;
  blocks.forEach((b, i) => {
      if (!b || b.r <= p.x0 || b.x >= p.x1) return;
    const above = p.y0 - b.bottom, below = b.top - p.y1;
    if (above >= -4 && Math.max(0, above) <= gap) { gap = Math.max(0, above); best = i + 1; }
    else if (below >= -4 && Math.max(0, below) < gap) { gap = Math.max(0, below); best = i; }
  });
  if (best >= 0) return best;
  // Beside the words, not above or below them: it goes in front of the first line that starts lower than it does.
  const i = blocks.findIndex((b) => b && b.top >= p.y0 - 4);
  return i >= 0 ? i : blocks.length;
}
/** Pictures side by side share a line. */
export function rowsOf(list: Picture[]): Picture[][] {
  const rows: Picture[][] = [];
  for (const p of [...list].sort((a, b) => a.y0 - b.y0)) {
    const row = rows.at(-1), q = row?.[0];
    if (q && Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0) > Math.min(p.y1 - p.y0, q.y1 - q.y0) / 2) row!.push(p); else rows.push([p]);
  }
  return rows.map((r) => r.sort((a, b) => a.x0 - b.x0));
}
