import type { PDFPageProxy } from 'pdfjs-dist';
import { Progress, breathe } from './basics';
import { getPdfjs, openPdf } from './pdfjs';

/** A rectangle on a page, as fractions of the page as displayed, from the top left. */
export interface Box { page: number; x: number; y: number; w: number; h: number }

/** One letter and exactly where it is drawn. Distances are in points, as displayed. */
export interface Letter {
  c: string;
  /** Start and end along the line, and the baseline across it. */
  a0: number; a1: number; v: number; size: number;
  /** Direction of the line, in whole degrees. */
  dir: number;
  /** The space the letter can reach: left, top, right, bottom. */
  box: [number, number, number, number];
  /** Left, top, right, bottom of the letter's body, without any allowance. */
  core: [number, number, number, number];
  line: number;
  /** When it is drawn, counting from the start of the page, and whether it's drawn invisibly, as OCR text is. */
  n?: number; ghost?: boolean;
}
/** Something drawn on a page: when, and where (left, top, right, bottom, in points). */
export interface Drawn { n: number; box: [number, number, number, number]; /** Set at an angle, so the box is larger than what's drawn. */ turned?: boolean }
export interface PageLetters {
  width: number; height: number; letters: Letter[]; lines: Letter[][]; flows?: Flow[];
  /** Solid dark boxes, and pictures. */
  boxes?: Drawn[]; pictures?: Drawn[];
}

type M = number[];
const mul = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const at = (m: M, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const bounds = (p: number[][]): [number, number, number, number] => [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))];
const between = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const START = { font: null as any, fm: [0.001, 0, 0, 0.001, 0, 0] as M, size: 0, flip: 1, cs: 0, ws: 0, hs: 1, rise: 0, lead: 0, mode: 0, light: 0, alpha: 1 };

/**
 * Follows the page's own drawing instructions, so every letter's place is the real one. Working places out from the
 * length of a line instead assumes all letters are equally wide, which leaves parts of them uncovered.
 */
async function readPage(page: PDFPageProxy): Promise<PageLetters> {
  const { OPS } = await getPdfjs(), vp = page.getViewport({ scale: 1 });
  const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: 0 });
  const fonts = new Map<string, any>();
  const fontOf = async (id: string) => {
    if (!fonts.has(id)) fonts.set(id, await new Promise((res) => { const t = setTimeout(() => res(null), 8000); page.commonObjs.get(id, (f: unknown) => { clearTimeout(t); res(f); }); }));
    return fonts.get(id);
  };
  let ctm: M = vp.transform, s = { ...START }, tm: M = [1, 0, 0, 1, 0, 0], x = 0, y = 0, lx = 0, ly = 0;
  const stack: [M, typeof s][] = [], letters: Letter[] = [], boxes: Drawn[] = [], pictures: Drawn[] = [];
  let now = 0, path: M | null = null, shape: M | null = null;
  const area = (m: M, x0: number, y0: number, x1: number, y1: number) => bounds([[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([p, q]) => at(m, p, q)));
  const clips: (Drawn['box'] | undefined)[] = []; let clip: Drawn['box'] | undefined;
  const within = (b: Drawn['box']): Drawn['box'] => (clip ? [Math.max(b[0], clip[0]), Math.max(b[1], clip[1]), Math.min(b[2], clip[2]), Math.min(b[3], clip[3])] : b);
  /** Only the part of a picture that its page lets through counts. */
  const picture = (m: M) => { const box = within(area(m, 0, 0, 1, 1)); if (box[2] > box[0] && box[3] > box[1]) pictures.push({ n: now, box, turned: Math.min(Math.abs(m[0]) + Math.abs(m[3]), Math.abs(m[1]) + Math.abs(m[2])) > 0.01 * Math.max(...m.slice(0, 4).map(Math.abs)) }); };
  const push = () => { stack.push([ctm, s]); clips.push(clip); }, pop = () => { const p = stack.pop(); if (p) { [ctm, s] = p; clip = clips.pop(); } };
  // The outline of a simple shape is all that's needed to know what it covers.
  const fill = () => { if (path?.every(Number.isFinite) && s.light < 0.35 && s.alpha > 0.7) { const box = area(ctm, path[0], path[1], path[2], path[3]); if (box[2] - box[0] > 4 && box[3] - box[1] > 4) boxes.push({ n: now, box }); } path = null; };
  const setFont = async (id: string, size: number) => { const font = await fontOf(id); s = { ...s, font, fm: font?.fontMatrix ?? START.fm, size: Math.abs(size), flip: size < 0 ? -1 : 1 }; };
  const move = (dx: number, dy: number) => { x = lx += dx; y = ly += dy; };
  const show = (glyphs: any[]) => {
    const { font, size, flip } = s, hs = s.hs * flip, k = size * s.fm[0];
    if (!size || !font) return;
    const m = mul(ctm, mul(tm, [1, 0, 0, 1, x, y + s.rise])), up = at([m[0], m[1], m[2], m[3], 0, 0], 0, size * flip), em = Math.hypot(up[0], up[1]);
    const asc = between(font.ascent || 0.9, 0.78, 1.25), desc = between(Math.abs(font.descent || 0.22), 0.2, 0.55);
    const along = at([m[0], m[1], m[2], m[3], 0, 0], font.vertical ? 0 : Math.sign(hs) || 1, font.vertical ? -1 : 0);
    const dir = (Math.round((Math.atan2(along[1], along[0]) * 180) / Math.PI) + 360) % 360, t = (dir * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t);
    let pen = 0;
    for (const g of glyphs) {
      if (typeof g === 'number') { pen += ((font.vertical ? 1 : -1) * g * size) / 1000; continue; }
      if (!g) continue;
      const gap = ((g.isSpace ? s.ws : 0) + s.cs) * flip;
      const w = font.vertical ? -(g.vmetric?.[0] ?? font.defaultVMetrics?.[0] ?? -1000) * k : g.width * k;
      const quad = (lo: number, hi: number, pad = 0) => font.vertical
        ? [[-size * 0.55 - pad, pen - pad], [size * 0.55 + pad, pen - pad], [-size * 0.55 - pad, pen + w + pad], [size * 0.55 + pad, pen + w + pad]].map(([p, q]) => at(m, p, -q))
        : [[pen - pad, lo], [pen + w + pad, lo], [pen - pad, hi], [pen + w + pad, hi]].map(([p, q]) => at(m, p * hs, q * flip));
      const [p0, p1] = font.vertical ? [at(m, 0, -pen), at(m, 0, -pen - w)] : [at(m, pen * hs, 0), at(m, (pen + w) * hs, 0)];
      const a = p0[0] * cos + p0[1] * sin, b = p1[0] * cos + p1[1] * sin, c = (g.unicode ?? '').normalize('NFKC');
      if (c) letters.push({ c: c.trim() ? c : ' ', a0: Math.min(a, b), a1: Math.max(a, b), v: p0[1] * cos - p0[0] * sin, size: em, dir, line: -1, n: now, ghost: s.mode === 3 || s.mode === 7,
        // Italic and swash letters reach past their own width, so the box is a little wider and taller than the letter.
        box: bounds(quad(-(desc + 0.06) * size, (asc + 0.06) * size, size * 0.12)), core: bounds(quad(0, size * 0.62)) });
      pen += w + (font.vertical ? -gap : gap);
    }
    if (font.vertical) y -= pen; else x += pen * hs;
  };
  for (let i = 0; i < fnArray.length; i++) {
    const a: any = argsArray[i];
    now = i;
    switch (fnArray[i]) {
      case OPS.save: push(); break;
      case OPS.restore: pop(); break;
      case OPS.clip: case OPS.eoClip: if (shape?.every(Number.isFinite)) clip = within(area(ctm, shape[0], shape[1], shape[2], shape[3])); break;
      case OPS.transform: ctm = mul(ctm, a); break;
      case OPS.paintFormXObjectBegin: push(); if (a[0]) ctm = mul(ctm, a[0]); break;
      case OPS.paintFormXObjectEnd: pop(); break;
      case OPS.beginText: tm = [1, 0, 0, 1, 0, 0]; x = y = lx = ly = 0; break;
      case OPS.setTextMatrix: tm = typeof a[0] === 'number' ? [...a] : [...a[0]]; x = y = lx = ly = 0; break;
      case OPS.moveText: move(a[0], a[1]); break;
      case OPS.setLeadingMoveText: s = { ...s, lead: a[1] }; move(a[0], a[1]); break;
      case OPS.setLeading: s = { ...s, lead: -a[0] }; break;
      case OPS.nextLine: move(0, s.lead); break;
      case OPS.setFont: await setFont(a[0], a[1]); break;
      case OPS.setGState: for (const [k, v] of a[0]) if (k === 'Font') await setFont(v[0], v[1]); else if (k === 'ca') s = { ...s, alpha: v }; break;
      case OPS.setTextRenderingMode: s = { ...s, mode: a[0] }; break;
      case OPS.setFillRGBColor: s = { ...s, light: (0.3 * a[0] + 0.59 * a[1] + 0.11 * a[2]) / 255 }; break;
      case OPS.setFillColorN: case OPS.setFillTransparent: s = { ...s, light: 1 }; break; // a pattern
      case OPS.constructPath: shape = a[2]; path = a[0].length <= 6 ? a[2] : null; break;
      case OPS.fill: case OPS.eoFill: case OPS.fillStroke: case OPS.eoFillStroke: case OPS.closeFillStroke: case OPS.closeEOFillStroke: fill(); break;
      case OPS.stroke: case OPS.closeStroke: case OPS.endPath: path = null; break;
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject: picture(ctm); break;
      // The same picture drawn many times in a row arrives as one instruction.
      case OPS.paintImageXObjectRepeat: for (let k = 0; k + 1 < a[3].length; k += 2) picture(mul(ctm, [a[1], 0, 0, a[2], a[3][k], a[3][k + 1]])); break;
      case OPS.paintInlineImageXObjectGroup: for (const g of a[1]) picture(mul(ctm, g.transform)); break;
      case OPS.setCharSpacing: s = { ...s, cs: a[0] }; break;
      case OPS.setWordSpacing: s = { ...s, ws: a[0] }; break;
      case OPS.setHScale: s = { ...s, hs: a[0] / 100 }; break;
      case OPS.setTextRise: s = { ...s, rise: a[0] }; break;
      case OPS.showText: case OPS.showSpacedText: show(a[0]); break;
      case OPS.nextLineShowText: move(0, s.lead); show(a[0]); break;
      case OPS.nextLineSetSpacingShowText: s = { ...s, ws: a[0], cs: a[1] }; move(0, s.lead); show(a[2]); break;
    }
  }
  return arrange({ width: vp.width, height: vp.height, letters, lines: [], boxes, pictures });
}

export async function readLetters(src: Blob | Uint8Array, progress?: Progress, only?: Set<number>): Promise<PageLetters[]> {
  const pdf = await openPdf(src), out: PageLetters[] = [];
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      if (only && !only.has(n - 1)) { out.push({ width: 1, height: 1, letters: [], lines: [] }); continue; }
      progress?.((n - 1) / pdf.numPages, `Reading page ${n} of ${pdf.numPages}`);
      const page = await pdf.getPage(n);
      out.push(await readPage(page));
      page.cleanup();
      if (n % 5 === 0) await breathe();
    }
  } finally { await pdf.destroy(); }
  return out;
}

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/, LTR = /[\p{L}\p{N}]/u;

/** Puts letters into lines by where they are, whatever order the file draws them in. */
export function arrange(p: PageLetters): PageLetters {
  const by = new Map<number, Letter[]>();
  for (const l of p.letters) { const g = by.get(l.dir); if (g) g.push(l); else by.set(l.dir, [l]); }
  p.lines = [];
  for (const group of by.values()) {
    group.sort((a, b) => a.v - b.v);
    let line: Letter[] = [], v = 0;
    const lines: Letter[][] = [];
    for (const l of group) {
      if (line.length && l.v - v <= Math.max(1, Math.min(l.size, line[0].size) * 0.4)) line.push(l);
      else { lines.push((line = [l])); v = l.v; }
    }
    for (const raw of lines) {
      raw.sort((a, b) => a.a0 - b.a0 || a.a1 - b.a1);
      // The same letter drawn twice in one place is a way of faking bold or a shadow.
      let l = raw.filter((x, i) => ![1, 2, 3].some((k) => { const q = raw[i - k]; return q && q.c === x.c && x.c !== ' ' && x.a0 - q.a0 < (x.a1 - x.a0) * 0.35; }));
      if (!l.some((x) => x.c !== ' ')) continue;
      const right = l.filter((x) => RTL.test(x.c)).length, rtl = right > l.filter((x) => LTR.test(x.c) && !RTL.test(x.c)).length;
      if (right) {
        // Reading order: right-to-left letters run backwards along the line, and numbers inside them forwards again.
        if (rtl) l = l.reverse();
        const out: Letter[] = []; let run: Letter[] = [];
        const flush = () => { out.push(...run.reverse()); run = []; };
        for (const x of l) if (rtl ? LTR.test(x.c) && !RTL.test(x.c) : RTL.test(x.c)) run.push(x); else { flush(); out.push(x); }
        flush(); l = out;
      }
      l.forEach((x) => (x.line = p.lines.length));
      p.lines.push(l);
    }
  }
  p.flows = undefined;
  return p;
}

// ---- searching -------------------------------------------------------------

/** Text to search, knowing which letter each character came from. Matches count only if they start before `own`. */
export interface Flow { text: string; from: (Letter | null)[]; own: number }

const WIDE = 1.2;
const gapOf = (a: Letter, b: Letter) => Math.max(b.a0 - a.a1, a.a0 - b.a1);

export function write(parts: Letter[][]): Flow {
  let text = '', own = 0; const from: (Letter | null)[] = [];
  const put = (c: string, l: Letter | null) => { text += c; for (let i = 0; i < c.length; i++) from.push(l); };
  parts.forEach((part, k) => {
    if (k) put('\n', null);
    let last: Letter | null = null;
    for (const l of part) {
      if (last) { const g = gapOf(last, l), sp = /\s$/.test(text); if (g > l.size * WIDE) put('\t', null); else if (g > l.size * 0.17 && !sp && l.c !== ' ') put(' ', null); }
      if (l.c !== ' ' || (text && !/\s$/.test(text))) put(l.c, l);
      last = l;
    }
    if (!k) own = text.length;
  });
  return { text, from, own };
}

/** Each line on its own and followed by what comes under it, both as a whole and column by column. */
function flowsOf(p: PageLetters): Flow[] {
  if (p.flows) return p.flows;
  interface Seg { l: Letter[]; a0: number; a1: number; v: number; size: number; dir: number; whole: boolean }
  const seg = (l: Letter[], whole: boolean): Seg => { let a0 = Infinity, a1 = -Infinity, size = 0; for (const x of l) { a0 = Math.min(a0, x.a0); a1 = Math.max(a1, x.a1); size = Math.max(size, x.size); } return { l, a0, a1, v: l[0].v, size, dir: l[0].dir, whole }; };
  const wholes: Seg[] = [], parts: Seg[] = [];
  for (const line of p.lines) {
    wholes.push(seg(line, true));
    let cur: Letter[] = [];
    const ink = line.filter((x) => x.c !== ' ');
    // Spaces drawn as characters don't hide a wide gap between columns.
    for (const x of ink) { if (cur.length && gapOf(cur.at(-1)!, x) > x.size * WIDE) { parts.push(seg(cur, false)); cur = []; } cur.push(x); }
    if (cur.length) parts.push(seg(cur, false));
  }
  const next = (s: Seg) => { let best: Seg | undefined; for (const n of s.whole ? wholes : parts) if (n.dir === s.dir && n.v > s.v + s.size * 0.4 && n.v - s.v < Math.max(s.size, n.size) * 2.6 && Math.min(n.a1, s.a1) > Math.max(n.a0, s.a0) && (!best || n.v < best.v)) best = n; return best; };
  const flow = (s: Seg) => { const n = next(s), nn = n && next(n); return write([s.l, ...(n ? [n.l] : []), ...(nn ? [nn.l] : [])]); };
  return (p.flows = [...wholes, ...parts].map(flow));
}

const MARKS = /[\p{M}\u00ad\u0640\u200b-\u200f\u2060\ufeff]/gu;
/** Same letters, whatever their case, accents or style of quote. */
export const fold = (s: string) => s.normalize('NFKD').replace(MARKS, '').replace(/[‘’ʼ`´]/g, "'").replace(/[‐‑‒–—−]/g, '-').toLowerCase();

const refold = new WeakMap<Flow, Flow>();
function folded(f: Flow): Flow {
  let r = refold.get(f);
  if (!r) {
    let text = '', own = 0; const from: (Letter | null)[] = [];
    [...f.text].reduce((i, ch) => { if (i <= f.own) own = text.length; const k = /\s/.test(ch) ? ch : fold(ch); text += k; for (let j = 0; j < k.length; j++) from.push(f.from[i]); return i + ch.length; }, 0);
    if (f.own >= f.text.length) own = text.length;
    refold.set(f, (r = { text, from, own }));
  }
  return r;
}

const esc = (c: string) => c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const WORD = /[\p{L}\p{N}]/u;
/** Finds words as typed, across a line break or a hyphen, and with every letter spaced out. */
export function wordFinder(query: string): (f: Flow) => [number, number][] {
  const words = fold(query).split(/[\s\-._]+/).filter(Boolean).map((w) => [...w].map(esc));
  if (!words.length) return () => [];
  const close = new RegExp(words.map((w) => w.join('(?:-?\\n)?')).join('[\\s\\-._]+'), 'g');
  const loose = words.flat().length > 2 ? new RegExp(words.map((w) => w.join('(?:-?\\s)?')).join('[\\s\\-._]*'), 'g') : null;
  return (raw) => {
    const f = folded(raw), out: [number, number][] = [];
    for (const m of f.text.matchAll(close)) out.push([m.index, m.index + m[0].length]);
    // Letters with gaps between them only count as the word when nothing else is attached on either side.
    if (loose) for (const m of f.text.matchAll(loose)) { const e = m.index + m[0].length; if (!WORD.test(f.text[m.index - 1] ?? ' ') && !WORD.test(f.text[e] ?? ' ') && !out.some(([a, b]) => a < e && m.index < b)) out.push([m.index, e]); }
    return out;
  };
}

export interface Hit { page: number; text: string; letters: Letter[] }

/** Runs a finder over the document. `plain` finders see the text as written; the others see it folded. */
export function search(pages: PageLetters[], find: (f: Flow) => [number, number][], plain = false): Hit[] {
  const out: Hit[] = [];
  pages.forEach((p, page) => {
    const seen = new Map<Letter, Hit[]>();
    for (const raw of flowsOf(p)) {
      const f = plain ? raw : folded(raw);
      for (const [a, b] of find(raw)) {
        if (!plain && a >= f.own) continue;
        const letters = [...new Set(f.from.slice(a, b).filter((l): l is Letter => !!l && l.c !== ' '))];
        if (!letters.length) continue;
        // The same words turn up in the line, the column and the line above; the longest find wins.
        const set = new Set(letters), old = (seen.get(letters[0]) ?? []).find((h) => h.letters.every((l) => set.has(l)) || letters.every((l) => h.letters.includes(l)));
        if (old) { if (letters.length > old.letters.length) { old.letters = letters; old.text = f.text.slice(a, b); letters.forEach((l) => { if (!seen.get(l)?.includes(old)) seen.set(l, [...(seen.get(l) ?? []), old]); }); } continue; }
        const hit = { page, text: f.text.slice(a, b), letters };
        out.push(hit); letters.forEach((l) => seen.set(l, [...(seen.get(l) ?? []), hit]));
      }
    }
  });
  return out;
}

/** One box for each line a match touches, covering every letter in full. */
export function boxesFor(p: PageLetters, h: Hit): Box[] {
  const by = new Map<number, Letter[]>();
  h.letters.forEach((l) => by.set(l.line, [...(by.get(l.line) ?? []), l]));
  return [...by.values()].flatMap((ls) => {
    const x0 = Math.max(0, Math.min(...ls.map((l) => l.box[0]))), y0 = Math.max(0, Math.min(...ls.map((l) => l.box[1]))), x1 = Math.min(p.width, Math.max(...ls.map((l) => l.box[2]))), y1 = Math.min(p.height, Math.max(...ls.map((l) => l.box[3])));
    return x1 > x0 && y1 > y0 ? [{ page: h.page, x: x0 / p.width, y: y0 / p.height, w: (x1 - x0) / p.width, h: (y1 - y0) / p.height }] : [];
  });
}

/** Runs of letters that pass a test, line by line. Runs with fewer than `least` letters or digits are left out. */
export function runsOf(p: PageLetters, page: number, test: (l: Letter) => boolean, least = 3): Hit[] {
  const out: Hit[] = [];
  for (const line of p.lines) {
    let run: Letter[] = [], text = '';
    const flush = () => { const t = text.trim().replace(/\s+/g, ' '); if ((t.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= least) out.push({ page, text: t, letters: run.filter((l) => l.c !== ' ') }); run = []; text = ''; };
    for (const l of line) {
      if (l.c === ' ') { if (run.length) { run.push(l); text += ' '; } continue; }
      if (!test(l)) { flush(); continue; }
      const last = run.at(-1);
      if (last && last.c !== ' ' && gapOf(last, l) > l.size * 0.17) text += ' ';
      run.push(l); text += l.c;
    }
    flush();
  }
  return out;
}

const share = (l: Letter, b: Drawn['box']) => { const [x0, y0, x1, y1] = l.core; return (Math.max(0, Math.min(x1, b[2]) - Math.max(x0, b[0])) * Math.max(0, Math.min(y1, b[3]) - Math.max(y0, b[1]))) / Math.max(0.01, (x1 - x0) * (y1 - y0)); };
/** True when a dark box was drawn over the letter later on. */
export const boxedOver = (p: PageLetters, l: Letter) => !!p.boxes?.some((b) => b.n > (l.n ?? Infinity) && share(l, b.box) > 0.7);
/** True when a picture lies where the letter is. */
export const onPicture = (p: PageLetters, l: Letter) => !!p.pictures?.some((b) => share(l, b.box) > 0.7);

/** True when the letter is drawn outside what the page shows. */
export const offPage = (p: PageLetters, l: Letter) => l.core[2] <= 0.5 || l.core[3] <= 0.5 || l.core[0] >= p.width - 0.5 || l.core[1] >= p.height - 0.5;

/** How much of a letter's body the boxes hide, from 0 to 1. Boxes that overlap may count twice, so it is capped. */
export function hiddenShare(p: PageLetters, l: Letter, boxes: Box[]) {
  const [x0, y0, x1, y1] = l.core, area = Math.max(0.01, (x1 - x0) * (y1 - y0));
  let sum = 0;
  for (const b of boxes) sum += Math.max(0, Math.min(x1, (b.x + b.w) * p.width) - Math.max(x0, b.x * p.width)) * Math.max(0, Math.min(y1, (b.y + b.h) * p.height) - Math.max(y0, b.y * p.height));
  return Math.min(1, sum / area);
}
