import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { expect, fx, insides, open, pages, run, save, spot, test, texts } from './helpers';

const NAME = 'Zelda Quill', LEAK = /zelda[^a-z]*quill/i;
const load = async (page: Page, file: string, slug = 'redact') => { await open(page, slug, `redact/${file}`); await expect(page.locator('[data-page="0"] canvas')).toBeVisible(); await expect(page.getByText(/^\d+ marked$/)).toBeVisible(); };
const find = async (page: Page, word: string) => { await page.getByLabel('Find text to redact').fill(word); await page.getByRole('button', { name: 'Mark matches' }).click(); };
/** Marks on one page, in points from its top left. */
const marks = (page: Page, n: number, W = 595, H = 842) => page.locator(`[data-page="${n}"] [data-testid="box"]`).evaluateAll((els, [W, H]) => els.map((e) => { const s = (e as HTMLElement).style, v = (k: 'left' | 'top' | 'width' | 'height') => parseFloat(s[k]) / 100; return { x: v('left') * W, y: v('top') * H, r: (v('left') + v('width')) * W, b: (v('top') + v('height')) * H }; }), [W, H]);
/** Nothing readable may be left, on a page or anywhere else in the file. */
const clean = async (bytes: Uint8Array) => { expect((await texts(bytes)).join('\n')).not.toMatch(LEAK); expect(await insides(bytes)).not.toMatch(LEAK); };

test.describe('finding', () => {
  test('a name is covered in full, however it is written', async ({ page }) => {
    await load(page, 'names.pdf'); await find(page, NAME);
    await expect(page.getByText('9 marked')).toBeVisible(); // five ways on one line, and two split over two lines
    const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), t = await d.embedFont(StandardFonts.TimesRomanItalic), w = (s: string, size = 12, font = f) => font.widthOfTextAtSize(s, size);
    const got = await marks(page, 0), covers = (from: number, to: number, base: number, size = 12) => got.some((m) => m.x < from - 0.5 && m.r > to + 0.5 && m.y < 842 - base - size * 0.72 && m.b > 842 - base + size * 0.2 && m.x > from - size && m.r < to + size);
    const lead = 60 + w('illicit little illiquid bills: '); expect(covers(lead, lead + w(NAME), 760)).toBe(true);
    const caps = 60 + w('WWWWMMMM '); expect(covers(caps, caps + w('ZELDA QUILL'), 730)).toBe(true);
    const each = 60 + w('Spaced: '); expect(covers(each, each + [...NAME].reduce((s, c) => s + w(c), 0), 700)).toBe(true);
    expect(covers(60, 60 + 18 * 10 + w('L'), 670)).toBe(true);
    const it = 60 + w('fiffling jilted ', 22, t); expect(covers(it, it + w(NAME, 22, t), 640, 22)).toBe(true);
    const end = 60 + w('The agreement was read out in full and then signed by '); expect(covers(end, end + w('Zelda'), 600)).toBe(true); expect(covers(60, 60 + w('Quill'), 584)).toBe(true);
    expect(covers(60, 60 + w('da Quill'), 544)).toBe(true);
    await page.getByRole('button', { name: 'Mark matches' }).click(); await expect(page.getByText('9 marked')).toBeVisible(); // searching again adds nothing
  });
  for (const turn of [90, 180, 270]) test(`boxes land on the words of a page turned ${turn}°`, async ({ page }) => {
    await load(page, `turned-${turn}.pdf`); await find(page, NAME); await expect(page.getByText('1 marked')).toBeVisible();
    const f = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica), a = 60 + f.widthOfTextAtSize('fill it: ', 14), b = a + f.widthOfTextAtSize(NAME, 14), flip = turn !== 180;
    const [m] = await marks(page, 0, flip ? 842 : 595, flip ? 595 : 842);
    // Where the words are on the page as displayed, from where they were written on the upright page.
    const [x0, x1, y] = turn === 90 ? [500, 500 + 10, a] : turn === 180 ? [595 - b, 595 - a, 500 + 5] : [842 - 500 - 10, 842 - 500, 595 - b];
    if (turn === 180) { expect(m.x).toBeLessThan(x0); expect(m.r).toBeGreaterThan(x1); expect(m.y).toBeLessThan(500); expect(m.b).toBeGreaterThan(510); }
    else { expect(m.x).toBeLessThan(x0); expect(m.r).toBeGreaterThan(x1); expect(m.y).toBeLessThan(y); expect(m.b).toBeGreaterThan(y + (b - a)); expect(m.b - m.y).toBeLessThan(b - a + 14); }
    await run(page, 'Redact PDF'); await clean((await save(page)).bytes);
  });
  test('sideways words on an upright page', async ({ page }) => { await load(page, 'sideways.pdf'); await find(page, NAME); await expect(page.getByText('1 marked')).toBeVisible(); const [m] = await marks(page, 0); expect(m.b - m.y).toBeGreaterThan((m.r - m.x) * 2); await run(page, 'Redact PDF'); await clean((await save(page)).bytes); });
  test('every kind of private detail is suggested, and ordinary numbers are left alone', async ({ page }) => {
    await load(page, 'patterns.pdf');
    const count = async (name: string, n: number) => { await page.getByRole('button', { name, exact: true }).click(); await expect(page.getByText(`${n} marked`, { exact: true })).toBeVisible(); await page.getByRole('button', { name: 'Undo' }).click(); await expect(page.getByText('0 marked')).toBeVisible(); };
    await count('Email addresses', 1); await count('Phone numbers', 3); await count('Card numbers and IBANs', 2); await count('ID numbers', 2); await count('Passport numbers', 2);
    await count('UK National Insurance numbers', 1); await count('Bank account numbers', 3); await count('Dates of birth', 3);
    await page.getByRole('button', { name: 'All of these' }).click(); await expect(page.getByText('17 marked')).toBeVisible(); expect(await marks(page, 1)).toEqual([]);
  });
});

test.describe('removing', () => {
  const plainly: [string, string, RegExp][] = [['names.pdf', 'comments and links on a page with no marks', /3 comments and notes|2 comments and notes, 1 link/], ['hidden.pdf', 'attached files, scripts, bookmarks and details', /1 attached file, \d scripts, 1 bookmark, \d+ hidden details/], ['offpage.pdf', 'text outside the visible page', /hidden content/], ['layers.pdf', 'a switched-off layer', /1 layer/]];
  for (const [file, what, says] of plainly) test(what, async ({ page }) => {
    expect(await insides(await readFile(fx(`redact/${file}`)))).toMatch(LEAK);
    await load(page, file); await find(page, NAME); await expect(page.getByText(/^[1-9]\d* marked$/)).toBeVisible();
    await run(page, 'Redact PDF'); await expect(page.getByTestId('result')).toContainText(says); await expect(page.getByTestId('result')).toContainText('none of the marked words were found');
    const { bytes, name } = await save(page); expect(name).toMatch(/-redacted\.pdf$/); await clean(bytes);
    const d = await PDFDocument.load(bytes); expect(d.getTitle() ?? '').toBe(''); expect(d.getAuthor() ?? '').toBe(''); expect(d.getPages().every((p) => !p.node.Annots()?.size())).toBe(true);
  });
  test('form entries become page text that can be found', async ({ page }) => {
    await load(page, 'form.pdf'); await expect(page.getByTestId('removed')).toContainText('3 form entries are now ordinary page text'); await find(page, NAME); await expect(page.getByText('2 marked')).toBeVisible();
    await run(page, 'Redact PDF'); const { bytes } = await save(page); await clean(bytes); expect((await PDFDocument.load(bytes)).getForm().getFields()).toHaveLength(0);
  });
  test('an older version inside the file is left behind', async ({ page }) => {
    await load(page, 'edited.pdf'); await find(page, 'Otto Vane'); await expect(page.getByText('1 marked')).toBeVisible(); await expect(page.getByTestId('removed')).toContainText('1 earlier version');
    await run(page, 'Redact PDF'); const { bytes } = await save(page); await clean(bytes); expect(Buffer.from(bytes).toString('latin1').match(/%%EOF/g)).toHaveLength(1);
  });
  test('a word left on another page is shown before anything can be downloaded', async ({ page }) => {
    await load(page, 'names.pdf'); await find(page, NAME); await expect(page.getByText('9 marked')).toBeVisible();
    await page.getByRole('button', { name: 'Remove mark 2 on page 1' }).focus(); await page.keyboard.press('Enter'); await expect(page.getByText('8 marked')).toBeVisible();
    await page.getByRole('button', { name: 'Redact PDF' }).click(); await expect(page.getByTestId('still')).toContainText('1 marked word is still in the text'); await expect(page.getByTestId('left')).toHaveCount(1); await expect(page.getByTestId('result')).toHaveCount(0);
    await page.getByRole('button', { name: 'Go back and check' }).click(); await expect(page.getByTestId('still')).toHaveCount(0);
    await page.getByRole('button', { name: 'Redact PDF' }).click(); await page.getByRole('button', { name: 'Mark it too' }).click(); await expect(page.getByText('9 marked')).toBeVisible();
    await run(page, 'Redact PDF'); await clean((await save(page)).bytes);
  });
  test('words can be left on purpose', async ({ page }) => {
    await load(page, 'names.pdf'); await find(page, NAME); await expect(page.getByText('9 marked')).toBeVisible();
    await page.getByRole('button', { name: 'Remove mark 2 on page 1' }).focus(); await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Redact PDF' }).click(); await page.getByRole('button', { name: /I meant to/ }).click(); await expect(page.getByTestId('result')).toContainText('except for the words you chose to leave');
  });
  test('areas hidden under a comment box are not uncovered', async ({ page }) => {
    await load(page, 'boxed.pdf'); await expect(page.getByText('2 marked')).toBeVisible(); await expect(page.getByText('This PDF had 2 areas covered')).toBeVisible();
    // Page 2 has its box drawn on the page itself, so it isn't marked: the final check has to notice the name under it.
    await page.getByRole('button', { name: 'Redact PDF' }).click(); await page.getByRole('button', { name: 'Mark it too' }).click(); await run(page, 'Redact PDF'); await clean((await save(page)).bytes);
  });
});

test.describe('saving', () => {
  test('a signed PDF is warned about', async ({ page }) => { await load(page, 'signed.pdf'); await expect(page.getByText('This PDF is digitally signed.')).toBeVisible(); await expect(page.getByText('Automatic marking can miss things. Check every page.')).toBeVisible(); await find(page, NAME); await run(page, 'Redact PDF'); await clean((await save(page)).bytes); });
  test('a scan can be marked by hand, and OCR is suggested', async ({ page }) => {
    await open(page, 'redact', 'photos.pdf'); await expect(page.getByText(/no readable text/)).toBeVisible(); await expect(page.locator('[data-page="0"] canvas')).toBeVisible();
    const { b, x, y } = await spot(page, 0.2, 0.4); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.55, { steps: 4 }); await page.mouse.up();
    await expect(page.getByText('1 marked')).toBeVisible(); await run(page, 'Redact PDF'); expect(await pages((await save(page)).bytes)).toBe(2);
  });
  test('sixty pages stay under 10 MB', async ({ page }) => {
    await load(page, 'sixty.pdf'); await find(page, NAME); await expect(page.getByText('60 marked')).toBeVisible();
    await page.getByRole('button', { name: 'Redact PDF' }).click(); await expect(page.getByTestId('result')).toBeVisible({ timeout: 80_000 });
    const { bytes } = await save(page); console.log(`sixty pages: ${(bytes.length / 1048576).toFixed(1)} MB`); expect(bytes.length).toBeLessThan(10 * 1048576); expect(await pages(bytes)).toBe(60);
  });
  test('damaged and locked files are explained', async ({ page }) => {
    await open(page, 'redact', 'redact/damaged.pdf'); await expect(page.getByRole('alert').first()).toContainText('damaged');
    await open(page, 'redact', 'redact/locked.pdf'); await expect(page.getByRole('alert').first()).toContainText('password');
  });
});

test.describe('searchable text', () => {
  test.use({ allow: /^https:\/\/cdn\.jsdelivr\.net\/npm\/@tesseract/ });
  test('comes from the finished pictures, so nothing covered returns', async ({ page }) => {
    await load(page, 'names.pdf'); await find(page, NAME); await expect(page.getByText('9 marked')).toBeVisible(); await page.getByLabel(/Make the text searchable/).check();
    await page.getByRole('button', { name: 'Redact PDF' }).click(); await expect(page.getByTestId('result')).toBeVisible({ timeout: 85_000 });
    const { bytes } = await save(page), t = await texts(bytes); expect(t[0]).toMatch(/agreement was read out/); expect(t[2]).toBe('Third page, plain.'); await clean(bytes);
  });
});

test.describe('without a connection', () => {
  test.use({ serviceWorkers: 'allow' });
  test('works after one visit, even when opened again', async ({ page, context }) => {
    test.setTimeout(150_000);
    await page.goto('/tools/redact'); await expect(page.getByRole('status').filter({ hasText: 'Ready to use offline' })).toBeVisible({ timeout: 60_000 }); await context.setOffline(true);
    for (const again of [false, true]) {
      if (again) await page.reload();
      await page.getByTestId('file').first().setInputFiles(fx('redact/names.pdf')); await expect(page.getByText('0 marked')).toBeVisible(); await find(page, NAME); await expect(page.getByText('9 marked')).toBeVisible();
      await run(page, 'Redact PDF'); await clean((await save(page)).bytes);
    }
  });
});
