import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from 'pdf-lib';
import { expect, fx, items, open, pages, run, save, spot, test, texts } from './helpers';

const N = PDFName.of, read = (n: string) => new Uint8Array(readFileSync(fx(n)));
const unzip = async (b: Uint8Array) => { const z = await JSZip.loadAsync(b); return Promise.all(Object.keys(z.files).sort().map(async (name) => ({ name, bytes: await z.files[name].async('uint8array') }))); };
/** The bookmarks as pdf.js reads them: name, level, page counted from 1, and where on the page. */
async function marks(b: Uint8Array) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'), doc = await getDocument({ data: b.slice(), verbosity: 0 }).promise, out: { title: string; level: number; page: number | null; dest: unknown[]; url?: string; bold: boolean; color: number[] }[] = [];
  const walk = async (list: Awaited<ReturnType<typeof doc.getOutline>>, level: number) => { for (const o of list ?? []) { const d = typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest; out.push({ title: o.title, level, page: d ? (await doc.getPageIndex(d[0])) + 1 : null, dest: d ? d.slice(1).map((x: { name?: string } | number) => (typeof x === 'object' && x ? x.name : x)) : [], url: o.url ?? undefined, bold: o.bold, color: [...o.color] }); await walk(o.items, level + 1); } };
  await walk(await doc.getOutline(), 0); return out;
}
const brief = (l: Awaited<ReturnType<typeof marks>>) => l.map((m) => `${'  '.repeat(m.level)}${m.title}, ${m.page}`);

test.describe('bookmarks', () => {
  test('ones that are left alone keep their place, look and link', async ({ page }) => {
    await open(page, 'add-bookmarks', 'outline.pdf');
    const rows = page.getByTestId('marks').locator('li'); await expect(rows).toHaveCount(7);
    await expect(rows.nth(5)).toContainText('https://example.com/book');
    // Rename one, move one to another page, nest one, and delete one.
    await rows.nth(0).getByRole('textbox').fill('Opening words'); await rows.nth(3).getByRole('spinbutton').fill('8');
    await rows.nth(4).getByRole('textbox').click(); await page.getByRole('button', { name: 'Put under the one above' }).click();
    await rows.nth(6).getByRole('textbox').click(); await page.getByRole('button', { name: 'Delete bookmark' }).click();
    await run(page, 'Save PDF');
    const { name, bytes } = await save(page), m = await marks(bytes);
    expect(name).toBe('outline-bookmarks.pdf');
    expect(brief(m)).toEqual(['Opening words, 1', 'Middle, 4', '  Middle, part one, 5', '  Middle, part two, 8', '  پیش لفظ, 9', 'Our website, null']);
    expect(m[0].dest).toEqual(['XYZ', 0, 700, 0]); expect(m[0].bold).toBe(true); expect(m[0].color).toEqual([255, 0, 0]);
    expect(m[1].dest).toEqual(['FitH', 500]); expect(m[2].dest).toEqual(['XYZ', 60, 300, 0]); expect(m[5].url).toBe('https://example.com/book');
    expect(await texts(bytes)).toEqual(await texts(read('outline.pdf')));
  });

  test('a pasted list, moving with the buttons, undo, and Split by chapter afterwards', async ({ page }) => {
    await open(page, 'add-bookmarks', 'p200.pdf');
    await expect(page.getByText('no bookmarks yet')).toBeVisible();
    await page.getByRole('button', { name: 'Paste a list' }).click();
    await page.getByRole('textbox').fill('Introduction, 1\n  Aims, 3\n    Scope, 4\nمقدمہ، ۱۰\nWhat, why and how, 50\nNo page here\nToo far, 900\nIndex ........ 190');
    await page.getByRole('button', { name: 'Add these' }).click();
    await expect(page.getByRole('main').getByRole('alert')).toContainText('2 lines couldn’t be read'); await expect(page.getByRole('main').getByRole('alert')).toContainText('There is no page 900. This PDF has 200.');
    await expect(page.locator('textarea')).toHaveValue('No page here\nToo far, 900');
    const rows = page.getByTestId('marks').locator('li'); await expect(rows).toHaveCount(6);
    const names = () => rows.locator('input:not([type=number])').evaluateAll((l) => l.map((i) => (i as HTMLInputElement).value));
    await rows.nth(0).getByRole('textbox').click(); await page.getByRole('button', { name: 'Move down' }).click();
    expect(await names()).toEqual(['مقدمہ', 'Introduction', 'Aims', 'Scope', 'What, why and how', 'Index']);
    await page.getByRole('button', { name: 'Undo' }).click(); expect((await names())[0]).toBe('Introduction');
    await run(page, 'Save PDF');
    const b = (await save(page)).bytes;
    expect(brief(await marks(b))).toEqual(['Introduction, 1', '  Aims, 3', '    Scope, 4', 'مقدمہ, 10', 'What, why and how, 50', 'Index, 190']);
    await page.getByRole('button', { name: 'Split by chapter' }).click();
    await run(page, /^Split into 4 files$/);
    const z = await unzip((await save(page)).bytes);
    expect(await Promise.all(z.map((f) => pages(f.bytes)))).toEqual([9, 40, 140, 11]);
  });

  test('headings are suggested, and only the ones ticked are added', async ({ page }) => {
    await open(page, 'add-bookmarks', 'chrome-outline.pdf');
    const rows = page.getByTestId('marks').locator('li'); await expect(rows).toHaveCount(9);
    // Chrome leaves out the space where a heading runs onto a second line.
    const truth = brief(await marks(read('chrome-outline.pdf'))).map((t) => t.replace('veryawkward', 'very awkward'));
    // Clear what Chrome wrote, so only the suggestions are left.
    for (let i = 9; i > 0; i--) { await rows.first().getByRole('textbox').click(); await page.getByRole('button', { name: 'Delete bookmark' }).click(); await expect(rows).toHaveCount(i - 1); }
    await page.getByRole('button', { name: 'Suggest from headings' }).click();
    const ideas = page.getByTestId('ideas'); await expect(ideas).toBeVisible({ timeout: 30_000 });
    await expect(rows).toHaveCount(0);
    await expect(ideas.locator('li')).toHaveCount(9);
    await ideas.getByRole('checkbox', { name: 'Tomatoes' }).uncheck();
    await ideas.getByRole('button', { name: 'Add 8' }).click(); await run(page, 'Save PDF');
    const got = brief(await marks((await save(page)).bytes));
    // Urdu is read back from the page's shapes, which can differ from what was typed, so only its place is compared.
    expect(got.map((t) => t.replace(/[^\x00-\x7fé]+/g, '*').replace(/\*[ *]*/g, '*'))).toEqual(truth.filter((t) => !t.includes('Tomatoes')).map((t) => t.replace(/[^\x00-\x7fé]+/g, '*').replace(/\*[ *]*/g, '*')));
  });
});

test.describe('split by size', () => {
  test('parts are full, under the limit, in order, and the one page that is too big is named', async ({ page }) => {
    await open(page, 'split-by-size', 'weights.pdf');
    await page.getByText('Other', { exact: true }).click(); await page.getByLabel('Size in MB').fill('1'); await page.getByLabel('Size in MB').blur();
    await run(page, 'Split PDF');
    await expect(page.getByText('Page 9 is larger than 1 MB on its own')).toBeVisible(); await expect(page.getByRole('button', { name: 'Compress PDF' })).toBeVisible();
    const parts = await unzip((await save(page)).bytes), seen: string[] = [];
    for (const [i, p] of parts.entries()) {
      const t = await texts(p.bytes); seen.push(...t.map((x) => /Weighed \d+/.exec(x)![0]));
      if (t.length === 1 && t[0].includes('Weighed 9 ')) { expect(p.bytes.length).toBeGreaterThan(1e6); continue; }
      expect(p.bytes.length).toBeLessThanOrEqual(1e6);
      // One more page would not have fitted.
      const next = parts[i + 1]; if (!next) continue;
      const all = await PDFDocument.create(), own = await PDFDocument.load(p.bytes), after = await PDFDocument.load(next.bytes);
      for (const q of [...await all.copyPages(own, own.getPageIndices()), ...await all.copyPages(after, [0])]) all.addPage(q);
      expect((await all.save()).length).toBeGreaterThan(1e6);
    }
    expect(seen).toEqual(Array.from({ length: 24 }, (_, i) => `Weighed ${i + 1}`));
  });
  test('a file that is already small enough, and a long one of small pages', async ({ page }) => {
    await open(page, 'split-by-size', 'one.pdf'); await page.getByRole('button', { name: 'Split PDF', exact: true }).click();
    await expect(page.getByText('already under 20 MB')).toBeVisible();
    await open(page, 'split-by-size', 'p200.pdf'); await page.getByText('Other', { exact: true }).click(); await page.getByLabel('Size in MB').fill('0.05'); await page.getByLabel('Size in MB').blur();
    await run(page, 'Split PDF');
    const parts = await unzip((await save(page)).bytes); let n = 0;
    for (const p of parts) { expect(p.bytes.length).toBeLessThanOrEqual(50_000); n += await pages(p.bytes); }
    expect(n).toBe(200);
  });
});

test.describe('split by text', () => {
  const plan = JSON.parse(readFileSync(fx('invoices30.json'), 'utf8')) as { no: string; customer: string; from: number; pages: number }[];
  test('30 invoices, some with two pages, named from their numbers', async ({ page }) => {
    await open(page, 'split-by-text', 'invoices30.pdf');
    await page.getByLabel('Words on the first page').fill('invoice no'); await page.getByText('From the text', { exact: true }).click();
    await page.getByRole('button', { name: 'Show the files' }).click();
    await expect(page.getByTestId('plan')).toContainText('31 files from 41 pages. The text was found on 30 pages.', { timeout: 30_000 });
    await run(page, 'Split into 31 files');
    const z = await unzip((await save(page)).bytes); expect(z.length).toBe(31);
    const by = Object.fromEntries(z.map((f) => [f.name, f.bytes])), used = new Map<string, number>();
    expect((await texts(by['invoices30-before-first-match.pdf']))[0]).toContain('Batch cover sheet');
    for (const p of plan) {
      const base = `invoice no ${p.no.replace('/', '_')}`, k = (used.get(base) ?? 0) + 1; used.set(base, k);
      const t = await texts(by[`${base}${k > 1 ? `-${k}` : ''}.pdf`]);
      expect(t.length).toBe(p.pages); expect(t[0]).toContain(`Invoice No: ${p.no}`); expect(t[0]).toContain(p.customer);
      if (p.pages === 2) expect(t[1]).toContain('Continued');
    }
  });
  test('capitals, whole words, and changing the plan by hand', async ({ page }) => {
    await open(page, 'split-by-text', 'invoices30.pdf');
    const words = page.getByLabel('Words on the first page'), show = page.getByRole('button', { name: 'Show the files' }), told = page.getByTestId('plan'), back = page.getByRole('button', { name: 'Change what to look for' });
    // "invoice notes" holds "invoice no", but not as whole words.
    await words.fill('invoice no'); await page.getByLabel('Match capital letters').check(); await show.click();
    await expect(page.getByText('wasn’t found on any page')).toBeVisible({ timeout: 30_000 });
    await page.getByLabel('Whole words only').uncheck(); await show.click(); await expect(told).toContainText('31 files'); await back.click();
    await words.fill('Continued'); await show.click(); await expect(told).toContainText('11 files');
    // The first file is everything before the first match. Join, then cut somewhere else.
    await page.getByRole('button', { name: 'Join to the file above' }).first().click(); await expect(told).toContainText('10 files');
    await page.getByRole('button', { name: 'Start a new file at page 2', exact: true }).click(); await expect(told).toContainText('11 files');
    await page.getByLabel('Name of file 1', { exact: true }).fill('Cover: a/b'); await run(page, 'Split into 11 files');
    const z = await unzip((await save(page)).bytes); expect(await pages(z.find((f) => f.name === 'Cover_ a_b.pdf')!.bytes)).toBe(1);
    expect((await Promise.all(z.map((f) => pages(f.bytes)))).reduce((a, b) => a + b)).toBe(41);
  });
  test('a new file each time the customer number changes', async ({ page }) => {
    await open(page, 'split-by-text', 'invoices30.pdf');
    await page.getByText('When text changes').click(); await page.getByRole('button', { name: 'Next page' }).click();
    const a = await spot(page, 0.58, 0.095, 1), b = { x: a.b.x + a.b.width * 0.95, y: a.b.y + a.b.height * 0.115 };
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up();
    await expect(page.getByTestId('seen')).toContainText('Customer C-500');
    await page.getByText('From the text', { exact: true }).click(); await page.getByRole('button', { name: 'Show the files' }).click();
    // The cover has nothing in the box, then there are six customers with five invoices each.
    await expect(page.getByTestId('plan')).toContainText('7 files', { timeout: 30_000 }); await run(page, 'Split into 7 files');
    const z = await unzip((await save(page)).bytes);
    for (let c = 500; c < 506; c++) { const own = plan.filter((p) => p.customer === `C-${c}`), f = z.find((f) => f.name === `Customer C-${c}.pdf`)!; expect(await pages(f.bytes)).toBe(own.reduce((s, p) => s + p.pages, 0)); expect((await texts(f.bytes))[0]).toContain(own[0].no); }
  });
  test('a scan is sent to OCR', async ({ page }) => {
    await open(page, 'split-by-text', 'photos.pdf'); await page.getByLabel('Words on the first page').fill('Invoice'); await page.getByRole('button', { name: 'Show the files' }).click();
    await expect(page.getByRole('button', { name: 'OCR PDF' })).toBeVisible({ timeout: 30_000 });
  });
});

test.describe('cut in half', () => {
  /** What a reader sees on each page: only text inside the page, and the links on it. */
  const seen = async (b: Uint8Array) => {
    const t = (await items(b)).map((p) => p.filter((x) => x.x >= -1 && x.x <= x.w && x.y >= 0 && x.y <= x.h).map((x) => x.str).join(' ')), d = await PDFDocument.load(b);
    return d.getPages().map((p, i) => [t[i], ...(p.node.Annots()?.asArray() ?? []).map((a) => { const o = d.context.lookup(a) as PDFDict; expect((o.get(N('P')) as PDFRef).tag).toBe(p.ref.tag); return /example\.com\/(\w+)/.exec(String((o.lookup(N('A')) as PDFDict).get(N('URI'))))![1]; })].join('|'));
  };
  test('spreads become single pages, sideways and cropped ones too, and the cover stays whole', async ({ page }) => {
    await open(page, 'split-in-half', 'spreads.pdf');
    await expect(page.getByTestId('plan')).toContainText('4 of 5 pages will be cut, making 9 pages. Left whole: 1.');
    await run(page, 'Cut in half');
    await expect(page.getByTestId('result').getByText('hidden, not deleted')).toBeVisible();
    const b = (await save(page)).bytes;
    expect(await seen(b)).toEqual(['COVER', ...[1, 2, 3, 4].flatMap((i) => [`Spread ${i} L|${i}L`, `Spread ${i} R|${i}R`])]);
    for (const p of (await items(b)).slice(1)) { expect(p[0].w).toBeCloseTo(421, 0); expect(p[0].h).toBeCloseTo(595, 0); }
  });
  test('right half first, a line moved for one page, and pages left out', async ({ page }) => {
    await open(page, 'split-in-half', 'spreads.pdf');
    await expect(page.getByTestId('plan')).toContainText('4 of 5');
    await page.getByRole('radio', { name: 'Right', exact: true }).check({ force: true }); await page.getByLabel('Pages to leave whole').fill('1, 5');
    await page.getByLabel('Move the line on page 2 only').check(); await page.getByLabel('Where to cut').fill('40');
    await run(page, 'Cut in half');
    const b = (await save(page)).bytes, w = (await items(b)).map((p) => Math.round(p[0].w));
    expect(await seen(b)).toEqual(['COVER', ...[1, 2, 3].flatMap((i) => [`Spread ${i} R|${i}R`, `Spread ${i} L|${i}L`]), 'Spread 4 L Spread 4 R|4L|4R']);
    expect(w).toEqual([420, 505, 337, 421, 421, 421, 421, 842]);
  });
});

test.describe('mix', () => {
  test('ten fronts and ten reversed backs', async ({ page }) => {
    await open(page, 'mix-pdf', 'fronts.pdf'); await page.getByTestId('file').first().setInputFiles(fx('backs-reversed.pdf'));
    await page.getByLabel('Reverse the second file').check();
    await expect(page.getByTestId('order').locator('li')).toHaveCount(20);
    await expect(page.getByTestId('order').locator('li').nth(1)).toContainText('Second, page 10');
    await run(page, 'Mix the pages');
    const b = (await save(page)).bytes; expect(await texts(b)).toEqual(Array.from({ length: 20 }, (_, i) => `Side ${i + 1}`));
    // The link on the first page still goes to side 9.
    const d = await PDFDocument.load(b), link = d.context.lookup(d.getPage(0).node.Annots()!.get(0)) as PDFDict, dest = link.lookup(N('Dest')) as PDFArray;
    expect((dest.get(0) as PDFRef).tag).toBe(d.getPage(8).ref.tag);
  });
  test('page counts that don’t match, several at a time, and swapping', async ({ page }) => {
    await open(page, 'mix-pdf', 'nine.pdf'); await page.getByTestId('file').first().setInputFiles(fx('fronts.pdf'));
    await page.getByLabel('Pages at a time from the first file').fill('4');
    await expect(page.getByTestId('uneven')).toContainText('The first file has 9 pages and the second has 10');
    await run(page, 'Mix the pages');
    expect(await texts((await save(page)).bytes)).toEqual([1, 2, 3, 4, 1, 5, 6, 7, 8, 3, 9, 5, 7, 9, 11, 13, 15, 17, 19].map((n) => `Side ${n}`));
    await page.getByRole('button', { name: /Change|Back/ }).first().click();
    await page.getByRole('button', { name: 'Swap the files' }).click(); await page.getByText('Leave out', { exact: true }).click();
    await expect(page.getByText('will be left out')).toBeVisible();
    await run(page, 'Mix the pages');
    expect((await texts((await save(page)).bytes)).slice(0, 5)).toEqual([1, 3, 5, 7, 1].map((n) => `Side ${n}`));
  });
});

test('pages per sheet: the pages can be seen, with a thin line around each', async ({ page }) => {
  /** How much of what is drawn is white, and how much is nearly black. */
  const shades = async (where: import('@playwright/test').Locator) => where.evaluate((c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let white = 0, dark = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 255) continue; if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240) white++; else if (d[i] < 90 && d[i + 1] < 90 && d[i + 2] < 90) dark++; } return { white: white / (d.length / 4), dark: dark / (d.length / 4) }; });
  for (const n of ['2', '4', '6', '9']) {
    await open(page, 'n-up', 'report.pdf'); await page.getByText(n, { exact: true }).click(); await run(page, 'Create sheets');
    const { bytes } = await save(page);
    await page.goto('/tools/view'); await page.getByTestId('file').first().setInputFiles({ name: 'sheets.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
    const sheet = page.locator('[data-page="0"] canvas').first(); await expect.poll(async () => (await sheet.count()) ? (await shades(sheet)).dark : 0).toBeGreaterThan(0);
    const s = await shades(sheet); expect(s.white).toBeGreaterThan(0.85); expect(s.dark).toBeLessThan(0.1);
  }
});

test.describe('booklet', () => {
  /** The page numbers on each side of a sheet, left then right. */
  const sides = async (b: Uint8Array) => (await items(b)).map((p) => [0, 1].map((k) => p.filter((t) => (t.x > t.w / 2 ? 1 : 0) === k).map((t) => Number(t.str.replace('Side ', '')))[0] ?? 0));
  test('ten pages on Letter, and the same read from right to left', async ({ page }) => {
    await open(page, 'n-up', 'ten.pdf'); await page.getByText('Booklet', { exact: true }).click(); await page.getByText('Letter', { exact: true }).click();
    await run(page, 'Create sheets');
    const b = (await save(page)).bytes, want = [[0, 1], [2, 0], [10, 3], [4, 9], [8, 5], [6, 7]]; expect(await sides(b)).toEqual(want);
    const s = (await PDFDocument.load(b)).getPage(0).getSize(); expect([s.width, s.height]).toEqual([792, 612]);
    await page.getByRole('button', { name: /Change|Back/ }).first().click(); await page.getByLabel('Read from right to left').check(); await run(page, 'Create sheets');
    expect(await sides((await save(page)).bytes)).toEqual(want.map(([l, r]) => [r, l]));
  });
  test('eight pages, and searching for “booklet” finds it', async ({ page }) => {
    await page.goto('/'); await page.keyboard.press('Control+k');
    for (const [words, name] of [['booklet', 'Pages per sheet'], ['alternate mix', 'Mix two PDFs'], ['outline', 'bookmarks'], ['email limit', 'Split by file size']]) { await page.getByRole('combobox').fill(words); await expect(page.getByRole('option').filter({ hasText: name }).first()).toBeVisible(); }
    await page.keyboard.press('Escape');
    await open(page, 'n-up', 'eight.pdf'); await page.getByText('Booklet', { exact: true }).click(); await run(page, 'Create sheets');
    const b = (await save(page)).bytes; expect(await sides(b)).toEqual([[8, 1], [2, 7], [6, 3], [4, 5]]);
    const s = (await PDFDocument.load(b)).getPage(0).getSize(); expect(s.width).toBeCloseTo(841.89, 1);
  });
});

test('locked, damaged and signed files say so in each tool', async ({ page }) => {
  for (const slug of ['add-bookmarks', 'split-by-text', 'split-in-half']) {
    await open(page, slug, 'locked.pdf'); await expect(page.getByRole('main').getByRole('alert')).toContainText(/password/i);
    await open(page, slug, 'corrupt.pdf'); await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
    await open(page, slug, 'signed-one.pdf'); if (slug !== 'split-by-text') await expect(page.getByTestId('signed')).toBeVisible();
  }
});
