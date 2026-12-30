import { readFileSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { expect, fx, items, open, run, save, test, texts } from './helpers';

const FILES = Array.from({ length: 25 }, (_, i) => `bates/file ${i + 1}.pdf`), TOTAL = JSON.parse(readFileSync(fx('bates/total.json'), 'utf8')) as number;
const label = (n: number) => `ABC${String(n).padStart(6, '0')}`;
const unzip = async (b: Uint8Array) => { const z = await JSZip.loadAsync(b), o: Record<string, Uint8Array> = {}; for (const f of Object.keys(z.files)) o[f] = await z.files[f].async('uint8array'); return o; };
const go = 'Add Bates numbers';

test('25 mixed files: every page has its own number, in order, with none missing', async ({ page }) => {
  await open(page, 'bates-numbering', ...[...FILES].sort()); // 1, 10, 11 … as a computer would list them
  await page.getByRole('button', { name: 'Sort by name' }).click();
  await expect(page.getByTestId('plan')).toHaveText(`${TOTAL} pages: ${label(1)} to ${label(TOTAL)}`);
  await run(page, go);
  await expect(page.getByTestId('next')).toHaveText(label(TOTAL + 1));
  const z = await unzip((await save(page)).bytes);
  let n = 1; const rows = ['File name,First number,Last number,Pages'];
  for (let f = 1; f <= 25; f++) {
    const name = `file ${f}-numbered.pdf`, own = await items(z[name]), before = await PDFDocument.load(readFileSync(fx(`bates/file ${f}.pdf`)));
    expect(own.length).toBe(before.getPageCount());
    rows.push(`${name},${label(n)},${label(n + own.length - 1)},${own.length}`);
    own.forEach((p, i) => {
      const marks = p.filter((t) => /^ABC\d+$/.test(t.str));
      expect(marks.map((t) => t.str)).toEqual([label(n++)]);
      // Bottom right as displayed, whatever the page's turn or crop.
      expect(marks[0].x / marks[0].w).toBeGreaterThan(0.6); expect(marks[0].x).toBeLessThan(marks[0].w - 28);
      expect(marks[0].h - marks[0].y).toBeCloseTo(28.35, 0);
      expect(p.map((t) => t.str)).toContain(`F${String(f).padStart(2, '0')} P${i + 1}`);
    });
  }
  expect(n - 1).toBe(TOTAL);
  expect(Buffer.from(z['index.csv']).toString('utf8')).toBe(`\ufeff${rows.join('\r\n')}\r\n`);
});

test('one merged file, white space, a second line and the range in the name', async ({ page }) => {
  await open(page, 'bates-numbering', 'rotated.pdf', 'offset.pdf');
  await page.getByLabel('Prefix').fill('X-'); await page.getByLabel('Start number').fill('98'); await page.getByLabel('Digits').fill('3');
  await page.getByLabel('Second line of text').fill('CONFIDENTIAL');
  await page.getByLabel('Add white space').check(); await page.getByLabel('Join everything').check(); await page.getByLabel('Put the numbers').check();
  await expect(page.getByTestId('plan')).toHaveText('3 pages: X-098 to X-100');
  await run(page, go);
  const z = await unzip((await save(page)).bytes), pdf = z['numbered-X-098-X-100.pdf'], t = await items(pdf);
  expect(t.map((p) => p.find((x) => x.str.startsWith('X-'))!.str)).toEqual(['X-098', 'X-099', 'X-100']);
  const doc = await PDFDocument.load(pdf);
  for (const [i, p] of t.entries()) {
    expect(p.map((x) => x.str)).toContain('CONFIDENTIAL');
    // The page grew by the size of the band, and everything that was there sits above it.
    const band = 28.35 + 13.5, rest = p.filter((x) => !/^X-|CONF/.test(x.str));
    expect(Math.max(...rest.map((x) => x.y))).toBeLessThan(p[0].h - band);
    expect(p[0].h).toBeCloseTo((i < 2 ? 595 : 700) + band, 0);
  }
  expect(doc.getPageCount()).toBe(3);
});

test('a file that can’t be opened stops everything until it is removed', async ({ page }) => {
  await open(page, 'bates-numbering', 'report.pdf', 'locked.pdf', 'corrupt.pdf', 'second.pdf');
  await expect(page.getByText('2 files can’t be opened. Remove or fix them first.')).toBeVisible();
  await expect(page.getByRole('button', { name: go })).toBeDisabled();
  await page.getByRole('button', { name: 'Remove locked.pdf' }).click(); await page.getByRole('button', { name: 'Remove corrupt.pdf' }).click();
  await expect(page.getByTestId('plan')).toHaveText('8 pages: ABC000001 to ABC000008');
  await page.getByRole('button', { name: 'Move second.pdf up' }).click();
  await expect(page.getByTestId('range').first()).toHaveText('ABC000001 to ABC000002');
});

test('too few digits is said first, and each file can start again', async ({ page }) => {
  await open(page, 'bates-numbering', 'big.pdf', 'second.pdf');
  await page.getByLabel('Digits').fill('2');
  await expect(page.getByText('These numbers need more than 2 digits')).toBeVisible();
  await page.getByLabel('Digits').fill('4'); await expect(page.getByText('These numbers need more')).toBeHidden();
  await page.getByLabel('Start again for each file').check();
  await expect(page.getByTestId('range')).toHaveText(['ABC0001 to ABC0120', 'ABC0001 to ABC0002']);
});

test('settings and the next number are remembered, file names aren’t, and both can be cleared', async ({ page }) => {
  await open(page, 'bates-numbering', 'report.pdf');
  await page.getByLabel('Prefix').fill('KH'); await run(page, go);
  const kept = await page.evaluate(() => JSON.stringify(localStorage)); expect(kept).toContain('KH'); expect(kept).not.toContain('report');
  await open(page, 'bates-numbering', 'second.pdf');
  await expect(page.getByTestId('plan')).toHaveText('2 pages: KH000007 to KH000008');
  await page.getByRole('button', { name: 'Clear saved settings' }).click();
  await expect(page.getByTestId('plan')).toHaveText('2 pages: ABC000001 to ABC000002');
  expect(await page.evaluate(() => localStorage.getItem('mittenfold-bates'))).toBeNull();
});

test('an Urdu prefix is drawn, accents stay text, and the preview shows the real number', async ({ page }, info) => {
  await open(page, 'bates-numbering', 'report.pdf');
  await page.getByLabel('Prefix').fill('Pièce-'); await page.getByLabel('Suffix').fill('-É');
  await expect(page.locator('[data-testid=preview][data-ready=true]')).toBeVisible();
  await run(page, go);
  const { bytes } = await save(page, 'Download report-numbered.pdf'); expect((await texts(bytes))[0]).toContain('Pièce-000001-É');
  await page.getByRole('button', { name: 'Change options' }).click();
  await page.getByLabel('Prefix').fill('دستاویز '); await run(page, go);
  const u = await save(page, 'Download report-numbered.pdf'); writeFileSync(info.outputPath('urdu.pdf'), u.bytes);
  expect((await PDFDocument.load(u.bytes)).context.enumerateIndirectObjects().filter(([, o]) => o.toString().includes('/Subtype /Image')).length).toBeGreaterThan(5);
});

test('200 pages, one page, and a signed file', async ({ page }) => {
  await open(page, 'bates-numbering', 'p200.pdf', 'one.pdf', 'signed-one.pdf');
  await expect(page.getByTestId('signed')).toContainText('“signed-one.pdf” is digitally signed');
  await run(page, go);
  const z = await unzip((await save(page)).bytes), t = await texts(z['p200-numbered.pdf']);
  expect(t.length).toBe(200); t.forEach((x, i) => expect(x).toContain(label(i + 1)));
  expect((await texts(z['signed-one-numbered.pdf']))[0]).toContain(label(202));
});
