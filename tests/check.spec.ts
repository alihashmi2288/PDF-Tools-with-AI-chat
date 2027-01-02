import type { Page } from '@playwright/test';
import { expect, fx, open, run, save, test } from './helpers';

const check = async (page: Page, file: string) => { await open(page, 'check-redaction', file); await expect(page.getByTestId('result')).toBeVisible(); };
const onPage = (page: Page, n: number) => page.getByTestId('page-report').filter({ has: page.getByRole('heading', { name: `Page ${n}`, exact: true }) });

test('finds words under each kind of black box, page by page', async ({ page }) => {
  await check(page, 'redact/boxed.pdf'); await expect(page.getByTestId('result')).toContainText('things to look at');
  for (const n of [1, 2, 3]) { await expect(onPage(page, n)).toContainText('Text under a black box or dark highlight'); await expect(onPage(page, n)).toContainText('Zelda Quill'); }
  await expect(onPage(page, 1)).toContainText('Comments or markings'); await expect(onPage(page, 2)).not.toContainText('Comments or markings');
});
test('finds comments, email links, form entries, attachments and hidden details', async ({ page }) => {
  await check(page, 'redact/names.pdf'); await expect(onPage(page, 2)).toContainText('Comments or markings'); await expect(onPage(page, 2)).toContainText('Email or phone links'); await expect(onPage(page, 1)).toHaveCount(0);
  await check(page, 'redact/form.pdf'); await expect(onPage(page, 1)).toContainText('Form entries'); await expect(onPage(page, 1)).toContainText('Zelda Quill'); await expect(onPage(page, 2)).toContainText('Form entries');
  await check(page, 'redact/hidden.pdf'); const all = page.getByTestId('file-report'); for (const t of ['Attached files', 'Hidden details about the document', 'Bookmarks', 'Scripts', 'Title: ', 'Author: ']) await expect(all).toContainText(t);
  await check(page, 'redact/offpage.pdf'); await expect(page.getByTestId('result')).toContainText('Text outside the visible page');
  await check(page, 'redact/layers.pdf'); await expect(page.getByTestId('file-report')).toContainText('Layers that are switched off');
  await check(page, 'redact/edited.pdf'); await expect(page.getByTestId('file-report')).toContainText('Earlier versions of the document');
});
test('knows a leaking scan from an ordinary searchable one', async ({ page }) => {
  await check(page, 'redact/scans.pdf'); await expect(onPage(page, 1)).toContainText('Text under a black box or dark highlight'); await expect(onPage(page, 1)).toContainText('Zelda Quill');
  await expect(onPage(page, 2)).toContainText('A dark box on top of a picture'); await expect(onPage(page, 3)).toHaveCount(0);
});
test('white words are reported, but a normal heading on a dark bar isn’t', async ({ page }) => {
  await check(page, 'redact/white.pdf'); await expect(onPage(page, 1)).toContainText('Text that can’t be seen'); await expect(onPage(page, 1)).toContainText('Zelda Quill in white'); await expect(onPage(page, 1)).not.toContainText('Heading'); await expect(onPage(page, 1)).not.toContainText('black box');
});
test('ordinary documents raise nothing', async ({ page }) => {
  for (const f of ['report.pdf', 'photos.pdf', 'redact/contract-01.pdf', 'redact/patterns.pdf']) { await check(page, f); await expect(page.getByTestId('page-report'), f).toHaveCount(0); }
  await expect(page.getByRole('heading', { name: 'We found no common redaction problems' })).toBeVisible();
});
test('hands the file to Redact, and what Redact saves passes the check', async ({ page }) => {
  await check(page, 'redact/boxed.pdf'); await page.getByRole('button', { name: 'Open in Redact PDF' }).click(); await expect(page).toHaveURL(/\/tools\/redact$/); await expect(page.getByText('3 marked')).toBeVisible(); await run(page, 'Redact PDF');
  const { bytes } = await save(page); await page.goto('/tools/check-redaction'); await page.getByTestId('file').first().setInputFiles({ name: 'boxed-redacted.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
  await expect(page.getByRole('heading', { name: 'We found no common redaction problems' })).toBeVisible(); await expect(page.locator('body')).not.toContainText(/guarantee/i);
});
test('is listed in the menu, search, sitemap and beside Redact', async ({ page, request }) => {
  expect(await (await request.get('/sitemap.xml')).text()).toContain('/tools/check-redaction<');
  await page.goto('/tools/redact'); await expect(page.locator('main a[href="/tools/check-redaction"]')).toHaveCount(1);
  await page.goto('/'); await page.getByRole('radio', { name: /^Sign and secure/ }).check({ force: true }); await expect(page.locator('main a[href="/tools/check-redaction"]').first()).toBeVisible(); await page.keyboard.press('Control+k'); await page.getByRole('combobox').or(page.getByRole('searchbox')).first().fill('redaction checker'); await expect(page.getByRole('dialog').getByText('Check a redacted PDF')).toBeVisible();
});
test('damaged and locked files are explained', async ({ page }) => {
  await open(page, 'check-redaction', 'redact/locked.pdf'); await expect(page.getByRole('alert').first()).toContainText('password'); await page.getByTestId('file').first().setInputFiles(fx('redact/damaged.pdf')); await expect(page.getByRole('alert').first()).toContainText('damaged');
});
