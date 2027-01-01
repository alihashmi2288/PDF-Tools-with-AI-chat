import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, marks, read, run, save, test } from './helpers';
import { TOOLS } from '../src/lib/tools';

// The tool stays off the site until it has been tried on real books. These run as soon as it's in the tool list.
test.skip(!TOOLS.some((t) => t.slug === 'mobi-to-pdf'), 'MOBI to PDF isn’t on the site yet');
const book = (n: string) => path.join(__dirname, 'samples', 'mobi', n);
const convert = async (page: import('@playwright/test').Page, ...n: string[]) => { await page.goto('/tools/mobi-to-pdf'); await page.getByTestId('file').first().setInputFiles(n.map(book)); await run(page, 'Convert to PDF'); return save(page); };

test('an older book keeps its chapters, words, pictures, links and contents list', async ({ page }) => {
  const { name, bytes } = await convert(page, 'garden.mobi'), text = await read(bytes), all = text.join(' '); expect(name).toBe('garden.pdf');
  for (let i = 1; i < 60; i++) expect(all).toContain(`Paragraph ${i} of the first chapter.`); for (const w of ['One: The gate', 'A smaller part', 'Zoë went to the café. “Quoted”, she said — twice.', 'دوسرا']) expect(all).toContain(w);
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'), d = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise, at = async (dest: unknown) => (await d.getPageIndex((dest as never[])[0])) + 1, page1 = (w: string) => text.findIndex((t, i) => i > 1 && t.includes(w)) + 1, list = (await d.getOutline())!;
  expect(list.map((o) => o.title)).toEqual(['One: The gate', 'Two: Café & اردو']); expect(list[0].items.map((o) => o.title)).toEqual(['A smaller part']); expect([await at(list[0].dest), await at(list[0].items[0].dest), await at(list[1].dest)]).toEqual([page1('One: The gate'), page1('A smaller part'), page1('Two: Café')]);
  const links = (await Promise.all(Array.from({ length: d.numPages }, async (_, i) => (await (await d.getPage(i + 1)).getAnnotations()).map((a) => [i + 1, a])))).flat() as [number, { url?: string; dest?: unknown }][]; expect(links.some(([, a]) => a.url === 'https://example.com/seeds')).toBe(true); const back = links.filter(([p, a]) => p === d.numPages && a.dest); expect(back.length).toBeGreaterThan(0); expect(await at(back[0][1].dest)).toBe(page1('A smaller part'));
});
// Alice’s Adventures in Wonderland, as Project Gutenberg publishes it, licence included (gutenberg.org/ebooks/11).
test('a real book in the newer AZW3 format opens, with its chapters and words', async ({ page }) => {
  const { name, bytes } = await convert(page, 'alice.azw3'), text = await read(bytes), all = text.join(' ').replace(/\s+/g, ' '); expect(name).toBe('alice.pdf');
  expect(text.map((t, i) => (t.trim() ? 0 : i + 1)).filter(Boolean), 'only the cover has no words').toEqual([1]);
  for (const w of ['Alice was beginning to get very tired of sitting by her sister', 'Off with her head', 'Beautiful Soup', 'remembering her own child-life, and the happy summer days']) expect(all.toLowerCase()).toContain(w.toLowerCase());
  const list = (await marks(bytes)).filter((m) => /^CHAPTER/i.test(m.title)), at = list.map((m) => m.page!); expect(list.length).toBe(12); expect(at).toEqual([...at].sort((x, y) => x - y)); expect(new Set(at).size).toBe(12);
  // Each bookmark opens its own chapter, not the contents page that also names it.
  for (const [i, words] of [[0, 'Alice was beginning to get very tired'], [1, 'Curiouser and curiouser'], [6, 'There was a table set out under a tree'], [11, 'cried Alice, quite forgetting']] as const) expect(text[at[i] - 1].replace(/\s+/g, ' '), list[i].title).toContain(words);
});
test('Windows letters, no packing, no contents list, and a picture that is missing', async ({ page }) => {
  const { bytes } = await convert(page, 'plain.mobi'); expect((await read(bytes)).join(' ')).toContain('Café “plain” words.'); await expect(page.getByTestId('result')).toContainText('no contents list'); await expect(page.getByTestId('result')).toContainText('1 picture');
});
test('locked, cut, unknown and wrong files each get a clear reason, and one bad book doesn’t stop the rest', async ({ page }) => {
  for (const [f, why] of [['locked.mobi', 'copy-protected (DRM)'], ['store.azw', 'copy-protected (DRM)'], ['kfx.azw3', 'KFX'], ['cut.mobi', 'cut short']]) { await page.goto('/tools/mobi-to-pdf'); await page.getByTestId('file').first().setInputFiles(book(f)); await page.getByRole('button', { name: 'Convert to PDF' }).click(); await expect(page.getByRole('main').getByRole('alert')).toContainText(why); }
  await page.goto('/tools/mobi-to-pdf'); await page.getByTestId('file').first().setInputFiles({ name: 'x.mobi', mimeType: '', buffer: readFileSync(__filename) }); await page.getByRole('button', { name: 'Convert to PDF' }).click(); await expect(page.getByRole('main').getByRole('alert')).toContainText('doesn’t look like a MOBI');
  await convert(page, 'locked.mobi', 'plain.mobi'); await expect(page.getByTestId('result')).toContainText('locked.mobi');
});
