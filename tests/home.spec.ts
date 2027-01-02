import { expect, test, type Page } from '@playwright/test';
import { fx } from './helpers';
import { CATEGORIES, TOOLS, searchTools, toolPath } from '../src/lib/tools';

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
  // Every other page has the wider search button.
  await page.goto('/tools/merge'); await page.evaluate(() => document.fonts.ready); await expect(page.locator('header kbd')).not.toBeEmpty();
  for (const width of [390, 640, 700, 768, 900, 1024, 1100, 1152, 1200, 1280, 1366, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => ({ tall: [...document.querySelectorAll('header nav[aria-label=Popular] a, header .btn')].filter((e) => e.getBoundingClientRect().height > 42).length, sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth })), `${width} on a tool's page`).toEqual({ tall: 0, sideways: false });
  }
});

test('the top bar shows only a search icon on the home page, and its name on other pages', async ({ page }) => {
  const button = page.locator('header').getByRole('button', { name: /^Find a tool/ }), named = () => button.locator('span').evaluate((e) => e.getBoundingClientRect().width > 20);
  for (const width of [390, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 700 }); await page.goto('/'); await expect(page.locator('header kbd')).not.toBeEmpty(); await expect(page.locator('header kbd')).toBeHidden(); expect(await named(), `${width} home`).toBe(false);
    const box = (await button.boundingBox())!; expect(Math.min(box.width, box.height), `${width} big enough to press`).toBeGreaterThanOrEqual(32);
    await button.click(); await expect(page.getByRole('combobox')).toBeFocused(); await page.keyboard.type('compress'); await page.keyboard.press('Enter'); await expect(page).toHaveURL(/compress$/);
    await expect(page.locator('header kbd')).toBeVisible({ visible: width >= 640 }); expect(await named(), `${width} tool page`).toBe(width >= 640);
  }
});

test('the home page loads without errors', async ({ page }) => {
  const errors: string[] = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
  for (const at of ['/', '/#to', '/#nothing-here']) { await page.goto('about:blank'); await page.goto(at); await page.waitForLoadState('networkidle'); }
  await expect(group(page, /^Most used/)).toBeChecked(); expect(errors).toEqual([]);
});

test('the page starts with the tools: no file button, and the right number of tools in the text', async ({ page }) => {
  await page.goto('/'); await expect(page.getByRole('heading', { level: 1 })).toHaveText('All the PDF tools you need, free in your browser');
  await expect(page.locator('main p').first()).toContainText(`sign, redact and convert with ${TOOLS.length} tools.`);
  await expect(page.locator('input[type=file]')).toHaveCount(0); await expect(page.getByRole('button', { name: /choose a file/i })).toHaveCount(0);
  await expect(page.locator('main').getByRole('link', { name: 'your files stay on your device' })).toHaveAttribute('href', '/privacy');
  await expect(page.locator('footer')).toContainText('The exception is Ask AI');
});

test('tools are easy to tell apart: separate cards with gaps at every size', async ({ page }) => {
  for (const width of [320, 360, 390, 430, 768, 1024, 1366, 1920]) for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme }); await page.setViewportSize({ width, height: 800 }); await page.goto('/');
    const r = await page.evaluate(() => {
      const a = [...document.querySelectorAll('[data-set=popular] .cards a')], b = a.map((e) => e.getBoundingClientRect()), below = b.find((x) => x.top > b[0].bottom - 2)!;
      const card = getComputedStyle(a[0]);
      const lum = (c: string) => { const [x, y, z] = c.match(/[\d.]+/g)!.map((n) => { const v = +n / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * x + .7152 * y + .0722 * z; };
      const m = [lum(card.borderRightColor), lum(card.backgroundColor)].sort((x, y) => y - x);
      return { across: Math.round(b[1].left - b[0].right), down: Math.round(below.top - b[0].bottom), line: (m[0] + .05) / (m[1] + .05), small: Math.min(...b.map((x) => x.height)), corner: parseFloat(card.borderRadius), desk: card.backgroundColor !== getComputedStyle(document.body).backgroundColor };
    });
    expect(r.across, `${width} gap`).toBeGreaterThanOrEqual(10); expect(r.down, `${width} gap`).toBeGreaterThanOrEqual(10); expect(r.corner).toBeGreaterThanOrEqual(8); expect(r.desk, 'cards stand out from the page').toBe(true);
    expect(r.line, `${width} ${colorScheme} line`).toBeGreaterThan(1.5); expect(r.small).toBeGreaterThanOrEqual(48);
  }
});

test('pick a tool on the home page, then its file', async ({ page }) => {
  await page.goto('/'); await page.locator('[data-set=popular] a[href="/tools/compress"]').click(); await expect(page).toHaveURL(/compress$/);
  await page.getByTestId('file').setInputFiles(fx('report.pdf')); await expect(page.getByText('report.pdf')).toBeVisible();
});

test('in "All", each group stands apart under a clear name and count', async ({ page }) => {
  for (const width of [320, 390, 768, 1024, 1366]) {
    await page.setViewportSize({ width, height: 800 }); await page.goto('/'); await group(page, /^All/).check({ force: true });
    const r = await page.evaluate(() => [...document.querySelectorAll('.tray > [data-set]')].filter((s) => s.getClientRects().length).map((s) => { const h = s.querySelector('h3')!, c = s.querySelector('.cards')!; return { id: (s as HTMLElement).dataset.set, count: s.querySelector('small')!.textContent, size: parseFloat(getComputedStyle(h).fontSize), name: parseFloat(getComputedStyle(c.querySelector('b')!).fontSize), top: h.getBoundingClientRect().top, end: c.getBoundingClientRect().bottom }; }));
    expect(r.map((g) => [g.id, g.count])).toEqual(CATEGORIES.map((c) => [c.id, `${TOOLS.filter((t) => t.cat === c.id).length} tools`]));
    for (const [i, g] of r.entries()) { expect(g.size / g.name, `${width} ${g.id} name`).toBeGreaterThan(1.4); if (i) expect(g.top - r[i - 1].end, `${width} space above ${g.id}`).toBeGreaterThan(40); }
  }
});

test('the heading and the tabs are centered', async ({ page }) => {
  for (const width of [1024, 1366, 1920]) {
    await page.setViewportSize({ width, height: 800 }); await page.goto('/'); await page.evaluate(() => document.fonts.ready);
    const off = await page.evaluate(() => { const mid = (l: DOMRect, r = l) => (l.left + r.right) / 2, tray = mid(document.querySelector('.tray')!.getBoundingClientRect()), t = [...document.querySelectorAll('.groups label')].map((e) => e.getBoundingClientRect()), range = document.createRange(); range.selectNodeContents(document.querySelector('main h1')!); return [mid(t[0], t.at(-1)!) - tray, mid(range.getBoundingClientRect()) - tray]; });
    for (const o of off) expect(Math.abs(o), `${width}`).toBeLessThan(3);
  }
});

test('each card’s drawing, name and line are centered, and rows line up', async ({ page }) => {
  for (const width of [390, 768, 1024, 1366, 1920]) {
    await page.setViewportSize({ width, height: 800 }); await page.goto('/'); await group(page, /^All/).check({ force: true }); await page.evaluate(() => document.fonts.ready);
    const bad = await page.evaluate(() => {
      const out: string[] = [], rows = new Map<number, number[]>();
      for (const a of document.querySelectorAll('.cards a')) {
        if (!a.getClientRects().length) continue;
        const box = a.getBoundingClientRect(), mid = (box.left + box.right) / 2, name = a.querySelector('b')!.textContent;
        for (const e of a.querySelectorAll('svg, b, span')) { if (!e.getClientRects().length) continue; const r = document.createRange(); r.selectNodeContents(e); const b = e.tagName === 'svg' ? e.getBoundingClientRect() : r.getBoundingClientRect(); if (Math.abs((b.left + b.right) / 2 - mid) > 1.5) out.push(`${name} ${e.tagName}`); }
        const top = Math.round(box.top + scrollY); rows.set(top, [...(rows.get(top) ?? []), a.querySelector('b')!.getBoundingClientRect().top]);
      }
      for (const [top, names] of rows) if (Math.max(...names) - Math.min(...names) > 1) out.push(`row at ${top} is uneven`);
      return out;
    });
    expect(bad, `${width}`).toEqual([]);
  }
});

test('search puts the right tool first for the words people type', () => {
  const first: Record<string, string> = {
    'make smaller': 'compress', 'reduce pdf size': 'compress', 'combine pdfs': 'merge', 'join pdf files': 'merge', 'add page numbers': 'page-numbers', 'add signature': 'sign', 'how do i sign a pdf': 'sign', 'check signature': 'verify-signature',
    'word to pdf': 'docx-to-pdf', 'pdf to word': 'pdf-to-docx', 'convert to word': 'pdf-to-docx', 'excel to pdf': 'excel-to-pdf', 'pdf to excel': 'pdf-to-xlsx', 'convert jpg to pdf': 'image-to-pdf', 'jpg to pdf': 'image-to-pdf', 'pdf to jpg': 'pdf-to-images', 'save pdf as jpg': 'pdf-to-images',
    'scan to text': 'ocr', 'black out text': 'redact', 'hide text': 'redact', 'remove password': 'unlock', password: 'protect', 'delete a page': 'delete-pages', 'edit text in pdf': 'edit', 'translate my pdf into french': 'translate', 'pdf/a': 'pdf-to-pdfa', compres: 'compress',
  };
  for (const [typed, slug] of Object.entries(first)) expect(searchTools(typed)[0]?.slug, typed).toBe(slug);
  // A tool's own name always finds that tool first, and nonsense finds nothing.
  for (const t of TOOLS) expect(searchTools(t.name)[0]?.slug, t.name).toBe(t.slug);
  for (const typed of ['zzqq', '???']) expect(searchTools(typed), typed).toEqual([]);
});

test('on computers the "All tools" menu shows every tool without scrolling', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', 'a phone scrolls the menu');
  for (const [width, height] of [[1152, 600], [1280, 570], [1280, 583], [1280, 650], [1366, 640], [1366, 768], [1920, 950]]) {
    await page.setViewportSize({ width, height }); await page.goto('/'); await page.getByRole('button', { name: 'All tools' }).click();
    const menu = page.getByRole('dialog', { name: 'All tools' }); await expect(menu.getByRole('link')).toHaveCount(TOOLS.length);
    const bad = await menu.evaluate((d) => {
      const box = d.getBoundingClientRect(), close = d.querySelector('button')!.getBoundingClientRect(), title = d.querySelector('p')!;
      const out = [...d.querySelectorAll('a')].flatMap((a) => { const r = a.getBoundingClientRect(); return [...(r.bottom > box.bottom || r.bottom > innerHeight ? [`${a.textContent} is below the edge`] : []), ...(r.height > 40 ? [`${a.textContent} wraps`] : []), ...(r.height < 24 ? [`${a.textContent} is hard to click`] : []), ...(r.left < close.right && r.right > close.left && r.top < close.bottom && r.bottom > close.top ? [`the X covers ${a.textContent}`] : [])]; });
      return [...out, ...(title.textContent !== 'All tools' || !title.getClientRects().length ? ['its heading is missing'] : []), ...(d.scrollHeight > d.clientHeight ? ['it scrolls'] : []), ...(box.left < 7 || innerWidth - box.right < 7 ? ['it touches the side'] : []), ...(d.scrollWidth > d.clientWidth ? ['it scrolls sideways'] : [])];
    });
    expect(bad, `${width}x${height}`).toEqual([]);
    await menu.getByRole('button', { name: 'Close' }).click(); await expect(menu).toBeHidden();
  }
});

test('the top bar stays on one line, and its Convert PDF menu stays on the screen', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', 'these links only show on computers');
  const bar = page.getByRole('navigation', { name: 'Popular' }), button = bar.getByRole('button', { name: 'Convert PDF' });
  for (const width of [1152, 1200, 1279, 1280, 1366, 1920]) for (const at of ['/', '/tools/merge']) {
    await page.setViewportSize({ width, height: 583 }); await page.goto(at); await expect(page.locator('header kbd')).not.toBeEmpty();
    for (const name of ['Merge PDF', 'Compress PDF', 'Edit PDF', 'Sign PDF', 'Redact PDF']) await expect(bar.getByRole('link', { name })).toBeVisible();
    await expect(bar.locator('a, button')).toHaveText(['Merge PDF', 'Compress PDF', 'Edit PDF', 'Sign PDF', 'Redact PDF', 'Convert PDF']);
    const gap = await page.evaluate(() => document.querySelector('header .btn:has(kbd)')!.getBoundingClientRect().left - document.querySelector('header nav[aria-label=Popular]')!.getBoundingClientRect().right); expect(gap, `${width}: links keep clear of the search button`).toBeGreaterThanOrEqual(16);
    const tops = await bar.locator('a, button').evaluateAll((l) => l.filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top + r.height / 2), r.height < 48]; }));
    expect(new Set(tops.map(String)).size, `${width}`).toBe(1); expect(tops[0][1], `${width}`).toBe(true);
    await button.click(); const menu = page.locator('#convert-menu'); await expect(menu.getByRole('link')).toHaveCount(12);
    const r = await menu.evaluate((m) => { const b = m.getBoundingClientRect(); return { left: b.left >= 0, right: b.right <= document.documentElement.clientWidth, bottom: b.bottom <= innerHeight, small: [...m.querySelectorAll('a')].filter((a) => a.getBoundingClientRect().height < 32).length, side: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
    expect(r, `${width}`).toEqual({ left: true, right: true, bottom: true, small: 0, side: 0 });
  }
});

test('the Convert PDF menu opens and closes the ways people expect', async ({ page, browserName }, info) => {
  test.skip(info.project.name !== 'pc', 'it only shows on computers');
  await page.setViewportSize({ width: 1366, height: 768 }); await page.goto('/tools/merge'); await expect(page.locator('header kbd')).not.toBeEmpty();
  const button = page.getByRole('button', { name: 'Convert PDF' }), menu = page.locator('#convert-menu');
  await button.click(); await expect(menu).toBeVisible(); await expect(button).toHaveAttribute('aria-expanded', 'true');
  await button.click(); await expect(menu).toBeHidden(); await expect(button).toHaveAttribute('aria-expanded', 'false');
  await button.click(); await page.mouse.click(200, 500); await expect(menu).toBeHidden();
  await button.click(); await page.keyboard.press('Escape'); await expect(menu).toBeHidden(); await expect(button).toBeFocused();
  await button.click(); await page.keyboard.press('Control+k'); await expect(page.getByRole('combobox')).toBeFocused(); await expect(menu).toBeHidden(); await page.keyboard.press('Escape');
  // By keyboard alone. Safari leaves links out of the Tab order unless its owner turns that on.
  if (browserName !== 'webkit') {
    await button.focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Tab'); await expect(menu.getByRole('link', { name: 'Word to PDF' })).toBeFocused();
    for (let i = 0; i < 12; i++) await page.keyboard.press('Tab'); await expect(menu).toBeHidden();
  }
  await button.click(); await menu.getByRole('link', { name: 'PDF to Word' }).click(); await expect(page).toHaveURL(/pdf-to-docx$/); await expect(menu).toBeHidden();
  await button.click(); await expect(menu.getByRole('link', { name: 'PDF to Word' })).toHaveAttribute('aria-current', 'page');
});

test('"See all" in the Convert PDF menu opens that group, from any page', async ({ page }, info) => {
  test.skip(info.project.name !== 'pc', 'it only shows on computers');
  await page.setViewportSize({ width: 1366, height: 768 });
  const button = page.getByRole('button', { name: 'Convert PDF' }), all = (name: string) => page.locator('#convert-menu').getByRole('link', { name: new RegExp(`^See all \\d+ ${name} tools$`) });
  await page.goto('/tools/merge'); await expect(page.locator('header kbd')).not.toBeEmpty(); await button.click(); await all('Convert to PDF').click();
  await expect(group(page, NAMES.to)).toBeChecked(); expect(await shown(page)).toHaveLength(TOOLS.filter((t) => t.cat === 'to').length);
  await button.click(); await all('Convert from PDF').click(); await expect(page.locator('#convert-menu')).toBeHidden();
  await expect(group(page, NAMES.from)).toBeChecked(); await expect(page).toHaveURL(/#from$/); expect(await shown(page)).toHaveLength(TOOLS.filter((t) => t.cat === 'from').length);
  // From far down the page, it brings the group into view.
  await group(page, /^All/).check({ force: true }); await page.evaluate(() => scrollTo({ top: 1500, behavior: 'instant' })); await button.click(); await all('Convert to PDF').click();
  await expect(group(page, NAMES.to)).toBeChecked(); await expect(page.locator('.groups')).toBeInViewport();
});

test('Ctrl+K pressed the moment a page opens still opens search, on a slow computer too', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium' || info.project.name !== 'pc', 'only Chrome can be slowed down');
  await page.goto('/'); await page.waitForLoadState('networkidle'); await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 });
  for (let i = 0; i < 12; i++) {
    const to = i % 2 ? '/' : '/tools/merge';
    await (i % 2 ? page.getByRole('link', { name: 'Mittenfold' }).first() : page.getByRole('navigation', { name: 'Popular' }).getByRole('link', { name: 'Merge PDF' })).click();
    await page.waitForFunction((t) => location.pathname === t, to, { polling: 1 }); await page.keyboard.press('Control+k'); await page.waitForTimeout(400);
    await expect(page.getByRole('combobox'), `try ${i + 1}`).toBeVisible({ timeout: 1000 }); await page.keyboard.press('Escape'); await expect(page.getByRole('combobox')).toBeHidden();
  }
});

test('every group name has the same slim yellow line, as wide as the name, in light and dark', async ({ page }) => {
  for (const colorScheme of ['light', 'dark'] as const) for (const width of [320, 390, 1366]) {
    await page.emulateMedia({ colorScheme }); await page.setViewportSize({ width, height: 800 }); await page.goto('/'); await group(page, /^All/).check({ force: true }); await page.evaluate(() => document.fonts.ready);
    const lines = await page.locator('.group-head h3:visible').evaluateAll((l) => l.map((h) => { const s = getComputedStyle(h), r = document.createRange(); r.selectNodeContents(h); const text = r.getBoundingClientRect(), box = h.getBoundingClientRect(); return { look: `${s.borderBottomWidth} ${s.borderBottomColor}`, fits: Math.abs(text.width - box.width) < 1.5, lines: r.getClientRects().length, left: Math.round(box.left) }; }));
    expect(lines, `${colorScheme} ${width}`).toHaveLength(CATEGORIES.length); expect(new Set(lines.map((l) => l.left)).size).toBe(1);
    for (const l of lines) expect(l, `${colorScheme} ${width}`).toMatchObject({ look: '3px rgb(255, 210, 63)', fits: true, lines: 1 });
  }
});

test('the search box under the headline opens the search, on PCs and tablets', async ({ page }) => {
  for (const width of [640, 768, 1024, 1366, 1920]) {
    await page.setViewportSize({ width, height: 768 }); await page.goto('/'); await expect(page.locator('.home-search kbd')).not.toBeEmpty();
    const box = page.getByRole('button', { name: 'Search for a tool' }), at = (await box.boundingBox())!;
    expect(at.height, `${width} height`).toBeGreaterThanOrEqual(44); expect(Math.abs(at.x + at.width / 2 - (await page.evaluate(() => document.documentElement.clientWidth)) / 2), `${width} centered`).toBeLessThan(2);
    expect(await box.locator('span').evaluate((e) => e.getClientRects().length && e.getBoundingClientRect().height < 32), `${width} on one line`).toBe(true);
    await box.click(); await expect(page.getByRole('combobox')).toBeFocused(); await page.keyboard.press('Escape'); await expect(page.getByRole('combobox')).toBeHidden(); await expect(box).toBeFocused();
  }
  await page.keyboard.press('Enter'); await page.keyboard.type('make smaller'); await expect(page.getByRole('option').first()).toContainText('Compress PDF');
  await page.keyboard.press('Enter'); await expect(page).toHaveURL(/compress$/); await expect(page.getByRole('combobox')).toBeHidden();
});

test('the search box leaves the first tools in view: all 12 on a laptop, and no box on phones', async ({ page }) => {
  const seen = () => page.locator('.cards a').evaluateAll((l) => l.filter((a) => a.getClientRects().length && a.getBoundingClientRect().bottom <= innerHeight).length);
  await page.setViewportSize({ width: 1366, height: 768 }); await page.goto('/'); await page.evaluate(() => document.fonts.ready); expect(await seen()).toBe(12);
  await page.setViewportSize({ width: 390, height: 844 }); await expect(page.locator('.home-search')).toBeHidden(); await expect.poll(seen).toBe(6);
  await page.locator('header').getByRole('button', { name: /Find a tool/ }).click(); await expect(page.getByRole('combobox')).toBeFocused();
});
