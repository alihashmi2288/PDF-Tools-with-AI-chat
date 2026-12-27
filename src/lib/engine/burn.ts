import { BlendMode, LineCapStyle, PDFImage } from 'pdf-lib';
import { Family, embedAnyImage, hexColor, inVisualSpace, loadPdf, prepareText } from './core';

/** Something placed on a page. x, y, w, h and points are fractions of the page as displayed, from the top left. */
export interface Item {
  id: string; page: number; x: number; y: number; w: number; h: number;
  type: 'text' | 'image' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'ink' | 'highlight' | 'cover';
  color: string;
  /** Line thickness, in points. */
  stroke: number;
  fill?: string;
  opacity: number;
  text?: string; size?: number; family?: Family; bold?: boolean; italic?: boolean;
  blob?: Blob; src?: string;
  points?: [number, number][];
}

export const LINE_HEIGHT = 1.2;
/** Distance from the top of a line box to the baseline, as a share of the font size. Matches how browsers set Arial, Times and Courier. */
export const BASELINE = 0.93;


export async function burn(src: Blob, items: Item[]) {
  const doc = await loadPdf(src);
  const images = new Map<Blob, PDFImage>();
  for (const it of items) {
    const page = doc.getPage(it.page);
    const color = hexColor(it.color), fill = it.fill ? hexColor(it.fill) : undefined, opacity = it.opacity;
    if (it.blob && !images.has(it.blob)) images.set(it.blob, await embedAnyImage(doc, it.blob));
    const lines = it.type === 'text' ? await Promise.all((it.text ?? '').split('\n').map((t) => (t.trim() ? prepareText(doc, t, { size: it.size!, family: it.family, bold: it.bold, italic: it.italic, color: it.color, opacity }) : null))) : [];
    const rtl = it.type === 'text' && /^[^A-Za-z]*[\u0590-\u08ff\ufb1d-\ufefc]/.test(it.text ?? '');
    await inVisualSpace(page, (W, H) => {
      const x = it.x * W, w = it.w * W, h = it.h * H, y = H - it.y * H - h;
      const pts = (it.points ?? []).map(([px, py]) => ({ x: px * W, y: H - py * H }));
      const line = (a: { x: number; y: number }, b: { x: number; y: number }) => page.drawLine({ start: a, end: b, thickness: it.stroke, color, opacity, lineCap: LineCapStyle.Round });
      switch (it.type) {
        case 'text': {
          const widest = Math.max(0, ...lines.map((l) => l?.width ?? 0));
          lines.forEach((l, i) => l?.draw(page, rtl ? x + widest - l.width : x, H - it.y * H - it.size! * (BASELINE + LINE_HEIGHT * i)));
          break;
        }
        case 'image': page.drawImage(images.get(it.blob!)!, { x, y, width: w, height: h, opacity }); break;
        case 'highlight': page.drawRectangle({ x, y, width: w, height: h, color, opacity, blendMode: BlendMode.Multiply }); break;
        case 'cover': page.drawRectangle({ x, y, width: w, height: h, color }); break;
        case 'rect': page.drawRectangle({ x, y, width: w, height: h, borderColor: color, borderWidth: it.stroke, borderOpacity: opacity, color: fill, opacity: fill ? opacity : 0 }); break;
        case 'ellipse': page.drawEllipse({ x: x + w / 2, y: y + h / 2, xScale: w / 2, yScale: h / 2, borderColor: color, borderWidth: it.stroke, borderOpacity: opacity, color: fill, opacity: fill ? opacity : 0 }); break;
        case 'line': case 'arrow': {
          const [a, b] = pts;
          line(a, b);
          if (it.type === 'arrow') {
            const t = Math.atan2(b.y - a.y, b.x - a.x), L = 6 + it.stroke * 3;
            for (const s of [-1, 1]) line(b, { x: b.x - L * Math.cos(t + s * 0.45), y: b.y - L * Math.sin(t + s * 0.45) });
          }
          break;
        }
        case 'ink': {
          // One path, so a see-through pen doesn't darken where segments meet.
          const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${(-p.y).toFixed(2)}`).join('') + (pts.length === 1 ? 'l0.01 0' : '');
          page.drawSvgPath(d, { x: 0, y: 0, borderColor: color, borderWidth: it.stroke, borderOpacity: opacity, borderLineCap: LineCapStyle.Round });
          break;
        }
      }
    });
  }
  return doc.save();
}
