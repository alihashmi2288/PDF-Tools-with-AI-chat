import { Output, Progress, UserError, baseName, breathe, canvasBlob } from './core';
import { NO_TEXT, bodySize, readText, toBlocks, toGrid } from './layout';
import { readLetters } from './letters';
import { openPdf, renderPage } from './pdfjs';

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const need = <T extends { lines: unknown[] }>(pages: T[]) => { if (!pages.some((p) => p.lines.length)) throw NO_TEXT(); return pages; };

export async function toTxt(file: File, dividers: boolean, progress?: Progress): Promise<Output> {
  const pages = need(await readText(file, {}, progress));
  const text = pages.map((p, i) => (dividers ? `--- Page ${i + 1} ---\n\n` : '') + p.lines.map((l, k) => (k && l.y - p.lines[k - 1].y > l.size * 1.9 ? '\n' : '') + l.text).join('\n')).join('\n\n');
  return { name: `${baseName(file.name)}.txt`, blob: new Blob([text], { type: 'text/plain;charset=utf-8' }) };
}

export async function toMarkdown(file: File, progress?: Progress): Promise<Output> {
  const blocks = toBlocks(need(await readText(file, { styles: true }, progress))).flat();
  const md = blocks.map((b, i) => {
    if (b.type === 'heading') return `${'#'.repeat(b.level)} ${b.text}`;
    if (b.type === 'item') return `${b.ordered ? '1.' : '-'} ${b.text}${blocks[i + 1]?.type === 'item' ? '\u0000' : ''}`;
    if (b.type === 'table') { const w = Math.max(...b.rows.map((r) => r.length)); const row = (r: string[]) => `| ${Array.from({ length: w }, (_, k) => (r[k] ?? '').replace(/\|/g, '\\|')).join(' | ')} |`; return [row(b.rows[0]), `|${' --- |'.repeat(w)}`, ...b.rows.slice(1).map(row)].join('\n'); }
    return b.bold ? `**${b.text}**` : b.text;
  }).join('\n\n').replace(/\u0000\n\n/g, '\n');
  return { name: `${baseName(file.name)}.md`, blob: new Blob([md + '\n'], { type: 'text/markdown;charset=utf-8' }) };
}

function blocksToHtml(blocks: ReturnType<typeof toBlocks>[number]): string {
  let html = '', list = '';
  for (const b of blocks) {
    const want = b.type === 'item' ? (b.ordered ? 'ol' : 'ul') : '';
    if (list !== want) { if (list) html += `</${list}>\n`; if (want) html += `<${want}>\n`; list = want; }
    if (b.type === 'heading') html += `<h${b.level}>${esc(b.text)}</h${b.level}>\n`;
    else if (b.type === 'item') html += `<li>${esc(b.text)}</li>\n`;
    else if (b.type === 'table') html += `<table>${b.rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('')}</tr>`).join('\n')}</table>\n`;
    else html += `<p${b.rtl ? ' dir="rtl"' : ''}>${b.bold ? `<strong>${esc(b.text)}</strong>` : b.italic ? `<em>${esc(b.text)}</em>` : esc(b.text)}</p>\n`;
  }
  return html + (list ? `</${list}>\n` : '');
}

export async function toHtml(file: File, progress?: Progress): Promise<Output> {
  const pages = toBlocks(need(await readText(file, { styles: true }, progress)));
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(baseName(file.name))}</title>
<style>
:root { color-scheme: light dark }
body { max-width: 44rem; margin: 3rem auto; padding: 0 1.25rem; font: 1.0625rem/1.65 system-ui, sans-serif }
h1, h2, h3 { line-height: 1.25; margin: 2em 0 .5em }
table { border-collapse: collapse; margin: 1.25em 0 } td, th { border: 1px solid #8886; padding: .4em .75em; text-align: start }
section + section { border-top: 1px solid #8884; margin-top: 3rem; padding-top: 1rem }
</style>
</head>
<body>
${pages.map((b, i) => `<section id="page-${i + 1}">\n${blocksToHtml(b)}</section>`).join('\n')}
</body>
</html>
`;
  return { name: `${baseName(file.name)}.html`, blob: new Blob([html], { type: 'text/html;charset=utf-8' }) };
}

export async function toDocx(file: File, progress?: Progress): Promise<{ output: Output; pictures: number; left: number }> {
  const d = await import('docx');
  const step = (from: number, to: number): Progress | undefined => progress && ((v, l) => progress(from + v * (to - from), l));
  const read = need(await readText(file, { styles: true }, step(0, 0.35)));
  const { picturesOn, rowsOf, spotFor } = await import('./pictures'), found = (await readLetters(file, step(0.35, 0.6))).map((p) => (p.pictures ?? []).map((q) => q.box));
  const pdf = found.some((a) => a.length) ? await openPdf(file) : null; let pictures = 0, left = 0;
  const size = Math.max(9, Math.min(14, bodySize(read)));
  const children: any[] = [], WIDE = 451, TALL = 640; // points that fit between the margins of the Word page
  for (const [p, blocks] of toBlocks(read).entries()) {
    const after: ReturnType<typeof rowsOf>[] = [], page = read[p];
    if (pdf && found[p].length) {
      progress?.(0.6 + (0.35 * p) / read.length, `Placing pictures on page ${p + 1}`);
      const sheet = await pdf.getPage(p + 1), r = await picturesOn(sheet, found[p], blocks.length > 0);
      sheet.cleanup(); left += r.behind; pictures += r.pictures.length;
      for (const row of rowsOf(r.pictures)) (after[spotFor(row.length > 1 ? { x0: row[0].x0, x1: row.at(-1)!.x1, y0: Math.min(...row.map((q) => q.y0)), y1: Math.max(...row.map((q) => q.y1)) } : row[0], blocks.map((b) => b.at))] ??= []).push(row);
      await breathe();
    }
    let fresh = p > 0; // the first thing on a page starts a new one in Word too
    const breakHere = () => { const b = fresh; fresh = false; return b; };
    const place = (i: number) => after[i]?.forEach((row) => {
      const wide = row.reduce((a, q) => a + q.x1 - q.x0, 0), k = Math.min(1, (WIDE - 6 * (row.length - 1)) / wide, TALL / Math.max(...row.map((q) => q.y1 - q.y0))), l = row[0].x0, r = page.width - row.at(-1)!.x1;
      const middle = Math.abs(l - r) < page.width * 0.08, end = !middle && l > page.width / 2;
      children.push(new d.Paragraph({
        pageBreakBefore: breakHere(), spacing: { before: 80, after: 160 }, alignment: middle ? d.AlignmentType.CENTER : end ? d.AlignmentType.RIGHT : d.AlignmentType.LEFT,
        children: row.flatMap((q, n) => [...(n ? [new d.TextRun(' ')] : []), new d.ImageRun({ type: q.type, data: q.data, transformation: { width: ((q.x1 - q.x0) * k * 96) / 72, height: ((q.y1 - q.y0) * k * 96) / 72 }, altText: { name: `Picture ${children.length + 1}-${n + 1}`, title: '', description: `Picture from page ${p + 1}` } })]),
      }));
    });
    blocks.forEach((b, i) => {
      place(i);
      const pageBreakBefore = breakHere();
      if (b.type === 'table') {
        if (pageBreakBefore) children.push(new d.Paragraph({ pageBreakBefore, children: [] }));
        const w = Math.max(...b.rows.map((r) => r.length));
        children.push(new d.Table({ width: { size: 100, type: d.WidthType.PERCENTAGE }, rows: b.rows.map((r, ri) => new d.TableRow({ children: Array.from({ length: w }, (_, k) => new d.TableCell({ margins: { top: 60, bottom: 60, left: 100, right: 100 }, children: [new d.Paragraph({ children: [new d.TextRun({ text: r[k] ?? '', bold: ri === 0 })] })] })) })) }), new d.Paragraph({ children: [] }));
      } else if (b.type === 'heading') children.push(new d.Paragraph({ pageBreakBefore, heading: [d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3][b.level - 1], children: [new d.TextRun(b.text)] }));
      else if (b.type === 'item') children.push(new d.Paragraph({ pageBreakBefore, ...(b.ordered ? { numbering: { reference: 'n', level: 0 } } : { bullet: { level: 0 } }), children: [new d.TextRun(b.text)] }));
      else children.push(new d.Paragraph({ pageBreakBefore, bidirectional: b.rtl, spacing: { after: 140 }, children: [new d.TextRun({ text: b.text, bold: b.bold, italics: b.italic, rightToLeft: b.rtl })] }));
    });
    place(blocks.length);
  }
  await pdf?.destroy();
  const doc = new d.Document({
    styles: { default: { document: { run: { size: Math.round(size * 2), font: 'Calibri' } } } },
    numbering: { config: [{ reference: 'n', levels: [{ level: 0, format: d.LevelFormat.DECIMAL, text: '%1.', style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }] },
    sections: [{ children }],
  });
  return { output: { name: `${baseName(file.name)}.docx`, blob: await d.Packer.toBlob(doc) }, pictures, left };
}

export async function toXlsx(file: File, one: boolean, progress?: Progress): Promise<Output> {
  const XLSX = await import('xlsx');
  const pages = need(await readText(file, {}, progress));
  const wb = XLSX.utils.book_new();
  // Only values that are plainly numbers become numbers: "007" and phone numbers must survive.
  const value = (s: string): string | number => {
    const m = s.match(/^\(?-?[$€£¥₹]?\s?-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?\)?$/);
    if (!m || /^0\d/.test(m[1]) || m[1].replace(/,/g, '').length > 15) return s;
    const n = Number(s.replace(/[^\d.]/g, ''));
    return /^\(.*\)$/.test(s) || s.includes('-') ? -n : n;
  };
  const all: (string | number)[][] = [];
  pages.forEach((p, i) => {
    const rows = toGrid([...p.lines].sort((a, b) => a.y - b.y).reduce<typeof p.lines>((acc, l) => {
      const last = acc.at(-1);
      if (last && Math.abs(last.y - l.y) < l.size * 0.45) acc[acc.length - 1] = { ...last, cells: [...last.cells, ...l.cells].sort((a, b) => a.x - b.x), text: `${last.text} ${l.text}` };
      else acc.push(l);
      return acc;
    }, [])).map((r) => r.map(value));
    if (!rows.length) return;
    if (one) { all.push(...rows); return; }
    addSheet(rows, `Page ${i + 1}`);
  });
  function addSheet(rows: (string | number)[][], name: string) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, k) => ({ wch: Math.min(48, Math.max(8, ...rows.filter((r) => r.length > 1).map((r) => String(r[k] ?? '').length + 2))) }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  if (one) addSheet(all, 'All pages');
  return { name: `${baseName(file.name)}.xlsx`, blob: new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) };
}

export async function toPptx(file: File, mode: string, progress?: Progress): Promise<Output> {
  const Pptx = (await import('pptxgenjs')).default;
  const pres = new Pptx();
  const pdf = await openPdf(file);
  const text = mode === 'text' ? need(await readText(file, { styles: true })) : [];
  const v1 = (await pdf.getPage(1)).getViewport({ scale: 1 });
  const W = v1.width / 72, H = v1.height / 72;
  pres.defineLayout({ name: 'PDF', width: W, height: H });
  pres.layout = 'PDF';
  for (let n = 1; n <= pdf.numPages; n++) {
    progress?.((n - 1) / pdf.numPages, `Slide ${n} of ${pdf.numPages}`);
    const page = await pdf.getPage(n), v = page.getViewport({ scale: 1 });
    const slide = pres.addSlide();
    const k = Math.min(W / (v.width / 72), H / (v.height / 72)), w = (v.width / 72) * k, h = (v.height / 72) * k, x = (W - w) / 2, y = (H - h) / 2;
    if (mode === 'text') {
      for (const l of text[n - 1].lines) for (const c of l.cells)
        slide.addText(c.text, { x: x + (c.x / 72) * k, y: y + ((l.y - l.size) / 72) * k, w: ((c.r - c.x) / 72) * k * 1.12 + 0.1, h: ((l.size * 1.25) / 72) * k, margin: 0, fontSize: Math.max(6, Math.round(l.size * k)), bold: l.bold, italic: l.italic, valign: 'middle', wrap: false, rtlMode: l.rtl });
    } else {
      const canvas = await renderPage(page, 2.2);
      slide.addImage({ data: canvas.toDataURL('image/jpeg', 0.9), x, y, w, h });
      canvas.width = 0;
    }
    page.cleanup();
    await breathe();
  }
  await pdf.destroy();
  return { name: `${baseName(file.name)}.pptx`, blob: (await pres.write({ outputType: 'blob' })) as Blob };
}

export async function toImages(file: File, o: { format: string; dpi: number; pages?: number[] }, progress?: Progress): Promise<Output[]> {
  const pdf = await openPdf(file);
  const list = o.pages?.length ? o.pages : Array.from({ length: pdf.numPages }, (_, i) => i);
  const pad = String(pdf.numPages).length;
  const out: Output[] = [];
  for (const [k, i] of list.entries()) {
    progress?.(k / list.length, `Page ${i + 1}`);
    const page = await pdf.getPage(i + 1);
    const canvas = await renderPage(page, o.dpi / 72);
    out.push({ name: `${baseName(file.name)}-page-${String(i + 1).padStart(pad, '0')}.${o.format === 'jpeg' ? 'jpg' : o.format}`, blob: await canvasBlob(canvas, `image/${o.format}`, 0.92) });
    canvas.width = 0;
    page.cleanup();
    await breathe();
  }
  await pdf.destroy();
  return out;
}

export async function extractImages(file: File, minSide: number, progress?: Progress): Promise<Output[]> {
  const pdfjs = await getOps();
  const pdf = await openPdf(file);
  const out: Output[] = [], seen = new Set<string>();
  for (let n = 1; n <= pdf.numPages; n++) {
    progress?.((n - 1) / pdf.numPages, `Page ${n} of ${pdf.numPages}`);
    const page = await pdf.getPage(n);
    const ops = await page.getOperatorList();
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (ops.fnArray[i] !== pdfjs.OPS.paintImageXObject) continue;
      const id = ops.argsArray[i][0] as string, shared = id.startsWith('g_');
      const key = shared ? id : `${n}:${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const img: any = await new Promise((res) => { const t = setTimeout(() => res(null), 8000); (shared ? page.commonObjs : page.objs).get(id, (v: unknown) => { clearTimeout(t); res(v); }); });
      if (!img || Math.min(img.width, img.height) < minSide) continue;
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d')!;
      if (img.bitmap) g.drawImage(img.bitmap, 0, 0);
      else if (img.data) {
        const d = new ImageData(img.width, img.height), s = img.data, m = d.data;
        if (img.kind === 3) m.set(s.subarray(0, m.length));
        else if (img.kind === 2) for (let p = 0, q = 0; p < m.length; p += 4) { m[p] = s[q++]; m[p + 1] = s[q++]; m[p + 2] = s[q++]; m[p + 3] = 255; }
        else { const stride = (img.width + 7) >> 3; for (let y = 0, p = 0; y < img.height; y++) for (let x = 0; x < img.width; x++, p += 4) { m[p] = m[p + 1] = m[p + 2] = (s[y * stride + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0; m[p + 3] = 255; } }
        g.putImageData(d, 0, 0);
      } else continue;
      const blob = await canvasBlob(c, 'image/png');
      c.width = 0;
      // A logo repeated on every page is one picture, not fifty.
      const hash = crypto.subtle ? [...new Uint8Array(await crypto.subtle.digest('SHA-1', await blob.arrayBuffer()))].join() : `${out.length}`;
      if (seen.has(hash)) continue;
      seen.add(hash);
      out.push({ name: `${baseName(file.name)}-image-${out.length + 1}.png`, blob });
    }
    page.cleanup();
  }
  await pdf.destroy();
  if (!out.length) throw new UserError('No pictures found in this PDF. Drawings made of lines aren’t images; use PDF to Image to save whole pages.', { label: 'PDF to Image', href: '/tools/pdf-to-images' });
  return out;
}
const getOps = async () => (await import('react-pdf')).pdfjs as any;

export async function toSvg(file: File, progress?: Progress): Promise<Output[]> {
  const { Context } = (await import('svgcanvas')) as any;
  // Without font faces pdf.js draws letters as outlines, so the SVG looks right without the fonts installed.
  const pdf = await openPdf(file, { disableFontFace: true });
  const out: Output[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    progress?.((n - 1) / pdf.numPages, `Page ${n} of ${pdf.numPages}`);
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const ctx = new Context({ width: viewport.width, height: viewport.height, document });
    ctx.canvas ??= { width: viewport.width, height: viewport.height };
    await page.render({ canvasContext: ctx, viewport }).promise;
    out.push({ name: `${baseName(file.name)}-page-${n}.svg`, blob: new Blob([ctx.getSerializedSvg(true)], { type: 'image/svg+xml' }) });
    page.cleanup();
    await breathe();
  }
  await pdf.destroy();
  return out;
}

export async function toEpub(file: File, o: { title: string; author: string }, progress?: Progress): Promise<Output> {
  const JSZip = (await import('jszip')).default;
  const blocks = toBlocks(need(await readText(file, { styles: true }, progress))).flat();
  const title = o.title.trim() || baseName(file.name), author = o.author.trim() || 'Unknown';
  const chapters: { title: string; blocks: typeof blocks }[] = [];
  for (const b of blocks) {
    if (!chapters.length || (b.type === 'heading' && b.level === 1 && chapters.at(-1)!.blocks.length > 1)) chapters.push({ title: b.type === 'heading' ? b.text : title, blocks: [] });
    chapters.at(-1)!.blocks.push(b);
  }
  const page = (t: string, body: string, ns = '') => `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"${ns}><head><title>${esc(t)}</title><link rel="stylesheet" href="s.css"/></head><body>${body}</body></html>`;
  const z = new JSZip();
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  z.file('OEBPS/s.css', 'body{line-height:1.5}table{border-collapse:collapse}td,th{border:1px solid #999;padding:.3em}');
  chapters.forEach((c, i) => z.file(`OEBPS/c${i + 1}.xhtml`, page(c.title, blocksToHtml(c.blocks))));
  z.file('OEBPS/nav.xhtml', page('Contents', `<nav epub:type="toc"><h1>Contents</h1><ol>${chapters.map((c, i) => `<li><a href="c${i + 1}.xhtml">${esc(c.title)}</a></li>`).join('')}</ol></nav>`, ' xmlns:epub="http://www.idpf.org/2007/ops"'));
  z.file('OEBPS/book.opf', `<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:${crypto.randomUUID()}</dc:identifier><dc:title>${esc(title)}</dc:title><dc:creator>${esc(author)}</dc:creator><dc:language>en</dc:language><meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="s.css" media-type="text/css"/>${chapters.map((_, i) => `<item id="c${i + 1}" href="c${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine></package>`);
  return { name: `${baseName(file.name)}.epub`, blob: await z.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE' }) };
}
