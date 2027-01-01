import { UserError, baseName, formatRanges, pdfBlob, type Output, type Progress } from './engine/basics';
import { ask } from './ai-client';

export interface Fact { text: string; page: number; quote: string }
export interface Summary { overview: string; points: Fact[]; dates: Fact[]; actions: Fact[]; /** Pages with nothing to read, such as pictures. */ empty: number[]; /** Pages whose text couldn't be read by the AI, and why. */ unread: { pages: number[]; why: string }[]; pages: number }
export type Length = 'short' | 'medium' | 'long';
export const SECTIONS = [['points', 'Main points'], ['dates', 'Dates and amounts'], ['actions', 'Actions and decisions']] as const;

const PART = 90_000, MOST = 16;
type Page = { page: number; text: string };

/** Whole pages, in order, in parts small enough to be read with care. */
export function parts(pages: Page[]): Page[][] {
  const out: Page[][] = []; let cur: Page[] = [], size = 0;
  for (const p of pages) for (let at = 0; at < p.text.length; at += PART) {
    const text = p.text.slice(at, at + PART);
    if (cur.length && size + text.length > PART) { out.push(cur); cur = []; size = 0; }
    cur.push({ page: p.page, text }); size += text.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Moves a point to the page its quote is really on. With no such quote anywhere, the page can't be confirmed and is left out. */
export function settle(f: Fact, text: Map<number, string>): Fact {
  const q = plain(f.quote), on = (n: number) => text.get(n)?.includes(q);
  if (q.length >= 8) {
    if (on(f.page)) return f;
    const others = [...text.keys()].filter(on);
    if (others.length) return { ...f, page: others.sort((a, b) => Math.abs(a - f.page) - Math.abs(b - f.page))[0] };
  }
  // A quote broken by a column or a hyphen: most of its words, on the page it names.
  const words = q.split(' ').filter((w) => w.length > 2), there = text.get(f.page);
  if (there && words.length > 1 && words.filter((w) => there.includes(w)).length >= words.length * 0.7) return f;
  return { ...f, page: 0 };
}

export async function summarize(file: File, length: Length, language: string, progress: Progress): Promise<Summary> {
  const { readText } = await import('./engine/layout');
  const all = (await readText(file, {}, (v) => progress(v * 0.2, 'Reading the document'))).map((p, i): Page => ({ page: i + 1, text: p.lines.map((l) => l.text).join('\n') }));
  const pages = all.filter((p) => /[\p{L}\p{N}]/u.test(p.text)), empty = all.filter((p) => !pages.includes(p)).map((p) => p.page);
  if (!pages.length) throw new UserError('This PDF has no text to read, so it’s probably a scan. Nothing was sent. Run OCR on it first.', { label: 'OCR PDF', href: '/tools/ocr' });
  const list = parts(pages), text = new Map(pages.map((p) => [p.page, plain(p.text)]));
  if (list.length > MOST) throw new UserError(`This document is too long to summarize in one go. The limit is about ${(PART * MOST).toLocaleString('en-US')} characters, or roughly 500 full pages. Nothing was sent. Split it into parts first.`, { label: 'Split PDF', href: '/tools/split' });
  const done: Omit<Summary, 'empty' | 'unread' | 'pages'>[] = [], unread: Summary['unread'] = []; let last: unknown;
  for (const [i, part] of list.entries()) {
    const nums = [...new Set(part.map((p) => p.page))];
    progress(0.2 + (0.7 * i) / list.length, list.length > 1 ? `Reading pages ${nums[0]} to ${nums.at(-1)} of ${all.length}` : 'Writing the summary');
    try {
      const r = await ask<Omit<Summary, 'empty' | 'unread' | 'pages'>>('/api/ai/summarize', { pages: part, length, language }, progress, 0.2 + (0.7 * i) / list.length), fix = (f: Fact[]) => f.map((x) => settle(x, text));
      done.push({ overview: r.overview, points: fix(r.points), dates: fix(r.dates), actions: fix(r.actions) });
    } catch (e) {
      // One part that fails is named in the result. The rest are still worth having.
      if (!(e instanceof UserError)) throw e;
      last = e; unread.push({ pages: nums, why: e.message });
      if (!done.length && unread.length === 2) break; // the AI isn't answering at all, so don't keep asking
    }
  }
  if (!done.length) throw last;
  if (done.length === 1) return { ...done[0], empty, unread, pages: all.length };
  progress(0.92, 'Putting the parts together');
  const facts = done.flatMap((d) => SECTIONS.flatMap(([k]) => d[k])), r = await ask<{ overview: string } & Record<'points' | 'dates' | 'actions', { text: string; from: number }[]>>('/api/ai/summarize', { parts: done, length, language }, progress, 0.92);
  const back = (l: { text: string; from: number }[]) => l.map((x) => ({ text: x.text, page: facts[x.from]?.page ?? 0, quote: facts[x.from]?.quote ?? '' }));
  return { overview: r.overview, points: back(r.points), dates: back(r.dates), actions: back(r.actions), empty, unread, pages: all.length };
}

const ref = (f: Fact) => (f.page ? ` (page ${f.page})` : ' (page not confirmed)');
export const gaps = (s: Summary) => [
  ...s.unread.map((u) => `Pages ${formatRanges(u.pages.map((p) => p - 1))} couldn’t be read by the AI, so this summary leaves them out. ${u.why}`),
  ...(s.empty.length ? [`${s.empty.length === 1 ? 'Page' : 'Pages'} ${formatRanges(s.empty.map((p) => p - 1))} ${s.empty.length === 1 ? 'has' : 'have'} no text to read, so ${s.empty.length === 1 ? 'it isn’t' : 'they aren’t'} covered. If ${s.empty.length === 1 ? 'it’s a scan' : 'they’re scans'}, run OCR first.`] : []),
];
export const WARN = 'Written by AI from the document. It can be wrong or leave things out. It isn’t legal or financial advice.';
export const asText = (name: string, s: Summary) => [`Summary of ${name}`, s.overview, ...SECTIONS.flatMap(([k, t]) => (s[k].length ? [`${t}\n${s[k].map((f) => `- ${f.text}${ref(f)}`).join('\n')}`] : [])), ...gaps(s), WARN].join('\n\n');

export async function summaryFile(name: string, s: Summary, kind: 'pdf' | 'docx' | 'txt', progress?: Progress): Promise<Output> {
  const base = `${baseName(name)}-summary`;
  if (kind === 'txt') return { name: `${base}.txt`, blob: new Blob([`\ufeff${asText(name, s)}\n`], { type: 'text/plain;charset=utf-8' }) };
  if (kind === 'pdf') {
    const { htmlToPdf } = await import('./engine/html'), esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const html = `<h1 dir="auto">Summary of ${esc(name)}</h1><p dir="auto" style="font-size:1.1em">${esc(s.overview)}</p>${SECTIONS.map(([k, t]) => (s[k].length ? `<h2>${t}</h2>${s[k].map((f) => `<p dir="auto">• ${esc(f.text)} <span style="color:#5b6472" dir="ltr">${ref(f).trim()}</span></p>`).join('')}` : '')).join('')}<div style="color:#5b6472;font-size:.85em">${[...gaps(s), WARN].map((g) => `<p>${esc(g)}</p>`).join('')}</div>`;
    return { name: `${base}.pdf`, blob: pdfBlob(await htmlToPdf(html, { width: 595.28, height: 841.89, margin: 56, title: `Summary of ${name}` }, progress)) };
  }
  const d = await import('docx'), rtl = (t: string) => /[\u0590-\u08ff\ufb1d-\ufefc]/.test(t.slice(0, 40)), para = (t: string, o: object = {}, grey = '') => new d.Paragraph({ ...o, bidirectional: rtl(t), spacing: { after: 140 }, children: [new d.TextRun({ text: t, rightToLeft: rtl(t) }), ...(grey ? [new d.TextRun({ text: grey, color: '5B6472' })] : [])] });
  const doc = new d.Document({ styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } }, sections: [{ children: [para(`Summary of ${name}`, { heading: d.HeadingLevel.HEADING_1 }), para(s.overview), ...SECTIONS.flatMap(([k, t]) => (s[k].length ? [para(t, { heading: d.HeadingLevel.HEADING_2 }), ...s[k].map((f) => para(f.text, { bullet: { level: 0 } }, ref(f)))] : [])), ...[...gaps(s), WARN].map((g) => new d.Paragraph({ spacing: { before: 140 }, children: [new d.TextRun({ text: g, color: '5B6472', size: 18 })] }))] }] });
  return { name: `${base}.docx`, blob: await d.Packer.toBlob(doc) };
}
