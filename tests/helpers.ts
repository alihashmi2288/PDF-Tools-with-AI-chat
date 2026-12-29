import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

export const fx = (n: string) => path.join(__dirname, 'fixtures', n);

const AI = /\/(tools\/(translate|contract-scanner|invoice-extractor|study-ai)|chat|workspace)\b/;
/** Every test also fails on a page error, on any request to another host, and when a tool outside Ask AI sends anything at all. */
export const test = base.extend<{ allow: RegExp }>({
  allow: [/^$/, { option: true }],
  page: async ({ page, allow, baseURL }, use) => {
    const bad: string[] = [];
    // Vercel adds its own toolbar to previews. It isn't part of the site, so only a preview run looks past it.
    const toolbar = (u: string) => !!process.env.PW_STATE && u.startsWith('https://vercel.live/');
    page.on('pageerror', (e) => bad.push(`page error: ${e.message}`));
    page.on('request', (r) => { const u = r.url(); if (/^https?:/.test(u) && !u.startsWith(baseURL!) && !allow.test(u) && !toolbar(u)) bad.push(`outside request: ${u}`); if (r.method() !== 'GET' && u.startsWith(baseURL!) && !AI.test(page.url())) bad.push(`something was sent: ${r.method()} ${u}`); });
    await use(page);
    expect(bad).toEqual([]);
  },
});
export { expect };

export async function open(page: Page, slug: string, ...files: string[]) {
  await page.goto(`/tools/${slug}`);
  if (files.length) await page.getByTestId('file').first().setInputFiles(files.map(fx));
}
/** Scrolls a point on a page to mid-screen, clear of the sticky toolbar, and returns where it is. */
export async function spot(page: Page, x: number, y: number, n = 0) {
  const pg = page.locator(`[data-page="${n}"]`);
  await pg.evaluate((el, y) => { const r = el.getBoundingClientRect(); window.scrollBy(0, r.top + r.height * y - innerHeight * 0.6); }, y);
  await page.waitForTimeout(150);
  const b = (await pg.boundingBox())!;
  return { b, x: b.x + b.width * x, y: b.y + b.height * y };
}
export async function run(page: Page, button: string | RegExp) {
  await page.getByRole('button', { name: button, exact: typeof button === 'string' }).click();
  await expect(page.getByTestId('result')).toBeVisible({ timeout: 45_000 });
}
export async function save(page: Page, name: string | RegExp = /^(Download|Download all as a ZIP)$/) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).first().click()]);
  return { name: d.suggestedFilename(), bytes: new Uint8Array(await readFile((await d.path())!)) };
}
export async function convert(page: Page, slug: string, files: string[], button: string | RegExp) {
  await open(page, slug, ...files);
  await run(page, button);
  return save(page);
}

export const pages = async (b: Uint8Array) => (await PDFDocument.load(b)).getPageCount();
const pdfjs = () => import('pdfjs-dist/legacy/build/pdf.mjs');
export async function items(b: Uint8Array) {
  const doc = await (await pdfjs()).getDocument({ data: b.slice(), verbosity: 0 }).promise, out: { page: number; str: string; x: number; y: number; w: number; h: number }[][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i), v = p.getViewport({ scale: 1 });
    // x and y as a reader sees them: from the top left of the displayed page.
    out.push((await p.getTextContent()).items.flatMap((t) => { if (!('str' in t) || !t.str.trim()) return []; const [x, y] = v.convertToViewportPoint(t.transform[4], t.transform[5]); return [{ page: i, str: t.str, x, y, w: v.width, h: v.height }]; }));
  }
  return out;
}
export const texts = async (b: Uint8Array) => (await items(b)).map((p) => p.map((t) => t.str).join(' '));
/** Every object in the file, including ones no page shows, with PDF's hex-written text made readable. */
export async function insides(b: Uint8Array) {
  const all = (await PDFDocument.load(b)).context.enumerateIndirectObjects().map(([, o]) => { let s = o.toString(); if (o instanceof PDFRawStream) try { s += Buffer.from(decodePDFRawStream(o).decode()).toString('latin1'); } catch { /* a picture */ } return s; });
  return all.join('\n').replace(/<([0-9A-Fa-f\s]+)>/g, (_, h: string) => Buffer.from(h.replace(/\s/g, ''), 'hex').toString('latin1').replace(/\0/g, ''));
}
