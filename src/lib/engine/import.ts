import { PDFDocument } from 'pdf-lib';
import { Progress, UserError, baseName, embedAnyImage } from './core';
import { htmlToPdf, svgImage, PageSetup } from './html';

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const PAPER: Record<string, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008], a3: [841.89, 1190.55], a5: [419.53, 595.28] };

const openZip = async (file: Blob, what: string) => {
  const JSZip = (await import('jszip')).default;
  try { return await JSZip.loadAsync(await file.arrayBuffer()); } catch { throw new UserError(`This doesn’t look like ${what}. If it’s an older format, open it in its own app and save a new copy first.`); }
};
const mime = (p: string) => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp' })[p.split('.').pop()!.toLowerCase()];

export async function imagesToPdf(files: File[], o: { page: string; margin: number; orientation: string }, progress?: Progress) {
  const doc = await PDFDocument.create();
  for (const [i, f] of files.entries()) {
    progress?.(i / files.length, f.name);
    const img = await embedAnyImage(doc, f);
    const m = o.margin;
    if (o.page === 'fit') {
      const k = Math.min(1, 1400 / Math.max(img.width, img.height)) * 0.75;
      doc.addPage([img.width * k + m * 2, img.height * k + m * 2]).drawImage(img, { x: m, y: m, width: img.width * k, height: img.height * k });
      continue;
    }
    const [a, b] = PAPER[o.page];
    const wide = o.orientation === 'auto' ? img.width > img.height : o.orientation === 'landscape';
    const [W, H] = wide ? [b, a] : [a, b];
    const k = Math.min((W - 2 * m) / img.width, (H - 2 * m) / img.height), w = img.width * k, h = img.height * k;
    doc.addPage([W, H]).drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  }
  return doc.save();
}

export async function docxToPdf(file: File, setup: PageSetup, progress?: Progress) {
  const mammoth = (await import('mammoth')).default;
  await openZip(file, 'a Word .docx file');
  const { value } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, { styleMap: ['u => u', "br[type='page'] => hr.pb"] });
  if (!value.trim()) throw new UserError('This Word file has no content to convert.');
  return htmlToPdf(value, { css: 'body{font-family:Arial} table{width:100%} .pb{break-before:page;border:0;margin:0}', title: baseName(file.name), ...setup }, progress);
}

export async function markdownToPdf(file: File, setup: PageSetup, progress?: Progress) {
  const { marked } = await import('marked');
  return htmlToPdf(await marked.parse(await file.text(), { gfm: true }), { title: baseName(file.name), ...setup }, progress);
}

export const textToPdf = async (file: File, setup: PageSetup, mono: boolean, progress?: Progress) =>
  htmlToPdf(`<div class="t" dir="auto">${esc(await file.text())}</div>`, { css: `.t{white-space:pre-wrap;${mono ? 'font:12.5px/1.45 "Courier New",monospace' : ''}}`, title: baseName(file.name), ...setup }, progress);

function table(rows: unknown[][], header: boolean) {
  const w = Math.max(0, ...rows.map((r) => r.length));
  const tr = (r: unknown[], t: string) => `<tr>${Array.from({ length: w }, (_, i) => `<${t} dir="auto"${/^[-$€£₹(]?[\d,.]+[%)]?$/.test(String(r[i] ?? '')) ? ' class="n"' : ''}>${esc(r[i])}</${t}>`).join('')}</tr>`;
  return `<table>${header ? `<thead>${tr(rows[0], 'th')}</thead>` : ''}<tbody>${(header ? rows.slice(1) : rows).map((r) => tr(r, 'td')).join('')}</tbody></table>`;
}
const TABLE_CSS = 'body{font-size:12px;line-height:1.35} table{width:100%} td,th{padding:4px 7px;border-color:#d4d8e0} .n{text-align:right} h2{margin:0 0 10px;font-size:18px} h2.s{break-before:page}';
const orient = (cols: number, o: string, [w, h]: [number, number]) => (o === 'landscape' || (o === 'auto' && cols > 7) ? { width: h, height: w } : { width: w, height: h });

export async function sheetToPdf(file: File, o: { paper: string; orientation: string; header: boolean }, progress?: Progress) {
  let sheets: { name: string; rows: unknown[][] }[];
  if (/\.(csv|tsv|txt)$/i.test(file.name)) {
    const Papa = (await import('papaparse')).default;
    sheets = [{ name: '', rows: Papa.parse<unknown[]>((await file.text()).replace(/^\ufeff/, ''), { skipEmptyLines: 'greedy' }).data }];
  } else {
    const XLSX = await import('xlsx');
    let wb;
    try { wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true }); } catch (e) { throw new UserError(/password/i.test(String(e)) ? 'This spreadsheet is password-protected. Remove the password in Excel, then try again.' : 'This spreadsheet couldn’t be read. Try saving it again as .xlsx.'); }
    sheets = wb.SheetNames.filter((_, i) => !wb.Workbook?.Sheets?.[i]?.Hidden).map((name) => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: false, defval: '', blankrows: false }) }));
  }
  sheets = sheets.filter((s) => s.rows.length);
  if (!sheets.length) throw new UserError('There’s no data in this file to convert.');
  const cols = Math.max(...sheets.flatMap((s) => s.rows.map((r) => r.length)));
  return htmlToPdf(sheets.map((s, i) => (s.name ? `<h2 class="${i ? 's' : ''}">${esc(s.name)}</h2>` : '') + table(s.rows, o.header && s.rows.length > 1)).join(''), { css: TABLE_CSS, margin: 36, title: baseName(file.name), ...orient(cols, o.orientation, PAPER[o.paper]) }, progress);
}

export async function dataToPdf(raw: string, o: { title: string; paper: string; orientation: string }, progress?: Progress) {
  const text = raw.trim();
  if (!text) throw new UserError('Paste some JSON or XML, or choose a file.');
  let data: any;
  if (text.startsWith('<')) {
    const x = new DOMParser().parseFromString(text, 'text/xml');
    if (x.querySelector('parsererror')) throw new UserError('That XML has a syntax error, so it can’t be read. Check for unclosed tags.');
    data = xmlToData(x.documentElement);
  } else {
    try { data = JSON.parse(text); } catch (e) { throw new UserError(`That JSON has a syntax error: ${(e as Error).message}`); }
  }
  // A wrapper such as {"users":[…]} is common; the list inside is what people want to see.
  if (data && typeof data === 'object' && !Array.isArray(data)) { const v = Object.values(data); if (v.length === 1 && Array.isArray(v[0])) data = v[0]; }
  const cell = (v: any) => (v === null || v === undefined ? '' : typeof v === 'object' ? (Array.isArray(v) && v.every((i) => typeof i !== 'object') ? v.join(', ') : JSON.stringify(v)) : String(v));
  let rows: unknown[][];
  if (Array.isArray(data)) {
    if (!data.length) throw new UserError('That list is empty.');
    const keys = [...new Set(data.flatMap((r) => (r && typeof r === 'object' && !Array.isArray(r) ? Object.keys(r) : [])))];
    rows = keys.length ? [keys, ...data.map((r) => keys.map((k) => cell(r?.[k])))] : [['#', 'Value'], ...data.map((v, i) => [i + 1, cell(v)])];
  } else if (data && typeof data === 'object') rows = [['Field', 'Value'], ...Object.entries(data).map(([k, v]) => [k, cell(v)])];
  else rows = [['Value'], [cell(data)]];
  return htmlToPdf(`${o.title.trim() ? `<h1 dir="auto">${esc(o.title)}</h1>` : ''}${table(rows, true)}`, { css: TABLE_CSS, margin: 40, title: o.title, ...orient(rows[0].length, o.orientation, PAPER[o.paper]) }, progress);
}

function xmlToData(el: Element): any {
  const kids = Array.from(el.children);
  if (!kids.length && !el.attributes.length) return el.textContent?.trim() ?? '';
  const o: Record<string, any> = {};
  for (const a of Array.from(el.attributes)) o[a.name] = a.value;
  for (const k of kids) { const v = xmlToData(k); if (k.nodeName in o) { if (!Array.isArray(o[k.nodeName])) o[k.nodeName] = [o[k.nodeName]]; o[k.nodeName].push(v); } else o[k.nodeName] = v; }
  if (!kids.length && el.textContent?.trim()) o.value = el.textContent.trim();
  return o;
}

export async function svgToPdf(files: File[]) {
  const doc = await PDFDocument.create();
  for (const f of files) {
    const x = new DOMParser().parseFromString(await f.text(), 'image/svg+xml'), el = x.documentElement;
    if (el.nodeName !== 'svg') throw new UserError(`“${f.name}” isn’t a valid SVG.`);
    const vb = (el.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
    const len = (s: string | null) => (s && !s.includes('%') ? parseFloat(s) : NaN);
    const w = len(el.getAttribute('width')) || vb[2] || 595, h = len(el.getAttribute('height')) || vb[3] || 842;
    el.setAttribute('width', String(w)); el.setAttribute('height', String(h));
    const img = await svgImage(doc, new XMLSerializer().serializeToString(x), Math.max(2, Math.min(8, 3000 / Math.max(w, h))));
    const k = Math.min(1, 14000 / Math.max(w, h));
    doc.addPage([w * k, h * k]).drawImage(img, { x: 0, y: 0, width: w * k, height: h * k });
  }
  return doc.save();
}

// ---- EPUB --------------------------------------------------------------------

const resolve = (base: string, href: string) => {
  const parts = (base.split('/').slice(0, -1).join('/') + '/' + decodeURIComponent(href.split('#')[0])).split('/'), out: string[] = [];
  for (const p of parts) if (p === '..') out.pop(); else if (p && p !== '.') out.push(p);
  return out.join('/');
};

export async function epubToPdf(file: File, setup: PageSetup, progress?: Progress) {
  const zip = await openZip(file, 'an EPUB book');
  const read = (p: string) => zip.file(p)?.async('string');
  const xml = (s: string) => new DOMParser().parseFromString(s, 'text/xml');
  if (zip.file('META-INF/encryption.xml') && zip.file('META-INF/rights.xml')) throw new UserError('This book is copy-protected (DRM), so it can’t be converted.');
  const container = await read('META-INF/container.xml');
  const opfPath = container && xml(container).getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path');
  const opfText = opfPath && (await read(opfPath));
  if (!opfPath || !opfText) throw new UserError('This doesn’t look like an EPUB book.');
  const opf = xml(opfText), tag = (n: string) => Array.from(opf.getElementsByTagNameNS('*', n));
  const title = tag('title')[0]?.textContent?.trim() || baseName(file.name), author = tag('creator')[0]?.textContent?.trim() ?? '';
  const hrefs = new Map(tag('item').map((i) => [i.getAttribute('id'), resolve(opfPath, i.getAttribute('href') ?? '')]));
  let body = `<div class="cover"><h1 dir="auto">${esc(title)}</h1><p dir="auto">${esc(author)}</p></div>`;
  for (const ref of tag('itemref')) {
    const path = hrefs.get(ref.getAttribute('idref')), html = path && (await read(path));
    if (!html) continue;
    let d = new DOMParser().parseFromString(html, 'application/xhtml+xml');
    if (d.querySelector('parsererror')) d = new DOMParser().parseFromString(html, 'text/html');
    d.querySelectorAll('script,style,link').forEach((n) => n.remove());
    for (const img of Array.from(d.querySelectorAll('img,image'))) {
      const src = img.getAttribute('src') ?? img.getAttribute('xlink:href') ?? img.getAttribute('href');
      const f = src && !/^\w+:/.test(src) ? zip.file(resolve(path, src)) : null;
      if (!f) { img.remove(); continue; }
      const url = `data:${mime(f.name) ?? 'image/png'};base64,${await f.async('base64')}`;
      img.setAttribute(img.nodeName.toLowerCase() === 'img' ? 'src' : 'href', url);
      img.removeAttribute('width'); img.removeAttribute('height');
    }
    const inner = d.body ?? d.getElementsByTagName('body')[0];
    if (inner && (inner.textContent?.trim() || inner.querySelector('img,image'))) body += `<section>${inner.innerHTML}</section>`;
  }
  return htmlToPdf(body, { margin: 60, title, css: 'body{font:15px/1.6 "Times New Roman",serif} section{break-before:page} .cover{padding-top:34%;text-align:center} .cover h1{font-size:36px}', ...setup }, progress);
}

// ---- PowerPoint --------------------------------------------------------------

/** Reads slide geometry, text, pictures and tables. Charts, SmartArt and effects aren't drawn. */
export async function pptxToPdf(file: File, progress?: Progress) {
  const zip = await openZip(file, 'a PowerPoint .pptx file');
  const cache = new Map<string, Document | null>();
  const xml = async (p: string) => { if (!cache.has(p)) { const s = await zip.file(p)?.async('string'); cache.set(p, s ? new DOMParser().parseFromString(s, 'text/xml') : null); } return cache.get(p)!; };
  const kids = (e: Element | undefined | null, n: string) => (e ? Array.from(e.children).filter((c) => c.localName === n) : []);
  const kid = (e: Element | undefined | null, ...path: string[]) => path.reduce<Element | undefined>((a, n) => kids(a, n)[0], e ?? undefined);
  const deep = (e: Element | Document | null | undefined, n: string) => (e ? Array.from(e.getElementsByTagNameNS('*', n)) : []);
  const rels = async (p: string) => { const d = await xml(p.replace(/([^/]+)$/, '_rels/$1.rels')); return new Map(deep(d, 'Relationship').map((r) => [r.getAttribute('Id')!, { type: r.getAttribute('Type')!.split('/').pop()!, path: r.getAttribute('TargetMode') === 'External' ? '' : r.getAttribute('Target')!.startsWith('/') ? r.getAttribute('Target')!.slice(1) : resolve(p, r.getAttribute('Target')!) }])); };
  const root = 'ppt/presentation.xml', pres = await xml(root);
  if (!pres) throw new UserError('This doesn’t look like a PowerPoint .pptx file.');
  const px = (emu: string | null | undefined) => Number(emu ?? 0) / 9525;
  const sz = deep(pres, 'sldSz')[0], W = px(sz?.getAttribute('cx')) || 960, H = px(sz?.getAttribute('cy')) || 540;
  const pr = await rels(root);
  const slides = deep(pres, 'sldId').map((s) => pr.get(s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? s.getAttribute('r:id')!)?.path).filter(Boolean) as string[];
  if (!slides.length) throw new UserError('This presentation has no slides.');

  let html = '';
  for (const [n, path] of slides.entries()) {
    progress?.((n / slides.length) * 0.5, `Reading slide ${n + 1}`);
    const slide = await xml(path), sr = await rels(path);
    const layoutPath = [...sr.values()].find((r) => r.type === 'slideLayout')?.path, layout = layoutPath ? await xml(layoutPath) : null;
    const lr = layoutPath ? await rels(layoutPath) : new Map(), masterPath = [...lr.values()].find((r: any) => r.type === 'slideMaster')?.path, master = masterPath ? await xml(masterPath) : null;
    const mr = masterPath ? await rels(masterPath) : new Map(), theme = await xml([...mr.values()].find((r: any) => r.type === 'theme')?.path ?? 'ppt/theme/theme1.xml');
    const scheme = kid(deep(theme, 'clrScheme')[0]) ?? deep(theme, 'clrScheme')[0], map = deep(master, 'clrMap')[0];
    const paint = (e: Element | undefined): string => {
      const f = e?.localName === 'solidFill' ? e : kid(e, 'solidFill'), c = f?.children[0];
      if (!c) return '';
      if (c.localName === 'srgbClr') return `#${c.getAttribute('val')}`;
      if (c.localName === 'sysClr') return `#${c.getAttribute('lastClr') ?? '000000'}`;
      if (c.localName !== 'schemeClr') return '';
      const v = c.getAttribute('val')!, k = kid(scheme, map?.getAttribute(v) ?? v)?.children[0];
      return k ? `#${k.getAttribute('val')?.match(/^[0-9a-f]{6}$/i)?.[0] ?? k.getAttribute('lastClr') ?? '000000'}` : '';
    };
    const place = (doc: Document | null, ph: Element) => deep(doc, 'ph').find((q) => (ph.getAttribute('idx') && q.getAttribute('idx') === ph.getAttribute('idx')) || (q.getAttribute('type') ?? 'body').replace('ctrTitle', 'title') === (ph.getAttribute('type') ?? 'body').replace('ctrTitle', 'title'))?.parentElement?.parentElement?.parentElement;
    const text = (body: Element | undefined, size: number, title: boolean, inherit?: Element) => kids(body, 'p').map((p) => {
      const pp = kid(p, 'pPr'), al = pp?.getAttribute('algn') ?? kid(inherit, 'lvl1pPr')?.getAttribute('algn') ?? '', lvl = Number(pp?.getAttribute('lvl') ?? 0);
      const runs = Array.from(p.children).map((r) => {
        if (r.localName === 'br') return '<br>';
        if (r.localName !== 'r' && r.localName !== 'fld') return '';
        const rp = kid(r, 'rPr'), s = Number(rp?.getAttribute('sz') ?? 0) / 100 || size - lvl * 2, col = paint(rp);
        return `<span style="font-size:${(s * 4) / 3}px;${rp?.getAttribute('b') === '1' ? 'font-weight:700;' : ''}${rp?.getAttribute('i') === '1' ? 'font-style:italic;' : ''}${rp?.getAttribute('u') === 'sng' ? 'text-decoration:underline;' : ''}${col ? `color:${col}` : ''}">${esc(kid(r, 't')?.textContent)}</span>`;
      }).join('');
      const bullet = runs && !title && (kid(pp, 'buChar') || kid(pp, 'buAutoNum')) ? '• ' : '';
      return `<p dir="auto" style="margin:0 0 4px ${lvl * 24}px;line-height:1.2;text-align:${({ ctr: 'center', r: 'right', just: 'justify' } as Record<string, string>)[al] ?? 'start'};font-size:${(size * 4) / 3}px">${bullet}${runs || '&nbsp;'}</p>`;
    }).join('');
    const draw = async (tree: Element | undefined, r: Map<string, any>, ox = 0, oy = 0, kx = 1, ky = 1, chrome = false): Promise<string> => {
      let out = '';
      for (const e of tree ? Array.from(tree.children) : []) {
        const ph = deep(kid(e, 'nvSpPr') ?? kid(e, 'nvPicPr'), 'ph')[0];
        if (chrome && ph) continue; // layout placeholders are prompts, not content
        const from = ph ? [place(layout, ph), place(master, ph)] : [];
        const xf = kid(e, 'spPr', 'xfrm') ?? kid(e, 'grpSpPr', 'xfrm') ?? kid(e, 'xfrm') ?? from.map((q) => kid(q, 'spPr', 'xfrm')).find(Boolean);
        const off = kid(xf, 'off'), ext = kid(xf, 'ext');
        const x = ox + px(off?.getAttribute('x')) * kx, y = oy + px(off?.getAttribute('y')) * ky, w = px(ext?.getAttribute('cx')) * kx, h = px(ext?.getAttribute('cy')) * ky;
        const at = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;`;
        if (e.localName === 'grpSp') {
          const co = kid(xf, 'chOff'), ce = kid(xf, 'chExt'), gx = w / (px(ce?.getAttribute('cx')) || w || 1), gy = h / (px(ce?.getAttribute('cy')) || h || 1);
          out += await draw(e, r, x - px(co?.getAttribute('x')) * gx, y - px(co?.getAttribute('y')) * gy, gx, gy, chrome);
        } else if (e.localName === 'pic') {
          const b = deep(e, 'blip')[0], id = b?.getAttribute('r:embed'), f = id ? zip.file(r.get(id)?.path ?? '') : null;
          if (f && mime(f.name)) out += `<img style="${at}max-width:none;max-height:none" src="data:${mime(f.name)};base64,${await f.async('base64')}">`;
        } else if (e.localName === 'graphicFrame') {
          const t = deep(e, 'tbl')[0];
          if (t) out += `<table style="${at}height:auto;margin:0">${kids(t, 'tr').map((q) => `<tr>${kids(q, 'tc').map((c) => `<td>${text(kid(c, 'txBody'), 14, false)}</td>`).join('')}</tr>`).join('')}</table>`;
        } else if (e.localName === 'sp' || e.localName === 'cxnSp') {
          const type = ph?.getAttribute('type') ?? '', title = /title/i.test(type), sp = kid(e, 'spPr'), fill = paint(sp), ln = paint(kid(sp, 'ln')), body = kid(e, 'txBody'), bp = kid(body, 'bodyPr');
          if (/^(sldNum|dt|ftr)$/.test(type) && !deep(body, 't').some((t) => t.textContent?.trim())) continue;
          const lst = [kid(body, 'lstStyle'), ...from.map((q) => kid(q, 'txBody', 'lstStyle')), deep(master, title ? 'titleStyle' : 'bodyStyle')[0]].find((s) => kid(s, 'lvl1pPr', 'defRPr')?.getAttribute('sz'));
          const size = ph ? Number(kid(lst, 'lvl1pPr', 'defRPr')?.getAttribute('sz') ?? (title ? 4000 : 2000)) / 100 : 18;
          const anchor = bp?.getAttribute('anchor') ?? from.map((q) => kid(q, 'txBody', 'bodyPr')?.getAttribute('anchor')).find(Boolean);
          const round = /ellipse/.test(kid(sp, 'prstGeom')?.getAttribute('prst') ?? '') ? 'border-radius:50%;' : '';
          out += `<div style="${at}${fill ? `background:${fill};` : ''}${ln ? `border:1px solid ${ln};` : ''}${round}padding:5px 10px;display:flex;flex-direction:column;justify-content:${anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start'}">${text(body, size, title, lst)}</div>`;
        }
      }
      return out;
    };
    const bg = [slide, layout, master].map((d) => paint(deep(d, 'bgPr')[0])).find(Boolean) || '#ffffff';
    html += `<section style="position:relative;width:${W}px;height:${H}px;overflow:hidden;background:${bg};${n ? 'break-before:page' : ''}">`;
    if (master) html += await draw(deep(master, 'spTree')[0], mr, 0, 0, 1, 1, true);
    if (layout) html += await draw(deep(layout, 'spTree')[0], lr, 0, 0, 1, 1, true);
    html += (await draw(deep(slide, 'spTree')[0], sr)) + '</section>';
  }
  return htmlToPdf(html, { width: W * 0.75, height: H * 0.75, margin: 0, title: baseName(file.name), css: 'td{border-color:#999}' }, (f, l) => progress?.(0.5 + f / 2, l));
}
