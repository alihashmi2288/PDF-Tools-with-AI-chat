import { Progress, UserError, breathe } from './core';
import { openPdf } from './pdfjs';

export interface Cell { text: string; x: number; r: number }
export interface Line { text: string; x: number; r: number; y: number; size: number; bold: boolean; italic: boolean; cells: Cell[]; rtl: boolean }
export interface PageText { width: number; height: number; lines: Line[] }
/** `at` is where the block sits on its page: its sides, the top of its first line and the foot of its last. */
export type Block = { at?: { x: number; r: number; top: number; bottom: number } } & (
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'para'; text: string; bold: boolean; italic: boolean; rtl: boolean }
  | { type: 'item'; text: string; ordered: boolean }
  | { type: 'table'; rows: string[][] });

export const NO_TEXT = () =>
  new UserError('This PDF has no text in it, so it’s probably a scan. Run OCR first to make the text readable.', { label: 'OCR PDF', href: '/tools/ocr' });

/** Reads positioned text, in the order the document gives it, as lines and gap-separated cells. */
export async function readText(src: Blob | Uint8Array, opts: { styles?: boolean; maxPages?: number } = {}, progress?: Progress): Promise<PageText[]> {
  const pdf = await openPdf(src);
  const pages: PageText[] = [];
  const total = Math.min(pdf.numPages, opts.maxPages ?? Infinity);
  for (let n = 1; n <= total; n++) {
    progress?.((n - 1) / total, `Reading page ${n} of ${total}`);
    const page = await pdf.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    if (opts.styles) await page.getOperatorList().catch(() => {}); // resolves real font names
    const content = await page.getTextContent();
    const [a, b, c, d, e, f] = vp.transform;
    const runs = (content.items as any[]).filter((i) => typeof i.str === 'string' && i.str !== '').map((i) => {
      const t = i.transform;
      const size = Math.hypot(t[2], t[3]) || Math.hypot(t[0], t[1]) || 10;
      let name = '';
      try { name = opts.styles && page.commonObjs.has(i.fontName) ? (page.commonObjs.get(i.fontName)?.name ?? '') : ''; } catch { /* font not ready */ }
      return {
        str: i.str as string, rtl: i.dir === 'rtl', size,
        x: a * t[4] + c * t[5] + e, y: b * t[4] + d * t[5] + f, w: i.width as number,
        bold: /bold|black|heavy|semibold|demi/i.test(name), italic: /italic|oblique/i.test(name),
      };
    });
    const groups: (typeof runs)[] = [];
    for (const r of runs) {
      const g = groups.at(-1);
      if (g && Math.abs(g[0].y - r.y) <= Math.max(2, Math.min(g[0].size, r.size) * 0.45)) g.push(r);
      else if (r.str.trim()) groups.push([r]);
    }
    const lines: Line[] = [];
    for (const g of groups) {
      const ink = g.filter((r) => r.str.trim());
      const rtl = ink.filter((r) => r.rtl).length > ink.length / 2;
      const sorted = [...ink].sort((p, q) => (rtl ? q.x - p.x : p.x - q.x));
      const cells: Cell[] = [];
      let end = 0;
      for (const r of sorted) {
        const gap = rtl ? end - (r.x + r.w) : r.x - end;
        const cell = cells.at(-1);
        if (cell && gap < r.size * 1.5) {
          cell.text += (gap > r.size * 0.12 && !/\s$/.test(cell.text) && !/^\s/.test(r.str) ? ' ' : '') + r.str;
          cell.x = Math.min(cell.x, r.x); cell.r = Math.max(cell.r, r.x + r.w);
        } else cells.push({ text: r.str, x: r.x, r: r.x + r.w });
        end = rtl ? r.x : r.x + r.w;
      }
      cells.forEach((k) => (k.text = k.text.replace(/\s+/g, ' ').trim()));
      const big = sorted.reduce((m, r) => (r.str.length > m.str.length ? r : m));
      lines.push({
        text: cells.map((k) => k.text).join('  '), cells, rtl, y: g[0].y, size: Math.round(big.size * 2) / 2,
        x: Math.min(...cells.map((k) => k.x)), r: Math.max(...cells.map((k) => k.r)), bold: ink.every((r) => r.bold), italic: ink.every((r) => r.italic),
      });
    }
    pages.push({ width: vp.width, height: vp.height, lines });
    page.cleanup();
    await breathe();
  }
  await pdf.destroy();
  return pages;
}

/** Plain text of the whole document. Returns '' for scans rather than throwing. */
export async function plainText(src: Blob, progress?: Progress) {
  return (await readText(src, {}, progress)).map((p, i) => `[Page ${i + 1}]\n${p.lines.map((l) => l.text).join('\n')}`).join('\n\n');
}

/** Groups cells into columns by horizontal overlap, so an empty cell doesn't shift its row left. */
export function toGrid(lines: Line[]): string[][] {
  const cols: { x: number; r: number }[] = [];
  const spans = lines.filter((l) => l.cells.length > 1).flatMap((l) => l.cells).sort((a, b) => a.x - b.x);
  for (const c of spans) {
    const k = cols.at(-1);
    if (k && c.x < k.r - 1) k.r = Math.max(k.r, c.r);
    else cols.push({ x: c.x, r: c.r });
  }
  return lines.map((l) => {
    if (l.cells.length === 1 && !cols.some((k, i) => i > 0 && l.x >= k.x - 2)) return [l.text];
    const row = Array<string>(cols.length).fill('');
    for (const c of l.cells) {
      let best = 0, score = -Infinity;
      cols.forEach((k, i) => { const o = Math.min(k.r, c.r) - Math.max(k.x, c.x); if (o > score) { score = o; best = i; } });
      row[best] = row[best] ? `${row[best]} ${c.text}` : c.text;
    }
    return row;
  });
}

export function bodySize(pages: PageText[]) {
  const by = new Map<number, number>();
  for (const p of pages) for (const l of p.lines) by.set(l.size, (by.get(l.size) ?? 0) + l.text.length);
  return [...by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11;
}

const BULLET = /^[•▪‣◦●○■□*–—-]\s+/;
const NUMBERED = /^(\d{1,3}|[a-z])[.)]\s+/i;

/** Rebuilds headings, paragraphs, lists and tables from positioned lines. */
export function toBlocks(pages: PageText[]): Block[][] {
  const body = bodySize(pages);
  const sizes = [...new Set(pages.flatMap((p) => p.lines.filter((l) => l.size > body * 1.15).map((l) => l.size)))].sort((a, b) => b - a);
  return pages.map((p) => {
    const out: Block[] = [];
    const right = Math.max(0, ...p.lines.map((l) => l.r)), left = Math.min(...p.lines.map((l) => l.x), Infinity);
    let prev: Line | null = null;
    const place = (b: Block, ...lines: Line[]) => { for (const l of lines) { const a = (b.at ??= { x: l.x, r: l.r, top: l.y - l.size, bottom: l.y }); a.x = Math.min(a.x, l.x); a.r = Math.max(a.r, l.r); a.top = Math.min(a.top, l.y - l.size); a.bottom = Math.max(a.bottom, l.y); } };
    for (let i = 0; i < p.lines.length; i++) {
      let j = i;
      while (p.lines[j]?.cells.length > 1) j++;
      if (j - i >= 2) {
        out.push({ type: 'table', rows: toGrid(p.lines.slice(i, j)) });
        place(out.at(-1)!, ...p.lines.slice(i, j));
        i = j - 1; prev = null;
        continue;
      }
      const l = p.lines[i], text = l.text;
      const last = out.at(-1);
      const near = prev && l.y > prev.y && l.y - prev.y < l.size * 1.75 && Math.abs(prev.size - l.size) < 0.6;
      if (l.size > body * 1.15) {
        const level = Math.min(3, sizes.indexOf(l.size) + 1) as 1 | 2 | 3;
        if (near && last?.type === 'heading') last.text += ' ' + text;
        else out.push({ type: 'heading', level, text });
      } else if (BULLET.test(text)) out.push({ type: 'item', ordered: false, text: text.replace(BULLET, '') });
      else if (NUMBERED.test(text)) out.push({ type: 'item', ordered: true, text: text.replace(NUMBERED, '') });
      else if (near && last && (last.type === 'para' || last.type === 'item') && (l.rtl ? prev!.x < left + (right - left) * 0.2 : prev!.r > left + (right - left) * 0.8) && (last.type === 'item' || last.bold === l.bold))
        last.text = /[a-z]-$/.test(last.text) && /^[a-z]/.test(text) ? last.text.slice(0, -1) + text : `${last.text} ${text}`;
      else out.push({ type: 'para', text, bold: l.bold, italic: l.italic, rtl: l.rtl });
      place(out.at(-1)!, l);
      prev = l;
    }
    return out;
  });
}
