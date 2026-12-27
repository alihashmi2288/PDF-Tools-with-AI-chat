import {
  PDFDocument, PDFFont, PDFPage, StandardFonts, concatTransformationMatrix, degrees,
  popGraphicsState, pushGraphicsState, rgb,
} from 'pdf-lib';

/** An error whose message is written for the person using the app. */
export class UserError extends Error {
  constructor(message: string, public action?: { label: string; href: string }) {
    super(message);
    this.name = 'UserError';
  }
}

export interface Output {
  name: string;
  blob: Blob;
}

export type Progress = (fraction: number, label?: string) => void;

export const baseName = (name: string) => name.replace(/\.[^/.]+$/, '') || 'document';

export const safeName = (name: string) =>
  name.replace(/[/\\?%*:|"<>\u0000-\u001f]/g, '_').trim().slice(0, 80) || 'untitled';

export { formatSize } from './size';

export const pdfBlob = (bytes: Uint8Array) => new Blob([bytes as BlobPart], { type: 'application/pdf' });

/** Lets the browser paint between units of heavy work. */
export const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

export async function zip(outputs: Output[], name: string): Promise<Output> {
  const JSZip = (await import('jszip')).default;
  const z = new JSZip();
  const used = new Set<string>();
  for (const o of outputs) {
    let n = o.name;
    for (let i = 2; used.has(n.toLowerCase()); i++) n = o.name.replace(/(\.[^.]+)?$/, ` (${i})$1`);
    used.add(n.toLowerCase());
    z.file(n, o.blob);
  }
  return { name, blob: await z.generateAsync({ type: 'blob', compression: 'DEFLATE' }) };
}

/** Turns any thrown value into something worth showing. */
export function explain(err: unknown): UserError {
  if (err instanceof UserError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  if (/encrypted/i.test(msg) || name === 'PasswordException')
    return new UserError('This PDF is password-protected. Unlock it first, then try again.', { label: 'Unlock PDF', href: '/tools/unlock' });
  if (name === 'InvalidPDFException' || /No PDF header|Failed to parse|Invalid PDF|reading 'Pages'|Expected instance of PDF/i.test(msg))
    return new UserError('This file is damaged or isn’t really a PDF. Repair may be able to recover it.', { label: 'Repair PDF', href: '/tools/repair' });
  if (/memory|allocation|Invalid array length|canvas/i.test(msg))
    return new UserError('Your browser ran out of memory on this file. Close some tabs, or split the PDF and work on smaller parts.');
  return new UserError(msg ? `That didn’t work: ${msg}` : 'That didn’t work. Try again with a different file.');
}

export async function loadPdf(src: Blob | Uint8Array): Promise<PDFDocument> {
  const bytes = src instanceof Uint8Array ? src : new Uint8Array(await src.arrayBuffer());
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
    if (doc.getPageCount() === 0) throw new Error('Invalid PDF');
  } catch (e) {
    const x = explain(e);
    if (x.action) throw x;
    throw new UserError('This file is damaged or isn’t really a PDF. Repair may be able to recover it.', { label: 'Repair PDF', href: '/tools/repair' });
  }
  return doc;
}

/**
 * Parses "1-3, 5, 8-" style input into 0-based indices, in the order typed.
 * Throws with a specific message rather than dropping what it can't read.
 */
export function parseRanges(input: string, total: number): number[][] {
  const groups: number[][] = [];
  for (const raw of input.split(/[,;]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const m = part.match(/^(\d+)?\s*(?:([-–—])\s*(\d+)?)?$/);
    if (!m || (!m[1] && !m[3])) throw new UserError(`“${part}” isn’t a page or range. Try something like 1-3, 5, 8-${Math.max(9, total)}.`);
    const from = m[1] ? +m[1] : 1;
    const to = m[2] ? (m[3] ? +m[3] : total) : from;
    if (Math.min(from, to) < 1 || Math.max(from, to) > total)
      throw new UserError(`“${part}” is outside this document, which has ${total} page${total === 1 ? '' : 's'}.`);
    const step = from <= to ? 1 : -1;
    const g: number[] = [];
    for (let p = from; step > 0 ? p <= to : p >= to; p += step) g.push(p - 1);
    groups.push(g);
  }
  return groups;
}

export function formatRanges(indices: Iterable<number>): string {
  const s = [...indices].map((i) => i + 1).sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const start = s[i];
    while (s[i + 1] === s[i] + 1) i++;
    out.push(start === s[i] ? `${start}` : `${start}-${s[i]}`);
  }
  return out.join(', ');
}

export const hexColor = (hex: string) => {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

// ---------------------------------------------------------------------------
// Visual space: draw on a page the way a reader sees it.
// PDF pages may be rotated and may not start at 0,0. Everything the app stamps
// goes through here, so those cases can't be forgotten tool by tool.
// ---------------------------------------------------------------------------

export function visualGeometry(page: PDFPage) {
  const b = page.getCropBox();
  const rot = (((Math.round(page.getRotation().angle / 90) * 90) % 360) + 360) % 360;
  const { x, y, width: w, height: h } = b;
  const m: [number, number, number, number, number, number] =
    rot === 90 ? [0, 1, -1, 0, x + w, y]
    : rot === 180 ? [-1, 0, 0, -1, x + w, y + h]
    : rot === 270 ? [0, -1, 1, 0, x, y + h]
    : [1, 0, 0, 1, x, y];
  const swap = rot === 90 || rot === 270;
  return { width: swap ? h : w, height: swap ? w : h, matrix: m };
}

/** Runs `draw` with the origin at the bottom-left of the page as displayed. */
export async function inVisualSpace(page: PDFPage, draw: (width: number, height: number) => void | Promise<void>) {
  const { width, height, matrix } = visualGeometry(page);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
  await draw(width, height);
  page.pushOperators(popGraphicsState());
}

/** Maps a rectangle given as fractions of the displayed page (top-left origin) to PDF user space. */
export function visualRectToUser(page: PDFPage, r: { x: number; y: number; w: number; h: number }) {
  const { width, height, matrix: [a, b, c, d, e, f] } = visualGeometry(page);
  const pts = [[r.x * width, height - r.y * height], [(r.x + r.w) * width, height - (r.y + r.h) * height]]
    .map(([vx, vy]) => [a * vx + c * vy + e, b * vx + d * vy + f]);
  const x = Math.min(pts[0][0], pts[1][0]);
  const y = Math.min(pts[0][1], pts[1][1]);
  return { x, y, width: Math.abs(pts[0][0] - pts[1][0]), height: Math.abs(pts[0][1] - pts[1][1]) };
}

// ---------------------------------------------------------------------------
// Text in any script. Standard PDF fonts only cover Western European
// characters; everything else is drawn with the device's own fonts.
// ---------------------------------------------------------------------------

export type Family = 'sans' | 'serif' | 'mono';
export interface TextStyle {
  size: number;
  family?: Family;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  opacity?: number;
}

const FACES: Record<Family, [StandardFonts, StandardFonts, StandardFonts, StandardFonts]> = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
};
export const CSS_FAMILY: Record<Family, string> = {
  sans: 'Arial, Helvetica, sans-serif',
  serif: '"Times New Roman", Times, serif',
  mono: '"Courier New", Courier, monospace',
};

const fontCache = new WeakMap<PDFDocument, Map<string, PDFFont>>();
export async function getFont(doc: PDFDocument, s: Pick<TextStyle, 'family' | 'bold' | 'italic'>): Promise<PDFFont> {
  const face = FACES[s.family ?? 'sans'][(s.bold ? 1 : 0) + (s.italic ? 2 : 0)];
  let m = fontCache.get(doc);
  if (!m) fontCache.set(doc, (m = new Map()));
  let f = m.get(face);
  if (!f) m.set(face, (f = await doc.embedFont(face)));
  return f;
}

export function encodable(font: PDFFont, text: string): boolean {
  try {
    font.encodeText(text);
    return true;
  } catch {
    return false;
  }
}

const RASTER = 4;
async function rasterText(text: string, s: TextStyle) {
  const c = document.createElement('canvas');
  const css = `${s.italic ? 'italic ' : ''}${s.bold ? 'bold ' : ''}${s.size * RASTER}px ${CSS_FAMILY[s.family ?? 'sans']}`;
  let g = c.getContext('2d')!;
  g.font = css;
  const mt = g.measureText(text);
  const pad = s.size * RASTER * 0.25;
  const asc = Math.max(mt.actualBoundingBoxAscent, s.size * RASTER * 0.8) + pad;
  const desc = Math.max(mt.actualBoundingBoxDescent, s.size * RASTER * 0.2) + pad;
  c.width = Math.max(1, Math.ceil(mt.width + pad * 2));
  c.height = Math.max(1, Math.ceil(asc + desc));
  g = c.getContext('2d')!;
  g.font = css;
  g.fillStyle = s.color ?? '#000000';
  g.fillText(text, pad, asc);
  const blob = await canvasBlob(c, 'image/png');
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    width: c.width / RASTER, height: c.height / RASTER,
    pad: pad / RASTER, desc: desc / RASTER, advance: mt.width / RASTER,
  };
}

export const canvasBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('canvas export failed'))), type, q));

/** A single line of text, measured once and drawable on any number of pages. */
export async function prepareText(doc: PDFDocument, text: string, s: TextStyle) {
  const clean = text.replace(/[\u0000-\u001f\u200b-\u200d\u2060\ufeff]/g, (ch) => (ch === '\u200c' || ch === '\u200d' ? ch : ' ')).normalize('NFC');
  const font = await getFont(doc, s);
  const opacity = s.opacity ?? 1;
  if (encodable(font, clean)) {
    const width = font.widthOfTextAtSize(clean, s.size);
    return {
      width,
      draw: (page: PDFPage, x: number, y: number, angle = 0) =>
        page.drawText(clean, { x, y, size: s.size, font, color: hexColor(s.color ?? '#000000'), opacity, rotate: degrees(angle) }),
    };
  }
  const r = await rasterText(clean, s);
  const img = await doc.embedPng(r.bytes);
  return {
    width: r.advance,
    draw: (page: PDFPage, x: number, y: number, angle = 0) => {
      const t = (angle * Math.PI) / 180;
      const dx = -r.pad, dy = -r.desc;
      page.drawImage(img, {
        x: x + dx * Math.cos(t) - dy * Math.sin(t), y: y + dx * Math.sin(t) + dy * Math.cos(t),
        width: r.width, height: r.height, opacity, rotate: degrees(angle),
      });
    },
  };
}

/** Bottom-left corner for a w×h box centred on (cx, cy) after rotation. */
export function centredOrigin(cx: number, cy: number, w: number, h: number, angle: number) {
  const t = (angle * Math.PI) / 180;
  return { x: cx - (w / 2) * Math.cos(t) + (h / 2) * Math.sin(t), y: cy - (w / 2) * Math.sin(t) - (h / 2) * Math.cos(t) };
}

/** Embeds any image the browser can decode; JPEG and PNG go in untouched. */
export async function embedAnyImage(doc: PDFDocument, blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  if (isPng) {
    try { return await doc.embedPng(bytes); } catch { /* unusual PNG: re-encode below */ }
  }
  // A JPEG with an EXIF orientation other than 1 would appear sideways if embedded raw.
  if (isJpg && exifOrientation(bytes) === 1) {
    try { return await doc.embedJpg(bytes); } catch { /* re-encode below */ }
  }
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    throw new UserError(`${blob instanceof File ? `“${blob.name}”` : 'One image'} couldn’t be read as an image. Try saving it as JPG or PNG.`);
  }
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  const out = await canvasBlob(c, isJpg ? 'image/jpeg' : 'image/png', 0.93);
  const b = new Uint8Array(await out.arrayBuffer());
  return isJpg ? doc.embedJpg(b) : doc.embedPng(b);
}

function exifOrientation(b: Uint8Array): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 2;
  while (o + 4 < b.length && b[o] === 0xff) {
    const len = v.getUint16(o + 2);
    if (b[o + 1] === 0xe1 && o + 18 < b.length && v.getUint32(o + 4) === 0x45786966) {
      const t = o + 10;
      const le = v.getUint16(t) === 0x4949;
      const ifd = t + v.getUint32(t + 4, le);
      if (ifd + 2 > b.length) return 1;
      for (let i = 0, n = v.getUint16(ifd, le); i < n && ifd + 14 + i * 12 <= b.length; i++)
        if (v.getUint16(ifd + 2 + i * 12, le) === 0x0112) return v.getUint16(ifd + 10 + i * 12, le);
      return 1;
    }
    if (b[o + 1] === 0xda) break;
    o += 2 + len;
  }
  return 1;
}
