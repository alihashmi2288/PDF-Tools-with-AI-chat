import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { expect, fx, insides, open, pages, test, texts } from './helpers';

const LEAK = /zelda[^a-z]*quill|zelda\.quill@/i;
const contract = (n: number) => `redact/contract-${String(n).padStart(2, '0')}.pdf`;
const item = (page: Page, name: string) => page.getByTestId('item').filter({ hasText: name });
const get = async (page: Page, name: string) => { const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()]); return { name: d.suggestedFilename(), bytes: await readFile(await d.path()) }; };
const mark = async (page: Page, words: string, ...details: string[]) => { await page.getByLabel('Words and phrases').fill(words); for (const d of details) await page.getByLabel(d, { exact: true }).check(); await page.getByRole('button', { name: /^Mark in/ }).click(); };
/** Opens every file that needs review, one after another, and approves it. */
const approve = async (page: Page, n: number) => {
  await page.getByRole('button', { name: /^Review / }).first().click();
  for (let i = 1; i <= n; i++) { const b = page.getByTestId('review').getByRole('button', { name: i === n ? 'Checked' : 'Checked, open the next file', exact: true }); await expect(b).toBeEnabled(); await expect(page.getByTestId('review').getByText(`File ${i} of`)).toBeVisible(); await b.click(); }
};

test('twenty files, one damaged and one locked: the others finish, and the ZIP and report agree', async ({ page }) => {
  test.setTimeout(240_000);
  const good = Array.from({ length: 18 }, (_, i) => contract(i + 1)); await open(page, 'redact', ...good, 'redact/damaged.pdf', 'redact/locked.pdf');
  await expect(page.getByTestId('item')).toHaveCount(20); await expect(page.getByTestId('status').filter({ hasText: 'Waiting' })).toHaveCount(20);
  await mark(page, 'Zelda Quill', 'Email addresses'); // the name is inside the address too, but that spot counts once
  await expect(page.getByText('36 places marked. 2 files couldn’t be opened.')).toBeVisible({ timeout: 90_000 });
  await expect(item(page, 'damaged.pdf').getByTestId('status')).toHaveText('Failed'); await expect(item(page, 'damaged.pdf')).toContainText('damaged'); await expect(item(page, 'locked.pdf')).toContainText('password');
  await expect(page.getByTestId('status').filter({ hasText: 'Needs review' })).toHaveCount(18); await expect(page.getByRole('button', { name: /^Redact/ })).toHaveCount(0); // nothing is finished before a person has checked it
  await approve(page, 18); await expect(page.getByTestId('status').filter({ hasText: 'Checked' })).toHaveCount(18);
  await page.getByRole('button', { name: 'Redact 18 checked files' }).click(); await expect(page.getByTestId('result')).toContainText('18 files passed', { timeout: 120_000 }); await expect(page.getByTestId('result')).toContainText('2 aren’t in it');

  const z = await JSZip.loadAsync((await get(page, 'Download all as a ZIP')).bytes), names = Object.keys(z.files).sort();
  expect(names).toEqual(good.map((g) => g.slice(7).replace('.pdf', '-redacted.pdf')));
  for (const n of names) { const b = await z.file(n)!.async('uint8array'); expect(await pages(b)).toBe(2); expect((await texts(b)).join()).not.toMatch(LEAK); expect(await insides(b)).not.toMatch(LEAK); }

  const csv = await get(page, 'Report as CSV'), rows = csv.bytes.toString('utf8').replace(/^\ufeff/, '').trim().split('\r\n').map((l) => l.slice(1, -1).split('","'));
  expect(csv.name).toMatch(/^redaction-report-\d{4}-\d\d-\d\d\.csv$/); expect(rows[0]).toEqual(['File', 'Page', 'Type of detail', 'Redactions', 'Date', 'Final check']); expect(rows).toHaveLength(39);
  expect(rows[1].filter((_, i) => i !== 4)).toEqual(['contract-01.pdf', '1', 'Word or phrase', '1', 'Passed. No marked words found.']); expect(rows[2].slice(0, 4)).toEqual(['contract-01.pdf', '2', 'Email address', '1']);
  expect(rows.filter((r) => r[5].startsWith('Passed')).map((r) => r[0].replace('.pdf', '-redacted.pdf')).filter((n, i, a) => a.indexOf(n) === i).sort()).toEqual(names);
  expect(rows.slice(-2).map((r) => [r[0], r[3], r[5].slice(0, 13)])).toEqual([['damaged.pdf', '0', 'Not finished.'], ['locked.pdf', '0', 'Not finished.']]); expect(csv.bytes.toString('utf8')).not.toMatch(LEAK);
  const pdf = await get(page, 'Report as PDF'), t = (await texts(new Uint8Array(pdf.bytes))).join('\n'); expect(pdf.name).toMatch(/\.pdf$/); expect(t).toContain('contract-18.pdf'); expect(t).toContain('Redactions: 36'); expect(t).toContain('Email address'); expect(t).not.toMatch(LEAK);
});

test('each file can be corrected, and words left behind send it back for review', async ({ page }) => {
  await open(page, 'redact', contract(1), 'redact/names.pdf'); await mark(page, 'Zelda Quill'); await expect(item(page, 'names.pdf')).toContainText('9 marked');
  await page.getByRole('button', { name: 'Review names.pdf' }).click(); await expect(page.getByText('9 marked')).toBeVisible();
  await page.getByRole('button', { name: 'Remove mark 2 on page 1' }).focus(); await page.keyboard.press('Enter'); await expect(page.getByText('8 marked')).toBeVisible();
  await page.getByRole('button', { name: /^Checked, open/ }).click(); await expect(page.getByText('2 marked', { exact: true })).toBeVisible(); await page.getByRole('button', { name: 'Checked', exact: true }).click();
  await page.getByRole('button', { name: 'Redact 2 checked files' }).click(); await expect(item(page, 'names.pdf').getByTestId('status')).toHaveText('Needs review'); await expect(item(page, 'names.pdf')).toContainText('still in the text'); await expect(page.getByTestId('result')).toContainText('1 file passed');
  await page.getByRole('button', { name: 'Review names.pdf' }).click(); await page.getByRole('button', { name: 'Mark it too' }).click(); await page.getByRole('button', { name: 'Checked', exact: true }).click();
  await page.getByRole('button', { name: 'Redact 1 checked file' }).click(); await expect(page.getByTestId('result')).toContainText('2 files passed');
});

test('cancel stops the work and leaves the rest waiting', async ({ page }) => {
  await open(page, 'redact', 'redact/sixty.pdf', ...Array.from({ length: 6 }, (_, i) => contract(i + 1))); await mark(page, 'Zelda Quill'); await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('progressbar')).toHaveCount(0); await expect(page.getByRole('button', { name: /^Mark in/ })).toBeEnabled(); await expect(page.getByTestId('status').filter({ hasText: 'Waiting' })).not.toHaveCount(0); await expect(page.getByTestId('status').filter({ hasText: 'Working' })).toHaveCount(0);
});

test('two files with the same name keep both copies', async ({ page }) => {
  const buffer = await readFile(fx(contract(1))), f = { name: 'contract.pdf', mimeType: 'application/pdf', buffer }; await page.goto('/tools/redact'); await page.getByTestId('file').first().setInputFiles([f, f]);
  await mark(page, 'Zelda Quill'); await expect(page.getByText('4 places marked.')).toBeVisible(); await approve(page, 2); await page.getByRole('button', { name: 'Redact 2 checked files' }).click();
  expect(Object.keys((await JSZip.loadAsync((await get(page, 'Download all as a ZIP')).bytes)).files).sort()).toEqual(['contract-redacted-2.pdf', 'contract-redacted.pdf']);
});

test('long file names don’t push the page sideways', async ({ page }) => {
  const buffer = await readFile(fx(contract(1))), mimeType = 'application/pdf'; await page.goto('/tools/redact'); await page.getByTestId('file').first().setInputFiles([{ name: `${'a very long agreement name '.repeat(5)}.pdf`, mimeType, buffer }, { name: 'b.pdf', mimeType, buffer }]);
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), fits = page.viewportSize()!.width; expect(await page.evaluate(() => innerWidth)).toBe(fits); expect(await wide()).toBe(0);
  await mark(page, 'Zelda Quill'); await approve(page, 2); await page.getByRole('button', { name: 'Redact 2 checked files' }).click(); await expect(page.getByTestId('result')).toBeVisible(); expect(await page.evaluate(() => innerWidth)).toBe(fits); expect(await wide()).toBe(0);
});

test('a list can be saved, used on one file or many, changed and deleted', async ({ page }) => {
  const lists = page.getByTestId('lists'), show = () => lists.locator('summary').click();
  await open(page, 'redact', contract(1)); await expect(page.getByText('0 marked')).toBeVisible(); await show(); await lists.getByRole('button', { name: 'New list' }).click();
  await expect(lists).toContainText('This list is saved in this browser. Other people who use this browser can see it.');
  await lists.getByLabel('List name').fill('Our clients'); await lists.getByLabel('Words and phrases').fill('Zelda Quill\nOtto Vane\n\nZelda Quill'); await lists.getByLabel('Email addresses').check(); await lists.getByRole('button', { name: 'Save list' }).click();
  await expect(lists.getByTestId('list')).toContainText('2 words or phrases, 1 kind of detail'); await lists.getByRole('button', { name: 'Use Our clients' }).click(); await expect(page.getByText('3 marked')).toBeVisible();
  await open(page, 'redact', contract(1), contract(2)); await show(); await lists.getByRole('button', { name: 'Edit Our clients' }).click(); await lists.getByLabel('Words and phrases').fill('Otto Vane'); await lists.getByRole('button', { name: 'Save list' }).click();
  await lists.getByRole('button', { name: 'Use Our clients' }).click(); await page.getByRole('button', { name: 'Mark in all files' }).click(); await expect(page.getByText('4 places marked.')).toBeVisible();
  await lists.getByRole('button', { name: 'Delete Our clients' }).click(); await lists.getByRole('button', { name: 'Delete Our clients for good' }).click(); await expect(lists.getByTestId('list')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('mittenfold-lists'))).toBeNull();
});

test('one file has a report too, without the words', async ({ page }) => {
  await open(page, 'redact', contract(1)); await expect(page.getByText('0 marked')).toBeVisible(); await page.getByLabel('Find text to redact').fill('Zelda Quill'); await page.getByRole('button', { name: 'Mark matches' }).click(); await page.getByRole('button', { name: 'Redact PDF' }).click();
  await expect(page.getByTestId('report')).toBeVisible(); const csv = (await get(page, 'Report as CSV')).bytes.toString('utf8'); expect(csv).toContain('"contract-01.pdf","1","Word or phrase","1"'); expect(csv).not.toMatch(LEAK);
});

test.describe('without a connection', () => {
  test.use({ serviceWorkers: 'allow' });
  test('several files and the report work too', async ({ page, context }) => {
    await page.goto('/tools/redact'); await expect(page.getByRole('status').filter({ hasText: 'Ready to use offline' })).toBeVisible({ timeout: 60_000 }); await context.setOffline(true);
    await page.getByTestId('file').first().setInputFiles([fx(contract(1)), fx(contract(2))]); await mark(page, 'Zelda Quill'); await expect(page.getByText('4 places marked.')).toBeVisible(); await approve(page, 2);
    await page.getByRole('button', { name: 'Redact 2 checked files' }).click(); await expect(page.getByTestId('result')).toContainText('2 files passed'); await get(page, 'Download all as a ZIP'); await get(page, 'Report as PDF'); await get(page, 'Report as CSV');
  });
});
