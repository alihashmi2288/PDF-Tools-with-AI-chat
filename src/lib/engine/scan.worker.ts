/// <reference lib="webworker" />
import { type Look, type Quad, findPaper, flatten } from './scan';

/** Finding edges and flattening pages is heavy work, so it happens here, away from the page. */
export type Ask = { id: number; px: ArrayBuffer; w: number; h: number } & ({ do: 'find' } | { do: 'flatten'; quad: Quad; turn: number; look: Look; even: boolean; most: number });
export type Tell = { id: number } & ({ quad: Quad | null } | { px: ArrayBuffer; w: number; h: number } | { failed: true });
const tell = (m: Tell, move: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, move);
self.onmessage = (e: MessageEvent<Ask>) => {
  const m = e.data, photo = { data: new Uint8ClampedArray(m.px), width: m.w, height: m.h };
  try { if (m.do === 'find') tell({ id: m.id, quad: findPaper(photo) }); else { const p = flatten(photo, m.quad, m); tell({ id: m.id, px: p.data.buffer as ArrayBuffer, w: p.width, h: p.height }, [p.data.buffer]); } }
  catch { tell({ id: m.id, failed: true }); }
};
