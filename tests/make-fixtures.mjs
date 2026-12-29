// Generates every input file the end-to-end suite needs. Run: node tests/make-fixtures.mjs
import { PDFDocument, StandardFonts, rgb, degrees, PDFName, PDFString, PDFNumber, clip, endPath, popGraphicsState, pushGraphicsState, rectangle } from 'pdf-lib';
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { encryptPDF } from '@pdfsmaller/pdf-encrypt';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell } from 'docx';
import pptxgen from 'pptxgenjs';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
mkdirSync(dir, { recursive: true });
const out = (n, b) => writeFileSync(path.join(dir, n), b);

// ---- minimal PNG writer (noise compresses badly, so it behaves like a photo) ----
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = ~0 >>> 0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
function png(w, h, px) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = px(x, y); const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const photo = png(1400, 1000, (x, y) => { const n = rnd() * 40; return [(x / 6 + n) & 255, (y / 4 + n) & 255, (120 + n) & 255]; });
out('photo.png', photo);
out('photo-tall.png', png(300, 700, (x, y) => [200, y / 3, x / 2]));

// ---- text PDF with bookmarks ----
async function textPdf(n, label = 'Report') {
  const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica), b = await d.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= n; i++) {
    const p = d.addPage([595, 842]);
    p.drawText(`${label} page ${i}`, { x: 60, y: 760, size: 24, font: b, color: rgb(.1, .2, .6) });
    ['The quarterly figures were reviewed by the finance team.', 'Revenue grew while costs held steady across all regions.', 'Contact: billing@example.com or call 555-0142.'].forEach((t, k) => p.drawText(t, { x: 60, y: 715 - k * 18, size: 12, font: f }));
    // a table, for the Excel converter
    [['Region', 'Units', 'Total'], ['North', '120', '$4,800'], ['South', '', '$3,100'], ['West', '64', '$2,560']].forEach((r, ri) => r.forEach((c, ci) => c && p.drawText(c, { x: 60 + ci * 150, y: 600 - ri * 20, size: 11, font: ri ? f : b })));
  }
  return d;
}
const doc = await textPdf(6);
{ // outline: chapters on pages 1, 3, 5
  const refs = [0, 2, 4].map(() => doc.context.nextRef()); const root = doc.context.nextRef();
  [0, 2, 4].forEach((p, i) => {
    const o = { Title: PDFString.of(`Chapter ${i + 1}`), Parent: root, Dest: [doc.getPage(p).ref, PDFName.of('Fit')] };
    if (i) o.Prev = refs[i - 1]; if (i < 2) o.Next = refs[i + 1];
    doc.context.assign(refs[i], doc.context.obj(o));
  });
  doc.context.assign(root, doc.context.obj({ Type: 'Outlines', First: refs[0], Last: refs[2], Count: PDFNumber.of(3) }));
  doc.catalog.set(PDFName.of('Outlines'), root);
}
const base = await doc.save(); out('report.pdf', base);
out('second.pdf', await (await textPdf(2, 'Appendix')).save());
{ // variant of report, for compare
  const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica); const p = d.addPage([595, 842]);
  p.drawText('Report page 1', { x: 60, y: 760, size: 24, font: f });
  p.drawText('The annual figures were reviewed by the finance team.', { x: 60, y: 715, size: 12, font: f });
  out('report-v2.pdf', await d.save());
}
{ // /Rotate 90 pages and a non-zero page origin: where naive coordinate maths breaks
  const d = await textPdf(2, 'Rotated'); d.getPages().forEach(p => p.setRotation(degrees(90))); out('rotated.pdf', await d.save());
  const o = await textPdf(1, 'Offset'); o.getPage(0).setMediaBox(100, 100, 595, 742); o.getPage(0).setCropBox(100, 100, 495, 700); out('offset.pdf', await o.save());
}
{ // Pictures among words, for PDF to Word. 1: centred, then two side by side. 2: cropped, turned, one cut into strips. 3: two columns. 4: a picture behind the words. 5: only a picture.
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), plain = (r, g, b) => d.embedPng(png(120, 80, (x, y) => (x < 60 && y < 40 ? [255, 255, 255] : [r, g, b])));
  const red = await plain(210, 30, 30), green = await plain(20, 140, 60), blue = await plain(30, 60, 200), say = (p, s, y, x = 60) => p.drawText(s, { x, y, size: 12, font: f });
  const add = () => d.addPage([595, 842]), op = (p, ...o) => p.pushOperators(...o);
  let p = add(); say(p, 'Before the red picture.', 760); p.drawImage(red, { x: 177, y: 560, width: 240, height: 160 }); say(p, 'After the red picture.', 520);
  p.drawImage(green, { x: 60, y: 380, width: 180, height: 110 }); p.drawImage(blue, { x: 300, y: 380, width: 180, height: 110 }); say(p, 'After the pair.', 340);
  p = add(); say(p, 'Before the cropped picture.', 760); op(p, pushGraphicsState(), rectangle(60, 640, 100, 80), clip(), endPath()); p.drawImage(red, { x: 60, y: 560, width: 240, height: 160 }); op(p, popGraphicsState());
  say(p, 'After the cropped picture.', 600); p.drawImage(green, { x: 260, y: 440, width: 120, height: 80, rotate: degrees(90) }); say(p, 'After the turned picture.', 400);
  for (let i = 0; i < 20; i++) p.drawImage(blue, { x: 60, y: 200 + i * 5, width: 200, height: 5 }); say(p, 'After the strips.', 160);
  p = add(); for (const [x, c] of [[60, 'Left'], [320, 'Right']]) { say(p, `${c} column, first line`, 760, x); if (c === 'Right') p.drawImage(red, { x, y: 640, width: 200, height: 100 }); say(p, `${c} column, last line`, 610, x); }
  p = add(); p.drawImage(blue, { x: 0, y: 0, width: 595, height: 842 }); say(p, 'Words over a full page picture.', 700);
  p = add(); p.drawImage(green, { x: 0, y: 0, width: 595, height: 842 });
  out('pictured.pdf', await d.save());
}
{ // scan-like: one photo per page, no text
  const d = await PDFDocument.create(); const im = await d.embedPng(photo);
  for (let i = 0; i < 2; i++) { const p = d.addPage([595, 842]); p.drawImage(im, { x: 30, y: 200, width: 535, height: 382 }); }
  out('photos.pdf', await d.save());
}
{ // form
  const d = await PDFDocument.create(); const p = d.addPage(); const f = d.getForm();
  const t = f.createTextField('name'); t.addToPage(p, { x: 50, y: 700, width: 200, height: 24 });
  const c = f.createCheckBox('agree'); c.addToPage(p, { x: 50, y: 650, width: 16, height: 16 });
  const s = f.createDropdown('team'); s.addOptions(['Red', 'Blue']); s.addToPage(p, { x: 50, y: 600, width: 120, height: 24 });
  const r = f.createRadioGroup('size'); r.addOptionToPage('S', p, { x: 50, y: 560, width: 14, height: 14 }); r.addOptionToPage('L', p, { x: 80, y: 560, width: 14, height: 14 });
  out('form.pdf', await d.save());
}
{ // page 1 links to page 2 and shares a form with it: copying page 1 alone must not bring page 2 along
  const d = await textPdf(3, 'Linked'), f = d.getForm(), [one, two] = d.getPages();
  two.drawText('HIDDEN words', { x: 60, y: 400, size: 14 });
  one.node.set(PDFName.of('Annots'), d.context.obj([d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [60, 750, 300, 790], Border: [0, 0, 0], Dest: [two.ref, 'Fit'] }))]));
  f.createTextField('person.name').addToPage(one, { x: 60, y: 300, width: 200, height: 24 });
  const id = f.createTextField('person.id'); id.setText('HIDDEN answer'); id.addToPage(two, { x: 60, y: 300, width: 200, height: 24 });
  out('linked.pdf', await d.save());
}
out('locked.pdf', Buffer.from(await encryptPDF(new Uint8Array(await (await textPdf(1, 'Secret')).save({ useObjectStreams: false })), 'letmein', { ownerPassword: 'owner', algorithm: 'AES-256' })));
out('corrupt.pdf', Buffer.from('%PDF-1.7\nthis is not really a pdf'));
out('big.pdf', await (await textPdf(120, 'Long')).save());

// ---- office and data ----
out('people.csv', 'Name,City,Score\n"Khan, Aisha",Lahore,91\nZoë Müller,Köln,88\nعلی رضا,کراچی,77\n');
out('notes.md', '# Release notes\n\nSome **bold** text and a [link](https://example.com).\n\n- first\n- second\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```\ncode()\n```\n' + '\nLong paragraph. '.repeat(200) + '\n\nlast line marker\n');
out('data.json', JSON.stringify([{ id: 1, name: 'Zoë', tags: ['a'] }, { id: 2, name: '李雷', extra: 'only here' }]));
out('page.html', '<html><head><style>h1{color:#c00}</style><script>window.__pwned=1</script></head><body><h1>Hello page</h1><img src=x onerror="window.__pwned=1"><p>Body copy</p></body></html>');
out('shape.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#0a7"/><text x="20" y="55" font-size="20" fill="#fff">Vector</text></svg>');
{ const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Item', 'Qty', 'Price'], ['Désk', 2, 199.5], ['椅子', 4, 45]]), 'Stock'); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([Array.from({ length: 14 }, (_, i) => 'Col' + i), Array.from({ length: 14 }, (_, i) => 'value ' + i)]), 'Wide'); out('stock.xlsx', XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })); }
out('letter.docx', await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph({ text: 'Offer letter', heading: HeadingLevel.HEADING_1 }), new Paragraph({ children: [new TextRun('Dear Zoë, welcome '), new TextRun({ text: 'aboard', bold: true })] }), new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph('Role')] }), new TableCell({ children: [new Paragraph('Editor')] })] })] }), ...Array.from({ length: 70 }, (_, i) => new Paragraph(`Clause ${i + 1}. The parties agree to the terms in this clause.`))] }] })));
{ const p = new pptxgen(); for (let i = 1; i <= 2; i++) { const s = p.addSlide(); s.addText(`Slide title ${i}`, { x: 1, y: .5, w: 8, h: 1, fontSize: 32 }); s.addText('Point one', { x: 1, y: 2, w: 8, h: .6 }); s.addImage({ data: 'image/png;base64,' + png(120, 80, () => [220, 40, 40]).toString('base64'), x: 6, y: 3, w: 2, h: 1.3 }); } out('deck.pptx', await p.write({ outputType: 'nodebuffer' })); }
{ const z = new JSZip(); z.file('mimetype', 'application/epub+zip', { compression: 'STORE' }); z.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="O/c.opf"/></rootfiles></container>');
  z.file('O/c.opf', '<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Little Book</dc:title><dc:creator>A. Writer</dc:creator></metadata><manifest><item id="a" href="a%20b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>');
  z.file('O/a b.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Chapter Uno</h1><p>It was a quiet morning.</p><ul><li>list entry</li></ul></body></html>'); out('book.epub', await z.generateAsync({ type: 'nodebuffer' })); }
console.log('fixtures written to', dir);
