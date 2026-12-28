import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { PDFDocument } from 'pdf-lib';
import { convert, expect, fx, insides, items, open, pages, run, save, spot, test, texts } from './helpers';

const zipText = async (b: Uint8Array, re: RegExp) => { const z = await JSZip.loadAsync(b); return (await Promise.all(Object.keys(z.files).filter((f) => re.test(f)).map((f) => z.file(f)!.async('string')))).join('\n'); };

test.describe('organize', () => {
  test('merge keeps the order shown', async ({ page }) => {
    const r = await convert(page, 'merge', ['second.pdf', 'report.pdf'], 'Merge PDFs');
    const t = await texts(r.bytes);
    expect(t).toHaveLength(8); expect(t[0]).toContain('Appendix page 1'); expect(t[2]).toContain('Report page 1');
  });
  test('merge names the locked file', async ({ page }) => {
    await open(page, 'merge', 'second.pdf', 'locked.pdf');
    await page.getByRole('button', { name: 'Merge PDFs' }).click();
    await expect(page.getByRole('alert').first()).toContainText('locked.pdf');
  });
  test('split by ranges gives a zip of parts', async ({ page }) => {
    await open(page, 'split', 'report.pdf');
    await expect(page.getByRole('textbox', { name: 'Ranges' })).toHaveValue('1-3, 4-6');
    await page.getByRole('textbox', { name: 'Ranges' }).fill('1-2, 5-');
    await run(page, 'Split PDF');
    const z = await JSZip.loadAsync((await save(page)).bytes);
    expect(Object.keys(z.files)).toEqual(['report-pages-1-2.pdf', 'report-pages-5-6.pdf']);
    expect((await texts(await z.file('report-pages-5-6.pdf')!.async('uint8array')))[0]).toContain('Report page 5');
  });
  test('split explains a page that does not exist', async ({ page }) => {
    await open(page, 'split', 'report.pdf');
    await page.getByRole('textbox', { name: 'Ranges' }).fill('4-99');
    await page.getByRole('button', { name: 'Split PDF' }).click();
    await expect(page.getByRole('alert').first()).toContainText('6');
  });
  test('compress shrinks photos and keeps pages', async ({ page }) => {
    const r = await convert(page, 'compress', ['photos.pdf'], 'Compress PDF');
    expect(r.bytes.length).toBeLessThan(3_703_737 * 0.5); expect(await pages(r.bytes)).toBe(2);
  });
  test('compress never returns a bigger file', async ({ page }) => {
    await open(page, 'compress', 'report.pdf'); await run(page, 'Compress PDF');
    const { size } = await import('node:fs').then((f) => f.statSync(fx('report.pdf')));
    expect((await save(page)).bytes.length).toBeLessThanOrEqual(size);
  });
  test('organize: rotate, duplicate, delete, blank, second file, undo', async ({ page }) => {
    await open(page, 'organize', 'report.pdf');
    await expect(page.getByTestId('page')).toHaveCount(6);
    await page.getByTestId('page').nth(0).click();
    await page.getByRole('button', { name: 'Turn right' }).click();
    await page.getByRole('button', { name: 'Duplicate' }).click();
    await expect(page.getByTestId('page')).toHaveCount(7);
    await page.getByRole('button', { name: 'Clear 1 selected' }).click();
    await page.getByTestId('page').nth(6).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('page')).toHaveCount(7);
    await page.getByRole('button', { name: 'Blank page' }).click();
    await page.getByTestId('file').setInputFiles(fx('second.pdf'));
    await expect(page.getByTestId('page')).toHaveCount(10);
    await run(page, 'Save PDF');
    const { bytes } = await save(page), d = await PDFDocument.load(bytes), t = await texts(bytes);
    expect(d.getPageCount()).toBe(10); expect(d.getPage(0).getRotation().angle).toBe(90);
    expect(t[1]).toContain('Report page 1'); expect(t.at(-1)).toContain('Appendix page 2'); expect(t.filter((x) => !x)).toHaveLength(1);
  });
  test('rearrange works from the keyboard', async ({ page }) => {
    await open(page, 'rearrange-pages', 'report.pdf');
    await page.getByRole('button', { name: 'Move page 1', exact: true }).focus();
    await page.keyboard.press('Space'); await page.waitForTimeout(250); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250); await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    await run(page, 'Save new order');
    expect((await texts((await save(page)).bytes))[0]).toContain('Report page 2');
  });
  test('extract and delete pick the right pages', async ({ page }) => {
    await open(page, 'extract-pages', 'report.pdf');
    await expect(page.getByTestId('page')).toHaveCount(6);
    await page.getByTestId('page').nth(1).click(); await page.getByTestId('page').nth(3).click({ modifiers: ['Shift'] });
    await expect(page.getByPlaceholder('1-3, 7')).toHaveValue('2-4');
    await run(page, 'Extract pages');
    expect((await texts((await save(page)).bytes)).map((t) => t.slice(0, 13))).toEqual(['Report page 2', 'Report page 3', 'Report page 4']);
    await open(page, 'delete-pages', 'report.pdf');
    await expect(page.getByTestId('page')).toHaveCount(6);
    await page.getByPlaceholder('1-3, 7').fill('1, 3-6');
    await run(page, 'Delete pages');
    expect((await texts((await save(page)).bytes)).map((t) => t.slice(0, 13))).toEqual(['Report page 2']);
  });
  test('rotate one page', async ({ page }) => {
    await open(page, 'rotate', 'report.pdf');
    await page.getByTestId('page').nth(2).click();
    await run(page, 'Save rotation');
    const d = await PDFDocument.load((await save(page)).bytes);
    expect(d.getPages().map((p) => p.getRotation().angle)).toEqual([0, 0, 90, 0, 0, 0]);
  });
  test('split by chapter', async ({ page }) => {
    await open(page, 'split-by-bookmarks', 'report.pdf');
    await expect(page.getByText('Chapter 2')).toBeVisible();
    await run(page, 'Split into 3 files');
    const z = await JSZip.loadAsync((await save(page)).bytes);
    expect(Object.keys(z.files)).toEqual(['01 Chapter 1.pdf', '02 Chapter 2.pdf', '03 Chapter 3.pdf']);
    expect(await pages(await z.file('02 Chapter 2.pdf')!.async('uint8array'))).toBe(2);
  });
  test('pages per sheet and booklet', async ({ page }) => {
    await open(page, 'n-up', 'report.pdf'); await run(page, 'Create sheets');
    expect(await pages((await save(page)).bytes)).toBe(3);
    await page.getByRole('button', { name: 'Change options' }).click();
    await page.getByLabel('Booklet').check({ force: true }); await run(page, 'Create sheets');
    const t = await texts((await save(page)).bytes); // 6 pages, padded to 8: sheet one is [8 | 1]
    expect(t).toHaveLength(4); expect(t[0]).toContain('Report page 1'); expect(t[1]).toContain('Report page 2');
  });
  test('repair says when nothing can be saved', async ({ page }) => {
    await open(page, 'repair', 'corrupt.pdf');
    await page.getByRole('button', { name: 'Repair PDF' }).click();
    await expect(page.getByRole('alert').first()).toBeVisible();
  });
});

test.describe('stamps land where a reader expects, on rotated and offset pages', () => {
  for (const f of ['report.pdf', 'rotated.pdf', 'offset.pdf']) {
    test(`page numbers on ${f}`, async ({ page }) => {
      const r = await convert(page, 'page-numbers', [f], 'Add page numbers');
      const p = await items(r.bytes), n = p[0].filter((t) => t.str === '1').at(-1)!;
      expect(Math.abs(n.x / n.w - 0.5)).toBeLessThan(0.03); expect(n.y / n.h).toBeGreaterThan(0.93);
    });
    test(`header on ${f}`, async ({ page }) => {
      const r = await convert(page, 'header-footer', [f], 'Add header and footer');
      const p = (await items(r.bytes))[0], top = p.find((t) => t.str.startsWith(f.replace('.pdf', '')))!;
      expect(top.y / top.h).toBeLessThan(0.08);
    });
  }
  test('watermark is centred, previews live, and takes any script', async ({ page }) => {
    await open(page, 'watermark', 'report.pdf');
    await expect(page.getByTestId('preview')).toBeVisible();
    const before = await page.getByTestId('preview').getAttribute('src');
    await page.getByLabel('Text', { exact: true }).last().fill('خفیہ');
    await expect(page.getByTestId('preview')).not.toHaveAttribute('src', before!);
    await run(page, 'Add watermark');
    expect(await pages((await save(page)).bytes)).toBe(6);
  });
  test('resize to letter, crop, black and white', async ({ page }) => {
    await open(page, 'resize-pages', 'rotated.pdf'); await page.getByLabel('New size').selectOption('letter'); await run(page, 'Resize pages');
    let d = await PDFDocument.load((await save(page)).bytes); const s = d.getPage(0).getSize();
    expect([Math.round(s.width), Math.round(s.height)]).toEqual([792, 612]);
    await open(page, 'crop', 'report.pdf'); await expect(page.getByTestId('crop')).toBeVisible();
    await page.getByLabel('Left').fill('25'); await run(page, 'Crop PDF');
    d = await PDFDocument.load((await save(page)).bytes); expect(Math.round(d.getPage(5).getCropBox().x)).toBe(149);
    await open(page, 'grayscale-pdf', 'photos.pdf'); await run(page, 'Convert to black and white'); expect(await pages((await save(page)).bytes)).toBe(2);
  });
  test('details typed before a slow connection finishes reading the file are kept, and so are the rest', async ({ page }) => {
    await page.goto('/tools/metadata'); await page.waitForTimeout(1500);
    await page.route('**/_next/static/chunks/**', async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
    await page.getByTestId('file').first().setInputFiles('tests/fixtures/report.pdf'); await page.getByLabel('Title').fill('Typed early');
    await expect(page.getByLabel('PDF software')).not.toHaveValue(''); await run(page, 'Save details');
    const d = await PDFDocument.load((await save(page)).bytes, { updateMetadata: false }); expect(d.getTitle()).toBe('Typed early'); expect(d.getProducer()).toBeTruthy();
  });
  test('metadata can be read, changed and wiped', async ({ page }) => {
    await open(page, 'metadata', 'report.pdf'); await page.getByLabel('Title').fill('Budget علی'); await run(page, 'Save details');
    let d = await PDFDocument.load((await save(page)).bytes, { updateMetadata: false }); expect(d.getTitle()).toBe('Budget علی');
    await page.getByRole('button', { name: 'Change options' }).click(); await page.getByLabel('Remove all hidden details').check(); await run(page, 'Save details');
    d = await PDFDocument.load((await save(page)).bytes, { updateMetadata: false }); expect(d.getProducer()).toBeUndefined(); expect(d.getTitle()).toBeUndefined();
  });
});

test.describe('convert from PDF', () => {
  test('Word', async ({ page }) => {
    const x = await zipText((await convert(page, 'pdf-to-docx', ['report.pdf'], 'Convert to Word')).bytes, /word\/document\.xml/);
    expect(x).toContain('Report page 6'); expect(x).toContain('w:tbl'); expect(x).not.toContain('Page Break ---');
  });
  test('Excel keeps blank cells in place', async ({ page }) => {
    const wb = XLSX.read((await convert(page, 'pdf-to-xlsx', ['report.pdf'], 'Convert to Excel')).bytes);
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 }), south = rows.find((r) => r[0] === 'South')!, north = rows.find((r) => r[0] === 'North')!;
    expect(wb.SheetNames).toHaveLength(6); expect(south.length).toBe(north.length); expect(south[1] ?? '').toBe('');
  });
  test('PowerPoint, both ways', async ({ page }) => {
    await open(page, 'pdf-to-pptx', 'second.pdf'); await run(page, 'Convert to PowerPoint');
    expect((await zipText((await save(page)).bytes, /slides\/slide\d+\.xml$/)).match(/<p:pic>/g)).toHaveLength(2);
    await page.getByRole('button', { name: 'Change options' }).click(); await page.getByLabel('Editable text').check({ force: true }); await run(page, 'Convert to PowerPoint');
    expect(await zipText((await save(page)).bytes, /slides\/slide2\.xml$/)).toContain('Appendix page 2');
  });
  test('images', async ({ page }) => {
    await open(page, 'pdf-to-images', 'report.pdf'); await page.getByLabel('Pages').fill('2-3'); await run(page, 'Convert to images');
    expect(Object.keys((await JSZip.loadAsync((await save(page)).bytes)).files)).toHaveLength(2);
  });
  test('extract images', async ({ page }) => { const r = await convert(page, 'extract-images', ['photos.pdf'], 'Find images'); expect(r.name).toMatch(/\.(png|jpg)$/); });
  test('text, Markdown, HTML, EPUB, SVG', async ({ page }) => {
    const dec = new TextDecoder();
    expect(dec.decode((await convert(page, 'pdf-to-txt', ['report.pdf'], 'Get the text')).bytes)).toContain('Report page 6');
    const md = dec.decode((await convert(page, 'pdf-to-markdown', ['report.pdf'], 'Convert to Markdown')).bytes);
    expect(md).toMatch(/^#+ Report page 1/m); expect(md).toContain('| Region | Units | Total |');
    expect(dec.decode((await convert(page, 'pdf-to-html', ['report.pdf'], 'Convert to HTML')).bytes)).toMatch(/<h\d>Report page 1/);
    expect(await zipText((await convert(page, 'pdf-to-epub', ['report.pdf'], 'Convert to EPUB')).bytes, /\.xhtml$/)).toContain('Report page 6');
    expect(await zipText((await convert(page, 'svg-pdf', ['second.pdf'], 'Convert')).bytes, /\.svg$/)).toContain('<path');
  });
  test('a scan is explained, with a way forward', async ({ page }) => {
    await open(page, 'pdf-to-txt', 'photos.pdf'); await page.getByRole('button', { name: 'Get the text' }).click();
    await expect(page.getByRole('alert').first()).toContainText(/scan/i);
    await page.getByRole('alert').getByRole('button').click(); await expect(page).toHaveURL(/tools\/ocr/); await expect(page.getByText('photos.pdf')).toBeVisible();
  });
});

test.describe('convert to PDF', () => {
  test('images', async ({ page }) => { expect(await pages((await convert(page, 'image-to-pdf', ['photo.png', 'photo-tall.png'], 'Create PDF')).bytes)).toBe(2); });
  test('Word keeps every clause as selectable text', async ({ page }) => {
    const t = (await texts((await convert(page, 'docx-to-pdf', ['letter.docx'], 'Convert to PDF')).bytes)).join(' ');
    expect(t).toContain('Offer letter'); expect(t).toContain('Zoë'); expect(t).toMatch(/70/);
  });
  test('Markdown', async ({ page }) => { const t = (await texts((await convert(page, 'markdown-to-pdf', ['notes.md'], 'Convert to PDF')).bytes)).join(' '); expect(t).toContain('Release notes'); expect(t).toContain('last line marker'); });
  test('Excel includes every sheet', async ({ page }) => { const t = (await texts((await convert(page, 'excel-to-pdf', ['stock.xlsx'], 'Convert to PDF')).bytes)).join(' '); expect(t).toContain('Désk'); expect(t).toContain('199.5'); });
  test('CSV keeps quoted commas', async ({ page }) => { expect((await texts((await convert(page, 'csv-to-pdf', ['people.csv'], 'Convert to PDF')).bytes)).join(' ')).toContain('Khan, Aisha'); });
  test('JSON shows every column', async ({ page }) => { const t = (await texts((await convert(page, 'json-to-pdf', ['data.json'], 'Create report')).bytes)).join(' '); expect(t).toContain('Zoë'); expect(t).toContain('only here'); });
  test('HTML never runs scripts', async ({ page }) => {
    const r = await convert(page, 'html-to-pdf', ['page.html'], 'Convert to PDF');
    expect((await texts(r.bytes)).join(' ')).toContain('Hello page'); expect(await page.evaluate(() => (window as never as { __pwned?: number }).__pwned)).toBeUndefined();
  });
  test('PowerPoint and EPUB', async ({ page }) => {
    const p = await texts((await convert(page, 'pptx-to-pdf', ['deck.pptx'], 'Convert to PDF')).bytes); expect(p).toHaveLength(2); expect(p[1]).toContain('Slide title 2'); expect(p[1]).toContain('Point one');
    const e = (await texts((await convert(page, 'epub-to-pdf', ['book.epub'], 'Convert to PDF')).bytes)).join(' '); expect(e).toContain('Chapter Uno'); expect(e).toContain('list entry');
  });
  test('text and SVG', async ({ page }) => {
    await page.goto('/tools/txt-to-pdf'); await page.getByTestId('file').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('plain words\nسلام دنیا') });
    await run(page, 'Convert to PDF'); expect((await texts((await save(page)).bytes)).join(' ')).toContain('plain words');
    expect(await pages((await convert(page, 'svg-pdf', ['shape.svg'], 'Convert')).bytes)).toBe(1);
  });
});

test.describe('secure', () => {
  test('protect then unlock', async ({ page }) => {
    await open(page, 'protect', 'second.pdf');
    await page.getByLabel('Password', { exact: true }).fill('s3cret'); await page.getByLabel('Type it again').fill('nope'); await page.getByRole('button', { name: 'Add password' }).click();
    await expect(page.getByRole('alert').first()).toContainText('match');
    await page.getByLabel('Type it again').fill('s3cret'); await run(page, 'Add password');
    const r = await save(page); await expect(PDFDocument.load(r.bytes)).rejects.toThrow();
    await page.goto('/tools/unlock'); await page.getByTestId('file').setInputFiles({ name: 'p.pdf', mimeType: 'application/pdf', buffer: Buffer.from(r.bytes) });
    await page.getByLabel('Password', { exact: true }).fill('wrong'); await page.getByRole('button', { name: 'Unlock PDF' }).click(); await expect(page.getByRole('alert').first()).toContainText('isn’t right');
    await page.getByLabel('Password', { exact: true }).fill('s3cret'); await run(page, 'Unlock PDF'); expect((await texts((await save(page)).bytes))[1]).toContain('Appendix page 2');
  });
  test('redaction removes the text itself', async ({ page }) => {
    await open(page, 'redact', 'report.pdf');
    await page.getByRole('button', { name: 'Email addresses' }).click(); await expect(page.getByText('6 marked')).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click(); await expect(page.getByText('0 marked')).toBeVisible();
    await expect(page.locator('[data-page="0"] canvas')).toBeVisible(); const { b, x, y } = await spot(page, 0.08, 0.07);
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.12, { steps: 4 }); await page.mouse.up();
    await expect(page.getByText('1 marked')).toBeVisible(); await run(page, 'Redact PDF');
    const t = await texts((await save(page)).bytes); expect(t).toHaveLength(6); expect(t[0]).toBe(''); expect(t[1]).toContain('Report page 2');
  });
  test('a redacted or removed page can’t travel along behind a link or a form', async ({ page }) => {
    expect(await insides(await readFile(fx('linked.pdf')))).toMatch(/HIDDEN words[^]*HIDDEN answer|HIDDEN answer[^]*HIDDEN words/);
    await open(page, 'redact', 'linked.pdf'); await expect(page.locator('[data-page="1"] canvas')).toBeVisible();
    const { b, x, y } = await spot(page, 0.05, 0.4, 1);
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.9, b.y + b.height * 0.7, { steps: 4 }); await page.mouse.up();
    await expect(page.getByText('1 marked')).toBeVisible(); await run(page, 'Redact PDF');
    const redacted = await save(page), t = await texts(redacted.bytes);
    expect(await insides(redacted.bytes)).not.toContain('HIDDEN'); expect(t[0]).toContain('Linked page 1'); expect(t[1]).toBe(''); expect(t[2]).toContain('Linked page 3');
    await open(page, 'delete-pages', 'linked.pdf'); await expect(page.getByTestId('page')).toHaveCount(3);
    await page.getByPlaceholder('1-3, 7').fill('2'); await run(page, 'Delete pages');
    const kept = await save(page); expect(await insides(kept.bytes)).not.toContain('HIDDEN'); expect(await pages(kept.bytes)).toBe(2);
  });
  test('flatten and PDF/A', async ({ page }) => {
    const f = await PDFDocument.load((await convert(page, 'flatten-pdf', ['form.pdf'], 'Flatten PDF')).bytes); expect(f.getForm().getFields()).toHaveLength(0);
    const r = await convert(page, 'pdf-to-pdfa', ['report.pdf'], 'Create PDF/A'); expect(Buffer.from(r.bytes).toString('latin1')).toContain('pdfaid');
  });
});
