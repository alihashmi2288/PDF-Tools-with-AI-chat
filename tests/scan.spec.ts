import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import type { Page } from '@playwright/test';
import { expect, fx, insides, open, run, save, test } from './helpers';
import { type Quad, findPaper, paperSize } from '../src/lib/engine/scan';
import { TOOLS } from '../src/lib/tools';

// The tool stays off the site until it has been tried on real phones. These run as soon as it's in the tool list.
test.skip(!TOOLS.some((t) => t.slug === 'scan-to-pdf'), 'Scan to PDF isn’t on the site yet');

// A pretend camera that shows one of the sample photos. It isn't a real phone: that still needs a person.
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${fx('camera.mjpeg')}`] } });
const shot = (n: string) => path.join(__dirname, 'samples', 'scan', `${n}.jpg`), truth = JSON.parse(readFileSync(path.join(__dirname, 'samples', 'scan', 'corners.json'), 'utf8')) as Record<string, { quad: Quad | null; w: number; h: number }>, main = (p: Page) => p.getByRole('main');
const choose = (page: Page, ...n: string[]) => page.getByTestId('file').first().setInputFiles(n.map(shot)), cards = (page: Page) => page.getByTestId('pages').getByRole('listitem'), ready = (page: Page, n: number) => expect(page.getByTestId('pages').locator('img')).toHaveCount(n);
const pics = async (b: Uint8Array) => (await PDFDocument.load(b)).context.enumerateIndirectObjects().flatMap(([, o]) => (o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image') ? [{ w: (o.dict.lookup(PDFName.of('Width')) as PDFNumber).asNumber(), h: (o.dict.lookup(PDFName.of('Height')) as PDFNumber).asNumber(), bits: (o.dict.lookup(PDFName.of('BitsPerComponent')) as PDFNumber).asNumber(), size: o.contents.length }] : []));
/** Notes every camera track that is started, so a test can see it being turned off. */
const watch = (page: Page) => page.addInitScript(() => { const w = window as unknown as { tracks: MediaStreamTrack[] }; w.tracks = []; const m = navigator.mediaDevices, real = m.getUserMedia.bind(m); m.getUserMedia = async (c) => { const s = await real(c); w.tracks.push(...s.getTracks()); return s; }; });
/** How many camera tracks were ever started, and how many are on now. (In dev, React starts things twice, so "ever" can be more than one.) */
const used = (page: Page) => page.evaluate(() => (window as unknown as { tracks: MediaStreamTrack[] }).tracks.length);
const live = (page: Page) => page.evaluate(() => (window as unknown as { tracks: MediaStreamTrack[] }).tracks.filter((t) => t.readyState === 'live').length);

test('paper edges are found within a hundredth of the photo, and never on an empty desk', async ({ page }) => {
  test.setTimeout(150_000); await page.goto('/tools/scan-to-pdf');
  for (const [n, t] of Object.entries(truth)) {
    const [w, h, b64] = await page.evaluate(async (src) => { const b = await createImageBitmap(await (await fetch(src)).blob(), { imageOrientation: 'from-image' }), k = 1000 / Math.max(b.width, b.height), c = document.createElement('canvas'); c.width = b.width * k; c.height = b.height * k; const g = c.getContext('2d')!; g.drawImage(b, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height).data; let s = ''; for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode(...d.subarray(i, i + 0x8000)); return [c.width, c.height, btoa(s)] as const; }, `data:image/jpeg;base64,${readFileSync(shot(n)).toString('base64')}`);
    const q = findPaper({ data: new Uint8ClampedArray(Buffer.from(b64, 'base64')), width: w, height: h });
    if (!t.quad) { expect(q, n).toBeNull(); continue; }
    expect(q, n).not.toBeNull(); q!.forEach((p, i) => expect(Math.hypot((p[0] - t.quad![i][0]) * w, (p[1] - t.quad![i][1]) * h) / Math.max(w, h), `${n}, corner ${i + 1}`).toBeLessThan(0.01));
    // Every sheet in the samples is A4, apart from the receipt. Its true shape has to come out, however it was tilted.
    const s = paperSize(q!, w, h); expect(Math.abs(s.h / s.w / (n === 'receipt' ? 1754 / 700 : 1754 / 1240) - 1), `${n}, shape`).toBeLessThan(0.025);
  }
});

test('the camera starts only when asked, finds the page, takes several, and turns off', async ({ page }) => {
  test.skip(!!process.env.PW_BROWSER, 'only Chrome has a pretend camera');
  await watch(page); await page.goto('/tools/scan-to-pdf'); await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible(); expect(await used(page)).toBe(0);
  await page.getByRole('button', { name: 'Start camera' }).click(); await expect(page.getByTestId('outline')).toBeAttached(); expect(await live(page)).toBe(1);
  for (let i = 1; i <= 3; i++) { await page.getByRole('button', { name: 'Take picture' }).click(); await expect(page.getByRole('list', { name: 'Pages so far' }).getByRole('listitem')).toHaveCount(i); }
  await page.getByRole('button', { name: 'Done' }).click(); expect(await live(page)).toBe(0); await ready(page, 3); await run(page, 'Save 3 pages as a PDF');
  const { name, bytes } = await save(page); expect(name).toMatch(/^scan-\d{4}-\d\d-\d\d\.pdf$/); expect((await PDFDocument.load(bytes)).getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())])).toEqual([[595, 842], [595, 842], [595, 842]]);
});

test('the camera turns off when the page is hidden and when the person leaves', async ({ page }) => {
  test.skip(!!process.env.PW_BROWSER, 'only Chrome has a pretend camera');
  await watch(page); await page.goto('/tools/scan-to-pdf'); await page.getByRole('button', { name: 'Start camera' }).click(); await expect(page.getByTestId('outline')).toBeAttached();
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); expect(await live(page)).toBe(0); await expect(main(page)).toContainText('The camera was turned off');
  await page.evaluate(() => Object.defineProperty(document, 'hidden', { value: false, configurable: true })); await page.getByRole('button', { name: 'Start camera' }).click(); await expect(page.getByTestId('outline')).toBeAttached(); expect(await live(page)).toBe(1);
  await page.getByRole('link', { name: 'PDF tools' }).first().click(); await page.waitForURL((u) => !u.pathname.includes('scan-to-pdf')); await expect.poll(() => live(page).catch(() => 0)).toBe(0);
});

test('coming from another page of the site, the camera still starts', async ({ page }) => {
  test.skip(!!process.env.PW_BROWSER, 'only Chrome has a pretend camera');
  await page.goto('/tools/ocr'); await page.locator('a[href="/tools/scan-to-pdf"]:visible').first().click(); await page.waitForURL('**/tools/scan-to-pdf'); await page.waitForLoadState('load');
  await expect.poll(() => page.evaluate(() => (document as unknown as { featurePolicy: { allowsFeature: (f: string) => boolean } }).featurePolicy.allowsFeature('camera')).catch(() => false)).toBe(true); await page.getByRole('button', { name: 'Start camera' }).click(); await expect(page.getByTestId('outline')).toBeAttached();
});

test('only the scan page may use the camera', async ({ request }) => {
  const rule = async (p: string) => (await request.get(p)).headers()['permissions-policy']; expect(await rule('/tools/scan-to-pdf')).toContain('camera=(self)'); for (const p of ['/', '/tools/merge', '/tools/ocr', '/chat', '/privacy']) expect(await rule(p), p).toContain('camera=()');
});

for (const [error, words] of [['NotAllowedError', 'isn’t allowed to use the camera'], ['NotFoundError', 'No camera was found'], ['NotReadableError', 'Another app is using the camera']]) test(`camera trouble is explained, and photos still work: ${error}`, async ({ page }) => {
  await page.addInitScript((e) => { if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} }); navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', e)); }, error); await page.goto('/tools/scan-to-pdf'); await page.getByRole('button', { name: 'Start camera' }).click(); await expect(main(page).getByRole('alert')).toContainText(words); await expect(page.getByRole('button', { name: 'Choose photos' })).toBeVisible();
  await choose(page, 'plain'); await ready(page, 1);
});

test('photos: details removed, order, turning, deleting and corners', async ({ page }) => {
  await page.goto('/tools/scan-to-pdf'); await choose(page, 'phone', 'receipt', 'sideways', 'nothing'); await expect(cards(page)).toHaveCount(4); await ready(page, 4);
  await page.getByRole('button', { name: 'Delete page 4' }).click(); await page.getByRole('button', { name: 'Move page 3 earlier' }).click(); await page.getByRole('button', { name: 'Edit page 1' }).click();
  await page.getByRole('button', { name: 'Turn right' }).click(); const c = page.getByRole('button', { name: 'Top left corner' }), was = await c.getAttribute('style'); await c.focus(); await page.keyboard.press('Shift+ArrowRight'); await expect(c).not.toHaveAttribute('style', was!);
  await page.getByRole('button', { name: 'Find edges' }).click(); await expect(c).toHaveAttribute('style', was!); await c.scrollIntoViewIfNeeded(); const b = (await c.boundingBox())!; await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + 60, b.y + 60, { steps: 4 }); await page.mouse.up(); await expect(c).not.toHaveAttribute('style', was!);
  await page.getByRole('button', { name: 'Done with this page' }).click(); await run(page, 'Save 3 pages as a PDF'); const { bytes } = await save(page), doc = await PDFDocument.load(bytes);
  // The first was turned. The second is an upright sheet in a wide photo. The receipt is long and thin, so it moved to last.
  expect(doc.getPages().map((p) => (p.getWidth() > p.getHeight() ? 'wide' : 'tall'))).toEqual(['wide', 'tall', 'tall']); const s = (await pics(bytes)).map((p) => p.w / p.h); expect(s).toHaveLength(3); expect(s[0]).toBeGreaterThan(1.2); expect(Math.abs(s[1] - 0.707)).toBeLessThan(0.03); expect(s[2]).toBeLessThan(0.45);
  const all = Buffer.from(bytes).toString('latin1') + (await insides(bytes)); for (const w of ['ExampleCam', 'Model Nine', 'Exif', 'GPS']) expect(all).not.toContain(w);
});

test('looks, paper and sensible file sizes', async ({ page }) => {
  test.setTimeout(150_000); const sizes: Record<string, number> = {};
  for (const [look, bits] of [['Colour', 8], ['Grey', 8], ['Black and white', 1]] as const) { await page.goto('/tools/scan-to-pdf'); await choose(page, 'shadow'); await ready(page, 1); await main(page).getByText(look, { exact: true }).click(); await main(page).getByText('Its own shape', { exact: true }).click(); await run(page, 'Save 1 page as a PDF'); const { bytes } = await save(page), [p] = await pics(bytes); expect(p.bits).toBe(bits); sizes[look] = bytes.length; expect(bytes.length).toBeLessThan(1_500_000); const s = (await PDFDocument.load(bytes)).getPage(0).getSize(); expect(Math.abs(s.width / s.height - p.w / p.h)).toBeLessThan(0.01); }
  expect(sizes['Black and white']).toBeLessThan(sizes.Colour);
  await page.goto('/tools/scan-to-pdf'); await choose(page, 'plain'); await ready(page, 1); await main(page).getByText('Letter', { exact: true }).click(); await run(page, 'Save 1 page as a PDF'); expect((await PDFDocument.load((await save(page)).bytes)).getPage(0).getSize()).toEqual({ width: 612, height: 792 });
});

test('files that aren’t photos are named', async ({ page }) => {
  await page.goto('/tools/scan-to-pdf'); await page.getByTestId('file').first().setInputFiles([{ name: 'words.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('hello') }, { name: 'IMG_1.HEIC', mimeType: 'image/heic', buffer: Buffer.from('hello') }]); await expect(main(page).getByRole('alert')).toContainText('words.jpg'); await expect(main(page).getByRole('alert')).toContainText('HEIC photo');
});

test.describe('with the OCR language file', () => { test.use({ allow: /^https:\/\/cdn\.jsdelivr\.net\/npm\/@tesseract/ });
test('OCR can read a black and white scan', async ({ page }) => {
  test.setTimeout(150_000); await page.goto('/tools/scan-to-pdf'); await choose(page, 'dim'); await ready(page, 1); await main(page).getByText('Black and white', { exact: true }).click(); await run(page, 'Save 1 page as a PDF'); const { bytes } = await save(page);
  await open(page, 'ocr'); await page.getByTestId('file').first().setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes) }); await page.getByRole('button', { name: /text|OCR|recogn/i }).last().click(); await expect(page.getByTestId('result')).toContainText(/Garden club report/i, { timeout: 120_000 });
});
});
