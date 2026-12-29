import { PDFDocument, rgb } from 'pdf-lib';
import { Output, pdfBlob, prepareText } from './core';

/** What a report may say about a file. It has no room for the private words, so they can't end up in it. */
export interface ReportFile { name: string; marks: { page: number; kind: string }[]; check: string }

interface Row { file: string; page: string; kind: string; count: string; check: string }
function rowsOf(files: ReportFile[]): Row[] {
  return files.flatMap((f) => {
    const by = new Map<string, { page: number; kind: string; n: number }>();
    for (const m of f.marks) { const k = `${m.page}|${m.kind}`, r = by.get(k); if (r) r.n++; else by.set(k, { page: m.page, kind: m.kind, n: 1 }); }
    const rows = [...by.values()].sort((a, b) => a.page - b.page || a.kind.localeCompare(b.kind));
    return rows.length ? rows.map((r) => ({ file: f.name, page: String(r.page + 1), kind: r.kind, count: String(r.n), check: f.check })) : [{ file: f.name, page: '', kind: '', count: '0', check: f.check }];
  });
}

const HEAD = ['File', 'Page', 'Type of detail', 'Redactions', 'Date', 'Final check'];
const day = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function reportCsv(files: ReportFile[]): Output {
  const date = day();
  // A file name starting with one of these would run as a formula when a spreadsheet opens it.
  const cell = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  const lines = [HEAD, ...rowsOf(files).map((r) => [r.file, r.page, r.kind, r.count, date, r.check])].map((l) => l.map(cell).join(','));
  return { name: `redaction-report-${date}.csv`, blob: new Blob([`\ufeff${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }) };
}

export async function reportPdf(files: ReportFile[]): Promise<Output> {
  const doc = await PDFDocument.create(), date = day(), W = 842, H = 595, M = 40, cols = [230, 40, 190, 70, 232], ink = '#14181f', soft = '#5a6270';
  doc.setTitle('Redaction report'); doc.setProducer('Mittenfold'); doc.setCreator('Mittenfold');
  let page = doc.addPage([W, H]), y = H - M;
  const line = (at: number) => page.drawLine({ start: { x: M, y: at }, end: { x: W - M, y: at }, thickness: 0.5, color: rgb(0.8, 0.82, 0.86) });
  /** Lines of text no wider than they may be, broken between words where possible. */
  const wrap = async (text: string, size: number, bold: boolean, width: number) => {
    const fits = async (t: string) => (await prepareText(doc, t, { size, bold })).width <= width, out: string[] = [];
    let cur = '';
    for (const word of text.split(/(?<=[\s_-])/)) {
      if (!cur || (await fits(cur + word.trimEnd()))) cur += word; else { out.push(cur); cur = word; }
      while (cur.length > 1 && !(await fits(cur.trimEnd()))) { let k = cur.length - 1; while (k > 1 && !(await fits(cur.slice(0, k)))) k--; out.push(cur.slice(0, k)); cur = cur.slice(k); }
    }
    return [...out, cur];
  };
  const put = async (text: string, x: number, at: number, size: number, o: { bold?: boolean; color?: string } = {}) => (await prepareText(doc, text, { size, bold: o.bold, color: o.color ?? ink })).draw(page, x, at);
  const row = async (cells: string[], bold = false) => {
    const parts = []; for (const [i, c] of cells.entries()) parts.push(await wrap(c, 9, bold, cols[i] - 10));
    const h = Math.max(...parts.map((l) => l.length)) * 12 + 8;
    if (y - h < M + 14) { page = doc.addPage([W, H]); y = H - M; if (!bold) await head(); }
    let x = M;
    for (const [i, lines] of parts.entries()) { for (const [k, t] of lines.entries()) if (t.trim()) await put(t.trimEnd(), x, y - 13 - k * 12, 9, { bold }); x += cols[i]; }
    y -= h; line(y);
  };
  const head = () => row(['File', 'Page', 'Type of detail', 'Redactions', 'Final check'], true);
  await put('Redaction report', M, y - 16, 18, { bold: true }); y -= 36;
  const n = files.reduce((a, f) => a + f.marks.length, 0);
  await put(`Date: ${date}. Files: ${files.length}. Redactions: ${n}.`, M, y, 10); y -= 16;
  await put('This is a summary of what the tool did. The removed words aren’t listed. It isn’t a certificate or proof that nothing private is left.', M, y, 9, { color: soft }); y -= 16;
  await head();
  for (const r of rowsOf(files)) await row([r.file, r.page, r.kind, r.count, r.check]);
  const all = doc.getPages();
  for (const [i, p] of all.entries()) { page = p; await put(`Page ${i + 1} of ${all.length}`, M, M - 14, 8, { color: soft }); }
  return { name: `redaction-report-${date}.pdf`, blob: pdfBlob(await doc.save()) };
}
