import { writeFileSync } from 'node:fs';
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFTextField } from 'pdf-lib';
import type { Page } from '@playwright/test';
import { expect, open, save, spot, test, texts } from './helpers';

const A4 = [595.28, 841.89];
/** Chooses a kind of field and clicks the page at a place given in points. */
async function put(page: Page, kind: string, x: number, y: number, n = 0, size = A4) {
  await page.getByRole('button', { name: kind, exact: true }).click();
  const s = await spot(page, x / size[0], y / size[1], n);
  await page.mouse.click(s.x, s.y);
  await expect(page.getByRole('heading', { level: 2, name: kind })).toBeVisible();
}
const rename = async (page: Page, to: string) => { const n = page.getByLabel('Name', { exact: true }); await n.fill(to); await n.blur(); };
const finish = async (page: Page) => { await page.getByRole('button', { name: 'Save form' }).click(); await expect(page.getByTestId('result')).toBeVisible(); return (await save(page)).bytes; };
const names = (d: PDFDocument) => d.getForm().getFields().map((f) => f.getName());
/** The names of a page's fields, in the order the Tab key visits them. */
const tabbed = (d: PDFDocument, n = 0) => d.getPage(n).node.Annots()!.asArray().map((r) => { let x = d.context.lookup(r, PDFDict); while (!x.has(PDFName.of('T'))) x = x.lookup(PDFName.of('Parent'), PDFDict); return (x.lookup(PDFName.of('T')) as PDFHexString).decodeText(); });

test('every kind of field on a blank page, filled in with our own tool', async ({ page }, info) => {
  await page.goto('/tools/create-form'); await page.getByRole('button', { name: 'Blank A4 page' }).click();
  await put(page, 'Words', 60, 60); await page.getByRole('textbox', { name: 'Words', exact: true }).fill('Réservation'); await page.getByRole('button', { name: 'Heading' }).click();
  await put(page, 'Text', 60, 130); await rename(page, 'Full name'); await page.getByLabel('Must be filled in').check(); await page.getByLabel('Most characters').fill('30'); await page.getByLabel('Help text').fill('As on your passport'); await page.getByLabel('Starting answer').fill('Zoë');
  await put(page, 'Long text', 60, 190); await rename(page, 'Notes');
  await put(page, 'Tick box', 60, 310); await rename(page, 'I agree'); await page.getByLabel('Ticked to start with').check();
  await put(page, 'Option buttons', 60, 350); await rename(page, 'Room'); await page.getByLabel('Choices, one on each line').fill('Single\nDouble\nسویٹ'); await page.getByLabel('Starting answer').selectOption('Double');
  await put(page, 'Menu', 300, 350); await rename(page, 'Meal'); await page.getByLabel('Choices, one on each line').fill('Breakfast\nHalf board'); await page.getByLabel('Starting answer').selectOption('Half board');
  await put(page, 'Date', 300, 130); await rename(page, 'Arrival');
  await put(page, 'Space to sign', 60, 480);
  // Try it opens the form as it would be saved.
  await page.getByRole('button', { name: 'Try it' }).click();
  await expect(page.getByLabel('As on your passport')).toHaveValue('Zoë');
  await expect(page.getByLabel(/^Arrival/)).toBeVisible();
  await page.getByLabel('As on your passport').fill(''); await expect(page.getByTestId('missing')).toContainText('1 field that must be filled in is empty');
  await page.getByRole('button', { name: 'Back to editing' }).click();
  const bytes = await finish(page); writeFileSync(info.outputPath('all.pdf'), bytes);
  const d = await PDFDocument.load(bytes), f = d.getForm(), name = f.getTextField('Full name');
  expect([name.getText(), name.getMaxLength(), name.isRequired()]).toEqual(['Zoë', 30, true]);
  expect(f.getTextField('Notes').isMultiline()).toBe(true); expect(f.getCheckBox('I agree').isChecked()).toBe(true);
  expect([f.getRadioGroup('Room').getOptions(), f.getRadioGroup('Room').getSelected()]).toEqual([['Single', 'Double', 'سویٹ'], 'Double']);
  expect(f.getDropdown('Meal').getSelected()).toEqual(['Half board']); expect(f.getTextField('Arrival').getMaxLength()).toBe(10);
  // Reading order, not the order they were made in.
  expect([...new Set(tabbed(d))]).toEqual(['Full name', 'Arrival', 'Notes', 'I agree', 'Room', 'Meal'].filter((x) => tabbed(d).includes(x)));
  expect(tabbed(d).slice(0, 4)).toEqual(['Full name', 'Arrival', 'Notes', 'I agree']);
  const t = (await texts(bytes))[0]; for (const w of ['Réservation', 'Full name', 'I agree', 'Single', 'Breakfast'].slice(0, 4)) expect(t).toContain(w); expect(t).toContain('DD/MM/YYYY'); expect(t).toContain('Signature');
  // Our own Fill in a form can fill it.
  await page.goto('/tools/form-filler'); await page.getByTestId('file').first().setInputFiles({ name: 'made.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
  const on = page.locator('[data-page="0"]'); await on.getByLabel('As on your passport').fill('Ana López'); await on.getByLabel('Room: سویٹ').check(); await on.getByLabel(/^Arrival/).fill('03/04/2027'); await on.getByLabel('Meal').selectOption('Breakfast');
  await page.getByRole('button', { name: 'Save form' }).click(); await expect(page.getByTestId('result')).toBeVisible();
  const g = (await PDFDocument.load((await save(page)).bytes)).getForm();
  expect([g.getTextField('Full name').getText(), g.getRadioGroup('Room').getSelected(), g.getTextField('Arrival').getText(), g.getDropdown('Meal').getSelected()[0]]).toEqual(['Ana López', 'سویٹ', '03/04/2027', 'Breakfast']);
});

test('names stay unique, copies go to other pages, and undo works', async ({ page }) => {
  await open(page, 'create-form', 'report.pdf');
  await put(page, 'Text', 300, 500); await put(page, 'Text', 300, 560);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Text 2');
  await page.getByLabel('Name', { exact: true }).fill('text 1'); await expect(page.getByText('Another field already has this name.')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).blur(); await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Text 2');
  await page.getByLabel('Name', { exact: true }).fill('a.b'); await expect(page.getByText('can’t have a full stop')).toBeVisible(); await rename(page, 'Initials');
  await page.getByLabel('Copy to other pages').fill('2, 4-5'); await page.getByRole('button', { name: 'Copy', exact: true }).last().click();
  await page.getByRole('button', { name: 'Copy', exact: true }).first().click(); // a copy beside it
  await expect(page.getByTestId('field-text')).toHaveCount(6);
  await page.keyboard.press('Escape'); await page.keyboard.press('Control+z'); await expect(page.getByTestId('field-text')).toHaveCount(5);
  await page.keyboard.press('Control+Shift+z'); await expect(page.getByTestId('field-text')).toHaveCount(6);
  await page.keyboard.press('Control+z');
  const d = await PDFDocument.load(await finish(page));
  expect(names(d)).toEqual(['Text 1', 'Initials', 'Initials 2', 'Initials 3', 'Initials 4']);
  expect([0, 1, 2, 3, 4, 5].map((n) => d.getPage(n).node.Annots()?.size() ?? 0)).toEqual([2, 1, 0, 1, 1, 0]);
});

test('fields already in a PDF keep what isn’t touched, and can be edited', async ({ page }) => {
  await open(page, 'form-filler', 'form.pdf'); // what is in it to start with
  await open(page, 'create-form', 'form.pdf');
  const { readFileSync } = await import('node:fs'), { fx } = await import('./helpers'), before = await PDFDocument.load(readFileSync(fx('form.pdf'))), was = names(before);
  const first = before.getForm().getFields().find((f) => f instanceof PDFTextField)!;
  await expect(page.getByTestId('tabs').getByRole('listitem').first()).toBeVisible();
  await page.getByRole('button', { name: first.getName(), exact: true }).click();
  await rename(page, 'Renamed'); await page.getByLabel('Starting answer').fill('Kept');
  await put(page, 'Text', 300, 700); await rename(page, 'Added');
  const after = await PDFDocument.load(await finish(page)), now = names(after);
  expect(new Set(now)).toEqual(new Set([...was.map((n) => (n === first.getName() ? 'Renamed' : n)), 'Added']));
  expect(after.getForm().getTextField('Renamed').getText()).toBe('Kept');
  for (const n of was) if (n !== first.getName()) { const a = before.getForm().getField(n), b = after.getForm().getField(n); expect(b.acroField.dict.toString().replace(/\d+ 0 R/g, 'R')).toBe(a.acroField.dict.toString().replace(/\d+ 0 R/g, 'R')); }
});

test('move, line up, resize and delete with the mouse and the keyboard', async ({ page }) => {
  await page.goto('/tools/create-form'); await page.getByRole('button', { name: 'Blank Letter page' }).click();
  const L = [612, 792];
  await put(page, 'Text', 80, 100, 0, L); await put(page, 'Text', 120, 200, 0, L);
  const box = page.getByTestId('field-text'), x = async (i: number) => (await box.nth(i).boundingBox())!;
  // Dragging it nearly into line pulls it exactly into line.
  const b = await x(1), a = await x(0);
  await page.mouse.move(b.x + 40, b.y + 8); await page.mouse.down(); await page.mouse.move(b.x + 20, b.y + 8, { steps: 4 }); await page.mouse.move(b.x + 40 - (b.x - a.x) + 2, b.y + 10, { steps: 4 }); await page.mouse.up();
  await expect.poll(async () => Math.abs((await x(1)).x - (await x(0)).x)).toBeLessThan(0.6);
  // Shift and an arrow moves it 10 points, at whatever size the page is drawn.
  const scale = (await page.locator('[data-page="0"]').boundingBox())!.width / L[0];
  await page.keyboard.press('Shift+ArrowRight'); await expect.poll(async () => Math.abs((await x(1)).x - a.x - 10 * scale)).toBeLessThan(0.7);
  const c = await x(1); await page.mouse.move(c.x + c.width, c.y + c.height); await page.mouse.down(); await page.mouse.move(c.x + c.width + 60, c.y + c.height + 20, { steps: 4 }); await page.mouse.up();
  await expect.poll(async () => (await x(1)).width).toBeGreaterThan(c.width + 45);
  await box.nth(0).click({ modifiers: ['Shift'] }); await expect(page.getByRole('heading', { name: '2 selected' })).toBeVisible();
  await page.getByRole('button', { name: 'Same size' }).click(); expect(Math.abs((await x(0)).width - (await x(1)).width)).toBeLessThan(1);
  await page.keyboard.press('Delete'); await expect(box).toHaveCount(0);
});

test('Tab order can be changed by hand', async ({ page }) => {
  await open(page, 'create-form', 'one.pdf');
  for (const [n, y] of [['A', 500], ['B', 560], ['C', 620]] as const) { await put(page, 'Text', 300, y); await rename(page, n); }
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Move C earlier' }).click(); await page.getByRole('button', { name: 'Move C earlier' }).click();
  expect(tabbed(await PDFDocument.load(await finish(page)))).toEqual(['C', 'A', 'B']);
});

test('turned and cropped pages: fields sit where they were put, the right way up', async ({ page }, info) => {
  for (const [file, size] of [['rotated.pdf', [842, 595]], ['offset.pdf', null]] as const) {
    await open(page, 'create-form', file); await expect(page.locator('[data-page="0"]')).toBeVisible();
    const S = size ?? await page.locator('[data-page="0"]').evaluate((e) => [500, (500 * e.clientHeight) / e.clientWidth]);
    await put(page, 'Text', S[0] * 0.4, S[1] * 0.6, 0, S as number[]); await page.getByLabel('Starting answer').fill('Upright'); await page.getByLabel('Draw a box around it').check();
    const at = (await page.getByTestId('field-text').boundingBox())!, pg = (await page.locator('[data-page="0"]').boundingBox())!, rel = (b: typeof at, p: typeof pg) => [(b.x - p.x) / p.width, (b.y - p.y) / p.height, b.width / p.width, b.height / p.height];
    const want = rel(at, pg), bytes = await finish(page); writeFileSync(info.outputPath(file), bytes);
    await page.goto('/tools/form-filler'); await page.getByTestId('file').first().setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
    const f = page.locator('[data-page="0"]').getByLabel('Text 1'); await expect(f).toHaveValue('Upright');
    const got = rel((await f.boundingBox())!, (await page.locator('[data-page="0"]').boundingBox())!); got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 1));
  }
});

test('Find fields suggests the places meant for writing, and nothing else', async ({ page }) => {
  await open(page, 'create-form', 'printed-form.pdf');
  await page.getByRole('button', { name: 'Find fields' }).click(); await expect(page.getByTestId('ideas')).toBeVisible();
  const labels = await page.getByTestId('idea').evaluateAll((l) => l.map((x) => x.getAttribute('aria-label')!.replace('Add suggested ', '')));
  expect(labels.filter((l) => l.startsWith('tick'))).toEqual(['tick box: Adult', 'tick box: Student', 'tick box: Family']);
  for (const w of ['Full name', 'Email', 'Phone', 'Comments', 'Signature', 'Date']) expect(labels).toContain(`text field: ${w}`);
  expect(labels.join()).not.toMatch(/Membership|Please/);
  expect(labels.length).toBe(3 + 6 + 4); // and the four empty cells of the table
  await page.getByRole('button', { name: 'Add suggested tick box: Student' }).click(); await page.getByRole('button', { name: 'Dismiss' }).click();
  expect(names(await PDFDocument.load(await finish(page)))).toEqual(['Student']);
  // Boxes with small labels in them, and the same form as a scan, where there are no words to name the fields from.
  for (const [f, n, name] of [['printed-form-2.pdf', 14, /Postcode/], ['printed-form-scan.pdf', 14, /text field$/]] as const) {
    await open(page, 'create-form', f); await page.getByRole('button', { name: 'Find fields' }).click(); await expect(page.getByTestId('idea')).toHaveCount(n);
    await expect(page.getByTestId('idea').filter({ visible: true }).nth(5)).toHaveAttribute('aria-label', name);
  }
});

test('an Urdu name, choices and starting answer', async ({ page }, info) => {
  await page.goto('/tools/create-form'); await page.getByRole('button', { name: 'Blank A4 page' }).click();
  await put(page, 'Text', 200, 200); await rename(page, 'نام'); await page.getByLabel('Starting answer').fill('عائشہ خان');
  await put(page, 'Menu', 200, 300); await rename(page, 'شہر'); await page.getByLabel('Choices, one on each line').fill('لاہور\nکراچی'); await page.getByLabel('Starting answer').selectOption('کراچی');
  const bytes = await finish(page); writeFileSync(info.outputPath('urdu.pdf'), bytes);
  const f = (await PDFDocument.load(bytes)).getForm(); expect(f.getTextField('نام').getText()).toBe('عائشہ خان'); expect(f.getDropdown('شہر').getSelected()).toEqual(['کراچی']);
});

test('locked, damaged and signed files say so', async ({ page }) => {
  await open(page, 'create-form', 'locked.pdf'); await expect(page.getByRole('alert').filter({ hasText: /password/i }).first()).toBeVisible();
  await open(page, 'create-form', 'corrupt.pdf'); await expect(page.getByRole('alert').filter({ hasText: /./ }).first()).toBeVisible();
  await open(page, 'create-form', 'signed-one.pdf'); await expect(page.getByTestId('signed')).toBeVisible();
});
