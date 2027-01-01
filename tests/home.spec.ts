import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { fx } from './helpers';
import { CATEGORIES, TOOLS, toolPath } from '../src/lib/tools';

const group = (page: Page, name: RegExp) => page.getByRole('radio', { name });
const shown = (page: Page) => page.locator('.cards a').evaluateAll((l) => l.filter((a) => a.getClientRects().length).map((a) => a.getAttribute('href')));
const NAMES: Record<string, RegExp> = { organize: /^Organize/, edit: /^Edit/, from: /^From PDF/, to: /^To PDF/, secure: /^Sign and secure/, ai: /^Ask AI/ };

test('every tool has a drawing and sits in its group', async ({ page }) => {
  await page.goto('/');
  expect(await shown(page)).toHaveLength(12);
  for (const c of CATEGORIES) {
    await group(page, NAMES[c.id]).check({ force: true });
    expect(await shown(page), c.name).toEqual(TOOLS.filter((t) => t.cat === c.id).map(toolPath));
  }
  await expect(page.getByText('These send the document’s text to Google Gemini.')).toBeVisible();
  await group(page, /^All/).check({ force: true });
  expect((await shown(page)).sort()).toEqual(TOOLS.map(toolPath).sort());
  const bad = await page.locator('.cards a').evaluateAll((l) => l.filter((a) => !a.querySelector('svg')?.childElementCount || !a.querySelector('b')?.textContent || !a.querySelector('span')?.textContent).map((a) => a.getAttribute('href')));
  expect(bad, 'cards with something missing').toEqual([]);
});

test('no drawing is cut off at its edges', async ({ page }) => {
  await page.goto('/'); await group(page, /^All/).check({ force: true });
  const cut = await page.locator('.cards svg').evaluateAll((l) => (l as SVGSVGElement[]).filter((s) => s.getClientRects().length).filter((s) => {
    // Browsers disagree on whether a line's thickness counts, so this measures the shapes themselves.
    const f = s.viewBox.baseVal; return ([...s.children] as SVGGraphicsElement[]).some((c) => { const b = c.getBBox(), m = c.transform.baseVal.consolidate()?.matrix; return [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].some(([p, q]) => { const x = m ? m.a * p + m.c * q + m.e : p, y = m ? m.b * p + m.d * q + m.f : q; return x < f.x - 0.5 || x > f.x + f.width + 0.5 || y < -1 || y > 57; }); });
  }).map((s) => s.nextElementSibling?.textContent));
  expect(cut).toEqual([]);
});

test('Back from a tool returns to the same group', async ({ page }) => {
  await page.goto('/'); await group(page, NAMES.to).check({ force: true });
  await page.locator('.cards a[href="/tools/excel-to-pdf"]').click(); await expect(page).toHaveURL(/excel-to-pdf$/); await expect(page.getByRole('heading', { level: 1 })).toContainText('Excel');
  await page.goBack(); await expect(group(page, NAMES.to)).toBeChecked(); await expect(page.locator('.cards a[href="/tools/excel-to-pdf"]')).toBeVisible();
  await page.reload(); await expect(group(page, NAMES.to)).toBeChecked();
  await group(page, /^Most used/).check({ force: true }); await expect(page).toHaveURL(/\/$/);
});

test('a tool page’s link to its group opens that group, from the top', async ({ page }) => {
  await page.goto('/tools/csv-to-pdf'); await page.evaluate(() => scrollTo(0, 300));
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Convert to PDF' }).click();
  await expect(group(page, NAMES.to)).toBeChecked(); await expect(page.locator('.cards a[href="/tools/csv-to-pdf"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(5);
});

test('"See all" shows every tool and keeps the buttons in view', async ({ page }) => {
  await page.goto('/'); await page.getByRole('link', { name: `See all ${TOOLS.length} tools` }).click();
  await expect(group(page, /^All/)).toBeChecked(); expect(await shown(page)).toHaveLength(TOOLS.length);
  await expect(page.locator('.groups')).toBeInViewport();
  await page.locator('.cards a[href="/tools/rotate"]').click(); await expect(page.getByRole('heading', { level: 1 })).toContainText('Rotate');
  await page.goBack(); await expect(group(page, /^All/)).toBeChecked(); await expect(page.locator('.cards a[href="/tools/rotate"]')).toBeVisible();
});

test('groups work with the keyboard, and show where you are', async ({ page, browserName }) => {
  await page.goto('/'); await group(page, /^Most used/).focus(); await page.keyboard.press('ArrowRight'); await expect(group(page, /^All/)).toBeChecked();
  await page.keyboard.press('ArrowRight'); await expect(group(page, NAMES.organize)).toBeChecked(); expect(await shown(page)).toContain('/tools/rotate');
  expect(await page.locator('.groups input:checked + span').evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid');
  // Safari leaves links out of the Tab order unless its owner turns that on, and its test build has no way to, so this last step is for the others.
  if (browserName !== 'webkit') { await page.keyboard.press('Tab'); await expect(page.locator('.cards a[href="/tools/merge"]:visible')).toBeFocused(); }
});

test('a group picked while the page is still starting survives a visit to a tool', async ({ page }) => {
  let go = () => {}; const wait = new Promise<void>((r) => { go = r; });
  await page.route('**/_next/static/**/*.js', async (r) => { await wait; await r.continue(); });
  await page.goto('/', { waitUntil: 'commit' }); await group(page, NAMES.edit).check({ force: true }); await expect(page.locator('.cards a[href="/tools/crop"]')).toBeVisible();
  go(); await expect(page).toHaveURL(/#edit$/); await expect(group(page, NAMES.edit)).toBeChecked();
  await page.locator('.cards a[href="/tools/crop"]').click(); await expect(page.getByRole('heading', { level: 1 })).toContainText('Crop');
  await page.goBack(); await expect(group(page, NAMES.edit)).toBeChecked();
});

test('groups work before any script has loaded', async ({ browser, baseURL }) => {
  const c = await browser.newContext({ javaScriptEnabled: false, baseURL, storageState: process.env.PW_STATE }), page = await c.newPage();
  await page.goto('/'); await page.locator('.groups label').filter({ hasText: 'Ask AI' }).click();
  await expect(page.locator('.cards a[href="/tools/summarize-pdf"]')).toBeVisible(); await expect(page.locator('.cards a[href="/tools/compress"]').first()).toBeHidden(); await c.close();
});

test('the page fits phones, tablets and very large text', async ({ page }) => {
  for (const [width, rows] of [[320, 3], [360, 2], [390, 2], [430, 2], [768, 1], [1024, 1], [1366, 1]]) {
    await page.setViewportSize({ width, height: 800 }); await page.goto('/'); await group(page, /^All/).check({ force: true }); await page.evaluate(() => document.fonts.ready);
    const r = await page.evaluate(() => { const s = [...document.querySelectorAll('.groups span')].map((e) => e.getBoundingClientRect()); return { rows: new Set(s.map((b) => Math.round(b.top / 6))).size, low: Math.min(...s.map((b) => b.height)), side: document.documentElement.scrollWidth - innerWidth, wide: [...document.querySelectorAll('.cards b')].filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth).map((e) => e.textContent) }; });
    expect(r.side, `${width} scrolls sideways`).toBeLessThanOrEqual(0); expect(r.rows, `${width} rows`).toBeLessThanOrEqual(rows); expect(r.low, `${width} button height`).toBeGreaterThanOrEqual(44); expect(r.wide, `${width} names cut`).toEqual([]);
  }
  await page.setViewportSize({ width: 390, height: 800 }); await page.goto('/'); await page.addStyleTag({ content: 'html{font-size:200%}' });
  const out = await page.evaluate(() => [...document.querySelectorAll('.groups span, .cards b, main h1')].filter((e) => e.getClientRects().length).filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.textContent));
  expect(out, 'past the edge with double-size text').toEqual([]);
});

test('the most used tools fill their rows and the top bar stays on one line at every width', async ({ page }) => {
  await page.goto('/'); await page.evaluate(() => document.fonts.ready); await expect(page.locator('header kbd')).not.toBeEmpty();
  for (const width of [390, 640, 700, 768, 900, 1024, 1100, 1152, 1200, 1280, 1366, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    const r = await page.evaluate(() => { const c = [...document.querySelectorAll('[data-set=popular] li')].map((e) => Math.round(e.getBoundingClientRect().top)); return { last: c.filter((t) => t === c.at(-1)).length, first: c.filter((t) => t === c[0]).length, tall: [...document.querySelectorAll('header nav[aria-label=Popular] a, header .btn')].filter((e) => e.getBoundingClientRect().height > 42).length, side: document.documentElement.scrollWidth - innerWidth }; });
    expect(r, `${width} wide`).toEqual({ last: r.first, first: r.first, tall: 0, side: r.side }); expect(r.side, `${width} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});

test('a file can be dropped anywhere on the page', async ({ page }) => {
  await page.goto('/'); await expect(page.getByRole('button', { name: 'Choose a file' })).toBeVisible(); await page.waitForLoadState('networkidle');
  const data = readFileSync(fx('report.pdf')).toString('base64');
  await page.evaluate((b) => {
    const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], 'report.pdf', { type: 'application/pdf' }));
    const at = document.querySelector('footer')!; for (const t of ['dragover', 'drop']) at.dispatchEvent(new DragEvent(t, { dataTransfer: d, bubbles: true, cancelable: true }));
  }, data);
  await expect(page.getByTestId('chosen')).toContainText('report.pdf'); await expect(page.getByTestId('chosen').getByRole('button', { name: 'Compress PDF' })).toBeVisible();
});

test('the home page loads without errors', async ({ page }) => {
  const errors: string[] = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
  for (const at of ['/', '/#to', '/#nothing-here']) { await page.goto('about:blank'); await page.goto(at); await page.waitForLoadState('networkidle'); }
  await expect(group(page, /^Most used/)).toBeChecked(); expect(errors).toEqual([]);
});

test('after choosing a file the headline stays put and a half-shown row hints at more tools', async ({ page }) => {
  await page.goto('/'); const h = page.getByRole('heading', { level: 1 }), before = (await h.boundingBox())!.y;
  await page.getByTestId('file').setInputFiles(fx('report.pdf')); const list = page.getByTestId('chosen').locator('ul'); await expect(list).toBeVisible();
  expect(Math.abs((await h.boundingBox())!.y - before)).toBeLessThan(2);
  const cut = await list.evaluate((u) => { const b = u.getBoundingClientRect(); return [...u.children].some((c) => { const r = c.getBoundingClientRect(), m = (r.top + r.bottom) / 2; return r.top < b.bottom - 15 && r.bottom > b.bottom + 15 && Math.abs(m - b.bottom) < 8; }); });
  expect(cut).toBe(true);
});
