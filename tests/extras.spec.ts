import type { Page, Route } from '@playwright/test';
import JSZip from 'jszip';
import { PDFDocument, PDFName } from 'pdf-lib';
import * as XLSX from 'xlsx';
import { expect, fx, insides, open, run, save, test, texts } from './helpers';

test.describe('remove all hidden details', () => {
  test('takes out every kind, says what it was, and leaves the rest', async ({ page }) => {
    await open(page, 'metadata', 'redact/luggage.pdf'); await run(page, 'Remove all hidden details'); const list = page.getByTestId('result');
    for (const t of ['What was found and removed', 'Title: Zelda Quill file', 'Author: Zelda Quill', '2 comments or markings', 'Attached file: zelda-quill.txt', 'script', 'Camera or editing details inside 1 picture']) await expect(list).toContainText(t);
    const { bytes } = await save(page), d = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(await insides(bytes)).not.toMatch(/Zelda|JavaScript/);
    expect(d.getForm().getTextField('city').getText()).toBe('Lahore'); expect(d.getPage(0).node.Annots()!.size()).toBe(2); expect(d.catalog.has(PDFName.of('Outlines'))).toBe(true);
    expect((await texts(bytes))[0]).toContain('Words on the page stay.'); expect(d.context.enumerateIndirectObjects().filter(([, o]) => String((o as { dict?: unknown }).dict ?? '').includes('/Image')).length).toBe(1);
  });
  test('says so when there is nothing to remove', async ({ page }) => {
    await open(page, 'metadata', 'redact/luggage.pdf'); await run(page, 'Remove all hidden details'); const { bytes } = await save(page);
    await page.goto('/tools/metadata'); await page.getByTestId('file').first().setInputFiles({ name: 'clean.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes) }); await run(page, 'Remove all hidden details');
    await expect(page.getByTestId('result')).toContainText('There were no hidden details to remove.'); await expect(page.getByText('What was found and removed')).toHaveCount(0);
  });
});

test.describe('compress to a size', () => {
  const size = async (page: Page, label: string, own?: number) => { await page.getByText('File size', { exact: true }).click(); await page.getByLabel('No bigger than').selectOption({ label }); if (own) await page.getByLabel('Size in KB').fill(String(own)); await run(page, 'Compress PDF'); };
  for (const [label, most, own] of [['2 MB', 2_000_000], ['1 MB', 1_000_000], ['Another size', 700_000, 700]] as [string, number, number?][]) test(`fits ${label}`, async ({ page }) => {
    await open(page, 'compress', 'photos.pdf'); await size(page, label, own); const { bytes } = await save(page);
    expect(bytes.length).toBeLessThanOrEqual(most); expect(bytes.length).toBeGreaterThan(most * 0.35); expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
  });
  test('a size out of reach gives the smallest readable file and the reason', async ({ page }) => {
    await open(page, 'compress', 'photos.pdf'); await size(page, 'Another size', 20); await expect(page.getByTestId('result')).toContainText('can’t get down to 20 KB. The smallest readable version is'); await expect(page.getByTestId('result')).toContainText('too blurred to read');
    const { bytes } = await save(page); expect(bytes.length).toBeLessThan(700_000); expect(bytes.length).toBeGreaterThan(20_000);
  });
  test('a file that is mostly text says why, and one already small enough is untouched', async ({ page }) => {
    await open(page, 'compress', 'redact/sixty.pdf'); await size(page, 'Another size', 10); await expect(page.getByTestId('result')).toContainText('text, fonts and drawings');
    await open(page, 'compress', 'report.pdf'); await size(page, '200 KB'); await expect(page.getByTestId('result')).toContainText('Already under 200 KB, so nothing was changed.');
  });
});

test('Word keeps pictures between the same words, as they looked', async ({ page }) => {
  await open(page, 'pdf-to-docx', 'pictured.pdf'); await run(page, 'Convert to Word'); await expect(page.getByTestId('result')).toContainText('with 8 pictures'); await expect(page.getByTestId('result')).toContainText('The full-page picture behind the text on 1 page was left out.');
  const z = await JSZip.loadAsync((await save(page)).bytes), xml = await z.file('word/document.xml')!.async('string'), rels = await z.file('word/_rels/document.xml.rels')!.async('string');
  const order = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>|<a:blip r:embed="([^"]+)"|<wp:extent cx="(\d+)" cy="(\d+)"/g)].filter((m) => (m[1] ?? 'x').trim()).map((m) => m[1] ?? (m[2] ? 'PICTURE' : `${Math.round(Number(m[3]) / 12700)}x${Math.round(Number(m[4]) / 12700)}`));
  const at = (a: number[], b: string) => { const [w, h] = b.split('x').map(Number); expect(Math.abs(w - a[0]), b).toBeLessThan(3); expect(Math.abs(h - a[1]), b).toBeLessThan(3); };
  expect(order.filter((x) => !/^\d+x\d+$/.test(x))).toEqual(['Before the red picture.', 'PICTURE', 'After the red picture.', 'PICTURE', 'PICTURE', 'After the pair.', 'Before the cropped picture.', 'PICTURE', 'After the cropped picture.', 'PICTURE', 'After the turned picture.', 'PICTURE', 'After the strips.', 'Left column, first line', 'Left column, last line', 'Right column, first line', 'PICTURE', 'Right column, last line', 'Words over a full page picture.', 'PICTURE']);
  const sizes = order.filter((x) => /^\d+x\d+$/.test(x)); [[240, 160], [180, 110], [180, 110], [100, 80], [80, 120], [200, 100], [200, 100]].forEach((s, i) => at(s, sizes[i])); expect(sizes).toHaveLength(8);
  for (const [, id] of xml.matchAll(/<a:blip r:embed="([^"]+)"/g)) { const file = rels.match(new RegExp(`Id="${id}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${id}"`))![1]; expect((await z.file(`word/${file}`)!.async('uint8array')).length).toBeGreaterThan(100); }
});

test.describe('many invoices', () => {
  const reply = (n: number, more = {}) => ({ vendor: `Maker ${n}`, vendorTaxId: '', customer: 'Us', number: `INV-${n}`, date: '2026-01-02', due: '', currency: 'USD', items: [{ description: `Part ${n}`, quantity: 2, unitPrice: 10, total: 20 }, { description: 'Work', quantity: 1, unitPrice: 5, total: 5 }], subtotal: 25, tax: 3, discount: 0, shipping: 0, total: 28, ...more });
  const answer = async (page: Page, fn: (r: Route, n: number) => unknown) => { let n = 0; await page.route('**/api/ai/extract-invoice', (r) => fn(r, ++n)); return () => n; };
  const sheets = async (page: Page) => { const wb = XLSX.read((await save(page, 'Download Excel')).bytes); return { names: wb.SheetNames, rows: wb.SheetNames.map((s) => XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[s], { header: 1, defval: '' })) }; };
  test('the notice and the number come first, then each is checked and all go in one Excel file', async ({ page }) => {
    const sent = await answer(page, (r, n) => (n === 2 ? r.fulfill({ status: 502, json: { error: 'The AI didn’t answer.' } }) : r.fulfill({ json: reply(n, n === 3 ? { total: 99 } : {}) })));
    await open(page, 'invoice-extractor', 'report.pdf', 'second.pdf', 'report-v2.pdf'); await expect(page.getByText('The text of these 3 invoices will be sent to Google Gemini.')).toBeVisible(); await page.waitForTimeout(800); expect(sent()).toBe(0);
    await page.getByRole('button', { name: 'Read 3 invoices' }).click(); const nav = page.getByRole('navigation', { name: 'Invoices' }); await expect(nav.getByRole('listitem')).toHaveCount(3);
    await expect(nav).toContainText('Not read'); await expect(nav).toContainText('Total doesn’t match'); await expect(page.getByText('You haven’t opened 1 of these yet')).toBeVisible();
    await page.getByLabel('Supplier').fill('Fixed name'); await page.getByLabel('Quantity').first().fill('3'); await nav.getByRole('button').nth(2).click(); await expect(page.getByLabel('Supplier')).toHaveValue('Maker 3'); await expect(page.getByText('You haven’t opened')).toHaveCount(0);
    let x = await sheets(page); expect(x.names).toEqual(['Summary', 'All items']); expect(x.rows[0]).toHaveLength(4); expect(x.rows[0][1].slice(0, 2)).toEqual(['report.pdf', 'Fixed name']); expect(x.rows[0][1][8]).toBe(35); expect(x.rows[0][2].at(-1)).toContain('couldn’t be read'); expect(x.rows[0][3][12]).toBe(99); expect(x.rows[1]).toHaveLength(5); expect(x.rows[1][1].slice(4, 8)).toEqual(['Part 1', 3, 10, 30]);
    await nav.getByRole('button').nth(1).click(); await expect(page.getByRole('alert').filter({ hasText: 'didn’t answer' })).toBeVisible(); await page.getByRole('button', { name: 'Try this one again' }).click(); await expect(page.getByLabel('Supplier')).toHaveValue('Maker 4');
    x = await sheets(page); expect(x.rows[1]).toHaveLength(7); await nav.getByRole('button').nth(0).click(); await expect(page.getByLabel('Supplier')).toHaveValue('Fixed name');
  });
  test('stops at twenty, and Cancel sends no more', async ({ page }) => {
    // The second answer is held back until Cancel has been pressed, so a slow computer can't miss the moment.
    let release = () => {}; const cancelled = new Promise<void>((ok) => { release = ok; });
    const sent = await answer(page, async (r, n) => { if (n >= 2) await cancelled; await r.fulfill({ json: reply(n) }).catch(() => {}); });
    await page.goto('/tools/invoice-extractor'); const buffer = await import('node:fs').then((f) => f.readFileSync(fx('second.pdf'))); await page.getByTestId('file').first().setInputFiles(Array.from({ length: 23 }, (_, i) => ({ name: `inv-${i + 1}.pdf`, mimeType: 'application/pdf', buffer })));
    await expect(page.getByText('the other 3 were left out')).toBeVisible(); await page.getByRole('button', { name: 'Read 20 invoices' }).click(); await expect.poll(sent).toBe(2); await page.getByRole('button', { name: 'Cancel' }).click(); release(); await page.waitForTimeout(2500); expect(sent()).toBe(2); await expect(page.getByRole('button', { name: 'Read 20 invoices' })).toBeVisible();
  });
  test('one invoice still works as before', async ({ page }) => {
    await answer(page, (r, n) => r.fulfill({ json: reply(n) })); await open(page, 'invoice-extractor', 'report.pdf'); await expect(page.getByText('The text of this 1 invoice will be sent to Google Gemini.')).toBeVisible(); await page.getByRole('button', { name: 'Read this invoice' }).click(); await expect(page.getByLabel('Supplier')).toHaveValue('Maker 1');
    expect((await sheets(page)).names).toEqual(['Invoice']); await expect(page.getByRole('button', { name: 'Download CSV' })).toBeVisible();
  });
});
