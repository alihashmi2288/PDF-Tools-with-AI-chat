import { Output, Progress, UserError, baseName, explain, formatSize, parseRanges, pdfBlob, safeName } from './engine/basics';

/** Tools that follow the same shape: choose files, set a few options, run. */
export type Opts = Record<string, any>;
export interface Field {
  key: string;
  type: 'choice' | 'select' | 'text' | 'textarea' | 'number' | 'range' | 'color' | 'check' | 'password' | 'image' | 'grid9';
  label: string;
  options?: [string, string][];
  min?: number; max?: number; step?: number; unit?: string;
  placeholder?: string;
  help?: string;
  show?: (o: Opts) => boolean;
}
export interface Result { outputs: Output[]; message: string; warn?: string; text?: string; list?: { title: string; items: string[] };
  /** Files that couldn't be done, and why. The others are still finished. */
  failed?: { name: string; why: string }[];
  /** Tools worth using on the result, best first. */
  next?: string[] }
export interface Spec {
  multiple?: boolean;
  /** Minimum number of files. 0 means it can run from typed input alone. */
  min?: number;
  action: string;
  defaults: Opts;
  fields: Field[];
  /** Warn before saving when a file is signed or very large. */
  careful?: boolean;
  /** Show the real first page of the result while options change. */
  preview?: boolean;
  run: (files: File[], o: Opts, progress: Progress) => Promise<Result>;
  /** Fill options from the chosen file. */
  prepare?: (file: File) => Promise<Opts>;
  sample?: { label: string; opts: Opts };
  /** A second thing the tool does, with its own button. The options above don't apply to it. */
  also?: { action: string; help: string; run: (files: File[], progress: Progress) => Promise<Result> };
}

const pages = (n: number) => `${n} page${n === 1 ? '' : 's'}`;
const pdf = (f: File, suffix: string, bytes: Uint8Array): Output => ({ name: `${baseName(f.name)}${suffix}.pdf`, blob: pdfBlob(bytes) });
const loadPdf = async (f: File) => (await import('./engine/core')).loadPdf(f);
const P = () => import('./engine/pages');
const X = () => import('./engine/export');
const I = () => import('./engine/import');

const PAPERS: [string, string][] = [['a4', 'A4'], ['letter', 'Letter'], ['legal', 'Legal'], ['a3', 'A3'], ['a5', 'A5']];
const paper: Field = { key: 'paper', type: 'select', label: 'Paper', options: PAPERS };
const turn: Field = { key: 'orientation', type: 'choice', label: 'Orientation', options: [['auto', 'Auto'], ['portrait', 'Portrait'], ['landscape', 'Landscape']] };
const margins: Field = { key: 'margin', type: 'choice', label: 'Margins', options: [['24', 'Narrow'], ['48', 'Normal'], ['72', 'Wide']] };
const setup = async (o: Opts) => { const [w, h] = (await I()).PAPER[o.paper]; const land = o.orientation === 'landscape'; return { width: land ? h : w, height: land ? w : h, margin: Number(o.margin ?? 48) }; };
/** Converts each file on its own, so one bad file is named rather than sinking the batch silently. */
const each = async (files: File[], progress: Progress, fn: (f: File, p: Progress) => Promise<Uint8Array>): Promise<Result> => {
  const outputs: Output[] = [];
  for (const [i, f] of files.entries()) {
    try { outputs.push({ name: `${baseName(f.name)}.pdf`, blob: pdfBlob(await fn(f, (v, l) => progress((i + v) / files.length, l))) }); }
    catch (e) { if (files.length > 1 && e instanceof UserError) throw new UserError(`“${f.name}”: ${e.message}`, e.action); throw e; }
  }
  return { outputs, message: files.length === 1 ? 'Converted to PDF.' : `Converted ${files.length} files.` };
};
/** Like `each`, for tools where one bad file shouldn't stop the others: it is named in the result, with the reason. */
export async function eachFile(files: File[], progress: Progress, fn: (f: File, p: Progress) => Promise<Output | Output[]>): Promise<{ outputs: Output[]; failed: { name: string; why: string }[] }> {
  const outputs: Output[] = [], failed: { name: string; why: string }[] = [];
  for (const [i, f] of files.entries()) {
    const label = files.length > 1 ? `File ${i + 1} of ${files.length}: ${f.name}` : undefined;
    progress(i / files.length, label);
    try { outputs.push(...[await fn(f, (v, l) => progress((i + v) / files.length, label ?? l))].flat()); }
    catch (e) {
      progress(i / files.length, label); // stops here when cancelled
      if (files.length === 1) throw e;
      failed.push({ name: f.name, why: explain(e).message });
    }
  }
  if (!outputs.length) throw new UserError(`None of these files could be used. ${failed.slice(0, 3).map((f) => `“${f.name}”: ${f.why}`).join(' ')}`);
  return { outputs, failed };
}
const ownPaper: Field = { key: 'paper', type: 'choice', label: 'Paper', options: [['own', 'As in the file'], ['a4', 'A4'], ['letter', 'Letter']] };
const officeFields = [paper, { ...turn, options: turn.options!.slice(1) }, margins];
const officeDefaults = { paper: 'a4', orientation: 'portrait', margin: '48' };
const single = (o: Output, message: string, text?: string): Result => ({ outputs: [o], message, text });

/** Compresses each file to fit a size, and explains any that can't. */
async function fitSize(files: File[], kb: number, p: Progress): Promise<Result> {
  const { compressTo } = await import('./engine/compress'), most = kb * 1000, goal = kb >= 1000 ? `${kb / 1000} MB` : `${kb} KB`;
  const outputs: Output[] = [], over: string[] = []; let before = 0, after = 0, same = 0;
  for (const [i, f] of files.entries()) {
    const r = await compressTo(f, most, (v, l) => p((i + v) / files.length, l)), size = r.bytes?.length ?? f.size;
    before += f.size; after += size;
    outputs.push(r.bytes ? pdf(f, '-compressed', r.bytes) : { name: f.name, blob: f });
    if (r.fits && !r.bytes) same++;
    if (!r.fits) over.push(`${files.length > 1 ? `“${f.name}”` : 'This PDF'} can’t get down to ${goal}. The smallest readable version is ${formatSize(size)}. ${r.pictures ? 'Its pictures would be too blurred to read if they were any smaller.' : 'Most of what’s left is text, fonts and drawings, which don’t shrink the way pictures do.'}`);
  }
  if (over.length) over.push('To go lower, split it into parts or take out pages you don’t need.');
  const message = same === files.length ? `Already under ${goal}, so nothing was changed.` : after < before ? `${formatSize(before)} down to ${formatSize(after)}.` : 'Already as small as it gets.';
  return { outputs, message, warn: over.join(' ') || undefined };
}

export const SPECS: Record<string, Spec> = {
  merge: {
    multiple: true, min: 2, action: 'Merge PDFs', defaults: {}, fields: [],
    run: async (files, _, p) => single({ name: 'merged.pdf', blob: pdfBlob(await (await P()).mergePdfs(files, p)) }, `Merged ${files.length} files.`),
  },
  split: {
    action: 'Split PDF', defaults: { mode: 'ranges', ranges: '', every: 1, one: false },
    prepare: async (f) => { const n = (await loadPdf(f)).getPageCount(); return { total: n, ranges: n > 1 ? `1-${Math.ceil(n / 2)}, ${Math.ceil(n / 2) + 1}-${n}` : '1' }; },
    fields: [
      { key: 'mode', type: 'choice', label: 'Split by', options: [['ranges', 'Page ranges'], ['every', 'Every few pages']] },
      { key: 'ranges', type: 'text', label: 'Ranges', placeholder: '1-3, 4-6, 8-', help: 'Each range becomes its own file. “8-” means page 8 to the end.', show: (o) => o.mode === 'ranges' },
      { key: 'every', type: 'number', label: 'Pages per file', min: 1, max: 500, show: (o) => o.mode === 'every' },
      { key: 'one', type: 'check', label: 'Put all the ranges in one file instead', show: (o) => o.mode === 'ranges' },
    ],
    run: async ([f], o) => {
      const { assemble } = await P(), doc = await loadPdf(f), n = doc.getPageCount();
      let groups = o.mode === 'every' ? Array.from({ length: Math.ceil(n / Math.max(1, o.every)) }, (_, i) => Array.from({ length: Math.min(o.every, n - i * o.every) }, (_, k) => i * o.every + k)) : parseRanges(o.ranges, n);
      if (!groups.length) throw new UserError('Type at least one page or range.');
      if (o.one && o.mode === 'ranges') groups = [groups.flat()];
      const outputs: Output[] = [];
      for (const g of groups) {
        const label = g.length > 1 ? `${g[0] + 1}-${g.at(-1)! + 1}` : `${g[0] + 1}`;
        outputs.push(pdf(f, o.one ? '-selected' : `-pages-${label}`, await assemble([doc], g.map((index) => ({ src: 0, index })))));
      }
      return { outputs, message: outputs.length === 1 ? `Saved ${pages(groups[0].length)}.` : `Split into ${outputs.length} files.` };
    },
  },
  compress: {
    multiple: true, action: 'Compress PDF', defaults: { by: 'quality', level: 'balanced', size: '500', custom: 300 },
    fields: [
      { key: 'by', type: 'choice', label: 'Choose by', options: [['quality', 'Quality'], ['size', 'File size']] },
      { key: 'level', type: 'choice', label: 'How small?', options: [['light', 'Best quality'], ['balanced', 'Balanced'], ['strong', 'Smallest']], help: 'Only pictures are reduced. Text and line drawings stay sharp.', show: (o) => o.by === 'quality' },
      { key: 'size', type: 'select', label: 'No bigger than', options: [['200', '200 KB'], ['500', '500 KB'], ['1000', '1 MB'], ['2000', '2 MB'], ['custom', 'Another size']], help: 'Only pictures are reduced, and never so far that they can’t be read.', show: (o) => o.by === 'size' },
      { key: 'custom', type: 'number', label: 'Size in KB', min: 10, max: 100_000, help: '1,000 KB is 1 MB.', show: (o) => o.by === 'size' && o.size === 'custom' },
    ],
    run: async (files, o, p) => {
      if (o.by === 'size') return fitSize(files, Number(o.size === 'custom' ? o.custom : o.size), p);
      const { compressPdf } = await import('./engine/compress');
      const outputs: Output[] = []; let before = 0, after = 0, noImages = true;
      for (const [i, f] of files.entries()) {
        const r = await compressPdf(f, o.level, (v, l) => p((i + v) / files.length, l));
        if (r.images) noImages = false;
        const smaller = r.bytes.length < f.size;
        before += f.size; after += smaller ? r.bytes.length : f.size;
        outputs.push(smaller ? pdf(f, '-compressed', r.bytes) : { name: f.name, blob: f });
      }
      const saved = Math.round((1 - after / before) * 100);
      if (saved < 1) return { outputs, message: 'Already as small as it gets.', warn: noImages ? 'There are no pictures to shrink here, so the file is unchanged.' : 'The pictures are already well compressed. Try “Smallest” if you can accept lower quality.' };
      return { outputs, message: `${saved}% smaller: ${formatSize(before)} down to ${formatSize(after)}.` };
    },
  },
  'split-by-size': {
    action: 'Split PDF', careful: true, defaults: { limit: '20', own: 15 },
    fields: [
      { key: 'limit', type: 'choice', label: 'Largest size of each part', options: [['5', '5 MB'], ['10', '10 MB'], ['20', '20 MB'], ['25', '25 MB'], ['own', 'Other']], help: 'Email programs count an attachment as about a third larger than it is. For a 25 MB limit, 18 MB is safer.' },
      { key: 'own', type: 'number', label: 'Size in MB', min: 0.05, max: 2000, show: (o) => o.limit === 'own' },
    ],
    run: async ([f], o, p) => {
      const mb = Number(o.limit === 'own' ? o.own : o.limit), r = await (await import('./engine/parts')).sizeOutputs(f, mb, p), n = r.over.length;
      return { outputs: r.outputs, message: `Split into ${r.outputs.length} parts${n ? '' : `, each under ${mb} MB`}.`, next: ['compress', 'merge'],
        warn: n ? `${n === 1 ? `Page ${r.over[0]} is` : `Pages ${r.over.join(', ')} are each`} larger than ${mb} MB on ${n === 1 ? 'its' : 'their'} own, so ${n === 1 ? 'it was' : 'they were'} saved alone. Compress PDF can make ${n === 1 ? 'it' : 'them'} smaller.` : undefined };
    },
  },
  'n-up': {
    action: 'Create sheets', preview: true, defaults: { layout: '2', paper: 'a4', rtl: false, border: true },
    fields: [
      { key: 'layout', type: 'choice', label: 'Pages on each sheet', options: [['2', '2'], ['4', '4'], ['6', '6'], ['9', '9'], ['booklet', 'Booklet']] },
      { key: 'paper', type: 'choice', label: 'Paper', options: [['a4', 'A4'], ['letter', 'Letter']] },
      { key: 'rtl', type: 'check', label: 'Read from right to left, for Urdu or Arabic' },
      { key: 'border', type: 'check', label: 'Draw a thin line around each page', show: (o) => o.layout !== 'booklet' },
    ],
    run: async ([f], o) => { const b = o.layout === 'booklet'; return single(pdf(f, b ? '-booklet' : `-${o.layout}-up`, await (await P()).nUp(f, b ? 'booklet' : Number(o.layout), o.border && !b, o.paper, o.rtl)), b ? `Booklet ready. Print double-sided, flipping on the short edge, then fold${o.rtl ? ' so the spine is on the right' : ''}.` : 'Sheets ready to print.'); },
  },
  repair: {
    action: 'Repair PDF', defaults: {}, fields: [],
    run: async ([f], _, p) => { const r = await (await P()).repair(f, p); return single(pdf(f, '-repaired', r.bytes), r.how); },
  },
  'invert-pdf': {
    action: 'Invert colours', preview: true, careful: true, defaults: { look: 'full', photos: true, pages: '', flat: true },
    prepare: async (f) => ({ marks: await (await import('./engine/layers')).hasMarks(f) }),
    fields: [
      { key: 'look', type: 'choice', label: 'Contrast', options: [['full', 'Full'], ['soft', 'Softer']], help: 'Full turns white into black. Softer turns it into dark grey, which is easier on the eyes.' },
      { key: 'photos', type: 'check', label: 'Keep photos as they are' },
      { key: 'pages', type: 'text', label: 'Pages', placeholder: 'All, or for example 1, 3-5' },
      { key: 'flat', type: 'check', label: 'Make form boxes and comments part of the page, so they change too', show: (o) => o.marks },
    ],
    run: async ([f], o, p) => {
      const n = (await loadPdf(f)).getPageCount(), only = o.pages.trim() ? new Set(parseRanges(o.pages, n).flat()) : null;
      const r = await (await import('./engine/layers')).invertPdf(f, { soft: o.look === 'soft', photos: o.photos, flat: o.marks && o.flat, only }, p);
      return { ...single(pdf(f, '-inverted', r.bytes), `${pages(r.pages)} inverted.${r.photos ? ` ${r.photos} photo${r.photos === 1 ? ' was' : 's were'} kept as ${r.photos === 1 ? 'it is' : 'they are'}.` : ''}`), warn: o.marks ? (o.flat ? 'Form boxes and comments are now part of the page, so the form can’t be filled in any more.' : 'Form boxes and comments weren’t changed, so dark text in them may be hard to read on a dark page.') : undefined, next: ['compress', 'grayscale-pdf'] };
    },
  },
  watermark: {
    action: 'Add watermark', preview: true, defaults: { kind: 'text', text: 'CONFIDENTIAL', size: 64, scale: 40, angle: 45, opacity: 22, color: '#c81e1e', tiled: false },
    fields: [
      { key: 'kind', type: 'choice', label: 'Use', options: [['text', 'Text'], ['image', 'Picture']] },
      { key: 'text', type: 'text', label: 'Text', show: (o) => o.kind === 'text' },
      { key: 'image', type: 'image', label: 'Picture', show: (o) => o.kind === 'image' },
      { key: 'size', type: 'range', label: 'Size', min: 12, max: 160, unit: 'pt', show: (o) => o.kind === 'text' },
      { key: 'scale', type: 'range', label: 'Size', min: 5, max: 100, unit: '%', show: (o) => o.kind === 'image' },
      { key: 'opacity', type: 'range', label: 'Strength', min: 5, max: 100, unit: '%' },
      { key: 'angle', type: 'range', label: 'Angle', min: -90, max: 90, step: 5, unit: '°' },
      { key: 'color', type: 'color', label: 'Colour', show: (o) => o.kind === 'text' },
      { key: 'tiled', type: 'check', label: 'Repeat across the page' },
    ],
    run: async ([f], o) => {
      if (o.kind === 'image' && !o.image) throw new UserError('Choose a picture to use as the watermark.');
      return single(pdf(f, '-watermarked', await (await P()).watermark(f, { text: o.text, image: o.kind === 'image' ? o.image : undefined, size: o.kind === 'image' ? o.scale : o.size, angle: o.angle, opacity: o.opacity / 100, color: o.color, tiled: o.tiled })), 'Watermark added to every page.');
    },
  },
  'page-numbers': {
    action: 'Add page numbers', preview: true, defaults: { position: 'bottom-center', format: '{n}', size: 11, startAt: 1, family: 'sans', color: '#333333', skipFirst: false },
    fields: [
      { key: 'position', type: 'grid9', label: 'Position' },
      { key: 'format', type: 'select', label: 'Style', options: [['{n}', '1'], ['Page {n}', 'Page 1'], ['{n} / {total}', '1 / 12'], ['Page {n} of {total}', 'Page 1 of 12'], ['- {n} -', '- 1 -']] },
      { key: 'startAt', type: 'number', label: 'Start at', min: 0, max: 99999 },
      { key: 'family', type: 'select', label: 'Font', options: [['sans', 'Sans-serif'], ['serif', 'Serif'], ['mono', 'Monospace']] },
      { key: 'size', type: 'range', label: 'Size', min: 6, max: 28, unit: 'pt' },
      { key: 'color', type: 'color', label: 'Colour' },
      { key: 'skipFirst', type: 'check', label: 'Leave the first page unnumbered' },
    ],
    run: async ([f], o) => single(pdf(f, '-numbered', await (await P()).numberPages(f, o as any)), 'Page numbers added.'),
  },
  'header-footer': {
    action: 'Add header and footer', preview: true, defaults: { hl: '', hc: '{filename}', hr: '', fl: '{date}', fc: '', fr: '{page} / {total}', size: 9, color: '#555555', skipFirst: false },
    fields: [
      { key: 'hl', type: 'text', label: 'Top left' }, { key: 'hc', type: 'text', label: 'Top centre' }, { key: 'hr', type: 'text', label: 'Top right' },
      { key: 'fl', type: 'text', label: 'Bottom left' }, { key: 'fc', type: 'text', label: 'Bottom centre' }, { key: 'fr', type: 'text', label: 'Bottom right', help: 'You can use {page}, {total}, {date} and {filename}.' },
      { key: 'size', type: 'range', label: 'Size', min: 6, max: 20, unit: 'pt' }, { key: 'color', type: 'color', label: 'Colour' }, { key: 'skipFirst', type: 'check', label: 'Skip the first page' },
    ],
    run: async ([f], o) => single(pdf(f, '-stamped', await (await P()).headerFooter(f, o as any, f.name)), 'Header and footer added.'),
  },
  'resize-pages': {
    action: 'Resize pages', preview: true, defaults: { paper: 'a4', w: 210, h: 297, mode: 'fit', match: true },
    fields: [
      { key: 'paper', type: 'select', label: 'New size', options: [...PAPERS, ['custom', 'Custom']] },
      { key: 'w', type: 'number', label: 'Width (mm)', min: 13, max: 5000, show: (o) => o.paper === 'custom' }, { key: 'h', type: 'number', label: 'Height (mm)', min: 13, max: 5000, show: (o) => o.paper === 'custom' },
      { key: 'mode', type: 'choice', label: 'Content', options: [['fit', 'Scale to fit'], ['actual', 'Keep its size'], ['stretch', 'Stretch']] },
      { key: 'match', type: 'check', label: 'Keep landscape pages landscape' },
    ],
    run: async ([f], o) => { const [w, h] = o.paper === 'custom' ? [(o.w * 72) / 25.4, (o.h * 72) / 25.4] : (await I()).PAPER[o.paper]; return single(pdf(f, '-resized', await (await P()).resizePages(f, w, h, o.mode, o.match)), 'Every page resized.'); },
  },
  'grayscale-pdf': {
    action: 'Convert to black and white', preview: true, defaults: { mode: 'gray', threshold: 150 },
    fields: [
      { key: 'mode', type: 'choice', label: 'Result', options: [['gray', 'Shades of grey'], ['mono', 'Pure black and white']], help: 'Pages are saved as images, so text won’t be selectable afterwards.' },
      { key: 'threshold', type: 'range', label: 'Darkness', min: 60, max: 235, show: (o) => o.mode === 'mono' },
    ],
    run: async ([f], o, p) => single(pdf(f, '-bw', await (await P()).grayscale(f, o.mode, o.threshold, p)), 'Colour removed.'),
  },
  metadata: {
    action: 'Save details', defaults: { title: '', author: '', subject: '', keywords: '', creator: '', producer: '' },
    prepare: async (f) => ({ ...(await (await P()).readInfo(f)) }),
    fields: [
      ...([['title', 'Title'], ['author', 'Author'], ['subject', 'Subject'], ['keywords', 'Keywords'], ['creator', 'Made with'], ['producer', 'PDF software']] as const).map(([key, label]): Field => ({ key, type: 'text', label })),
    ],
    run: async ([f], o) => single(pdf(f, '-details', await (await P()).writeInfo(f, o as any)), 'Details saved.'),
    also: {
      action: 'Remove all hidden details', help: 'Takes out the title, author, comments, attached files and scripts. Form entries, links and bookmarks stay.',
      run: async ([f]) => {
        const { bytes, found, signed } = await (await import('./engine/scrub')).removeHidden(f);
        return { ...single(pdf(f, '-clean', bytes), found.length ? 'Hidden details removed.' : 'There were no hidden details to remove.'), list: found.length ? { title: 'What was found and removed', items: found } : undefined, warn: signed ? 'This PDF was digitally signed. The signature no longer counts, because the file has changed.' : undefined };
      },
    },
  },
  'flatten-pdf': {
    multiple: true, action: 'Flatten PDF', defaults: {}, fields: [],
    run: async (files) => {
      const { flatten } = await P(); const outputs: Output[] = []; let n = 0;
      for (const f of files) { const r = await flatten(f); n += r.count; outputs.push(pdf(f, '-flat', r.bytes)); }
      return { outputs, message: n ? `Made ${n} field${n === 1 ? '' : 's'} and comment${n === 1 ? '' : 's'} permanent.` : 'There was nothing to flatten: no form fields or comments.' };
    },
  },
  'pdf-to-pdfa': {
    action: 'Create PDF/A', defaults: { title: '', author: '' }, prepare: async (f) => ({ title: baseName(f.name) }),
    fields: [{ key: 'title', type: 'text', label: 'Title' }, { key: 'author', type: 'text', label: 'Author' }],
    run: async ([f], o, p) => {
      const r = await (await import('./engine/pdfa')).toPdfA(f, o as any, p);
      return { ...single(pdf(f, '-pdfa', r.bytes), 'PDF/A-2b copy ready.'), warn: `${r.rasterised ? `This file relies on fonts it doesn’t contain (${r.missing.slice(0, 3).join(', ')}), which PDF/A doesn’t allow, so pages were saved as images. ` : ''}If an authority requires certified PDF/A, check the file with a validator such as veraPDF.` };
    },
  },
  protect: {
    action: 'Add password', defaults: { pw: '', pw2: '', print: true, copy: true, modify: false },
    fields: [
      { key: 'pw', type: 'password', label: 'Password', help: 'There’s no way to recover this. Keep it somewhere safe.' }, { key: 'pw2', type: 'password', label: 'Type it again' },
      { key: 'print', type: 'check', label: 'Allow printing' }, { key: 'copy', type: 'check', label: 'Allow copying text' }, { key: 'modify', type: 'check', label: 'Allow changes' },
    ],
    run: async ([f], o) => {
      if (!o.pw) throw new UserError('Type a password first.');
      if (o.pw !== o.pw2) throw new UserError('The two passwords don’t match.');
      const { encryptPDF } = await import('@pdfsmaller/pdf-encrypt');
      const plain = await (await loadPdf(f)).save({ useObjectStreams: false });
      // A random owner password, so knowing how to open the file doesn't also lift its limits.
      const owner = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
      const out = await encryptPDF(plain, o.pw, { ownerPassword: owner, algorithm: 'AES-256', allowPrinting: o.print, allowCopying: o.copy, allowModifying: o.modify, allowAnnotating: o.modify, allowFillingForms: true });
      return single(pdf(f, '-protected', out), 'Encrypted with AES-256.');
    },
  },
  unlock: {
    action: 'Unlock PDF', defaults: { pw: '' },
    prepare: async (f) => { const { isEncrypted } = await import('@pdfsmaller/pdf-decrypt'); const r: any = await isEncrypted(new Uint8Array(await f.arrayBuffer())).catch(() => null); return { open: r ? !r.encrypted : false }; },
    fields: [{ key: 'pw', type: 'password', label: 'Password', help: 'You need to know the password. This doesn’t crack it.', show: (o) => !o.open }],
    run: async ([f], o) => {
      if (o.open) throw new UserError('This PDF isn’t locked, so there’s nothing to remove.');
      const { decryptPDF } = await import('@pdfsmaller/pdf-decrypt');
      try { return single(pdf(f, '-unlocked', await decryptPDF(new Uint8Array(await f.arrayBuffer()), o.pw)), 'Password removed.'); }
      catch (e) { throw new UserError(/password|incorrect/i.test(String(e)) ? 'That password isn’t right. Check capitals and try again.' : 'This PDF uses a type of encryption that isn’t supported.'); }
    },
  },
  ocr: {
    action: 'Read the text', defaults: { lang: 'eng', lang2: '' },
    fields: [
      { key: 'lang', type: 'select', label: 'Language', options: [] }, { key: 'lang2', type: 'select', label: 'Second language', options: [], help: 'The first time you use a language, its data (2 to 15 MB) is downloaded. Your document isn’t sent anywhere.' },
    ],
    run: async ([f], o, p) => {
      const r = await (await import('./engine/ocr')).ocr(f, [o.lang, o.lang2].filter((l, i, a) => l && a.indexOf(l) === i), p);
      return { outputs: [pdf(f, '-searchable', r.bytes), { name: `${baseName(f.name)}.txt`, blob: new Blob([r.text], { type: 'text/plain;charset=utf-8' }) }], message: 'The pages look the same, and now you can search and copy the text.', warn: r.confidence < 65 ? 'Some of the scan was hard to read, so check the text for mistakes.' : undefined, text: r.text };
    },
  },
  'pdf-to-docx': { action: 'Convert to Word', defaults: {}, fields: [], run: async ([f], _, p) => {
    const { output, pictures: n, left } = await (await X()).toDocx(f, p);
    return { ...single(output, n ? `Word document ready, with ${n} picture${n === 1 ? '' : 's'}.` : 'Word document ready.'), warn: [n && 'Pictures sit close to where they were, but check their places in Word.', left && `The full-page picture behind the text on ${pages(left)} was left out.`].filter(Boolean).join(' ') || undefined };
  } },
  'pdf-to-xlsx': { action: 'Convert to Excel', defaults: { sheets: 'pages' }, fields: [{ key: 'sheets', type: 'choice', label: 'Sheets', options: [['pages', 'One per page'], ['one', 'All in one']] }], run: async ([f], o, p) => single(await (await X()).toXlsx(f, o.sheets === 'one', p), 'Spreadsheet ready.') },
  'pdf-to-pptx': { action: 'Convert to PowerPoint', defaults: { mode: 'image' }, fields: [{ key: 'mode', type: 'choice', label: 'Slides as', options: [['image', 'Exact pictures'], ['text', 'Editable text']], help: 'Editable text leaves out pictures and backgrounds.' }], run: async ([f], o, p) => single(await (await X()).toPptx(f, o.mode, p), 'Presentation ready.') },
  'pdf-to-images': {
    action: 'Convert to images', defaults: { format: 'jpeg', one: 'yes', dpi: '150', range: '' },
    fields: [
      { key: 'format', type: 'choice', label: 'Format', options: [['jpeg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP'], ['tiff', 'TIFF']] }, { key: 'one', type: 'choice', label: 'Save as', options: [['yes', 'One file with every page'], ['no', 'One file for each page']], show: (o) => o.format === 'tiff' }, { key: 'dpi', type: 'choice', label: 'Quality', options: [['96', 'Screen'], ['150', 'Good'], ['300', 'Print']] },
      { key: 'range', type: 'text', label: 'Pages', placeholder: 'All pages', help: 'For example 1-3, 7.' },
    ],
    run: async ([f], o, p) => { const n = o.range.trim() ? parseRanges(o.range, (await loadPdf(f)).getPageCount()).flat() : undefined; if (o.format === 'tiff') { const outputs = await (await import('./engine/tiffpdf')).pdfToTiff(f, { dpi: Number(o.dpi), one: o.one === 'yes', pages: n }, p); return { outputs, message: o.one === 'yes' ? 'Saved as one TIFF file with every page you chose.' : `Saved ${pages(outputs.length)} as TIFF files.` }; } const outputs = await (await X()).toImages(f, { format: o.format, dpi: Number(o.dpi), pages: n }, p); return { outputs, message: `Saved ${pages(outputs.length)} as images.` }; },
  },
  'extract-images': { action: 'Find images', defaults: { min: 32 }, fields: [{ key: 'min', type: 'number', label: 'Skip anything smaller than (px)', min: 1, max: 2000 }], run: async ([f], o, p) => { const outputs = await (await X()).extractImages(f, o.min, p); return { outputs, message: `Found ${outputs.length} image${outputs.length === 1 ? '' : 's'}.` }; } },
  'pdf-to-txt': { action: 'Get the text', defaults: { dividers: false }, fields: [{ key: 'dividers', type: 'check', label: 'Mark where each page starts' }], run: async ([f], o, p) => { const r = await (await X()).toTxt(f, o.dividers, p), t = await r.blob.text(); return single(r, `${t.split(/\s+/).filter(Boolean).length.toLocaleString()} words.`, t); } },
  'pdf-to-markdown': { action: 'Convert to Markdown', defaults: {}, fields: [], run: async ([f], _, p) => { const r = await (await X()).toMarkdown(f, p); return single(r, 'Markdown ready.', await r.blob.text()); } },
  'pdf-to-html': { action: 'Convert to HTML', defaults: {}, fields: [], run: async ([f], _, p) => single(await (await X()).toHtml(f, p), 'Web page ready.') },
  'pdf-to-epub': { action: 'Convert to EPUB', defaults: { title: '', author: '' }, prepare: async (f) => ({ title: baseName(f.name) }), fields: [{ key: 'title', type: 'text', label: 'Book title' }, { key: 'author', type: 'text', label: 'Author' }], run: async ([f], o, p) => single(await (await X()).toEpub(f, o as any, p), 'E-book ready.') },
  'image-to-pdf': {
    multiple: true, action: 'Create PDF', defaults: { page: 'a4', orientation: 'auto', margin: '0' },
    fields: [{ key: 'page', type: 'select', label: 'Page size', options: [['fit', 'Same as each image'], ...PAPERS] }, { ...turn, show: (o) => o.page !== 'fit' }, { ...margins, options: [['0', 'None'], ['24', 'Small'], ['48', 'Large']] }],
    run: async (files, o, p) => single({ name: files.length === 1 ? `${baseName(files[0].name)}.pdf` : 'images.pdf', blob: pdfBlob(await (await I()).imagesToPdf(files, { ...o, margin: Number(o.margin) } as any, p)) }, `${files.length} image${files.length === 1 ? '' : 's'}, one PDF.`),
  },
  'tiff-to-pdf': {
    multiple: true, action: 'Convert to PDF', defaults: { join: 'yes', page: 'own', exact: false },
    fields: [
      { key: 'join', type: 'choice', label: 'Several TIFFs become', options: [['yes', 'One PDF'], ['no', 'Separate PDFs']] },
      { key: 'page', type: 'choice', label: 'Page size', options: [['own', 'As stored'], ['a4', 'A4'], ['letter', 'Letter']], help: '“As stored” uses the real size kept in the file. If there isn’t one, the page is made to fit A4.' },
      { key: 'exact', type: 'check', label: 'Keep every dot of large photos, which makes a bigger file' },
    ],
    run: async (files, o, p) => { const r = await (await import('./engine/tiffpdf')).tiffsToPdf(files, { join: o.join === 'yes', page: o.page, exact: o.exact }, p); return { outputs: r.outputs, failed: r.failed.length ? r.failed : undefined, message: `${pages(r.pages)} converted to PDF.`, warn: r.notes.join(' ') || undefined, next: ['ocr', 'straighten-pdf', 'compress'] }; },
  },
  'eml-to-pdf': {
    multiple: true, action: 'Convert to PDF', defaults: { join: 'no', add: false, paper: 'a4' },
    fields: [
      { key: 'join', type: 'choice', label: 'Several emails become', options: [['no', 'Separate PDFs'], ['yes', 'One PDF, by date']] },
      { key: 'paper', type: 'choice', label: 'Paper', options: [['a4', 'A4'], ['letter', 'Letter']] },
      { key: 'add', type: 'check', label: 'Add attached PDFs and pictures after the message' },
    ],
    run: async (files, o, p) => { const r = await (await import('./engine/mail')).emailsToPdf(files, { join: o.join === 'yes', add: o.add, paper: o.paper, setup: await setup({ paper: o.paper, margin: 48 }) }, p); return { outputs: r.outputs, failed: r.failed.length ? r.failed : undefined, message: r.message, warn: r.notes.join(' ') || undefined }; },
    also: { action: 'Save attachments as a ZIP', help: 'They’re saved as they are, without being opened or checked for viruses.', run: async (files, p) => { const r = await (await import('./engine/mail')).attachmentsZip(files, p); return { outputs: [r.output], message: `${r.count === 1 ? 'One attachment' : `${r.count} attachments`} saved. They haven’t been checked for viruses, so only open files from people you trust.` }; } },
  },
  'rtf-to-pdf': {
    multiple: true, action: 'Convert to PDF', defaults: { paper: 'own' }, fields: [ownPaper],
    run: async (files, o, p) => { const { rtfToPdf } = await import('./engine/rtf'), notes = new Set<string>(), r = await eachFile(files, p, async (f, q) => { const x = await rtfToPdf(f, { paper: o.paper }, q); x.notes.forEach((n) => notes.add(n)); return { name: `${baseName(f.name)}.pdf`, blob: pdfBlob(x.bytes) }; }); return { ...r, message: files.length === 1 ? 'Converted to PDF.' : `Converted ${r.outputs.length} of ${files.length} files.`, warn: [...notes].join(' ') || undefined }; },
  },
  'odt-to-pdf': {
    multiple: true, action: 'Convert to PDF', defaults: { paper: 'own' }, fields: [ownPaper],
    run: async (files, o, p) => { const { odtToPdf } = await import('./engine/odf'), notes = new Set<string>(), r = await eachFile(files, p, async (f, q) => { const x = await odtToPdf(f, { paper: o.paper }, q); x.notes.forEach((n) => notes.add(n)); return { name: `${baseName(f.name)}.pdf`, blob: pdfBlob(x.bytes) }; }); return { ...r, message: files.length === 1 ? 'Converted to PDF.' : `Converted ${r.outputs.length} of ${files.length} files.`, warn: [...notes].join(' ') || undefined }; },
  },
  'mobi-to-pdf': {
    multiple: true, action: 'Convert to PDF', defaults: { paper: 'a5' }, fields: [paper],
    run: async (files, o, p) => { const s = await setup(o), { mobiToPdf } = await import('./engine/mobi'), notes = new Set<string>(), r = await eachFile(files, p, async (f, q) => { const x = await mobiToPdf(f, { ...s, margin: undefined }, q); x.notes.forEach((n) => notes.add(n)); return { name: `${baseName(f.name)}.pdf`, blob: pdfBlob(x.bytes) }; }); return { ...r, message: files.length === 1 ? 'Converted to PDF.' : `Converted ${r.outputs.length} of ${files.length} files.`, warn: [...notes].join(' ') || undefined }; },
  },
  'odp-to-pdf': {
    multiple: true, action: 'Convert to PDF', defaults: {}, fields: [],
    run: async (files, _o, p) => { const { odpToPdf } = await import('./engine/odf'), notes = new Set<string>(), r = await eachFile(files, p, async (f, q) => { const x = await odpToPdf(f, q); x.notes.forEach((n) => notes.add(n)); return { name: `${baseName(f.name)}.pdf`, blob: pdfBlob(x.bytes) }; }); return { ...r, message: files.length === 1 ? 'Converted to PDF.' : `Converted ${r.outputs.length} of ${files.length} files.`, warn: [...notes].join(' ') || undefined }; },
  },
  'docx-to-pdf': { multiple: true, action: 'Convert to PDF', defaults: officeDefaults, fields: officeFields, run: async (files, o, p) => { const s = await setup(o), { docxToPdf } = await I(); return { ...(await each(files, p, (f, q) => docxToPdf(f, s, q))), warn: 'Headings, lists, tables and pictures are kept. Columns, headers and exact fonts aren’t.' }; } },
  'markdown-to-pdf': { multiple: true, action: 'Convert to PDF', defaults: officeDefaults, fields: officeFields, run: async (files, o, p) => { const s = await setup(o), { markdownToPdf } = await I(); return each(files, p, (f, q) => markdownToPdf(f, s, q)); } },
  'txt-to-pdf': { multiple: true, action: 'Convert to PDF', defaults: { ...officeDefaults, mono: false }, fields: [...officeFields, { key: 'mono', type: 'check', label: 'Use a fixed-width font' }], run: async (files, o, p) => { const s = await setup(o), { textToPdf } = await I(); return each(files, p, (f, q) => textToPdf(f, s, o.mono, q)); } },
  'epub-to-pdf': { multiple: true, action: 'Convert to PDF', defaults: { paper: 'a5' }, fields: [paper], run: async (files, o, p) => { const s = await setup(o), { epubToPdf } = await I(); return each(files, p, (f, q) => epubToPdf(f, s, q)); } },
  'pptx-to-pdf': { multiple: true, action: 'Convert to PDF', defaults: {}, fields: [], run: async (files, _, p) => { const { pptxToPdf } = await I(); return { ...(await each(files, p, pptxToPdf)), warn: 'Text, shapes, tables and pictures are kept. Charts, SmartArt and animations aren’t.' }; } },
  'excel-to-pdf': { multiple: true, action: 'Convert to PDF', defaults: { paper: 'a4', orientation: 'auto', header: true }, fields: [paper, turn, { key: 'header', type: 'check', label: 'First row is a heading' }], run: async (files, o, p) => { const { sheetToPdf } = await I(); return each(files, p, (f, q) => sheetToPdf(f, o as any, q)); } },
  'csv-to-pdf': { multiple: true, action: 'Convert to PDF', defaults: { paper: 'a4', orientation: 'auto', header: true }, fields: [paper, turn, { key: 'header', type: 'check', label: 'First row is a heading' }], run: async (files, o, p) => { const { sheetToPdf } = await I(); return each(files, p, (f, q) => sheetToPdf(f, o as any, q)); } },
  'html-to-pdf': {
    min: 0, action: 'Convert to PDF', defaults: { ...officeDefaults, code: '' }, prepare: async (f) => ({ code: await f.text() }),
    fields: [{ key: 'code', type: 'textarea', label: 'HTML', placeholder: '<h1>Paste your markup here</h1>', help: 'Scripts never run. Styles inside the page are kept.' }, ...officeFields],
    sample: { label: 'Try an example invoice', opts: { code: '<style>h1{color:#1d4ed8}.total{text-align:right;font-size:20px}</style>\n<h1>Invoice 1042</h1>\n<p>Billed to <strong>Noor Textiles</strong>, 14 March</p>\n<table style="width:100%">\n<tr><th>Work</th><th>Hours</th><th>Total</th></tr>\n<tr><td>Site survey</td><td>6</td><td>$390</td></tr>\n<tr><td>Drawings</td><td>14</td><td>$910</td></tr>\n</table>\n<p class="total"><strong>Due: $1,300</strong></p>' } },
    run: async ([f], o, p) => { if (!o.code.trim()) throw new UserError('Paste some HTML, or choose a file.'); const { htmlToPdf } = await import('./engine/html'); return single({ name: `${f ? baseName(f.name) : 'page'}.pdf`, blob: pdfBlob(await htmlToPdf(o.code, await setup(o), p)) }, 'Converted to PDF.'); },
  },
  'json-to-pdf': {
    min: 0, action: 'Create report', defaults: { data: '', title: '', paper: 'a4', orientation: 'auto' }, prepare: async (f) => ({ data: await f.text(), title: baseName(f.name) }),
    fields: [{ key: 'data', type: 'textarea', label: 'JSON or XML', placeholder: '[{ "name": "…" }]' }, { key: 'title', type: 'text', label: 'Report title' }, paper, turn],
    sample: { label: 'Try example data', opts: { title: 'Team', data: '[\n  { "name": "Sana Iqbal", "role": "Editor", "city": "Lahore" },\n  { "name": "Tom Okafor", "role": "Designer", "city": "Leeds" }\n]' } },
    run: async (_, o, p) => single({ name: `${safeName(o.title || 'report')}.pdf`, blob: pdfBlob(await (await I()).dataToPdf(o.data, o as any, p)) }, 'Report ready.'),
  },
  'svg-pdf': {
    multiple: true, action: 'Convert', defaults: {}, fields: [],
    run: async (files, _, p) => {
      const isPdf = (f: File) => /\.pdf$/i.test(f.name), svgs = files.filter((f) => !isPdf(f)), outputs: Output[] = [];
      if (svgs.length) outputs.push({ name: svgs.length === 1 ? `${baseName(svgs[0].name)}.pdf` : 'drawings.pdf', blob: pdfBlob(await (await I()).svgToPdf(svgs)) });
      for (const f of files.filter(isPdf)) outputs.push(...(await (await X()).toSvg(f, p)));
      return { outputs, message: svgs.length === files.length ? 'Converted to PDF.' : 'Each page is now an SVG, with letters as outlines.' };
    },
  },
};
