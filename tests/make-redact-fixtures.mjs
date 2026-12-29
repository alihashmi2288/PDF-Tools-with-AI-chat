// Input files for the redaction tests. Every person, number and address here is made up.
import { PDFDocument, StandardFonts, PDFName, PDFString, PDFHexString, PDFOperator, PDFNumber, degrees, rgb } from 'pdf-lib';
import { encryptPDF } from '@pdfsmaller/pdf-encrypt';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'redact');
mkdirSync(dir, { recursive: true });
const out = async (n, d) => writeFileSync(path.join(dir, n), d instanceof PDFDocument ? await d.save({ useObjectStreams: false }) : d);
const N = PDFName.of;
const start = async (pages = 1) => {
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), t = await d.embedFont(StandardFonts.TimesRomanItalic);
  for (let i = 0; i < pages; i++) d.addPage([595, 842]);
  return { d, f, t, put: (p, s, y, size = 12, font = f, x = 60) => d.getPage(p).drawText(s, { x, y, size, font }) };
};
const annot = (d, p, o) => { const page = d.getPage(p), ref = d.context.register(d.context.obj({ Type: 'Annot', ...o })); const a = page.node.Annots(); if (a) a.push(ref); else page.node.set(N('Annots'), d.context.obj([ref])); return ref; };

{ // The name in every form it can take in ordinary text. Narrow letters before it are what pushed boxes off.
  const { d, f, t, put } = await start(3);
  put(0, 'illicit little illiquid bills: Zelda Quill, will fill it in', 760);
  put(0, 'WWWWMMMM ZELDA QUILL MMMMWWWW', 730);
  let x = 60; for (const c of 'Spaced: Zelda Quill now') { d.getPage(0).drawText(c, { x, y: 700, size: 12, font: f }); x += f.widthOfTextAtSize(c, 12); }
  x = 60; for (const c of 'ZELDA QUILL') { if (c !== ' ') d.getPage(0).drawText(c, { x, y: 670, size: 12, font: f }); x += 18; }
  put(0, 'fiffling jilted Zelda Quill jittery', 640, 22, t);
  put(0, 'The agreement was read out in full and then signed by Zelda', 600); put(0, 'Quill on Monday, in front of two witnesses.', 584);
  put(0, 'A hyphen can also break a name, as it does here with Zel-', 560); put(0, 'da Quill, near the end.', 544);
  put(1, 'Second page. Nothing private in the text here.', 760);
  annot(d, 1, { Subtype: 'Text', Rect: [300, 700, 320, 720], Contents: PDFString.of('Ask Zelda Quill about this'), T: PDFString.of('Zelda Quill') });
  annot(d, 1, { Subtype: 'Link', Rect: [60, 755, 200, 775], Border: [0, 0, 0], A: { S: 'URI', URI: PDFString.of('mailto:zelda.quill@example.com') } });
  annot(d, 1, { Subtype: 'FreeText', Rect: [300, 600, 500, 620], DA: PDFString.of('/Helv 12 Tf 0 g'), Contents: PDFString.of('Zelda Quill was here') });
  put(2, 'Third page, plain.', 760);
  await out('names.pdf', d);
}
{ // Filled form fields on two pages, with the name in the field's own name too.
  const { d, put } = await start(2), form = d.getForm();
  for (const p of [0, 1]) { put(p, `Applicant on page ${p + 1}`, 760); const x = form.createTextField(`zelda.quill.${p}`); x.setText('Zelda Quill'); x.addToPage(d.getPage(p), { x: 60, y: 700, width: 240, height: 24 }); }
  form.createCheckBox('agree').addToPage(d.getPage(0), { x: 60, y: 650, width: 14, height: 14 }); form.getCheckBox('agree').check();
  await out('form.pdf', d);
}
{ // The name everywhere a document can keep something out of sight.
  const { d, put } = await start(2);
  put(0, 'Prepared for Zelda Quill.', 760); put(1, 'Nothing private in the text here.', 760);
  d.setTitle('Zelda Quill file'); d.setAuthor('Zelda Quill'); d.setSubject('About Zelda Quill'); d.setKeywords(['Zelda Quill']);
  await d.attach(Buffer.from('Notes about Zelda Quill'), 'zelda-quill.txt', { description: 'Zelda Quill notes' });
  d.addJavaScript('hello', 'app.alert("Zelda Quill")');
  const root = d.context.nextRef(), one = d.context.nextRef();
  d.context.assign(one, d.context.obj({ Title: PDFString.of('Zelda Quill chapter'), Parent: root, Dest: [d.getPage(0).ref, 'Fit'] }));
  d.context.assign(root, d.context.obj({ Type: 'Outlines', First: one, Last: one, Count: 1 })); d.catalog.set(N('Outlines'), root);
  d.catalog.set(N('Metadata'), d.context.register(d.context.stream('<x>Zelda Quill</x>', { Type: 'Metadata', Subtype: 'XML' })));
  const p = d.getPage(1).node; p.set(N('PieceInfo'), d.context.obj({ App: { Private: PDFString.of('Zelda Quill') } })); p.set(N('AA'), d.context.obj({ O: { S: 'JavaScript', JS: PDFString.of('"Zelda Quill"') } }));
  // Alternative text written into the page itself, which readers and screen readers can still get at.
  p.addContentStream(d.context.register(d.context.stream('/Span <</ActualText (Zelda Quill)>> BDC EMC')));
  await out('hidden.pdf', d);
}
{ // Text moved outside the visible part of the page, and a layer that is switched off.
  const { d, f, put } = await start(2);
  put(0, 'Prepared for Zelda Quill.', 760); put(1, 'Cropped page.', 760);
  d.getPage(1).drawText('Zelda Quill off the page', { x: 60, y: 20, size: 12, font: f }); d.getPage(1).setCropBox(0, 100, 595, 742);
  await out('offpage.pdf', d);
  const l = await start(2); l.put(0, 'Prepared for Zelda Quill.', 760); l.put(1, 'Layered page.', 760);
  const ocg = l.d.context.register(l.d.context.obj({ Type: 'OCG', Name: PDFString.of('Private') })), pg = l.d.getPage(1);
  pg.node.normalize(); pg.node.Resources().set(N('Properties'), l.d.context.obj({ MC0: ocg }));
  pg.node.addContentStream(l.d.context.register(l.d.context.stream('/OC /MC0 BDC')));
  pg.pushOperators(); pg.contentStream = undefined; pg.drawText('Hidden layer: Zelda Quill', { x: 60, y: 600, size: 12, font: l.f });
  pg.contentStream = undefined; pg.node.addContentStream(l.d.context.register(l.d.context.stream('EMC')));
  l.d.catalog.set(N('OCProperties'), l.d.context.obj({ OCGs: [ocg], D: { OFF: [ocg], Order: [ocg] } }));
  await out('layers.pdf', l.d);
}
{ // One of everything that is marked automatically, then ordinary things that must be left alone.
  const { d, put } = await start(2);
  ['Email: zelda.quill@example.com', 'Phone: +44 20 7946 0958', 'Mobile 0300 1234567', 'Office (212) 555-0142', 'Card: 4111 1111 1111 1111', 'IBAN: GB29 NWBK 6016 1331 9268 19', 'SSN 078-05-1120', 'CNIC 42101-1234567-1',
    'Passport number: 925665416', 'Passport AB1234567', 'National Insurance: QQ 12 34 56 C', 'Account no: 12345678', 'Sort code 20-00-00', 'DOB: 12/03/1985', 'Date of birth 7 August 1991'].forEach((s, i) => put(0, s, 780 - i * 24));
  put(0, 'Account number', 380); put(0, '87654321', 364);           // the value below its label
  put(0, 'Date of birth', 330); put(0, '1978-11-30', 330, 12, undefined, 300); // the value in the next column
  ['The hearing is on 14/02/2024 at 10:30.', 'Dated 2023-11-05 and 3 March 2024.', 'The price is $1,250.00, or 12.500.000 in total.', 'Total due: 4 800.00', 'Case No. 2023-001234', 'Claim CV-2021-004567', 'Case 2:23-cv-01234-ABC',
    'Invoice 20240115', 'See pages 10 - 20 of 340.', 'Between 1999 and 2024, 12 500 units.', 'Meeting 01-02-2024 to 05-02-2024'].forEach((s, i) => put(1, s, 780 - i * 24));
  await out('patterns.pdf', d);
}
for (const turn of [90, 180, 270]) { const { d, put } = await start(1); put(0, 'fill it: Zelda Quill was here', 500, 14); d.getPage(0).setRotation(degrees(turn)); await out(`turned-${turn}.pdf`, d); }
{ const { d, f, put } = await start(1); put(0, 'Sideways text:', 780); d.getPage(0).drawText('little Zelda Quill here', { x: 300, y: 300, size: 14, font: f, rotate: degrees(90) }); await out('sideways.pdf', d); }
{ // 60 text pages with the name on each one
  const { d, put } = await start(60);
  for (let i = 0; i < 60; i++) { put(i, `Statement ${i + 1} for Zelda Quill`, 770, 18); for (let k = 0; k < 40; k++) put(i, `${k + 1}. The parties agree that clause ${k + 1} of part ${i + 1} applies in full, without exception.`, 735 - k * 16, 10); }
  await out('sixty.pdf', d);
}
{ // a signature field that has been signed
  const { d, put } = await start(1); put(0, 'Signed by Zelda Quill.', 760);
  const sig = d.context.register(d.context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached', ByteRange: [0, 10, 20, 10], Contents: PDFHexString.of('00'), Name: PDFString.of('Zelda Quill') }));
  const w = annot(d, 0, { Subtype: 'Widget', FT: 'Sig', T: PDFString.of('sig'), V: sig, Rect: [0, 0, 0, 0], F: 132 });
  d.catalog.set(N('AcroForm'), d.context.obj({ Fields: [w], SigFlags: 3 }));
  await out('signed.pdf', d);
}
{ // "Redacted" by hand: a black comment box, a black drawn box and black highlighting, each with the words still under it
  const { d, put } = await start(3);
  put(0, 'Name: Zelda Quill', 760); annot(d, 0, { Subtype: 'Square', Rect: [90, 755, 180, 775], C: [0, 0, 0], IC: [0, 0, 0] });
  put(1, 'Name: Zelda Quill', 760); d.getPage(1).drawRectangle({ x: 94, y: 755, width: 80, height: 18, color: rgb(0, 0, 0) });
  put(2, 'Name: Zelda Quill', 760); annot(d, 2, { Subtype: 'Highlight', Rect: [94, 755, 174, 773], QuadPoints: [94, 773, 174, 773, 94, 755, 174, 755], C: [0, 0, 0] });
  await out('boxed.pdf', d);
}
{ // An edited file that still holds its first version: the page was rewritten, but the old text is earlier in the file.
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', null, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  const stream = (s) => `<</Length ${s.length}>>stream\n${s}\nendstream`, at = [];
  let s = '%PDF-1.4\n';
  objs.forEach((o, i) => { at[i] = s.length; s += `${i + 1} 0 obj\n${o ?? stream('BT /F1 14 Tf 60 760 Td (First version: Zelda Quill) Tj ET')}\nendobj\n`; });
  const pad = (n) => String(n).padStart(10, '0'); let x = s.length;
  s += `xref\n0 6\n0000000000 65535 f \n${at.map((a) => `${pad(a)} 00000 n \n`).join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`;
  const first = x, now = s.length;
  s += `4 0 obj\n${stream('BT /F1 14 Tf 60 760 Td (Second version: Otto Vane) Tj ET')}\nendobj\n`; x = s.length;
  s += `xref\n4 1\n${pad(now)} 00000 n \ntrailer\n<</Size 6/Root 1 0 R/Prev ${first}>>\nstartxref\n${x}\n%%EOF\n`;
  await out('edited.pdf', Buffer.from(s, 'latin1'));
}
{ // Scans. Page 1: the name painted out in the picture, but its searchable text left behind. Page 2: a box laid over the picture. Page 3: a scan with ordinary searchable text.
  const { d, f } = await start(3), W = 595, H = 842;
  const scan = (black) => { const px = new Uint8Array(W * H).fill(255), box = (x, y, w, h) => { for (let j = y; j < y + h; j++) px.fill(0, j * W + x, j * W + x + w); }; for (let k = 0; k < 9; k++) box(97 + k * 9, H - 769, 4, 9); if (black) box(92, H - 775, 90, 22); return d.context.register(d.context.flateStream(px, { Type: 'XObject', Subtype: 'Image', Width: W, Height: H, BitsPerComponent: 8, ColorSpace: 'DeviceGray' })); };
  for (const i of [0, 1, 2]) {
    const p = d.getPage(i); p.node.setXObject(N('Scan'), scan(i === 0)); p.node.setFontDictionary(N('F'), f.ref);
    p.pushOperators(PDFOperator.of('q'), PDFOperator.of('cm', [W, 0, 0, H, 0, 0].map((n) => PDFNumber.of(n))), PDFOperator.of('Do', [N('Scan')]), PDFOperator.of('Q'));
    if (i !== 1) p.pushOperators(PDFOperator.of('BT'), PDFOperator.of('Tr', [PDFNumber.of(3)]), PDFOperator.of('Tf', [N('F'), PDFNumber.of(12)]), PDFOperator.of('Td', [PDFNumber.of(97), PDFNumber.of(760)]), PDFOperator.of('Tj', [PDFString.of('Zelda Quill')]), PDFOperator.of('ET'));
    else p.drawRectangle({ x: 94, y: 755, width: 90, height: 18, color: rgb(0, 0, 0) });
  }
  await out('scans.pdf', d);
}
{ // White words on white, and a normal dark heading bar with white words that must not be reported
  const { d, put } = await start(1), p = d.getPage(0), white = (s, y) => p.drawText(s, { x: 70, y, size: 12, color: rgb(1, 1, 1) }); white('Zelda Quill in white', 760); p.drawRectangle({ x: 60, y: 690, width: 300, height: 30, color: rgb(0.1, 0.1, 0.2) }); white('Heading on a dark bar', 700); put(0, 'An ordinary line.', 650);
  await out('white.pdf', d);
}
{ // One of every hidden detail, beside things that must stay: a link, a form entry, a bookmark and the picture itself. The photo carries a camera's notes.
  const { d, f, put } = await start(2), ctx = d.context, p = d.getPage(0);
  put(0, 'Words on the page stay.', 760); put(1, 'Second page.', 760);
  p.drawImage(await d.embedJpg(Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/4QBERXhpZgAATU0AKgAAAAgAAgEPAAIAAAAJAAAAJoKYAAIAAAAMAAAAMAAAAABaZWxkYUNhbQAAWmVsZGEgUXVpbGwA//4AFVplbGRhIFF1aWxsIGNvbW1lbnT/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAgADADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwChRRRXgH6MFQ1NUNfS5B/y8+X6nw/F3/Ln/t7/ANtCiiivpj4cKKKKACiiigAooooA/9k=', 'base64'))), { x: 60, y: 500, width: 240, height: 160 });
  d.setTitle('Zelda Quill file'); d.setAuthor('Zelda Quill'); await d.attach(new TextEncoder().encode('Zelda Quill'), 'zelda-quill.txt', { mimeType: 'text/plain' }); d.addJavaScript('hello', 'app.alert("Zelda Quill")');
  const js = { S: 'JavaScript', JS: PDFString.of('var who = "Zelda Quill"') };
  d.catalog.set(N('OpenAction'), ctx.register(ctx.obj(js))); p.node.set(N('AA'), ctx.obj({ O: js }));
  const field = d.getForm().createTextField('city'); field.setText('Lahore'); field.addToPage(p, { x: 60, y: 420, width: 200, height: 20, font: f }); field.acroField.dict.set(N('AA'), ctx.obj({ K: js }));
  annot(d, 0, { Subtype: 'Link', Rect: [60, 380, 200, 400], A: { S: 'URI', URI: PDFString.of('https://example.com/') } });
  annot(d, 1, { Subtype: 'Text', Rect: [300, 700, 320, 720], Contents: PDFString.of('Ask Zelda Quill'), T: PDFString.of('Zelda Quill') }); annot(d, 1, { Subtype: 'Highlight', Rect: [60, 755, 160, 775], QuadPoints: [60, 775, 160, 775, 60, 755, 160, 755], C: [1, 1, 0], Contents: PDFString.of('Zelda Quill') });
  const item = ctx.nextRef(), root = ctx.register(ctx.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 })); ctx.assign(item, ctx.obj({ Title: PDFString.of('Chapter one'), Parent: root, Dest: [p.ref, 'Fit'] })); d.catalog.set(N('Outlines'), root);
  await out('luggage.pdf', d);
}
await out('damaged.pdf', Buffer.from('%PDF-1.7\nthis is not really a pdf'));
{ const { d, put } = await start(1); put(0, 'Locked page for Zelda Quill', 760); await out('locked.pdf', Buffer.from(await encryptPDF(new Uint8Array(await d.save({ useObjectStreams: false })), 'letmein', { ownerPassword: 'owner', algorithm: 'AES-256' }))); }
for (let i = 1; i <= 18; i++) { const { d, put } = await start(2); put(0, `Contract ${i} between Zelda Quill and Otto Vane`, 760); put(1, `Contact zelda.quill@example.com, contract ${i}`, 760); await out(`contract-${String(i).padStart(2, '0')}.pdf`, d); }
console.log('redaction fixtures written to', dir);
