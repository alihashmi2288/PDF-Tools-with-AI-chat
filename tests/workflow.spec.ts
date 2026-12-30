import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import type { Page } from '@playwright/test';
import { expect, fx, insides, open, pages, read, run, save, test } from './helpers';

const PW = 'Blue-Heron-71', main = (page: Page) => page.getByRole('main');
const add = async (page: Page, ...names: string[]) => { for (const n of names) await page.getByLabel('Add a step').selectOption({ label: n }); };
const order = (page: Page) => page.getByTestId('steps').getByRole('heading').allTextContents();
const unzip = async (b: Uint8Array) => { const z = await JSZip.loadAsync(b); return Object.fromEntries(await Promise.all(Object.keys(z.files).map(async (n) => [n, await z.files[n].async('uint8array')] as const))); };
const pdfjs = async (b: Uint8Array, password?: string) => { const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'); return getDocument({ data: b.slice(), password, verbosity: 0 }).promise; };
/** Whatever is laid over the pages, apart from links and form boxes. */
const marks = async (b: Uint8Array) => { const d = await PDFDocument.load(b, { updateMetadata: false }); return d.getPages().flatMap((p) => (p.node.Annots()?.asArray() ?? []).map((a) => String(d.context.lookup(a)).match(/\/Subtype \/(\w+)/)![1])).filter((t) => t !== 'Link' && t !== 'Widget'); };
/** Everything a page can leave behind in a browser. */
const kept = (page: Page) => page.evaluate(async () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, history.state, await indexedDB.databases(), await caches.keys()]));

test('merge, compress and protect: five files, one locked PDF, and the password is kept nowhere', async ({ page }) => {
  await open(page, 'workflow'); await page.getByRole('button', { name: 'Merge, compress and protect' }).click(); expect(await order(page)).toEqual(['Merge PDF', 'Compress PDF', 'Add a password']);
  await page.getByTestId('file').first().setInputFiles(['council-3.pdf', 'photos.pdf', 'rotated.pdf', 'one.pdf', 'letter10.pdf'].map(fx)); const go = page.getByRole('button', { name: 'Run all 3 steps' });
  await expect(go).toBeDisabled(); await expect(page.getByTestId('need')).toHaveText('Type the password for this run.');
  await page.getByLabel('Password', { exact: true }).fill(PW); await expect(page.getByTestId('need')).toHaveText('The two passwords don’t match.'); await page.getByLabel('Type it again').fill(PW);
  await page.getByLabel('Name').fill('Monthly'); await page.getByRole('button', { name: 'Save in this browser' }).click(); const file = await save(page, 'Save as a file');
  expect(file.name).toBe('Monthly.workflow.json'); expect(Buffer.from(file.bytes).toString()).not.toContain(PW); expect(await kept(page)).toContain('Monthly'); expect(await kept(page)).not.toContain(PW);
  await run(page, 'Run all 3 steps'); const { name, bytes } = await save(page); expect(name).toBe('merged-done.pdf');
  const counts = await Promise.all(['council-3.pdf', 'photos.pdf', 'rotated.pdf', 'one.pdf', 'letter10.pdf'].map((f) => pages(readFileSync(fx(f)))));
  await expect(pdfjs(bytes)).rejects.toThrow(/password/i); await expect(pdfjs(bytes, 'blue-heron-71')).rejects.toThrow(/password/i); await expect(PDFDocument.load(bytes)).rejects.toThrow(/encrypted/i);
  expect((await pdfjs(bytes, PW)).numPages).toBe(counts.reduce((a, b) => a + b, 0)); expect(Buffer.from(bytes).includes(PW)).toBe(false);
  // Asked for again on the next run, and still in no store.
  await page.getByRole('button', { name: 'Change options' }).click(); await expect(page.getByLabel('Password', { exact: true })).toHaveValue(''); await expect(page.getByRole('button', { name: 'Run all 3 steps' })).toBeDisabled(); expect(await kept(page)).not.toContain(PW);
});

test('many files one at a time, and a failure names the file and the step', async ({ page }) => {
  await open(page, 'workflow', 'council-3.pdf', 'corrupt.pdf', 'locked.pdf', 'commented.pdf'); await add(page, 'Remove comments', 'Page numbers', 'Rotate');
  await run(page, 'Run all 3 steps'); const r = page.getByTestId('result'); await expect(r).toContainText('2 of 4 files went through every step');
  await expect(page.getByTestId('failed')).toContainText(/corrupt\.pdf: Stopped at step 1, Remove comments\./); await expect(page.getByTestId('failed')).toContainText(/locked\.pdf: Stopped at step 1, Remove comments\..*password/i);
  const z = await unzip((await save(page)).bytes); expect(Object.keys(z).sort()).toEqual(['commented-done.pdf', 'council-3-done.pdf']);
  const d = await PDFDocument.load(z['council-3-done.pdf']); expect(d.getPages().map((p) => p.getRotation().angle)).toEqual([90, 90, 90]); (await read(z['council-3-done.pdf'])).forEach((t, i) => expect(t).toMatch(new RegExp(`(^|\\s)${i + 1}($|\\s)`)));
  expect(await marks(z['commented-done.pdf'])).toEqual([]); expect((await marks(new Uint8Array(readFileSync(fx('commented.pdf'))))).length).toBeGreaterThan(5);
});

test('with a merge, one bad file stops everything and nothing is offered', async ({ page }) => {
  await open(page, 'workflow', 'council-3.pdf', 'corrupt.pdf', 'one.pdf'); await add(page, 'Merge PDF', 'Compress PDF'); await page.getByRole('button', { name: 'Run all 2 steps' }).click();
  await expect(main(page).getByRole('alert').filter({ hasText: 'corrupt.pdf' })).toContainText('Stopped at step 1, Merge PDF.'); await expect(main(page)).toContainText('Nothing was saved'); await expect(page.getByTestId('result')).toHaveCount(0); await expect(page.getByTestId('status').nth(1)).toContainText('Stopped');
});

test('orders that can’t work are explained, and moving a step fixes them', async ({ page }) => {
  await open(page, 'workflow', 'council-3.pdf'); await add(page, 'Add a password', 'Compress PDF'); expect(await order(page)).toEqual(['Compress PDF', 'Add a password']); // goes in before the password by itself
  await page.getByRole('button', { name: 'Move Add a password up' }).click(); await expect(main(page)).toContainText('Add a password has to be last'); await expect(page.getByRole('button', { name: /^Run/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Move Add a password down' }).click(); await expect(main(page)).not.toContainText('has to be last');
  await add(page, 'Convert to PDF/A'); await expect(main(page)).toContainText('PDF/A files can’t have a password'); await page.getByRole('button', { name: 'Remove Add a password' }).click();
  await page.getByRole('button', { name: /^Move Compress PDF down/ }).click(); await expect(main(page)).toContainText('PDF/A has to be last'); await page.getByRole('button', { name: 'Clear steps' }).click();
  await add(page, 'Flatten', 'Remove comments'); await expect(main(page)).toContainText('Remove comments has to come before Flatten'); await page.getByRole('button', { name: 'Move Remove comments up' }).click(); await expect(page.getByRole('button', { name: 'Run all 2 steps' })).toBeEnabled();
  await page.getByRole('button', { name: 'Clear steps' }).click(); await add(page, 'Merge PDF', 'Compress PDF'); await expect(page.getByTestId('need')).toHaveText('Merge needs at least 2 files.');
});

test('Bates numbers run on across files and skip one that fails, and PDF/A comes last', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, 'workflow', 'council-3.pdf', 'corrupt.pdf', 'one.pdf'); await page.getByRole('button', { name: 'Number and archive' }).click(); await run(page, 'Run all 2 steps');
  await expect(page.getByTestId('result')).toContainText('council-3.pdf: ABC000001 to ABC000003'); const z = await unzip((await save(page)).bytes), text = await read(z['one-done.pdf']);
  for (const n of Object.keys(z)) expect(Buffer.from(z[n]).toString('latin1')).toMatch(/pdfaid|OutputIntent/); const from = (await page.getByTestId('result').textContent())!.match(/one\.pdf: ABC(\d+)/)![1]; expect(from).toBe('000004'); expect(text.length).toBeGreaterThan(0);
});

test('clean before sharing leaves nothing behind', async ({ page }) => {
  await open(page, 'workflow', 'commented.pdf'); await page.getByRole('button', { name: 'Clean before sharing' }).click(); await run(page, 'Run all 3 steps'); const { name, bytes } = await save(page); expect(name).toBe('commented-done.pdf');
  const d = await PDFDocument.load(bytes, { updateMetadata: false }); expect([d.getTitle(), d.getAuthor(), d.getProducer()]).toEqual([undefined, undefined, undefined]); expect(await marks(bytes)).toEqual([]); expect(await insides(bytes)).not.toMatch(/Reviewer|\/Contents \(/);
});

test('saved, opened from a file, changed files made safe, and deleted', async ({ page }) => {
  await open(page, 'workflow'); await add(page, 'Header and footer', 'Compress PDF'); await page.getByTestId('steps').getByRole('button', { name: 'Settings' }).first().click(); await page.getByLabel('Top left').fill('دفتر مراسلات'); await page.getByLabel('Name').fill('میرا کام'); await page.getByRole('button', { name: 'Save in this browser' }).click();
  const out = await save(page, 'Save as a file'); await page.reload(); await page.getByRole('button', { name: 'میرا کام', exact: true }).click(); expect(await order(page)).toEqual(['Header and footer', 'Compress PDF']); await page.getByRole('button', { name: 'Settings' }).first().click(); await expect(page.getByLabel('Top left')).toHaveValue('دفتر مراسلات');
  await page.getByRole('button', { name: 'Delete میرا کام' }).click(); await expect(page.getByTestId('saved')).toHaveCount(0); expect(await kept(page)).not.toContain('مراسلات');
  await page.getByLabel('Workflow file').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(out.bytes) }); await expect(page.getByLabel('Name')).toHaveValue('میرا کام');
  const bad = { kind: 'workflow', name: 'x', steps: [{ slug: 'redact' }, { slug: 'chat' }, { slug: '__proto__' }, { slug: 'compress', opts: { level: 'evil', by: 7, custom: 1e9 } }, { slug: 'compress' }, { slug: 'protect', opts: { pw: 'planted', pw2: 'planted', print: 'no' } }] };
  await page.getByLabel('Workflow file').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad)) }); await expect(page.getByTestId('steps').getByRole('listitem')).toHaveCount(2); await expect(page.getByLabel('Password', { exact: true })).toHaveValue(''); await expect(page.getByLabel('Allow printing')).toBeChecked();
  await page.getByLabel('Workflow file').setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') }); await expect(main(page)).toContainText('isn’t a workflow file from Mittenfold');
  // Nothing here can send a file away or black out words without a person looking.
  const choices = await page.getByLabel('Add a step').locator('option').allTextContents(); expect(choices.some((c) => /redact|summar|translat|chat|invoice|contract/i.test(c))).toBe(false);
});

test('every step works on its own', async ({ page }) => {
  test.setTimeout(180_000);
  for (const s of ['Rotate', 'Page numbers', 'Bates numbering', 'Watermark', 'Header and footer', 'Resize pages', 'Black and white', 'Remove comments', 'Remove hidden details', 'Flatten', 'Compress PDF']) { await open(page, 'workflow', 'council-3.pdf'); await add(page, s); await run(page, 'Run the steps'); expect(await pages((await save(page)).bytes), s).toBe(3); }
});
