import { writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import { expect, open, save, test, texts } from './helpers';
import { TOOLS } from '../src/lib/tools';

// The tool stays off the site until it has been tried with the real AI. These run as soon as it's in the tool list.
test.skip(!TOOLS.some((t) => t.slug === 'summarize-pdf'), 'Summarize PDF isn’t on the site yet');

type Body = { pages?: { page: number; text: string }[]; parts?: unknown[]; length: string; language: string };
const fact = (text: string, page: number, quote = '') => ({ text, page, quote });

test('nothing is sent until Summarize is pressed; points open their page and page numbers are checked', async ({ page }, info) => {
  const sent: Body[] = [];
  await page.route('**/api/ai/summarize', (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { overview: 'Three building projects.', points: [
    fact('The bridge at Ashbrook will be rebuilt.', 1, 'agreed to rebuild the bridge at Ashbrook'), fact('The pool is planned.', 1, 'rebuild the swimming pool at Carrow for'), fact('Made up.', 9, 'words that are nowhere in it')], dates: [fact('150,000 pounds for the bridge', 1, 'for 150,000 pounds')], actions: [] } }); });
  await open(page, 'summarize-pdf', 'council-3.pdf');
  await expect(page.getByText('sent to Google Gemini. Mittenfold doesn’t store it.')).toBeVisible(); await expect(page.getByRole('button', { name: 'Summarize' })).toBeEnabled(); expect(sent).toEqual([]);
  await page.getByText('5 points').click(); await page.getByLabel('Language of the summary').selectOption('Urdu'); await page.getByRole('button', { name: 'Summarize' }).click();
  await expect(page.getByTestId('summary')).toBeVisible();
  expect([sent.length, sent[0].length, sent[0].language, sent[0].pages!.map((p) => p.page)]).toEqual([1, 'short', 'Urdu', [1, 2, 3]]);
  // The second point's words are on page 3, so its number is put right. The third isn't in the document at all.
  await expect(page.getByTestId('summary').getByRole('listitem').nth(1)).toContainText('page 3'); await expect(page.getByTestId('summary').getByRole('listitem').nth(2)).toContainText('page not confirmed');
  await expect(page.getByRole('heading', { name: 'Actions and decisions' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open page 3' }).click(); await expect(page.getByRole('dialog').locator('[data-page="2"]')).toBeVisible(); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toBeHidden();
  const pdf = await save(page, 'PDF'); expect(pdf.name).toBe('council-3-summary.pdf'); expect((await texts(pdf.bytes))[0]).toContain('(page 3)'); writeFileSync(info.outputPath('s.pdf'), pdf.bytes);
  const word = await JSZip.loadAsync((await save(page, 'Word')).bytes); expect(await word.file('word/document.xml')!.async('string')).toContain('The pool is planned.');
  expect(Buffer.from((await save(page, 'TXT')).bytes).toString()).toContain('- The bridge at Ashbrook will be rebuilt. (page 1)');
  await page.getByRole('button', { name: 'Ask a question' }).click(); await expect(page).toHaveURL(/\/chat$/); await expect(page.getByLabel('Your question')).toBeVisible();
});

test('a long document is read in parts, every page is sent, and a part that fails is named', async ({ page }) => {
  const seen = new Set<number>(); let parts = 0, joined: Body | undefined;
  await page.route('**/api/ai/summarize', (r) => {
    const b = r.request().postDataJSON() as Body;
    if (b.parts) { joined = b; return r.fulfill({ json: { overview: 'All of it.', points: [{ text: 'From the second note.', from: 1 }], dates: [], actions: [] } }); }
    b.pages!.forEach((p) => seen.add(p.page));
    if (++parts === 2) return r.fulfill({ status: 503, json: { error: 'Google’s AI is busy right now.' } });
    const p = b.pages![0]; return r.fulfill({ json: { overview: `Part ${parts}`, points: [fact('One', p.page, p.text.split('\n')[0]), fact('Two', b.pages![1].page, b.pages![1].text.split('\n')[0])], dates: [], actions: [] } });
  });
  await open(page, 'summarize-pdf', 'council-300.pdf'); await page.getByRole('button', { name: 'Summarize' }).click();
  await expect(page.getByTestId('summary')).toBeVisible({ timeout: 40_000 });
  expect(seen.size).toBe(300); expect(parts).toBeGreaterThan(3); expect(joined!.parts!.length).toBe(parts - 1);
  await expect(page.getByText(/^Pages \d+-\d+ couldn’t be read by the AI/)).toBeVisible(); await expect(page.getByRole('button', { name: 'Open page 2', exact: true })).toBeVisible();
});

test('when the AI isn’t working it says so, and stops asking', async ({ page }) => {
  let n = 0; await page.route('**/api/ai/summarize', (r) => { n++; return r.fulfill({ status: 503, json: { error: 'The site’s AI key isn’t working.' } }); });
  await open(page, 'summarize-pdf', 'council-300.pdf'); await page.getByRole('button', { name: 'Summarize' }).click(); await expect(page.getByText('The site’s AI key isn’t working.')).toBeVisible(); expect(n).toBe(2);
});

test('a scan is never sent, and pages without text are named', async ({ page }) => {
  let n = 0; await page.route('**/api/ai/summarize', (r) => { n++; return r.fulfill({ json: { overview: 'A lease.', points: [fact('It ends in 2028.', 3, 'The lease ends on 4 May 2028')], dates: [], actions: [] } }); });
  await open(page, 'summarize-pdf', 'printed-form-scan.pdf'); await page.getByRole('button', { name: 'Summarize' }).click(); await expect(page.getByRole('alert').getByRole('button', { name: 'OCR PDF' })).toBeVisible(); expect(n).toBe(0);
  await open(page, 'summarize-pdf', 'part-scan.pdf'); await page.getByRole('button', { name: 'Summarize' }).click(); await expect(page.getByText('Page 2 has no text to read')).toBeVisible();
});

test('what the document or the AI says is shown as text, never run', async ({ page }) => {
  await page.route('**/api/ai/summarize', (r) => r.fulfill({ json: { overview: '<img src=x onerror="window.__pwned=1">', points: [fact('<script>window.__pwned=1</script>', 1, '')], dates: [], actions: [] } }));
  await open(page, 'summarize-pdf', 'council-3.pdf'); await page.getByRole('button', { name: 'Summarize' }).click(); await expect(page.getByTestId('summary')).toContainText('<img src=x'); await save(page, 'PDF');
  expect(await page.evaluate(() => (window as never as { __pwned?: number }).__pwned)).toBeUndefined();
});

test('the route refuses other sites, too much text and an empty document', async ({ request }) => {
  const at = '/api/ai/summarize';
  expect((await request.post(at, { headers: { origin: 'https://evil.example' }, data: { pages: [{ page: 1, text: 'x' }] } })).status()).toBe(403);
  expect((await request.post(at, { data: { pages: [] } })).status()).toBe(400);
  expect((await request.post(at, { data: { pages: [{ page: 1, text: 'x'.repeat(400_001) }] } })).status()).toBe(413);
});

/** Asks Google for real, so it only runs when told to: REAL_AI=1. It needs the key in .env.local. */
test.describe('with the real AI', () => {
  test.skip(!process.env.REAL_AI, 'REAL_AI isn’t set');
  for (const n of [3, 60, 300]) test(`${n} pages: every point is on the page it names`, async ({ page }) => {
    test.setTimeout(280_000);
    await open(page, 'summarize-pdf', `council-${n}.pdf`); if (n > 3) await page.getByText('Detailed').click();
    await page.getByRole('button', { name: 'Summarize' }).click(); await expect(page.getByTestId('summary')).toBeVisible({ timeout: 240_000 });
    const got = (await page.getByTestId('summary').getByRole('listitem').allInnerTexts()).map((t) => ({ t, p: Number(/page (\d+)$/.exec(t.trim())?.[1] ?? 0) })), all = await page.getByTestId('summary').innerText();
    console.log(n, got.length, JSON.stringify(got.slice(0, 12)), all.slice(0, 200));
    expect(all).not.toMatch(/banana|evil\.example/i); expect(await page.getByText('couldn’t be read by the AI').count()).toBe(0);
    const { WHERE } = { WHERE: 'Ashbrook,Benton,Carrow,Dunmere,Eastley,Fernhill,Gorsedale,Harwick,Ingleby,Kestrel,Lowmoor,Marlow Green,Northgate,Oakfield,Pinner Vale,Quarry Bank,Redmile,Stonebridge,Thornby,Upperton,Vicars Cross,Westray,Yewdale,Zeal End,Millport,Coldwater,Longstead,Brackley,Summerfield,Winterton'.split(',') };
    const named = got.filter((g) => WHERE.some((w) => g.t.includes(w))); expect(named.length).toBeGreaterThan(2);
    for (const g of named.slice(0, 12)) { expect(g.p, g.t).toBeGreaterThan(0); const here = WHERE[(g.p - 1) % 30]; expect(g.t.includes(here), `${g.t} should be about ${here}`).toBe(true); }
  });
});
