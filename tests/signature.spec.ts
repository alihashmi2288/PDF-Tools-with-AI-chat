import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, fx, test } from './helpers';
import { type Signature, readSignatures } from '../src/lib/engine/signatures';

// Every sample was signed with OpenSSL, a different program from the one that checks them here. See make-signed-samples.py.
const dir = path.join(__dirname, 'samples', 'signed'), bytes = (n: string) => new Uint8Array(readFileSync(path.join(dir, `${n}.pdf`))), read = (b: Uint8Array) => readSignatures(new Blob([b as BlobPart])), of = async (n: string) => (await read(bytes(n))).signatures;
const NOT = 'The signed content has not changed', ADDED = 'Content was added after signing';

test.describe('the sums', () => {
  test('unchanged files, in every method the page says it knows', async () => {
    for (const [n, method] of Object.entries({ good: 'RSA, SHA-256', attached: 'RSA, SHA-256', certified: 'RSA, SHA-256', ecdsa: 'ECDSA, SHA-256', 'ecdsa-384': 'ECDSA, SHA-384', pss: 'RSA-PSS, SHA-256', sha512: 'RSA, SHA-512', sha1: 'RSA, SHA-1', 'old-sha1': 'RSA, SHA-1', 'no-attributes': 'RSA, SHA-256', 'key-id': 'RSA, SHA-256', 'self-signed': 'RSA, SHA-256', expired: 'RSA, SHA-256', 'locked-open': 'RSA, SHA-256', 'locked-password': 'RSA, SHA-256', stamped: 'RSA, SHA-256', 'document-stamp': 'RSA, SHA-256' })) {
      const [s, ...more] = await of(n); expect([s.content, s.matches, s.method, s.after, more.length], n).toEqual(['same', 'yes', method, 0, 0]); expect(s.weak, n).toBe(method.endsWith('SHA-1'));
    }
  });
  test('changed files are never called unchanged', async () => {
    for (const n of ['changed-text', 'changed-end', 'cut-short', 'other-content', 'stamp-changed']) expect((await of(n)).map((s) => s.content), n).toEqual(['changed']);
    for (const n of ['changed-signature', 'changed-time', 'other-certificate']) { const [s] = await of(n); expect([s.content, s.matches], n).toEqual(['unknown', 'no']); }
    expect((await of('two-changed')).map((s) => s.content)).toEqual(['changed', 'changed']); expect((await of('two-second-changed')).map((s) => s.content)).toEqual(['same', 'changed']);
  });
  test('kinds it doesn’t know, and signatures that leave holes, are neither good nor bad', async () => {
    for (const n of ['brainpool', 'md5', 'raw-rsa', 'no-certificate', 'hole', 'late-start', 'mangled']) { const l = await of(n); expect(l.map((s) => [s.content, s.matches]), n).toEqual([['unknown', 'unknown']]); expect(l[0].why, n).toBeTruthy(); }
  });
  test('what came after signing is noticed', async () => {
    const [a] = await of('added-page'); expect([a.content, a.after > 0, a.pagesThen, (await read(bytes('added-page'))).pages]).toEqual(['same', true, 2, 3]); const [one, two] = await of('two'); expect([one.after > 0, two.after, one.content, two.content]).toEqual([true, 0, 'same', 'same']);
    const [e] = await of('early-end'); expect(e.after).toBeGreaterThan(200); // the signer left the end of the file out
    const spaced = new Uint8Array([...bytes('good'), 10, 32, 10]); expect((await read(spaced)).signatures[0].after).toBe(0); expect((await read(new Uint8Array([...bytes('good'), 37]))).signatures[0].after).toBeGreaterThan(0);
  });
  test('time stamps', async () => {
    const stamp = async (n: string) => (await of(n))[0].stamp; expect(await stamp('good')).toBeUndefined(); expect(await stamp('stamped')).toMatchObject({ ok: 'yes', by: 'Example Time Service' }); expect((await stamp('stamped'))!.time!.getFullYear()).toBeGreaterThan(2025); expect((await stamp('wrong-stamp'))!.ok).toBe('no'); expect((await of('document-stamp'))[0].kind).toBe('timestamp');
  });
  test('any single changed byte in the signed part is caught, wherever it is', async () => {
    test.setTimeout(240_000); let seed = 99; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, print = console.log; console.log = () => {}; // the PDF reader is noisy about files broken on purpose
    try {
      for (const n of ['good', 'pss', 'ecdsa', 'no-attributes', 'old-sha1', 'document-stamp']) {
        const b = bytes(n), text = Buffer.from(b).toString('latin1'), a = text.indexOf('/Contents <') + 10, z = text.indexOf('>', a) + 1; let caught = 0;
        // Every byte of the signature's own details, then a spread over everything else.
        const spots = [...Array.from({ length: a - text.lastIndexOf(' obj', a) }, (_, i) => a - 1 - i), ...Array.from({ length: 120 }, () => { const v = Math.floor(rnd() * (b.length - (z - a))); return v < a ? v : v + z - a; })];
        for (const at of spots) { const c = b.slice(); c[at] ^= 1 << Math.floor(rnd() * 7); let r: Signature[] | null = null; try { r = (await read(c)).signatures; } catch { /* too damaged to open: said as an error */ } if (r === null) continue; expect(r.some((s) => s.content === 'same'), `${n}, byte ${at}`).toBe(false); expect(r.length, `${n}, byte ${at}: no signature found`).toBeGreaterThan(0); if (r.some((s) => s.content === 'changed')) caught++; }
        expect(caught, n).toBeGreaterThan(60);
        // Broken signature data must not crash it, or turn into "changed" for text that is fine.
        for (let i = 0; i < 60; i++) { const c = b.slice(); c[a + 1 + Math.floor(rnd() * 1500)] = 48 + Math.floor(rnd() * 10); for (const s of (await read(c)).signatures) expect(['same', 'changed', 'unknown']).toContain(s.content); }
      }
    } finally { console.log = print; }
  });
  test('every sample is covered by a test', () => { const here = readFileSync(__filename, 'utf8'); for (const f of readdirSync(dir)) expect(here, f).toContain(f.replace('.pdf', '')); });
});

const show = async (page: Page, file: string) => { await page.goto('/tools/verify-signature'); await page.getByTestId('file').first().setInputFiles(file.includes(path.sep) ? file : path.join(dir, `${file}.pdf`)); await expect(page.getByTestId('result')).toBeVisible(); return page.getByTestId('signature'); };
test('an unchanged file: separate answers, details, and no promise about who signed', async ({ page }) => {
  const s = await show(page, 'good'), r = page.getByTestId('result'); await expect(s).toHaveCount(1); for (const t of [NOT, 'Nothing was added after signing', 'Signer’s identity: not confirmed by this tool', 'The signing time comes from the signer’s computer', 'Amal Example', 'Example Test Authority', 'I agree', 'Leeds']) await expect(s).toContainText(t);
  await expect(r).toContainText('This does not check whether the certificate was cancelled or is on an official trust list. For legal use, also check it in Adobe Acrobat or with an official service.'); expect(await r.innerText()).not.toMatch(/\bvalid\b|genuine|authentic|trusted/i); await expect(r.getByRole('button', { name: /download|save/i })).toHaveCount(0);
});
test('changed, added to, signed twice', async ({ page }) => {
  let s = await show(page, 'changed-text'); await expect(s).toContainText('It has changed'); await expect(s).not.toContainText(NOT);
  s = await show(page, 'added-page'); await expect(s).toContainText(NOT); await expect(s).toContainText(ADDED); await expect(s).toContainText('When it was signed it had 2 pages. Now it has 3.'); await expect(s).not.toContainText('Nothing was added');
  s = await show(page, 'two'); await expect(s).toHaveCount(2); await expect(s.nth(0)).toContainText(ADDED); await expect(s.nth(0)).toContainText('This includes 1 later signature'); await expect(s.nth(1)).toContainText('Nothing was added after signing'); await expect(s.nth(1)).toContainText('Zoë Müller عائشہ');
});
test('certificates: expired, expired since, self-signed, swapped', async ({ page }) => {
  await expect(await show(page, 'expired')).toContainText('The certificate had expired before the signing time'); await expect(await show(page, 'expired-since')).toContainText('The certificate has expired since'); await expect(await show(page, 'self-signed')).toContainText('The signer made this certificate themself'); const s = await show(page, 'other-certificate'); await expect(s).toContainText('The signature itself is wrong'); await expect(s).not.toContainText(NOT);
});
test('no digital signature, only a drawing, an empty place, or one in an attachment', async ({ page }) => {
  for (const f of ['drawn', 'empty-field', 'embedded']) { const s = await show(page, f), r = page.getByTestId('result'); await expect(s).toHaveCount(0); await expect(r).toContainText('This PDF has no digital signature'); await expect(r).toContainText('it’s only a picture or typed text'); if (f === 'empty-field') await expect(r).toContainText('nobody has signed'); }
  await show(page, fx('ten.pdf')); await expect(page.getByTestId('result')).toContainText('no digital signature');
});
test('what can’t be checked, old methods, stamps and unlisted signatures are said plainly', async ({ page }) => {
  for (const f of ['brainpool', 'hole']) { const s = await show(page, f); await expect(s).toContainText('This could not be checked'); await expect(s).not.toContainText(NOT); await expect(s).not.toContainText('It has changed'); }
  await expect(await show(page, 'sha1')).toContainText('old, weak method'); await expect(await show(page, 'stamped')).toContainText('It has a time stamp that fits this signature'); await expect(await show(page, 'wrong-stamp')).toContainText('doesn’t fit this signature'); await expect(await show(page, 'removed')).toContainText('isn’t in the document’s own list'); await expect(await show(page, 'certified')).toContainText(NOT);
  await show(page, 'document-stamp'); await expect(page.getByTestId('result')).toContainText('This PDF has 1 time stamp');
});
test('a damaged file and a file that isn’t a PDF', async ({ page }) => {
  await page.goto('/tools/verify-signature'); await page.getByTestId('file').first().setInputFiles(fx('corrupt.pdf')); await expect(page.getByRole('main').getByRole('alert')).toContainText('damaged'); await page.getByTestId('file').first().setInputFiles({ name: 'words.pdf', mimeType: 'application/pdf', buffer: Buffer.from('hello there') }); await expect(page.getByRole('main').getByRole('alert')).toContainText('doesn’t look like a PDF');
});
