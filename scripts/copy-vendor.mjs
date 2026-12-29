// Copies the PDF and OCR runtimes out of node_modules so the app serves them itself.
// Nothing about a user's document session then depends on a third-party CDN.
import { cpSync, mkdirSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1').replace(/%20/g, ' ')), '..');
const out = path.join(root, 'public', 'vendor');
rmSync(out, { recursive: true, force: true });

const reactPdf = createRequire(require.resolve('react-pdf/package.json'));
const pdfjs = path.dirname(reactPdf.resolve('pdfjs-dist/package.json'));
mkdirSync(path.join(out, 'pdfjs'), { recursive: true });
cpSync(path.join(pdfjs, 'build/pdf.worker.min.mjs'), path.join(out, 'pdfjs/pdf.worker.min.mjs'));
cpSync(path.join(pdfjs, 'cmaps'), path.join(out, 'pdfjs/cmaps'), { recursive: true });
cpSync(path.join(pdfjs, 'standard_fonts'), path.join(out, 'pdfjs/standard_fonts'), { recursive: true });
// Everything the PDF engine may ask for, so a tool can save it all for use without a connection.
writeFileSync(path.join(out, 'pdfjs/files.json'), JSON.stringify(['', 'cmaps/', 'standard_fonts/'].flatMap((d) => readdirSync(path.join(out, 'pdfjs', d), { withFileTypes: true }).filter((f) => f.isFile() && !/LICENSE/.test(f.name)).map((f) => `/vendor/pdfjs/${d}${f.name}`))));

const tess = path.dirname(require.resolve('tesseract.js/package.json'));
const core = path.dirname(createRequire(path.join(tess, 'package.json')).resolve('tesseract.js-core/package.json'));
mkdirSync(path.join(out, 'tesseract'), { recursive: true });
cpSync(path.join(tess, 'dist/worker.min.js'), path.join(out, 'tesseract/worker.min.js'));
for (const f of readdirSync(core)) if (/lstm.*\.wasm\.js$/.test(f)) cpSync(path.join(core, f), path.join(out, 'tesseract', f));
console.log('vendor runtimes copied to public/vendor');
