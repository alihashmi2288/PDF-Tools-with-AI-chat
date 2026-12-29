import type { Locator, Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { expect, open, run, save, test, texts } from './helpers';

/** A real finger drag, which behaves differently from a mouse: the browser may take it over to scroll. */
async function swipe(page: Page, on: Locator, from: [number, number], to: [number, number], hold = 0) {
  await on.scrollIntoViewIfNeeded();
  const c = await page.context().newCDPSession(page), b = (await on.boundingBox())!;
  const p = (t: number) => [{ x: b.x + b.width * (from[0] + (to[0] - from[0]) * t), y: b.y + b.height * (from[1] + (to[1] - from[1]) * t) }];
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: p(0) });
  if (hold) await page.waitForTimeout(hold);
  for (let i = 1; i <= 10; i++) { await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: p(i / 10) }); await page.waitForTimeout(16); }
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('sign with a finger, then drag and resize the signature', async ({ page }) => {
  await open(page, 'sign', 'second.pdf'); await expect(page.locator('[data-page="0"] canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Add signature' }).tap();
  await swipe(page, page.getByTestId('pad'), [0.2, 0.3], [0.8, 0.7]);
  await page.getByRole('button', { name: 'Use this signature' }).tap();
  const it = page.getByTestId('item-image'); await expect(it).toHaveCount(1); await it.scrollIntoViewIfNeeded();
  const a = (await it.boundingBox())!; await swipe(page, it, [0.5, 0.5], [0.9, 0.5]); const b = (await it.boundingBox())!;
  expect(b.x).toBeGreaterThan(a.x + 15);
  await swipe(page, page.getByTestId('resize'), [0.5, 0.5], [-1, -0.5]); expect((await it.boundingBox())!.width).toBeLessThan(b.width - 15);
  await run(page, 'Finish and sign');
});
test('draw on a page with a finger', async ({ page }) => {
  await open(page, 'edit', 'report.pdf'); const pg = page.locator('[data-page="0"]'); await expect(pg.locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Draw', exact: true }).tap(); await swipe(page, pg, [0.2, 0.5], [0.7, 0.6]);
  await page.getByRole('button', { name: 'Undo', exact: true }).tap(); await expect(page.getByTestId('item-ink')).toHaveCount(0); // a tap straight after a stroke must count
  await page.getByRole('button', { name: 'Redo', exact: true }).tap(); expect((await page.getByTestId('item-ink').boundingBox())!.width).toBeGreaterThan(100); await run(page, 'Save PDF');
});
test('redact with a finger, and still scroll to the other pages', async ({ page }) => {
  await open(page, 'redact', 'report.pdf'); const pg = page.locator('[data-page="0"]'); await expect(pg.locator('canvas')).toBeVisible();
  await swipe(page, pg, [0.05, 0.06], [0.7, 0.13]); await expect(page.getByTestId('box')).toHaveCount(1);
  await page.getByLabel('Scroll', { exact: true }).check({ force: true }); const y = await page.evaluate(() => scrollY); await swipe(page, pg, [0.5, 0.7], [0.5, 0.2]);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y + 50); await expect(page.getByTestId('box')).toHaveCount(1);
  await run(page, 'Redact PDF'); expect((await texts((await save(page)).bytes))[0]).toBe('');
});
test('a mark shows its remove button only when it is tapped', async ({ page }) => {
  await open(page, 'redact', 'report.pdf'); await expect(page.locator('[data-page="0"] canvas')).toBeVisible(); await page.getByRole('button', { name: 'Email addresses' }).tap(); await expect(page.getByTestId('box')).toHaveCount(6);
  const box = page.getByTestId('box').first(), x = box.getByRole('button'); await expect(x).toHaveCSS('opacity', '0');
  await box.tap(); await expect(x).toHaveCSS('opacity', '1'); await expect(page.getByTestId('box')).toHaveCount(6); await x.tap(); await expect(page.getByTestId('box')).toHaveCount(5);
});
test('crop with a finger', async ({ page }) => {
  await open(page, 'crop', 'report.pdf'); await expect(page.getByTestId('crop')).toBeVisible();
  await swipe(page, page.getByTestId('crop').locator('span.grid').first(), [0.5, 0.5], [2, 2.5]);
  await run(page, 'Crop PDF'); expect((await PDFDocument.load((await save(page)).bytes)).getPage(0).getCropBox().x).toBeGreaterThan(80);
});
test('drag pages into order with a finger', async ({ page }) => {
  await open(page, 'rearrange-pages', 'report.pdf'); await expect(page.getByTestId('page')).toHaveCount(6);
  await swipe(page, page.getByRole('button', { name: 'Move page 1', exact: true }), [0.5, 0.5], [5, 0.6]); await page.waitForTimeout(300);
  await run(page, 'Save new order'); expect((await texts((await save(page)).bytes))[0]).toContain('Report page 2');
});
test('pages scroll under a finger in the reader and editor', async ({ page }) => {
  await open(page, 'edit', 'report.pdf'); const pg = page.locator('[data-page="0"]'); await expect(pg.locator('canvas')).toBeVisible();
  const y = await page.evaluate(() => scrollY); await swipe(page, pg, [0.5, 0.6], [0.5, 0.1]); await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y + 50);
});
