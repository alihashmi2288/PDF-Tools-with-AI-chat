import {
  PDFDocument, PDFFont, PDFPage, StandardFonts, concatTransformationMatrix, degrees,
  popGraphicsState, pushGraphicsState, rgb,
} from 'pdf-lib';
import { CSS_FAMILY, UserError, canvasBlob, explain, type Family } from './basics';
import { isRtl } from './under';

export * from './basics';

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

export interface TextStyle {
  size: number;
  family?: Family;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  opacity?: number;
  /** The text around it runs right to left. Worked out from the words when left out. */
  rtl?: boolean;
}

const FACES: Record<Family, [StandardFonts, StandardFonts, StandardFonts, StandardFonts]> = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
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

/** Letters no font on this device could draw, by document, so a tool can say so instead of leaving empty boxes. */
const lost = new WeakMap<PDFDocument, Set<string>>();
export const lettersMissing = (doc: PDFDocument) => [...(lost.get(doc) ?? [])];
export const missingNote = (missing: string[]) => (missing.length ? `This device has no font for ${missing.length === 1 ? 'this character' : 'these characters'}, so ${missing.length === 1 ? 'it' : 'they'} may show as an empty box: ${missing.slice(0, 12).join(' ')}${missing.length > 12 ? ' and others' : ''}` : undefined);
const drawable = new Map<string, boolean>();
let blankShape: string | undefined;
/** Draws a letter small and compares it with the empty box a browser shows for a character that doesn't exist. */
function canDraw(ch: string): boolean {
  let ok = drawable.get(ch);
  if (ok !== undefined) return ok;
  const shape = (s: string) => {
    const c = document.createElement('canvas'); c.width = c.height = 40;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.font = `24px ${CSS_FAMILY.sans}`; g.fillText(s, 6, 28);
    const d = g.getImageData(0, 0, 40, 40).data; let out = '';
    for (let i = 3; i < d.length; i += 4) out += d[i] > 100 ? 1 : 0;
    return out;
  };
  blankShape ??= shape('\u0378');
  drawable.set(ch, (ok = !blankShape.includes('1') || shape(ch) !== blankShape));
  return ok;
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
  g.font = css; g.textAlign = 'left';
  // Without this, a comma or full stop after a right-to-left word lands on its wrong side.
  g.direction = s.rtl ?? isRtl(text) ? 'rtl' : 'ltr';
  g.fillStyle = s.color ?? '#000000';
  g.fillText(text, pad, asc);
  const blob = await canvasBlob(c, 'image/png');
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    width: c.width / RASTER, height: c.height / RASTER,
    pad: pad / RASTER, desc: desc / RASTER, advance: mt.width / RASTER,
  };
}

/** A single line of text, measured once and drawable on any number of pages. */
export async function prepareText(doc: PDFDocument, text: string, s: TextStyle) {
  const clean = text.replace(/[\u0000-\u001f\u200b-\u200d\u2060\ufeff]/g, (ch) => (ch === '\u200c' || ch === '\u200d' ? ch : ' ')).normalize('NFC');
  const font = await getFont(doc, s);
  const opacity = s.opacity ?? 1;
  if (encodable(font, clean)) {
    const width = font.widthOfTextAtSize(clean, s.size);
    return {
      width, picture: false,
      draw: (page: PDFPage, x: number, y: number, angle = 0) =>
        page.drawText(clean, { x, y, size: s.size, font, color: hexColor(s.color ?? '#000000'), opacity, rotate: degrees(angle) }),
    };
  }
  for (const ch of new Set(clean)) if (!/[\s\p{M}\p{C}]/u.test(ch) && !canDraw(ch)) { const l = lost.get(doc) ?? new Set(); l.add(ch); lost.set(doc, l); }
  const r = await rasterText(clean, s);
  const img = await doc.embedPng(r.bytes);
  return {
    width: r.advance, picture: true,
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
