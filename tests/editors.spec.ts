import { PDFDocument } from 'pdf-lib';
import type { Page } from '@playwright/test';
import { expect, items, open, pages, run, save, spot, test, texts } from './helpers';

const drag = async (page: Page, from: [number, number], to: [number, number], n = 0) => {
  const { b, x, y } = await spot(page, from[0], from[1], n);
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(b.x + b.width * to[0], b.y + b.height * to[1], { steps: 6 }); await page.mouse.up();
};

for (const f of ['report.pdf', 'rotated.pdf', 'offset.pdf'])
  test(`text typed on ${f} is saved where it was typed`, async ({ page }) => {
    await open(page, 'edit', f);
    const pg = page.locator('[data-page="0"]'); await expect(pg.locator('canvas')).toBeVisible();
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await page.waitForTimeout(300);
    const at = [0.4, 0.45], p = await spot(page, at[0], at[1]);
    await page.mouse.click(p.x, p.y);
    await page.getByLabel('Text on the page').fill('Placed here'); await page.keyboard.press('Escape');
    await run(page, 'Save PDF');
    const t = (await items((await save(page)).bytes))[0].find((x) => x.str === 'Placed here')!;
    expect(Math.abs(t.x / t.w - at[0])).toBeLessThan(0.01); expect(Math.abs(t.y / t.h - at[1])).toBeLessThan(0.015);
  });

test('every drawing tool, undo, redo, move and delete', async ({ page }) => {
  await open(page, 'edit', 'report.pdf'); await expect(page.locator('[data-page="0"] canvas')).toBeVisible(); await page.waitForTimeout(500);
  let y = 0.36;
  for (const [name, id] of [['Highlight', 'highlight'], ['Draw', 'ink'], ['Box', 'rect'], ['Circle', 'ellipse'], ['Line', 'line'], ['Arrow', 'arrow'], ['White out', 'cover']]) {
    await page.getByRole('button', { name, exact: true }).click();
    await drag(page, [0.2, y], [0.5, y + 0.03]); y += 0.05;
    await expect(page.getByTestId(`item-${id}`)).toHaveCount(1);
  }
  await page.getByRole('button', { name: 'Undo' }).click(); await expect(page.getByTestId('item-cover')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo' }).click(); await expect(page.getByTestId('item-cover')).toHaveCount(1);
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await spot(page, 0.35, y - 0.035); const before = (await page.getByTestId('item-cover').boundingBox())!;
  await drag(page, [0.35, y - 0.035], [0.55, y + 0.05]);
  await expect.poll(async () => (await page.getByTestId('item-cover').boundingBox())!.x).toBeGreaterThan(before.x + 50);
  await page.keyboard.press('Delete'); await expect(page.getByTestId('item-cover')).toHaveCount(0);
  await run(page, 'Save PDF'); expect(await pages((await save(page)).bytes)).toBe(6);
});

test('change existing text', async ({ page }) => {
  await open(page, 'edit', 'report.pdf'); await expect(page.locator('[data-page="0"] canvas')).toBeVisible(); await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Change text' }).click();
  const p = await spot(page, 100 / 595, (842 - 764) / 842); await page.mouse.click(p.x, p.y);
  await expect(page.getByLabel('Text on the page')).toHaveValue('Report page 1');
  await page.getByLabel('Text on the page').fill('Final page 1'); await page.keyboard.press('Escape'); await run(page, 'Save PDF');
  expect((await texts((await save(page)).bytes))[0]).toContain('Final page 1');
});

test('sign: draw, date, tick, on every page', async ({ page }) => {
  await open(page, 'sign', 'second.pdf'); await expect(page.locator('[data-page="0"] canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Add signature' }).click(); await page.getByRole('button', { name: 'Use this signature' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Draw your signature');
  const b = (await page.getByTestId('pad').boundingBox())!;
  await page.mouse.move(b.x + 60, b.y + 90); await page.mouse.down(); for (let i = 1; i < 12; i++) await page.mouse.move(b.x + 60 + i * 25, b.y + 90 + (i % 2 ? -40 : 40)); await page.mouse.up();
  await page.getByRole('button', { name: 'Use this signature' }).click();
  await expect(page.getByTestId('item-image')).toHaveCount(1);
  await page.getByRole('button', { name: 'Put on every page' }).click(); await expect(page.getByTestId('item-image')).toHaveCount(2);
  await page.getByRole('button', { name: 'Tick' }).click(); await page.getByRole('button', { name: 'Date' }).click();
  await run(page, 'Finish and sign');
  const r = await save(page); expect(r.name).toBe('second-signed.pdf'); expect((await texts(r.bytes))[0]).toContain(String(new Date().getFullYear()));
});

for (const [slug, button] of [['redact', 'Email addresses'], ['sign', 'Tick'], ['edit', 'Text']] as const)
  test(`${slug}: nothing can be added, then lost, while the PDF is still opening`, async ({ page }) => {
    await page.route('**/pdf.worker.min.mjs', async (r) => { await new Promise((ok) => setTimeout(ok, 3000)); await r.continue(); });
    await open(page, slug, 'report.pdf'); const b = page.getByRole('button', { name: button, exact: true });
    await expect(b).toBeDisabled(); await b.click(); // waits until the PDF is open
    if (slug === 'edit') return void await expect(b).toHaveAttribute('aria-pressed', 'true');
    if (slug === 'redact') await expect(page.getByText('6 marked')).toBeVisible(); else await expect(page.getByTestId('item-text')).toHaveCount(1);
    await page.waitForTimeout(1000); await (slug === 'redact' ? expect(page.getByText('6 marked')).toBeVisible() : expect(page.getByTestId('item-text')).toHaveCount(1));
  });
test('sign by typing', async ({ page }) => {
  await open(page, 'sign', 'rotated.pdf'); await expect(page.locator('[data-page="0"] canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Add signature' }).click(); await page.getByLabel('Type', { exact: true }).check({ force: true }); await page.getByRole('textbox', { name: 'Your name' }).fill('Sana Iqbal');
  await page.getByRole('button', { name: 'Use this signature' }).click(); await expect(page.getByTestId('item-image')).toHaveCount(1); await run(page, 'Finish and sign');
});

test('fill in a form, including a script the form font lacks', async ({ page }) => {
  await open(page, 'form-filler', 'form.pdf');
  await page.locator('[data-page="0"]').getByLabel('name', { exact: true }).fill('Zoë Khan'); await page.locator('[data-page="0"]').getByLabel('agree').check(); await page.locator('[data-page="0"]').getByLabel('team').selectOption('Blue'); await page.locator('[data-page="0"]').getByLabel('size: L').check();
  await run(page, 'Save form');
  const f = (await PDFDocument.load((await save(page)).bytes)).getForm();
  expect([f.getTextField('name').getText(), f.getCheckBox('agree').isChecked(), f.getDropdown('team').getSelected()[0], f.getRadioGroup('size').getSelected()]).toEqual(['Zoë Khan', true, 'Blue', 'L']);
  await page.getByRole('button', { name: 'Change options' }).click(); await page.locator('[data-page="0"]').getByLabel('name', { exact: true }).fill('علی رضا'); await run(page, 'Save form');
  await expect(page.getByText('Some answers use a script')).toBeVisible();
});

test('compare lists what changed', async ({ page }) => {
  await page.goto('/tools/compare'); await page.getByTestId('file').first().setInputFiles([`${__dirname}/fixtures/report.pdf`, `${__dirname}/fixtures/report-v2.pdf`]);
  await expect(page.getByTestId('changes')).toContainText('quarterly'); await expect(page.getByTestId('changes')).toContainText('annual'); await expect(page.getByTestId('mark-b').first()).toBeVisible();
});

test('reader: search, highlight, jump to page', async ({ page }) => {
  await open(page, 'view', 'big.pdf');
  await page.getByLabel('Search this document').fill('Long page 87'); await page.keyboard.press('Enter');
  await expect(page.getByText('1/1')).toBeVisible(); await expect(page.locator('.textLayer mark.now')).toBeVisible(); await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('87');
  await page.getByRole('textbox', { name: 'Page' }).fill('3'); await page.keyboard.press('Enter'); await expect(page.locator('[data-page="2"]')).toBeInViewport();
});

test.describe('OCR', () => {
  test.use({ allow: /(cdn\.jsdelivr\.net|tessdata)/ });
  test('makes a scan searchable in place', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/');
    // A picture of text, so there is nothing to copy until OCR has run.
    const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1240; c.height = 1754; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 1240, 1754); g.fillStyle = '#111'; g.font = '48px Arial'; g.fillText('Delivery note for the warehouse', 120, 300); return c.toDataURL('image/png').split(',')[1]; });
    await page.goto('/tools/ocr'); await page.getByTestId('file').setInputFiles({ name: 'scan.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.getByRole('button', { name: 'Read the text' }).click(); await expect(page.getByTestId('result')).toBeVisible({ timeout: 100_000 });
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download scan-searchable.pdf' }).click()]);
    const { readFile } = await import('node:fs/promises'), t = (await items(new Uint8Array(await readFile((await d.path())!))))[0];
    expect(t.map((x) => x.str).join(' ')).toContain('warehouse'); expect(Math.abs(t[0].y / t[0].h - 300 / 1754)).toBeLessThan(0.03); expect(Math.abs(t[0].x / t[0].w - 120 / 1240)).toBeLessThan(0.03);
  });
});
