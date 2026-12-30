import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFNumber, type PDFPage, PDFRef, TextRenderingMode, beginText, endText, popGraphicsState, pushGraphicsState, setCharacterSqueeze, setFontAndSize, setTextMatrix, setTextRenderingMode, showText } from 'pdf-lib';

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/** Marks that sit on the letter before them and take no room. */
const FLAT = /^[\p{M}\p{Cf}]+$/u;
export const isRtl = (s: string) => { const m = s.match(/\p{L}/u); return !!m && RTL.test(m[0]); };

/**
 * Words in scripts the built-in fonts lack are drawn as sharp pictures, because the device's own fonts can't be copied into the file.
 * This puts the same words under them as real text that draws nothing, so they can be selected, copied and searched.
 */
export class UnderText {
  private codes = new Map<string, [number, number]>();
  private fonts: { ref: PDFRef; list: string[] }[] = [];
  private cut = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  private row: { page: PDFPage; y: number; size: number; words: { word: string; x: number; width: number; space: boolean; draw?: () => void }[] } | null = null;
  constructor(private doc: PDFDocument) {}

  private code(s: string): [number, number] {
    let c = this.codes.get(s);
    if (!c) { let f = this.fonts.length - 1; if (f < 0 || this.fonts[f].list.length === 255) { this.fonts.push({ ref: this.doc.context.nextRef(), list: [] }); f++; } this.fonts[f].list.push(s); c = [f, this.fonts[f].list.length]; this.codes.set(s, c); }
    return c;
  }

  /** `space` says a space comes after the word. */
  place(page: PDFPage, word: string, x: number, y: number, width: number, size: number, space = false) {
    if (!word || width <= 0) return;
    if (!isRtl(word) && !this.row) { this.write(page, word, x, y, width, size, space ? width / Array.from(word).length : 0); return; }
    // Words that follow each other in right-to-left text wait, then go in together from left to right. Programs lose the spaces between them otherwise.
    if (this.row && (this.row.page !== page || Math.abs(this.row.y - y) > 0.5 || this.row.size !== size)) this.flush();
    (this.row ??= { page, y, size, words: [] }).words.push({ word, x, width, space });
  }
  /** Text in a built-in font that stands in a right-to-left line, such as a number, so it goes in at its place in the line. */
  among(page: PDFPage, x: number, y: number, size: number, width: number, draw: () => void) {
    if (this.row && (this.row.page !== page || Math.abs(this.row.y - y) > 0.5 || this.row.size !== size)) this.flush();
    (this.row ??= { page, y, size, words: [] }).words.push({ word: '', x, width, space: false, draw });
  }

  /** Writes the words that are waiting. Call this before drawing anything else that's text. */
  flush() {
    const r = this.row; this.row = null; if (!r) return; let end: number | null = null;
    for (const w of r.words.sort((a, b) => a.x - b.x)) { if (w.draw) { w.draw(); end = w.x + w.width; continue; } const gap = !w.space ? 0 : end === null ? w.width / Array.from(w.word).length : Math.max(r.size * 0.05, w.x - end); this.write(r.page, w.word, w.x, r.y, w.width, r.size, gap); end = w.x + w.width; }
  }

  /** `gap` is the width of the space beside the word, or 0. */
  private write(page: PDFPage, word: string, x: number, y: number, width: number, size: number, gap: number) {
    const right = isRtl(word); let parts = right ? Array.from(word) : this.cut ? Array.from(this.cut.segment(word), (s) => s.segment) : Array.from(word);
    if (!parts.length) return;
    // Kept in the order they're seen, left to right, as every PDF of right-to-left text does.
    if (right) { parts = parts.reverse(); for (let i = 0; i < parts.length; i++) if (/[\d]/.test(parts[i])) { let k = i; while (k + 1 < parts.length && /[\d.,:/٫٬]/.test(parts[k + 1]) && parts.slice(k + 1).some((p) => /\d/.test(p))) k++; while (!/\d/.test(parts[k])) k--; parts.splice(i, k - i + 1, ...parts.slice(i, k + 1).reverse()); i = k; } }
    const each = width / Math.max(1, parts.filter((p) => !FLAT.test(p)).length); let at = x;
    let font = -1; const ops = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
    const blank = (left: number) => { const [f, n] = this.code(' '), key = PDFName.of(`U${f}`); page.node.setFontDictionary(key, this.fonts[f].ref); ops.push(setCharacterSqueeze((gap / size) * 100), setFontAndSize(key, size), setTextMatrix(1, 0, 0, 1, left, y), showText(PDFHexString.of(n.toString(16).padStart(2, '0')))); };
    if (gap && right) blank(x - gap); ops.push(setCharacterSqueeze((each / size) * 100));
    let run = ''; const flush = () => { if (run) ops.push(showText(PDFHexString.of(run))); run = ''; };
    for (const p of parts) {
      const [f, n] = this.code(p);
      if (f !== font) { flush(); font = f; const key = PDFName.of(`U${f}`); page.node.setFontDictionary(key, this.fonts[f].ref); ops.push(setFontAndSize(key, size), setTextMatrix(1, 0, 0, 1, at, y)); }
      run += n.toString(16).padStart(2, '0'); if (!FLAT.test(p)) at += each;
    }
    flush(); if (gap && !right) blank(at); page.pushOperators(...ops, endText(), popGraphicsState());
  }

  finish() {
    this.flush();
    const ctx = this.doc.context; if (!this.fonts.length) return;
    const proc = ctx.register(ctx.flateStream('1000 0 d0')), utf16 = (s: string) => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('');
    this.fonts.forEach(({ ref, list }, f) => {
      const rows: string[] = []; for (let i = 0; i < list.length; i += 100) { const part = list.slice(i, i + 100); rows.push(`${part.length} beginbfchar\n${part.map((s, k) => `<${(i + k + 1).toString(16).padStart(2, '0')}> <${utf16(s)}>`).join('\n')}\nendbfchar`); }
      const map = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Under${f} def\n/CMapType 2 def\n1 begincodespacerange\n<00> <ff>\nendcodespacerange\n${rows.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
      const names = list.map((_, i) => PDFName.of(`g${i + 1}`)), diff = PDFArray.withContext(ctx); diff.push(PDFNumber.of(1)); names.forEach((n) => diff.push(n));
      const procs = ctx.obj({}); names.forEach((n) => procs.set(n, proc));
      ctx.assign(ref, ctx.obj({ Type: 'Font', Subtype: 'Type3', Name: `U${f}`, FontBBox: [0, -250, 1000, 850], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: procs, Encoding: ctx.obj({ Type: 'Encoding', Differences: diff }), FirstChar: 1, LastChar: list.length, Widths: list.map((s) => (FLAT.test(s) ? 0 : 1000)), Resources: {}, ToUnicode: ctx.register(ctx.flateStream(map)) }));
    });
  }
}
