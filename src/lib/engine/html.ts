import { PDFDocument, PDFImage, PDFPage, PDFString } from 'pdf-lib';
import { UnderText } from './under';
import { Family, Progress, breathe, canvasBlob, embedAnyImage, hexColor, lettersMissing, prepareText } from './core';

/*
 * HTML to PDF with real, selectable text.
 *
 * The browser lays the markup out in a sandboxed frame (scripts and event handlers never run),
 * then every word, box and picture is copied to the same position in a PDF. The frame is limited
 * to typefaces whose metrics match the built-in PDF fonts, so positions line up. Words in scripts
 * those fonts lack, such as Urdu or Chinese, are drawn with the device's own fonts.
 */
export interface PageSetup { width?: number; height?: number; margin?: number; css?: string; title?: string; shrinkToFit?: boolean;
  /** Top, right, bottom and left, when they differ. Used instead of `margin`. */
  margins?: [number, number, number, number];
  /** For content nobody vouches for, such as email: the frame may not load anything from anywhere. */
  sealed?: boolean;
  /** The id of a part that may draw nothing above its own top edge, so it can't cover what comes before it. */
  fence?: string;
  /** Put real text under words that have to be drawn, so they can be selected. */
  under?: boolean;
  /** Shrink the text of any part marked `data-fit` until it fits its box. Its sizes must use the --k variable. */
  fit?: boolean;
  /** Make links to places inside the document work. */
  links?: boolean;
  /** Called at the end with the letters no font could draw, and the page and height of everything that has an id. */
  onDone?: (r: { missing: string[]; anchors: Map<string, { page: number; y: number }> }) => void }

const PT = 0.75; // CSS px to PDF points
type Item = { top: number; bottom: number; paint: (page: PDFPage, x: (v: number) => number, y: (v: number) => number, k: number, cut: [number, number]) => void | Promise<void>; split?: boolean };

export const BASE_CSS = `
*{box-sizing:border-box} html,body{margin:0;padding:0;background:#fff}
body{font:14.67px/1.5 Arial,Helvetica,sans-serif;color:#111;overflow-wrap:break-word}
h1{font-size:28px;line-height:1.2;margin:0 0 14px} h2{font-size:22px;line-height:1.25;margin:24px 0 10px} h3{font-size:18px;margin:20px 0 8px} h4,h5,h6{font-size:15px;margin:16px 0 6px}
p{margin:0 0 10px} ul,ol{margin:0 0 12px;padding-left:28px} li{margin:0 0 4px}
table{border-collapse:collapse;margin:0 0 16px;max-width:100%} td,th{border:1px solid #c5cad3;padding:5px 8px;text-align:start;vertical-align:top} th{background:#eef1f6}
pre,code{font-family:"Courier New",Courier,monospace;font-size:13px} pre{background:#f4f5f8;padding:10px 12px;white-space:pre-wrap;margin:0 0 14px}
blockquote{border-left:3px solid #c5cad3;margin:0 0 12px;padding:2px 0 2px 14px;color:#444} img{max-width:100%;height:auto} a{color:#1d4ed8}
hr{border:0;border-top:1px solid #c5cad3;margin:18px 0}`;

/** How tall some HTML is, in CSS pixels, when it's as wide as this. */
export async function measureHtml(html: string, width: number, css: string): Promise<number> {
  const frame = document.createElement('iframe'); frame.setAttribute('sandbox', 'allow-same-origin'); frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1; frame.style.cssText = `position:fixed;left:-20000px;top:0;border:0;visibility:hidden;width:${width}px;height:10px`;
  frame.srcdoc = `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>${BASE_CSS} ${css}</style><div id="all" style="display:flow-root">${html}</div>`; document.body.appendChild(frame);
  try { await new Promise<void>((res) => { const t = setTimeout(res, 8000); frame.onload = () => { clearTimeout(t); res(); }; }); return frame.contentDocument!.getElementById('all')!.getBoundingClientRect().height; } finally { frame.remove(); }
}

export async function htmlToPdf(html: string, setup: PageSetup = {}, progress?: Progress): Promise<Uint8Array> {
  const W = setup.width ?? 595.28, H = setup.height ?? 841.89, M = setup.margin ?? 48, [mT, mR, mB, mL] = setup.margins ?? [M, M, M, M];
  const cw = (W - mL - mR) / PT, ch = (H - mT - mB) / PT;
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-20000px;top:0;border:0;visibility:hidden;width:${cw}px;height:${ch}px`;
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  parsed.querySelectorAll('script,noscript,iframe,object,embed,base,meta[http-equiv],link:not([rel~=stylesheet])').forEach((n) => n.remove());
  const sheet = parsed.createElement('style');
  sheet.textContent = `${BASE_CSS} img,svg{max-height:${ch - 4}px} ${setup.css ?? ''}`;
  parsed.head.prepend(sheet);
  if (setup.sealed) { const m = parsed.createElement('meta'); m.httpEquiv = 'Content-Security-Policy'; m.content = "default-src 'none'; img-src data:; style-src 'unsafe-inline'"; parsed.head.prepend(m); }
  frame.srcdoc = '<!DOCTYPE html>' + parsed.documentElement.outerHTML;
  document.body.appendChild(frame);
  try {
    await new Promise<void>((res) => { const t = setTimeout(res, 15000); frame.onload = () => { clearTimeout(t); res(); }; });
    const win = frame.contentWindow!, dom = frame.contentDocument!;
    addListMarkers(dom, win);
    if (setup.fit) for (const el of Array.from(dom.querySelectorAll<HTMLElement>('[data-fit]'))) for (let q = 0.95, s = win.getComputedStyle(el), room = el.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom); q > 0.35 && (el.firstElementChild as HTMLElement).offsetHeight > room + 2; q -= 0.05) el.style.setProperty('--k', q.toFixed(2));
    // Content wider than the paper (big tables) is scaled to fit instead of being cut off.
    const full = Math.max(dom.documentElement.scrollWidth, dom.body.scrollWidth);
    let k = PT;
    if (full > cw + 1) k = (PT * cw) / full;
    const pageH = (ch * PT) / k;

    const doc = await PDFDocument.create();
    if (setup.title) doc.setTitle(setup.title);
    const under = setup.under ? new UnderText(doc) : null, { items, solid, forced, tops, jumps } = await collect(doc, dom, win, pageH, setup, under);
    const end = items.reduce((m, i) => Math.max(m, i.bottom), 0); // a whole book has too many to pass to Math.max at once
    // Tall letters can start a little above the line they stand on, so what can't be cut goes by where its body is, not its top edge.
    const body = (it: Item) => (it.split ? it.top : it.top + Math.min((it.bottom - it.top) / 2, 20)), within = (it: Item, a: number, b: number) => it.bottom > a && body(it) < b && (it.split || !a || body(it) >= a);

    solid.sort((a, b) => a[0] - b[0]);
    let y0 = 0, guard = 0; const spans: [number, number][] = [];
    do {
      let cut = y0 + pageH;
      const f = forced.find((v) => v > y0 + 1 && v < cut + 1);
      // Text that ended right at the foot of a page can leave nothing but its margin for the next one. That isn't worth a page, unless a page break put it there.
      if (f !== undefined && spans.length && !forced.some((v) => Math.abs(v - y0) < 1.5) && !items.some((it) => within(it, y0, f))) { spans[spans.length - 1][1] = y0 = f; continue; }
      if (f !== undefined) cut = f;
      else if (cut < end) {
        for (let moved = true; moved; ) {
          moved = false;
          for (const [t, b] of solid) { if (t >= cut) break; if (b > cut + 0.5 && t > y0 + 1) { cut = t; moved = true; } }
        }
      }
      const page = doc.addPage([W, H]);
      const slice: [number, number] = [y0, Math.min(cut, y0 + pageH)];
      for (const it of items) {
        if (!within(it, y0, cut)) continue;
        await it.paint(page, (v) => mL + v * k, (v) => H - mT - (v - y0) * k, k, slice);
      }
      progress?.(Math.min(1, cut / Math.max(1, end)), `Page ${doc.getPageCount()}`);
      spans.push([y0, cut]); y0 = cut;
      await breathe();
    } while (y0 < end - 2 && ++guard < 5000);
    const anchors = new Map([...tops].map(([id, top]) => { const at = spans.findIndex(([, b]) => top < b), page = at < 0 ? spans.length - 1 : at; return [id, { page, y: Math.min(H, H - mT - (top - spans[page][0]) * k + 4) }] as const; }));
    for (const j of jumps) { const to = anchors.get(j.id); if (to) j.page.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0], Rect: j.rect, Dest: [doc.getPage(to.page).ref, 'XYZ', null, to.y, null] }))); }
    under?.finish();
    setup.onDone?.({ missing: lettersMissing(doc), anchors });
    return await doc.save();
  } finally {
    frame.remove();
  }
}

/** Bullets and numbers are drawn by the browser, not present in the DOM, so they're made real. */
function addListMarkers(dom: Document, win: Window) {
  for (const li of Array.from(dom.querySelectorAll('li'))) {
    const type = win.getComputedStyle(li).listStyleType;
    if (type === 'none' || li.querySelector(':scope > input[type=checkbox]')) continue;
    const list = li.parentElement;
    const n = list?.tagName === 'OL' ? Number(list.getAttribute('start') ?? 1) + Array.from(list.children).filter((c) => c.tagName === 'LI').indexOf(li) : 0;
    const s = dom.createElement('span');
    s.textContent = n ? (type.includes('alpha') ? String.fromCharCode(96 + ((n - 1) % 26) + 1) : n) + '.' : type === 'circle' ? 'o' : '•';
    s.style.cssText = 'position:absolute;inset-inline-end:100%;margin-inline-end:7px;white-space:nowrap';
    li.style.listStyle = 'none';
    li.style.position = 'relative';
    li.prepend(s);
  }
}

async function collect(doc: PDFDocument, dom: Document, win: Window, pageH: number, setup: PageSetup, under: UnderText | null) {
  const tops = new Map<string, number>(), jumps: { page: PDFPage; rect: number[]; id: string }[] = [];
  const items: Item[] = [], solid: [number, number][] = [], forced: number[] = [];
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const colors = new Map<string, { hex: string; a: number }>();
  const color = (css: string) => {
    let c = colors.get(css);
    if (!c) {
      probe.canvas.width = probe.canvas.height = 1;
      probe.fillStyle = css; probe.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
      c = { hex: '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''), a: a / 255 };
      colors.set(css, c);
    }
    return c;
  };
  const ratio = new Map<string, number>();
  const ascent = (font: string) => {
    let r = ratio.get(font);
    if (r === undefined) { probe.font = font; const m = probe.measureText('Hg'); r = m.fontBoundingBoxAscent / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) || 0.81; ratio.set(font, r); }
    return r;
  };
  const words = new Map<string, Promise<Awaited<ReturnType<typeof prepareText>>>>();
  const box = (l: number, t: number, w: number, h: number, css: string) => {
    const c = color(css);
    if (!c.a || w <= 0 || h <= 0) return;
    items.push({ top: t, bottom: t + h, split: true, paint: (p, x, y, k, [a, b]) => {
      const top = Math.max(t, a), bot = Math.min(t + h, b);
      if (bot > top) p.drawRectangle({ x: x(l), y: y(bot), width: w * k, height: (bot - top) * k, color: hexColor(c.hex), opacity: c.a });
    } });
  };

  const fence = setup.fence ? dom.getElementById(setup.fence) : null, limit = fence?.getBoundingClientRect().top ?? 0, over = (n: Node, r: DOMRect) => !!fence && r.top < limit - 1 && fence.contains(n);
  const walker = dom.createTreeWalker(dom.body, 1 | 4);
  let count = 0;
  for (let node: Node | null = dom.body; node; node = walker.nextNode()) {
    if (++count % 1500 === 0) await breathe();
    if (node.nodeType === 1) {
      const el = node as HTMLElement;
      if (el.parentElement?.closest('svg')) continue; // drawn as one picture
      const cs = win.getComputedStyle(el);
      if (cs.display === 'none') continue;
      const r = el.getBoundingClientRect();
      if (setup.links || setup.onDone) for (const id of [el.id, el.tagName === 'A' ? el.getAttribute('name') : '']) if (id && !tops.has(id)) tops.set(id, r.top);
      if (/always|page/.test(cs.breakBefore)) forced.push(r.top);
      if (/^(TR|H[1-6]|FIGURE)$/.test(el.tagName) && r.height < pageH * 0.6) {
        // Keep a heading with the start of whatever follows it.
        const next = /^H/.test(el.tagName) ? el.nextElementSibling?.getBoundingClientRect() : undefined;
        solid.push([r.top, next ? Math.max(r.bottom, next.top + Math.min(next.height, 40)) : r.bottom]);
      }
      if (cs.visibility === 'hidden' || el === dom.body || over(el, r)) continue;
      box(r.left, r.top, r.width, r.height, cs.backgroundColor);
      const bw = (s: string, st: string) => (st === 'none' || st === 'hidden' ? 0 : parseFloat(s) || 0);
      const t = bw(cs.borderTopWidth, cs.borderTopStyle), b = bw(cs.borderBottomWidth, cs.borderBottomStyle), l = bw(cs.borderLeftWidth, cs.borderLeftStyle), rt = bw(cs.borderRightWidth, cs.borderRightStyle);
      if (t) box(r.left, r.top, r.width, t, cs.borderTopColor);
      if (b) box(r.left, r.bottom - b, r.width, b, cs.borderBottomColor);
      if (l) box(r.left, r.top, l, r.height, cs.borderLeftColor);
      if (rt) box(r.right - rt, r.top, rt, r.height, cs.borderRightColor);
      if (el.tagName === 'IMG' || el.tagName.toLowerCase() === 'svg') {
        const img = await grab(doc, el, setup.sealed);
        if (img && r.width && r.height) {
          items.push({ top: r.top, bottom: r.bottom, paint: (p, x, y, k) => p.drawImage(img, { x: x(r.left), y: y(r.bottom), width: r.width * k, height: r.height * k }) });
          solid.push([r.top, r.bottom]);
        }
      }
      continue;
    }
    const text = node.nodeValue ?? '', parent = node.parentElement;
    if (!parent || !text.trim() || parent.closest('svg,style,title')) continue;
    const cs = win.getComputedStyle(parent);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const size = parseFloat(cs.fontSize), c = color(cs.color);
    if (!size || !c.a) continue;
    const fam = cs.fontFamily.toLowerCase();
    const family: Family = /mono|courier|consol|menlo/.test(fam) ? 'mono' : /^["']?(times|georgia|garamond|cambria|palatino|serif)/.test(fam) ? 'serif' : 'sans';
    const rtl = cs.direction === 'rtl', bold = Number(cs.fontWeight) >= 600, italic = cs.fontStyle !== 'normal';
    const asc = ascent(`${size}px ${cs.fontFamily}`);
    const underline = cs.textDecorationLine.includes('underline'), strike = cs.textDecorationLine.includes('line-through');
    const href = parent.closest('a')?.getAttribute('href') ?? '';
    const range = dom.createRange();
    const put = (s: string, r: DOMRect, space = false) => {
      if (over(parent, r)) return;
      const str = cs.textTransform === 'uppercase' ? s.toUpperCase() : cs.textTransform === 'lowercase' ? s.toLowerCase() : s;
      const base = r.top + r.height * asc, plain = rtl && !/[\p{L}\p{N}]/u.test(str) ? str.replace(/[()[\]{}<>«»]/g, (c) => '()[]{}<>«»'['()[]{}<>«»'.indexOf(c) ^ 1]) : str;
      solid.push([r.top, r.bottom]);
      items.push({ top: r.top, bottom: r.bottom, paint: async (p, x, y, k) => {
        const key = [plain, rtl, family, bold, italic, size * k, c.hex, c.a].join('|');
        let w = words.get(key);
        if (!w) words.set(key, (w = prepareText(doc, plain, { size: size * k, family, bold, italic, color: c.hex, opacity: c.a, rtl })));
        const t = await w; if (under && rtl && !t.picture) under.among(p, x(r.left), y(base), size * k, r.width * k, () => t.draw(p, x(r.left), y(base))); else { if (!t.picture) under?.flush(); t.draw(p, x(r.left), y(base)); }
        if (under && t.picture) under.place(p, str, x(r.left), y(base), r.width * k, size * k, space);
        const rule = (v: number) => p.drawRectangle({ x: x(r.left), y: y(v), width: r.width * k, height: Math.max(0.4, (size * k) / 16), color: hexColor(c.hex) });
        if (underline) rule(base + size * 0.14);
        if (strike) rule(base - size * 0.28);
        if (setup.links && href[0] === '#' && href.length > 1) jumps.push({ page: p, rect: [x(r.left), y(r.bottom), x(r.right), y(r.top)], id: decodeURISafe(href.slice(1)) });
        if (/^(https?:|mailto:)/i.test(href)) p.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0], Rect: [x(r.left), y(r.bottom), x(r.right), y(r.top)], A: { S: 'URI', URI: PDFString.of(encodeURI(decodeURISafe(href))) } })));
      } });
    };
    for (const m of text.matchAll(/\S+/g)) {
      range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
      const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
      if (rects.length === 1) { put(m[0], rects[0], /\s/.test(text[m.index + m[0].length] ?? '')); continue; }
      // In right-to-left text, the marks beside a Latin word or a number stand on the other side of it.
      const apart = rtl && !/[^\u0020-\u024f\u2010-\u203a]/.test(m[0]);
      // A word wrapped over several lines (long URLs, Chinese text): split where the line changes.
      let from = 0, last: DOMRect | null = null;
      const chars = Array.from(m[0]);
      const at = (i: number) => m.index + chars.slice(0, i).join('').length;
      const flush = (to: number) => { if (to <= from) return; range.setStart(node!, at(from)); range.setEnd(node!, at(to)); const r = range.getClientRects()[0]; if (r) put(chars.slice(from, to).join(''), r); from = to; };
      for (let i = 0; i < chars.length; i++) {
        range.setStart(node, at(i)); range.setEnd(node, at(i + 1));
        const r = range.getClientRects()[0];
        if (r && last && (Math.abs(r.top - last.top) > 2 || (apart && Math.abs(r.left - last.right) > 1.5))) flush(i);
        if (r) last = r;
      }
      flush(chars.length);
    }
  }
  return { items, solid, forced: forced.sort((a, b) => a - b), tops, jumps };
}

const decodeURISafe = (s: string) => { try { return decodeURI(s); } catch { return s; } };

async function grab(doc: PDFDocument, el: Element, sealed?: boolean): Promise<PDFImage | null> {
  try {
    if (el.tagName === 'IMG') {
      const src = (el as HTMLImageElement).currentSrc || (el as HTMLImageElement).src;
      if (!src || (sealed && !/^data:/i.test(src))) return null;
      const blob = await (await fetch(src)).blob();
      return await (/svg/.test(blob.type) ? svgImage(doc, await blob.text(), 2) : embedAnyImage(doc, blob));
    }
    const r = el.getBoundingClientRect(), c = el.cloneNode(true) as SVGElement;
    if (c.style.position) { c.style.position = 'static'; c.style.inset = 'auto'; }
    c.setAttribute('width', String(r.width)); c.setAttribute('height', String(r.height));
    return await svgImage(doc, new XMLSerializer().serializeToString(c), 3);
  } catch {
    return null; // missing or cross-origin picture: leave its space empty
  }
}

export async function svgImage(doc: PDFDocument, svg: string, scale: number): Promise<PDFImage> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = Math.min(8000, Math.max(1, Math.round((img.naturalWidth || 300) * scale)));
    c.height = Math.min(8000, Math.max(1, Math.round((img.naturalHeight || 150) * scale)));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return await doc.embedPng(new Uint8Array(await (await canvasBlob(c, 'image/png')).arrayBuffer()));
  } finally {
    URL.revokeObjectURL(url);
  }
}
