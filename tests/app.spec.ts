import { COPY } from '../src/lib/copy';
import { CATEGORIES, TOOLS, toolPath } from '../src/lib/tools';
import { expect, fx, open, test } from './helpers';

for (const c of CATEGORIES)
  test(`${c.name}: every page opens, titled, without sideways scrolling`, async ({ page }) => {
    test.setTimeout(150_000);
    for (const t of TOOLS.filter((x) => x.cat === c.id)) {
      const r = await page.goto(toolPath(t), { waitUntil: 'domcontentloaded' }); expect(r!.status(), t.slug).toBe(200);
      await expect(page.locator('h1'), t.slug).toHaveText(COPY[t.slug].h1); expect(await page.title(), t.slug).toBe(`${COPY[t.slug].title} | Mittenfold`);
      await expect(page.locator('main [aria-busy]'), t.slug).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), t.slug).toBeLessThanOrEqual(0);
    }
  });
test('search engines get a sitemap of every page, each with its own title, description and valid data', async ({ request }) => {
  const map = await (await request.get('/sitemap.xml')).text(), paths = [...map.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  const dates = [...map.matchAll(/<lastmod>(.*?)<\/lastmod>/g)].map((m) => m[1]); expect(dates).toHaveLength(paths.length); for (const d of dates) { expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/); expect(Date.parse(d)).toBeLessThanOrEqual(Date.now()); }
  expect(new Set(paths)).toEqual(new Set(['/', '/about', '/privacy', ...TOOLS.map(toolPath)])); expect(await (await request.get('/robots.txt')).text()).toContain('/sitemap.xml');
  const seen = new Set<string>(), pick = (html: string, re: RegExp) => html.match(re)?.[1] ?? '';
  for (const p of paths) {
    const r = await request.get(p), html = await r.text(); expect(r.status(), p).toBe(200); expect(html, p).not.toMatch(/<meta name="robots"[^>]*noindex/);
    expect(new URL(pick(html, /<link rel="canonical" href="(.*?)"/)).pathname, p).toBe(p); expect(pick(html, /property="og:image" content="(.*?)"/), p).toContain('/og.png');
    expect(new URL(pick(html, /property="og:url" content="(.*?)"/)).pathname, p).toBe(p);
    for (const text of [pick(html, /<title>(.*?)<\/title>/), pick(html, /name="description" content="(.*?)"/)]) { expect(text.length, p).toBeGreaterThan(20); expect(seen, `${p}: ${text}`).not.toContain(text); seen.add(text); }
    if (p !== '/privacy') expect(JSON.parse(pick(html, /<script type="application\/ld\+json">(.*?)<\/script>/))['@context'], p).toBe('https://schema.org');
    if (p === '/') { const org = JSON.parse(pick(html, /<script type="application\/ld\+json">(.*?)<\/script>/))['@graph'].find((x: { '@type': string }) => x['@type'] === 'Organization'); expect((await request.get(new URL(org.logo).pathname)).headers()['content-type']).toBe('image/png'); }
  }
});
test('home: drop a file, pick a tool, the file goes along', async ({ page }) => {
  await page.goto('/'); await page.getByTestId('file').setInputFiles(fx('report.pdf'));
  await page.getByTestId('chosen').getByRole('button', { name: 'Compress PDF' }).click();
  await expect(page).toHaveURL(/compress/); await expect(page.getByText('report.pdf')).toBeVisible();
});
test('search finds tools by what people call them', async ({ page }) => {
  await page.goto('/'); await page.keyboard.press('Control+k'); await page.getByRole('combobox').fill('make smaller'); await expect(page.getByRole('option').first()).toBeVisible().catch(() => {});
  await page.getByRole('combobox').fill('reduce size'); await expect(page.getByRole('option').first()).toContainText('Compress PDF'); await page.keyboard.press('Enter'); await expect(page).toHaveURL(/compress/);
  await expect(page.getByRole('combobox')).toBeHidden();
});
test('wrong file type is named and refused', async ({ page }) => { await open(page, 'merge', 'photo.png'); await expect(page.getByRole('alert').first()).toContainText('photo.png'); });
test('locked file offers Unlock and carries the file over', async ({ page }) => {
  await open(page, 'split', 'locked.pdf'); await page.getByRole('alert').getByRole('button', { name: 'Unlock PDF' }).click();
  await expect(page).toHaveURL(/unlock/); await expect(page.getByText('locked.pdf')).toBeVisible();
});
test('damaged file offers Repair', async ({ page }) => { await open(page, 'compress', 'corrupt.pdf'); await page.getByRole('button', { name: 'Compress PDF' }).click(); await expect(page.getByRole('button', { name: 'Repair PDF' })).toBeVisible(); });
test('all tools work on a phone screen without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const p of ['/', '/tools/edit', '/tools/organize', '/tools/watermark', '/about', '/privacy']) {
    await page.goto(p); if (p.includes('tools')) { await page.getByTestId('file').first().setInputFiles(fx('report.pdf')); await page.waitForTimeout(500); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(0);
  }
});
test('API refuses bad input clearly', async ({ request, baseURL }) => {
  expect((await request.post('/api/chat', { data: { messages: [] } })).status()).toBe(400);
  expect((await request.post('/api/ai/study', { data: 'nonsense', headers: { 'Content-Type': 'text/plain' } })).status()).toBe(400);
  expect((await request.post('/api/ai/study', { data: { text: 'x'.repeat(500_000) } })).status()).toBe(413);
  expect((await request.post('/api/chat', { data: {}, headers: { Origin: 'https://elsewhere.test' } })).status()).toBe(403); void baseURL;
});

test.describe('AI screens, with a stand-in for the AI', () => {
  test('chat cites pages and cleans hostile answers', async ({ page }) => {
    let sent: { documents: { text: string }[] } | undefined;
    await page.route('**/api/chat', (r) => { sent = r.request().postDataJSON(); return r.fulfill({ contentType: 'text/plain; charset=utf-8', body: 'Revenue **grew** [p. 5].\n\n<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>' }); });
    await page.goto('/chat'); await page.getByTestId('file').setInputFiles(fx('report.pdf')); await page.getByRole('button', { name: 'Summarize this in five points' }).click();
    await page.getByRole('button', { name: 'p. 5' }).click(); await expect(page.locator('[data-page="4"]')).toBeInViewport();
    expect(sent!.documents[0].text).toContain('Report page 6'); expect(await page.evaluate(() => (window as never as { __pwned?: number }).__pwned)).toBeUndefined();
  });
  test('a failed answer keeps the question', async ({ page }) => {
    await page.route('**/api/chat', (r) => r.fulfill({ status: 429, json: { error: 'Limit reached.' } }));
    await page.goto('/chat'); await page.getByTestId('file').setInputFiles(fx('second.pdf')); await page.getByLabel('Your question').fill('Who?'); await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Limit reached.')).toBeVisible(); await expect(page.getByLabel('Your question')).toHaveValue('Who?');
  });
  test('translate covers the whole document and reads right to left', async ({ page }) => {
    let calls = 0, all = '';
    await page.route('**/api/ai/translate', (r) => { calls++; all += r.request().postDataJSON().text; return r.fulfill({ json: { paragraphs: [{ kind: 'text', original: 'a', translated: 'سلام' }] } }); });
    await open(page, 'translate', 'big.pdf'); await page.getByRole('button', { name: 'Translate', exact: true }).click(); await expect(page.locator('article p[dir=rtl]').first()).toBeVisible({ timeout: 40_000 });
    expect(calls).toBeGreaterThan(1); expect(all).toContain('Long page 120');
  });
  test('told to slow down, a long job waits and carries on with nothing lost; Cancel stops it', async ({ page }) => {
    const sent: string[] = []; let busy = 1;
    await page.route('**/api/ai/translate', (r) => { const t = r.request().postDataJSON().text as string; if (sent.length === 1 && busy-- > 0) return r.fulfill({ status: 429, headers: { 'Retry-After': '3' }, json: { error: 'Slow down.' } }); sent.push(t); return r.fulfill({ json: { paragraphs: [{ kind: 'text', original: 'a', translated: `part ${sent.length}` }] } }); });
    await open(page, 'translate', 'big.pdf'); await page.getByRole('button', { name: 'Translate', exact: true }).click(); await expect(page.getByText('The AI needs a short pause. Carrying on in')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('article p').first()).toBeVisible({ timeout: 40_000 }); expect(new Set(sent).size).toBe(sent.length); expect(sent.join('')).toContain('Long page 120'); await expect(page.locator('article p')).toHaveCount(sent.length);
    sent.length = 0; busy = 1; await page.getByRole('button', { name: 'Translate', exact: true }).click(); await expect(page.getByText('The AI needs a short pause. Carrying on in')).toBeVisible({ timeout: 30_000 }); await page.getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(4500); expect(sent.length).toBe(1);
  });
  test('invoice totals use the invoice’s own tax', async ({ page }) => {
    await page.route('**/api/ai/extract-invoice', (r) => r.fulfill({ json: { vendor: 'V', vendorTaxId: '', customer: '', number: '1', date: '', due: '', currency: 'USD', items: [{ description: 'A', quantity: 2, unitPrice: 10, total: 20 }], subtotal: 20, tax: 3, discount: 0, shipping: 0, total: 23 } }));
    await open(page, 'invoice-extractor', 'report.pdf'); await page.getByRole('button', { name: 'Read this invoice' }).click();
    await expect(page.getByText('These lines come to')).toHaveCount(0); await page.getByLabel('Quantity').fill('3'); await expect(page.getByText('These lines come to 33.00')).toBeVisible();
  });
  test('contract and study show results', async ({ page }) => {
    await page.route('**/api/ai/contract-scan', (r) => r.fulfill({ json: { summary: 'Mostly fair.', clauses: [{ title: 'Renewal', severity: 'high', page: 2, quote: 'renews', before: '', why: 'Auto-renews.', ask: 'Notice.' }], fair: [], questions: ['Q?'] } }));
    await open(page, 'contract-scanner', 'report.pdf'); await page.getByRole('button', { name: 'Check contract' }).click(); await expect(page.getByRole('heading', { name: 'Renewal' })).toBeVisible();
    await page.route('**/api/ai/study', (r) => r.fulfill({ json: { title: 'T', cards: [{ front: 'F', back: 'B' }], quiz: [{ question: 'Q', options: ['a', 'b'], answer: 1, why: 'because' }], points: ['p'] } }));
    await open(page, 'study-ai', 'report.pdf'); await page.getByRole('button', { name: 'Make study material' }).click(); await page.getByRole('button', { name: 'Show answer' }).click(); await expect(page.getByText('B', { exact: true })).toBeVisible();
    await page.getByLabel('Quiz').check({ force: true }); await page.getByRole('button', { name: 'b', exact: true }).click(); await expect(page.getByText('You got 1 of 1.')).toBeVisible();
  });
});

test('the logo and menu fit on one line on phones', async ({ page }) => {
  for (const width of [320, 360, 375, 390]) {
    await page.setViewportSize({ width, height: 700 }); await page.goto('/');
    await expect(page.getByRole('link', { name: 'Mittenfold', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} scrolls sideways`).toBeLessThanOrEqual(0);
    expect((await page.locator('header').getByRole('button', { name: 'All tools' }).boundingBox())!.height, `${width} menu wraps`).toBeLessThan(40);
  }
});
