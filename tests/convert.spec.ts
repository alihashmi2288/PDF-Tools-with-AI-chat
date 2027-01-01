import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import JSZip from 'jszip';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, type PDFObject, decodePDFRawStream } from 'pdf-lib';
import { expect, fx, items, open, pages, read, run, save, test } from './helpers';

const N = PDFName.of, sample = (n: string) => path.join(__dirname, 'samples', n), alert = (page: import('@playwright/test').Page) => page.getByRole('main').getByRole('alert');
const unzip = async (b: Uint8Array) => { const z = await JSZip.loadAsync(b); return Promise.all(Object.keys(z.files).sort().map(async (name) => ({ name, bytes: await z.files[name].async('uint8array') }))); };

const fromHtml = async (page: import('@playwright/test').Page, html: string) => { await page.goto('/tools/html-to-pdf'); await page.getByTestId('file').first().setInputFiles({ name: 'book.html', mimeType: 'text/html', buffer: Buffer.from(html) }); await page.getByRole('button', { name: 'Convert to PDF', exact: true }).click(); await expect(page.getByTestId('result')).toBeVisible({ timeout: 200_000 }); return read((await save(page)).bytes); };
test('HTML to PDF: a whole book’s worth of pieces', async ({ page }) => {
  test.setTimeout(260_000);
  const many = (await fromHtml(page, `<p>${'<i>a</i> '.repeat(140_000)}</p><p>The last words.</p>`)).join(' '); expect(many).toContain('The last words.'); expect(many.match(/a/g)!.length).toBeGreaterThan(139_999);
});
test('HTML to PDF: no blank page where a chapter ends at the foot of one, unless it was asked for', async ({ page }) => {
  test.setTimeout(120_000);
  for (let h = 600; h <= 1000; h += 50) { const t = await fromHtml(page, `<div style="height:${h}px">One</div><p style="margin-bottom:400px">Two</p><div style="break-before:page">Three</div><div style="break-before:page;height:30px"></div><div style="break-before:page">Four</div>`), blank = t.map((x, i) => (x.trim() ? 0 : i)).filter(Boolean); expect(blank, `${h}: only the page left blank on purpose`).toEqual([t.findIndex((x) => x.includes('Three')) + 1]); expect(t.join(' ').replace(/\s+/g, ' ').trim()).toBe('One Two Three Four'); }
});
test('HTML to PDF: letters taller than their line are kept, on the page they belong to', async ({ page }) => {
  await page.goto('/tools/html-to-pdf'); const h = 'font-size:40px;line-height:0.5;margin:0 0 20px';
  await page.getByTestId('file').first().setInputFiles({ name: 'tall.html', mimeType: 'text/html', buffer: Buffer.from(`<!doctype html><meta charset="utf-8"><h1 style="${h}">Opening title</h1><p>First words</p><h1 style="${h};break-before:page">Second title</h1><p>Next words</p><h1 style="${h};break-before:page">会議のお知らせ third</h1><p>Last words</p>`) });
  await run(page, 'Convert to PDF');
  expect((await items((await save(page)).bytes)).map((p) => p.map((t) => t.str).join(' ').replace(/\s+/g, ' ').trim())).toEqual(['Opening title First words', 'Second title Next words', 'third Last words']);
});

const st = (d: PDFDocument, r: PDFObject) => d.context.lookup(r) as PDFRawStream;
/** The dots of the one picture on a page, worked out here from the PDF alone. */
function dots(doc: PDFDocument, n: number) {
  const x = doc.getPage(n).node.Resources()!.lookup(N('XObject'), PDFDict), s = x.lookup(x.keys()[0]) as PDFRawStream, num = (k: string) => (s.dict.lookup(N(k)) as PDFNumber).asNumber(), w = num('Width'), h = num('Height'), bits = num('BitsPerComponent'), cs = String(s.dict.get(N('ColorSpace'))), k = { '/DeviceGray': 1, '/DeviceRGB': 3, '/DeviceCMYK': 4 }[cs]!;
  const line = Math.ceil((w * k * bits) / 8), step = bits === 1 ? 1 : k, src = inflateSync(s.getContents()), o = Buffer.alloc(line * h);
  for (let y = 0; y < h; y++) for (let i = 0, f = src[y * (line + 1)]; i < line; i++) { const a = i >= step ? o[y * line + i - step] : 0, b = y ? o[(y - 1) * line + i] : 0, c = y && i >= step ? o[(y - 1) * line + i - step] : 0, p = a + b - c, [q, r, t] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]; o[y * line + i] = src[y * (line + 1) + 1 + i] + [0, a, b, (a + b) >> 1, q <= r && q <= t ? a : r <= t ? b : c][f]; }
  if (k === 4) return { w, h, bits, cs, px: o };
  const px = Buffer.alloc(w * h * 3); for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) for (let j = 0; j < 3; j++) px[(y * w + i) * 3 + j] = bits === 1 ? ((o[y * line + (i >> 3)] >> (7 - (i & 7))) & 1) * 255 : o[y * line + i * k + (k === 3 ? j : 0)];
  // Laid out the way the page shows them, following the matrix the picture is drawn with.
  const page = doc.getPage(n), pw = page.getWidth(), ph = page.getHeight(), all = page.node.Contents()!, ops = (all instanceof PDFArray ? all.asArray() : [all]).map((r) => Buffer.from(decodePDFRawStream(st(doc, r)).decode()).toString('latin1')).join('\n');
  const [a, b, c, d, e, f] = ops.match(/([-\d. ]+) cm/)![1].trim().split(' ').map(Number), side = Math.abs(b) > Math.abs(a), W = side ? h : w, H = side ? w : h, up = Buffer.alloc(px.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = (x + 0.5) / w, v = 1 - (y + 0.5) / h, X = Math.floor(((a * u + c * v + e) / pw) * W), Y = Math.floor((1 - (b * u + d * v + f) / ph) * H); px.copy(up, (Y * W + X) * 3, (y * w + x) * 3, (y * w + x) * 3 + 3); }
  return { w: W, h: H, bits, cs, px: up };
}

test.describe('TIFF to PDF', () => {
  test('every kind of packing gives the same dots another program reads', async ({ page }) => {
    test.setTimeout(150_000);
    // What Pillow and libtiff read from the same files.
    const want = JSON.parse(readFileSync(sample('tiff/expected.json'), 'utf8')) as Record<string, { w: number; h: number; sha: string }[]>, names = Object.keys(want);
    expect(names.length).toBeGreaterThan(20);
    await page.goto('/tools/tiff-to-pdf'); await page.getByTestId('file').first().setInputFiles(names.map((n) => sample(`tiff/${n}`)));
    await page.getByText('Separate PDFs', { exact: true }).click(); await run(page, 'Convert to PDF');
    const got = await unzip((await save(page)).bytes); expect(got).toHaveLength(names.length);
    for (const n of names) {
      const doc = await PDFDocument.load(got.find((g) => g.name === n.replace('.tif', '.pdf'))!.bytes); expect(doc.getPageCount(), n).toBe(want[n].length);
      for (const [i, w] of want[n].entries()) { const d = dots(doc, i); expect([d.w, d.h], n).toEqual([w.w, w.h]); expect(createHash('sha256').update(d.px).digest('hex'), `${n} page ${i + 1}`).toBe(w.sha); if (/^(mono|turned|fax)/.test(n)) expect(d.bits, n).toBe(1); if (n === 'cmyk.tif') expect(d.cs).toBe('/DeviceCMYK'); }
    }
  });

  test('real size, turned pages, and two files in one PDF', async ({ page }) => {
    await page.goto('/tools/tiff-to-pdf'); await page.getByTestId('file').first().setInputFiles(['mono-group4.tif', 'turned-6.tif', 'fax-uneven.tif'].map((n) => sample(`tiff/${n}`)));
    await run(page, 'Convert to PDF'); const { name, bytes } = await save(page), doc = await PDFDocument.load(bytes); expect(name).toBe('mono-group4.pdf');
    expect(doc.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())])).toEqual([[612, 792], [612, 792], [612, 792], [610, 808]]);
    await expect(page.getByTestId('result').getByRole('link', { name: /OCR/ }).or(page.getByTestId('result').getByRole('button', { name: /OCR/ })).first()).toBeVisible();
  });

  test('200 pages stay small', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/tools/tiff-to-pdf'); await page.getByTestId('file').first().setInputFiles(sample('tiff/fax-200-pages.tif')); await run(page, 'Convert to PDF');
    const { bytes } = await save(page); expect(await pages(bytes)).toBe(200); expect(bytes.length).toBeLessThan(200 * 6000);
  });

  test('names what it can’t read, and one bad file doesn’t stop the rest', async ({ page }) => {
    for (const [f, why] of [['zstd', 'Zstandard'], ['webp', 'WebP'], ['float', 'numbers with decimals'], ['bigtiff', 'BigTIFF'], ['cut', 'damaged']]) {
      await page.goto('/tools/tiff-to-pdf'); await page.getByTestId('file').first().setInputFiles(sample(`tiff/${f}.tif`)); await page.getByRole('button', { name: 'Convert to PDF' }).click();
      await expect(alert(page)).toContainText(why); await expect(page.getByTestId('result')).toHaveCount(0);
    }
    await page.goto('/tools/tiff-to-pdf'); await page.getByTestId('file').first().setInputFiles(['mono-raw.tif', 'zstd.tif', 'palette.tif'].map((n) => sample(`tiff/${n}`))); await run(page, 'Convert to PDF');
    await expect(page.getByTestId('result')).toContainText('zstd.tif'); expect(await pages((await save(page)).bytes)).toBe(3);
  });
});

test.describe('PDF to TIFF', () => {
  const tags = (b: Uint8Array) => { const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out: Map<number, number>[] = []; for (let at = v.getUint32(4, true); at; ) { const n = v.getUint16(at, true), t = new Map<number, number>(); for (let i = 0; i < n; i++) { const e = at + 2 + i * 12; t.set(v.getUint16(e, true), v.getUint16(e + 2, true) === 3 ? v.getUint16(e + 8, true) : v.getUint32(e + 8, true)); } out.push(t); at = v.getUint32(at + 2 + n * 12, true); } return out; };
  test('all pages in one file, then one file each, and back again', async ({ page }) => {
    await open(page, 'pdf-to-images', 'council-3.pdf'); await page.getByText('TIFF', { exact: true }).click(); await run(page, 'Convert to images');
    const one = await save(page), dirs = tags(one.bytes); expect(one.name).toBe('council-3.tif'); expect(dirs).toHaveLength(3); for (const d of dirs) expect([d.get(259), d.get(278) === d.get(257)]).toEqual([8, true]);
    await page.goto('/tools/tiff-to-pdf'); await page.getByTestId('file').first().setInputFiles({ name: 'back.tif', mimeType: 'image/tiff', buffer: Buffer.from(one.bytes) }); await run(page, 'Convert to PDF');
    const size = async (b: Uint8Array) => (await PDFDocument.load(b)).getPages().map((p) => [p.getWidth(), p.getHeight()]), a = await size(readFileSync(fx('council-3.pdf'))), b = await size((await save(page)).bytes);
    b.forEach((s, i) => s.forEach((v, k) => expect(Math.abs(v - a[i][k])).toBeLessThan(1)));
    await open(page, 'pdf-to-images', 'council-3.pdf'); await page.getByText('TIFF', { exact: true }).click(); await page.getByText('One file for each page', { exact: true }).click(); await run(page, 'Convert to images');
    expect((await unzip((await save(page)).bytes)).map((f) => f.name)).toEqual(['council-3-page-1.tif', 'council-3-page-2.tif', 'council-3-page-3.tif']);
  });
});

const outline = async (b: Uint8Array) => { const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'), d = await getDocument({ data: b.slice(), verbosity: 0 }).promise, out: string[] = []; const go = async (l: Awaited<ReturnType<typeof d.getOutline>>, pad: string) => { for (const o of l ?? []) { out.push(`${pad}${o.title}, ${(await d.getPageIndex((o.dest as [{ num: number; gen: number }])[0])) + 1}`); await go(o.items, `${pad}  `); } }; await go(await d.getOutline(), ''); return out; };
const urls = async (b: Uint8Array) => { const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'), d = await getDocument({ data: b.slice(), verbosity: 0 }).promise; return (await (await d.getPage(1)).getAnnotations()).map((a) => a.url as string); };

test.describe('Email to PDF', () => {
  const load = async (page: import('@playwright/test').Page, ...names: string[]) => { await page.goto('/tools/eml-to-pdf'); await page.getByTestId('file').first().setInputFiles(names.map((n) => sample(`mail/${n}.eml`))); };
  const words = read;

  test('shows who, when and what, in the sender’s time zone', async ({ page }) => {
    await load(page, 'plain'); await run(page, 'Convert to PDF'); const { name, bytes } = await save(page), [t] = await words(bytes); expect(name).toBe('plain.pdf');
    for (const s of ['Café menu — déjà vu', 'Zoë Müller <zoe@example.com>', 'Ali Raza <ali@example.org>, team@example.org', 'Shah, Sana <sana@example.org>', 'Tuesday, 14 January 2025, 21:05 (UTC+05:00)', 'The crème brûlée costs £4.50.', '> Quoted line two']) expect(t).toContain(s);
    expect(new Set(await urls(bytes))).toEqual(new Set(['https://example.com/menu?a=1&b=2']));
  });

  test('every common alphabet and encoding, as text that can be selected', async ({ page }) => {
    await load(page, 'urdu', 'arabic-1256', 'japanese', 'russian', 'mixed-rtl'); await run(page, 'Convert to PDF');
    const got = Object.fromEntries((await unzip((await save(page)).bytes)).map((f) => [f.name, f.bytes])), has = async (n: string, list: string[]) => { const t = (await words(got[n]))[0]; for (const s of list) expect(t, n).toContain(s); };
    await has('urdu.pdf', ['محترم علی، آپ کی درخواست منظور ہو گئی ہے۔', 'شکریہ', 'office@example.pk']); await has('arabic-1256.pdf', ['بكم في اجتماع يوم الأحد.']); await has('japanese.pdf', ['会議のお知らせ', '会議は三時です']); await has('russian.pdf', ['Привет! Встреча в пять.']); await has('mixed-rtl.pdf', ['(الاجتماع) يوم الأحد.', '12,345']);
  });

  test('a hostile email runs nothing, loads nothing, and can’t cover its sender', async ({ page, context }) => {
    // The shared test setup fails on any request to another address. This also catches ones a frame or worker makes, and ones the browser refuses.
    const calls: string[] = []; context.on('request', (r) => { if (r.url().includes('evil.example')) calls.push(r.url()); }); context.on('requestfailed', (r) => { if (r.url().includes('evil.example')) calls.push(r.url()); });
    await load(page, 'hostile'); await run(page, 'Convert to PDF'); await page.waitForTimeout(500);
    expect(calls).toEqual([]); expect(await page.evaluate(() => (window as unknown as { HACKED?: number }).HACKED)).toBeUndefined();
    await expect(page.getByTestId('result')).toContainText(/2\d items the email wanted to load from the internet.*blocked/); await expect(page.getByTestId('result')).toContainText('could run or collect something were removed');
    const { bytes } = await save(page), [t] = await items(bytes), all = t.map((i) => i.str).join(' ').replace(/\s+/g, ' ');
    expect(all).toContain('security@yourbank.example <crook@evil.example>'); expect(all).toContain('this text is safe to read'); expect(all).toContain('Saturday, 18 January 2025, 03:00 (UTC+02:00)'); expect(all).not.toContain('Your Bank'); expect(all).not.toContain('Moved up');
    expect(new Set(await urls(bytes))).toEqual(new Set(['https://evil.example/ok']));
    const inside = Buffer.from(bytes).toString('latin1'); expect(inside).not.toMatch(/\/(JavaScript|JS|Launch|OpenAction|AA)\b/);
  });

  test('pictures kept inside, attachments listed, added and saved as they are', async ({ page }) => {
    await load(page, 'invoice'); await page.getByText('Add attached PDFs').click(); await run(page, 'Convert to PDF'); await expect(page.getByTestId('result')).toContainText('locked.pdf couldn’t be added: This PDF is password-protected');
    const { bytes } = await save(page), [t] = await words(bytes); expect(await pages(bytes)).toBe(5); expect(t).toMatch(/invoice\.pdf \(\d+ KB\), receipt photo\.png/); expect(t).toContain('Total'); expect(await outline(bytes)).toEqual(['Your January invoice, 1', '  invoice.pdf, 2', '  receipt photo.png, 5']);
    await page.getByRole('button', { name: 'Change options' }).click(); await page.getByRole('button', { name: 'Save attachments as a ZIP' }).click(); await expect(page.getByTestId('result')).toContainText('4 attachments saved'); const z = await unzip((await save(page)).bytes);
    // No folders to climb out of, and no hidden mark that makes a program look like a document.
    expect(z.map((f) => f.name)).toEqual(['_.._setupfdp.exe', 'invoice.pdf', 'locked.pdf', 'receipt photo.png']); expect(createHash('sha256').update(z[1].bytes).digest('hex')).toBe('19f52406e1040b25053989ad8891f6dd34d053230e6e385878b40103ae0d1236'); // what Python's own email reader takes out of the same message
  });

  test('many emails in one PDF, by date, with bookmarks', async ({ page }) => {
    await load(page, 'long', 'forwarded', 'not-an-email', 'invoice', 'arabic-1256'); await page.getByText('One PDF, by date', { exact: true }).click(); await run(page, 'Convert to PDF'); await expect(page.getByTestId('result')).toContainText('not-an-email.eml');
    const { name, bytes } = await save(page), n = await pages(bytes), t = await words(bytes); expect(name).toBe('emails.pdf'); expect(await outline(bytes)).toEqual(['اجتماع, 1', 'Your January invoice, 2', 'Long report, 3', `No subject, ${n}`]);
    for (const i of [1, 1000, 2000]) expect(t.filter((x) => x.includes(`Line ${i} of the report`))).toHaveLength(1); expect(t[n - 1]).toContain('Wednesday, 1 January 2025, 12:00 (UTC)'); expect(t[n - 1]).toContain('Words from the first person.');
  });

  test('says why when it can’t', async ({ page }) => {
    for (const [n, why] of [['not-an-email', 'doesn’t look like an email'], ['really-msg', 'Outlook MSG file']]) { await load(page, n); await page.getByRole('button', { name: 'Convert to PDF' }).click(); await expect(alert(page)).toContainText(why); }
    await page.goto('/tools/eml-to-pdf'); await page.getByTestId('file').first().setInputFiles({ name: 'mail.msg', mimeType: 'application/vnd.ms-outlook', buffer: Buffer.from('x') }); await expect(alert(page)).toContainText('choose Save as or Download, then EML');
    await load(page, 'encrypted'); await run(page, 'Convert to PDF'); expect((await words((await save(page)).bytes))[0]).toContain('The message is encrypted');
  });
});

const office = (n: string) => fx(`office/${n}`), real = (n: string) => sample(`office/${n}`);
const on = async (b: Uint8Array, n: number) => (await items(b))[n - 1];
/** Opens the tool, converts the files, and checks that nothing outside this site was asked for. */
async function convert(page: import('@playwright/test').Page, slug: string, files: string[]) {
  const out: string[] = [], home = new URL(test.info().project.use.baseURL!).origin; // Vercel's toolbar is only on previews, as in helpers.ts
  page.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== home && !(process.env.PW_STATE && u.origin === 'https://vercel.live')) out.push(r.url()); });
  await page.goto(`/tools/${slug}`); await page.getByTestId('file').first().setInputFiles(files); await run(page, 'Convert to PDF');
  const got = await save(page); expect(out).toEqual([]); expect(await page.evaluate(() => (window as unknown as { HACKED?: number }).HACKED)).toBeUndefined(); return { ...got, text: await read(got.bytes), size: (await PDFDocument.load(got.bytes)).getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]) };
}
async function refuses(page: import('@playwright/test').Page, slug: string, list: [string, string | RegExp][]) {
  for (const [f, why] of list) { await page.goto(`/tools/${slug}`); await page.getByTestId('file').first().setInputFiles(office(f)); await page.getByRole('button', { name: 'Convert to PDF' }).click(); await expect(alert(page), f).toContainText(why); await expect(page.getByTestId('result')).toHaveCount(0); }
}
const WORD = ['Quarterly report', 'Plain words, then bold, italic, underlined, struck out, red words and large ones', 'café, naïve, Łódź, αβγ, Привет', 'This line is centred.', 'our report page', 'First bullet', 'A bullet below it', '2. Second step', 'Item Count Price', 'Apples 12 3.40', 'Total 5.50', 'The words of the footnote.', 'Back to English on the last line.', 'محترم علی'];

test.describe('RTF to PDF', () => {
  test('a file from Word keeps its words, page size, link and picture', async ({ page }) => {
    const r = await convert(page, 'rtf-to-pdf', [real('word.rtf')]), all = r.text.join(' ');
    expect(r.name).toBe('word.pdf'); expect(r.size).toEqual([[595, 842], [595, 842]]); for (const w of WORD) expect(all).toContain(w);
    expect(r.text[1]).toMatch(/^Second page/); expect([...new Set(await urls(r.bytes))]).toEqual(['https://example.com/report?a=1']); expect(Buffer.from(r.bytes).includes('/Subtype /Image')).toBe(true);
    await expect(page.getByTestId('result')).toContainText('headers and footers were left out');
  });
  test('files the way WordPad, TextEdit and LibreOffice save them', async ({ page }) => {
    test.setTimeout(90_000);
    const a = await convert(page, 'rtf-to-pdf', [office('wordpad.rtf')]); for (const w of ['Café costs five dollars, red.', '• First point', '• Second point', 'مرحبا بكم', 'Braces { } and slash \\ stay.']) expect(a.text[0]).toContain(w); expect([...new Set(await urls(a.bytes))]).toEqual(['https://example.com/a']); await expect(page.getByTestId('result')).toContainText('Windows drawing format');
    const b = await convert(page, 'rtf-to-pdf', [office('textedit.rtf')]); for (const w of ['Plain line with a “quote” and an em—dash.', 'Centred green title', '• Bulleted مرحبا and 😀']) expect(b.text[0]).toContain(w);
    const line = (await on(b.bytes, 1)).filter((i) => /Centred|title/.test(i.str)), left = Math.min(...line.map((i) => i.x)); expect(left).toBeGreaterThan(150);
    const c = await convert(page, 'rtf-to-pdf', [office('writer.rtf')]); expect(c.size).toEqual([[842, 595], [842, 595]]); expect(c.text[0]).toContain('Привет and text2.'); expect(c.text[0]).toContain('Name Größe Note Ali 12 ok After the table.'); expect(c.text[1]).toContain('Next page. unicode way ż');
    for (const w of ['hidden words', 'gone words', 'Never show this', 'ansi way']) expect(c.text.join(' ')).not.toContain(w);
  });
  test('200 pages, and a choice of paper', async ({ page }) => {
    test.setTimeout(120_000);
    const r = await convert(page, 'rtf-to-pdf', [office('two-hundred.rtf')]); expect(r.text).toHaveLength(200); expect(r.text[0]).toBe('Sheet 1 of the long file.'); expect(r.text[199]).toBe('Sheet 200 of the long file.');
    await page.goto('/tools/rtf-to-pdf'); await page.getByTestId('file').first().setInputFiles(real('word.rtf')); await page.getByText('Letter', { exact: true }).click(); await run(page, 'Convert to PDF');
    expect((await PDFDocument.load((await save(page)).bytes)).getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  });
  test('damaged files get a reason, and don’t stop the others', async ({ page }) => {
    await refuses(page, 'rtf-to-pdf', [['not.rtf', 'doesn’t look like an RTF'], ['empty.rtf', 'no text or pictures'], ['deep.rtf', 'damaged']]);
    const r = await convert(page, 'rtf-to-pdf', [office('not.rtf'), office('cut.rtf')]); expect(r.text[0]).toContain('The start is here and then the file sto'); await expect(page.getByTestId('result')).toContainText('not.rtf');
  });
});

test.describe('ODT to PDF', () => {
  test('a file from Word keeps its words, header, page numbers, link and bookmarks', async ({ page }) => {
    const r = await convert(page, 'odt-to-pdf', [real('word.odt')]), all = r.text.join(' ');
    expect(r.size).toEqual([[595, 842], [595, 842]]); for (const w of WORD) expect(all).toContain(w); expect(r.text.every((t) => t.includes('Header words'))).toBe(true); expect(r.text[1]).toContain('Second page');
    expect([...new Set(await urls(r.bytes))]).toEqual(['https://example.com/report?a=1']); expect(await outline(r.bytes)).toEqual(['Quarterly report, 1', '  Where things sit, 1', '  Second page, 2']);
    // The page number sits where Word itself puts it when it makes a PDF.
    for (const n of [1, 2]) { const at = (await on(r.bytes, n)).filter((i) => i.str.trim() === String(n)).find((i) => i.y > 750); expect(at, `page ${n}`).toBeTruthy(); const theirs = (await on(new Uint8Array(readFileSync(real('word.pdf'))), n)).filter((i) => i.str.trim() === String(n)).find((i) => i.y > 750)!; expect(Math.abs(at!.x - theirs.x)).toBeLessThan(6); }
  });
  test('Urdu reads in the same order as in Word’s own PDF', async ({ page }) => {
    const r = await convert(page, 'odt-to-pdf', [real('word.odt')]), { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const order = async (b: Uint8Array) => (await (await (await getDocument({ data: b.slice(), verbosity: 0 }).promise).getPage(2)).getTextContent()).items.flatMap((i) => ('str' in i && /[\u0600-\u06ff]|^12$/.test(i.str) ? [i.str] : []));
    const mine = await order(r.bytes); expect(mine.length).toBeGreaterThan(8); expect(mine).toEqual(await order(new Uint8Array(readFileSync(real('word.pdf')))));
  });
  test('a LibreOffice file: contents, numbered headings, lists, table, notes and footer', async ({ page }) => {
    const r = await convert(page, 'odt-to-pdf', [office('writer.odt')]), all = r.text.join(' '); expect(r.text).toHaveLength(3);
    for (const w of ['1. Beginning', '2.1 A part', '1. One a) One a b) One b 2. Two', '3. Three', 'Wide head Left Right', 'Note words.', 'یہ اردو کا جملہ ہے', '<script>window.HACKED=1</script>']) expect(all).toContain(w);
    for (const w of ['secret', 'Deleted words', 'Comment words']) expect(all).not.toContain(w);
    expect(r.text[0]).toContain('First top'); expect(r.text[0]).not.toContain('Top words'); expect(r.text[1]).toContain('Top words'); r.text.forEach((t, i) => expect(t).toMatch(new RegExp(`Left foot Page ${i + 1} of 3 Right foot`)));
    expect(await outline(r.bytes)).toEqual(['1. Beginning, 1', '2. Middle, 1', '  2.1 A part, 1']); await expect(page.getByTestId('result')).toContainText('kept on the internet'); await expect(page.getByTestId('result')).toContainText('can’t be shown here');
  });
  test('200 pages with headers and footers', async ({ page }) => {
    test.setTimeout(150_000);
    const r = await convert(page, 'odt-to-pdf', [office('two-hundred.odt')]); expect(r.text).toHaveLength(200); expect(r.text[199]).toContain('Leaf 200 here.'); expect(r.text[199]).toContain('Page 200 of 200');
  });
  test('locked, wrong, damaged, empty and dangerous files are refused', async ({ page }) => {
    test.setTimeout(90_000);
    await refuses(page, 'odt-to-pdf', [['locked.odt', 'password-protected'], ['sheet.odt', 'Excel to PDF'], ['no-content.odt', 'doesn’t look like'], ['empty.odt', 'empty'], ['broken.odt', 'damaged'], ['bad-xml.odt', 'damaged'], ['bomb.odt', 'unpacks to far more'], ['entities.odt', 'unsafe']]);
    const r = await convert(page, 'odt-to-pdf', [office('locked.odt'), real('word.odt')]); expect(r.text[0]).toContain('Quarterly report'); await expect(page.getByTestId('result')).toContainText('locked.odt');
  });
});

test.describe('ODP to PDF', () => {
  test('slides from PowerPoint: one page each, same size, everything in place', async ({ page }) => {
    const r = await convert(page, 'odp-to-pdf', [real('slides.odp')]); expect(r.size).toEqual([[960, 540], [960, 540], [960, 540], [960, 540]]);
    expect(r.text[0]).toBe('Plans for spring A short made-up talk'); expect(r.text[1]).toContain('• Plant the beds • Order the seeds • From two shops • Water every day'); expect(r.text[2]).toContain('Loose words with é and Ł, Привет'); expect(r.text[2]).toContain('محترم علی'); expect(r.text[3]).toBe('A table Item Count Price Apples 12 3.40 Pears 7 2.10');
    // Words sit within a few points of where PowerPoint's own PDF has them.
    const spot = async (b: Uint8Array, n: number, w: string) => (await on(b, n)).find((i) => i.str.includes(w))!, ours = r.bytes, theirs = new Uint8Array(readFileSync(real('slides.pdf')));
    for (const [n, w] of [[2, 'What'], [2, 'Plant'], [2, 'Water'], [3, 'Loose'], [4, 'Apples'], [4, 'Pears']] as const) { const a = await spot(ours, n, w), b = await spot(theirs, n, w); expect(Math.abs(a.x - b.x), w).toBeLessThan(6); expect(Math.abs(a.y - b.y), w).toBeLessThan(14); }
  });
  test('LibreOffice slides: long lists shrink, hidden slides and notes stay out', async ({ page }) => {
    const r = await convert(page, 'odp-to-pdf', [office('impress.odp')]), all = r.text.join(' '); expect(r.text).toHaveLength(3); expect(r.text[0]).toContain('Point 12 of twelve');
    const low = (await on(r.bytes, 1)).filter((i) => /twelve/.test(i.str)).map((i) => i.y); expect(low).toHaveLength(12); expect(Math.max(...low)).toBeLessThan((446 * 13.1) / 15.75);
    for (const w of ['Hidden slide', 'Speaker words', 'Click to edit']) expect(all).not.toContain(w); await expect(page.getByTestId('result')).toContainText('plain boxes'); await expect(page.getByTestId('result')).toContainText('kept on the internet');
  });
  test('a text document is sent to the right tool', async ({ page }) => { await page.goto('/tools/odp-to-pdf'); await page.getByTestId('file').first().setInputFiles({ name: 'words.odp', mimeType: '', buffer: readFileSync(real('word.odt')) }); await page.getByRole('button', { name: 'Convert to PDF' }).click(); await expect(alert(page)).toContainText('Use ODT to PDF'); });
});
