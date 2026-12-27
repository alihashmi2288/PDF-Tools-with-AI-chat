import { diffArrays } from 'diff';
import { readText } from './layout';

export interface Mark { page: number; x: number; y: number; w: number; h: number; change: number }
export interface Change { id: number; removed: string; added: string; pageA: number; pageB: number }

interface Word { t: string; page: number; x: number; y: number; w: number; h: number }

async function words(file: File) {
  const pages = await readText(file);
  const out: Word[] = [];
  pages.forEach((p, page) => p.lines.forEach((l) => l.cells.forEach((c) => {
    const per = (c.r - c.x) / Math.max(1, c.text.length);
    for (const m of c.text.matchAll(/\S+/g)) out.push({ t: m[0], page, x: (c.x + m.index * per) / p.width, y: (l.y - l.size * 0.95) / p.height, w: (m[0].length * per) / p.width, h: (l.size * 1.25) / p.height });
  })));
  return { words: out, pages: pages.length };
}

export async function comparePdfs(a: File, b: File) {
  const [A, B] = await Promise.all([words(a), words(b)]);
  const parts = diffArrays(A.words.map((w) => w.t), B.words.map((w) => w.t));
  const changes: Change[] = [], marksA: Mark[] = [], marksB: Mark[] = [];
  let i = 0, j = 0, open: Change | null = null;
  const mark = (list: Mark[], ws: Word[], change: number) => {
    for (const w of ws) {
      const m = list.at(-1);
      if (m && m.change === change && m.page === w.page && Math.abs(m.y - w.y) < 0.002 && w.x >= m.x) m.w = w.x + w.w - m.x;
      else list.push({ page: w.page, x: w.x, y: w.y, w: w.w, h: w.h, change });
    }
  };
  for (const p of parts) {
    const n = p.value.length;
    if (!p.added && !p.removed) {
      // A lone unchanged word between edits reads better as part of one change.
      i += n; j += n; open = null;
      continue;
    }
    if (!open) changes.push((open = { id: changes.length, removed: '', added: '', pageA: A.words[Math.min(i, A.words.length - 1)]?.page ?? 0, pageB: B.words[Math.min(j, B.words.length - 1)]?.page ?? 0 }));
    if (p.removed) { open.removed = p.value.join(' '); mark(marksA, A.words.slice(i, i + n), open.id); i += n; }
    else { open.added = p.value.join(' '); mark(marksB, B.words.slice(j, j + n), open.id); j += n; }
  }
  return { changes, marksA, marksB, noText: !A.words.length || !B.words.length };
}
