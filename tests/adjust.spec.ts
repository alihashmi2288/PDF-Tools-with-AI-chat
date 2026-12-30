import { readFileSync } from 'node:fs';
import { PDFDict, PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
import type { Page } from '@playwright/test';
import { expect, fx, insides, items, open, run, save, test, texts } from './helpers';

const read = (n: string) => new Uint8Array(readFileSync(fx(n))), N = PDFName.of;
const subtypes = async (b: Uint8Array) => (await PDFDocument.load(b)).getPages().map((p) => (p.node.Annots()?.asArray() ?? []).map((r) => (p.doc.context.lookup(r) as PDFDict).get(N('Subtype'))!.toString().slice(1)));

test.describe('remove comments', () => {
  test('all of them, with nothing left inside the file, and links and form boxes kept', async ({ page }) => {
    await open(page, 'remove-comments', 'commented.pdf');
    await expect(page.getByTestId('found').locator('li')).toHaveCount(15); await expect(page.getByTestId('found')).toContainText('Ana Example'); await expect(page.getByTestId('found')).toContainText('یہ ایک نوٹ ہے');
    await run(page, 'Remove 15'); await expect(page.getByText('none are left')).toBeVisible();
    const { name, bytes } = await save(page); expect(name).toBe('commented-no-comments.pdf');
    expect((await subtypes(bytes)).map((l) => l.sort())).toEqual([['Link'], ['Link', 'Widget'], ['Link']]);
    expect(await texts(bytes)).toEqual(await texts(read('commented.pdf')));
    const raw = await insides(bytes); for (const w of ['Ana Example', 'Ben Example', 'sticky', 'SECRET ATTACHMENT', 'Highlight', 'Popup']) expect(raw).not.toContain(w);
    expect(raw).toContain('example.com/kept'); expect(raw).toContain('Still here');
  });
  test('only one kind, and its replies go with it', async ({ page }) => {
    await open(page, 'remove-comments', 'commented.pdf');
    for (const k of ['highlights', 'text box', 'stamp', 'drawings', 'attached file']) await page.getByRole('checkbox', { name: new RegExp(k) }).uncheck();
    await run(page, 'Remove 2'); expect((await subtypes((await save(page)).bytes))[0].sort()).toEqual(['Highlight', 'Link', 'Squiggly', 'StrikeOut', 'Underline']);
  });
  test('a PDF without comments, a locked one and a damaged one', async ({ page }) => {
    await open(page, 'remove-comments', 'form.pdf'); await expect(page.getByTestId('none')).toBeVisible();
    await open(page, 'remove-comments', 'locked.pdf'); await expect(page.getByRole('main').getByRole('alert')).toContainText(/password/i);
    await open(page, 'remove-comments', 'corrupt.pdf'); await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  });
});

test.describe('straighten', () => {
  test('pages at 2, 5, −7, −12.5 and 3.4 degrees come out straight, and the others are untouched', async ({ page }) => {
    await open(page, 'straighten-pdf', 'tilted.pdf');
    await expect(page.getByTestId('plan')).toContainText('5 of 8 pages will be turned', { timeout: 60_000 });
    await expect(page.getByTestId('plan')).toContainText('they’re left alone');
    await expect(page.getByTestId('note').nth(3)).toHaveText('Already straight'); await expect(page.getByTestId('note').nth(5)).toHaveText('Not clear, left alone'); await expect(page.getByTestId('note').nth(6)).toHaveText('Not clear, left alone');
    await run(page, 'Straighten 5 pages');
    const b = (await save(page)).bytes, d = await PDFDocument.load(b), was = await PDFDocument.load(read('tilted.pdf'));
    // How far each page was turned, from the instruction that turns it, against the angle it was made with.
    const turn = async (i: number) => { const c = d.getPage(i).node.Contents() as unknown as { asArray?: () => unknown[] }, own = c.asArray?.() ?? []; if (own.length < 3) return 0; const s = Buffer.from(decodePDFRawStream(d.context.lookup(own[0] as never) as never).decode()).toString('latin1'), m = /(-?[\d.]+) (-?[\d.]+) -?[\d.]+ -?[\d.]+ -?[\d.]+ -?[\d.]+ cm/.exec(s)!; return -Math.atan2(Number(m[2]), Number(m[1])) * 180 / Math.PI; };
    for (const [i, a] of [2, 5, -7, 0, 3.4, 0, 0, -12.5].entries()) expect(Math.abs((await turn(i)) + a), `page ${i + 1}`).toBeLessThan(0.25);
    for (const i of [3, 5, 6]) expect(d.getPage(i).node.Contents()!.toString().length).toBe(was.getPage(i).node.Contents()!.toString().length);
    // The hidden OCR text turned with its page, so its line is level now.
    const t = (await items(b))[1].find((x) => x.str.includes('Minutes'))!; expect(t.y).toBeCloseTo(842 - 750.7, -1);
  });
  test('a page can be corrected by hand or left alone', async ({ page }) => {
    await open(page, 'straighten-pdf', 'one.pdf'); await expect(page.getByTestId('plan')).toContainText('0 of 1', { timeout: 30_000 });
    await expect(page.getByRole('button', { name: /^Straighten/ })).toBeDisabled();
    await page.getByLabel('Turn page 1').fill('4'); await page.getByRole('button', { name: 'A little to the right' }).click(); await expect(page.getByTestId('turn')).toHaveText('4.1° to the right');
    await run(page, 'Straighten 1 page'); const b = (await save(page)).bytes; expect(await texts(b)).toEqual(await texts(read('one.pdf')));
  });
});

test.describe('invert', () => {
  test('text stays, chosen pages change, and dark slides turn light', async ({ page }) => {
    await open(page, 'invert-pdf', 'colours.pdf'); await expect(page.getByTestId('preview')).toBeVisible({ timeout: 30_000 });
    await page.getByLabel('Pages').fill('1-3'); await run(page, 'Invert colours'); await expect(page.getByText('2 photos were kept as they are')).toBeVisible();
    const b = (await save(page)).bytes; expect(await texts(b)).toEqual(await texts(read('colours.pdf')));
    const d = await PDFDocument.load(b); expect(d.getPages().map((p) => p.node.has(N('Group')))).toEqual([true, true, true, false]);
    await page.getByRole('button', { name: /Change|Back/ }).first().click(); await page.getByLabel('Keep photos as they are').uncheck(); await run(page, 'Invert colours'); await expect(page.getByTestId('result').getByText(/photo/)).toHaveCount(0);
  });
  test('a form is asked about before it becomes part of the page', async ({ page }) => {
    await open(page, 'invert-pdf', 'form.pdf'); await expect(page.getByLabel(/Make form boxes/)).toBeChecked({ timeout: 20_000 });
    await run(page, 'Invert colours'); await expect(page.getByText('can’t be filled in any more')).toBeVisible(); expect((await PDFDocument.load((await save(page)).bytes)).getForm().getFields().length).toBe(0);
    await page.getByRole('button', { name: /Change|Back/ }).first().click(); await page.getByLabel(/Make form boxes/).uncheck(); await run(page, 'Invert colours'); expect((await PDFDocument.load((await save(page)).bytes)).getForm().getFields().length).toBeGreaterThan(0);
  });
});

test.describe('overlay', () => {
  const both = async (page: Page, a: string, b: string) => { await open(page, 'overlay-pdf', a); await page.getByTestId('file').first().setInputFiles(fx(b)); await expect(page.getByTestId('preview')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 }); };
  test('one letterhead goes behind all ten pages, the turned and cropped ones too', async ({ page }) => {
    await both(page, 'letter10.pdf', 'letterhead.pdf'); await expect(page.getByTestId('hides')).toHaveCount(0);
    await run(page, 'Put them together'); const { name, bytes } = await save(page); expect(name).toBe('letter10-overlay.pdf');
    const all = await items(bytes); expect(all.length).toBe(10);
    all.forEach((p, i) => {
      expect(p.map((t) => t.str)).toEqual(['EXAMPLE LTD', '12 Sample Street', `Letter page ${i + 1}`]); // Drawn first, so it lies beneath.
      const k = Math.min(p[0].w / 595, p[0].h / 842), off = (p[0].w - 595 * k) / 2, down = (p[0].h - 842 * k) / 2; expect(p[0].x).toBeCloseTo(60 * k + off, 0); expect(p[0].y).toBeCloseTo(50 * k + down, 0);
    });
    // Stored once, not ten times.
    const d = await PDFDocument.load(bytes); expect(d.context.enumerateIndirectObjects().filter(([, o]) => (o as { dict?: PDFDict }).dict?.get(N('Subtype')) === N('Form')).length).toBe(1);
  });
  test('pages that hide it are pointed out, and blending fixes that', async ({ page }) => {
    await both(page, 'letter10-solid.pdf', 'letterhead.pdf'); await expect(page.getByTestId('hides')).toContainText('solid background');
    await page.getByRole('button', { name: 'Blend them' }).click(); await expect(page.getByTestId('hides')).toHaveCount(0);
    await run(page, 'Put them together'); const raw = await insides((await save(page)).bytes); expect(raw).toContain('/BM /Multiply'); expect(raw).toContain('/S /Transparency');
  });
  test('a two-page overlay used once, repeated, or with its last page repeated', async ({ page }) => {
    await both(page, 'letter10.pdf', 'letterhead2.pdf'); const heads = async () => (await texts((await save(page)).bytes)).map((t) => (/HEAD (\w+)/.exec(t)?.[1] ?? '-')[0]).join(''), back = () => page.getByRole('button', { name: /Change|Back/ }).first().click();
    await run(page, 'Put them together'); expect(await heads()).toBe('OTTTTTTTTT'); await back();
    await page.getByLabel('Repeat all of it').check(); await run(page, 'Put them together'); expect(await heads()).toBe('OTOTOTOTOT'); await back();
    await page.getByLabel('Use it once').check(); await page.getByLabel('Pages of your document').fill('3-5'); await run(page, 'Put them together'); expect(await heads()).toBe('--OT------');
  });
  test('size, position and strength', async ({ page }) => {
    await both(page, 'letter10.pdf', 'letterhead.pdf'); await page.getByText('In front', { exact: true }).click(); await page.getByLabel('Size').fill('50'); await page.getByLabel('Strength').fill('40'); await page.getByRole('radio', { name: 'bottom right' }).check();
    await run(page, 'Put them together'); const p = (await items((await save(page)).bytes))[0]; expect(p.at(-1)!.str).toBe('12 Sample Street'); const t = p.find((x) => x.str === 'EXAMPLE LTD')!; expect(t.x).toBeCloseTo(595 / 2 + 30, 0); expect(t.y).toBeCloseTo(842 / 2 + 25, 0);
  });
});
