/** Helpers that don't need the PDF library, so a tool page can show itself before that has loaded. */

/** An error whose message is written for the person using the app. */
export class UserError extends Error {
  constructor(message: string, public action?: { label: string; href: string }) {
    super(message);
    this.name = 'UserError';
  }
}

export interface Output {
  name: string;
  blob: Blob;
}

export type Progress = (fraction: number, label?: string) => void;

export const baseName = (name: string) => name.replace(/\.[^/.]+$/, '') || 'document';

export const safeName = (name: string) =>
  name.replace(/[/\\?%*:|"<>\u0000-\u001f]/g, '_').trim().slice(0, 80) || 'untitled';

export { formatSize } from './size';

export const pdfBlob = (bytes: Uint8Array) => new Blob([bytes as BlobPart], { type: 'application/pdf' });

/**
 * Whether a PDF holds a digital signature. The place of a signature is filled in after the rest is written, so its byte
 * range is always stored as plain text and can be found without opening the document.
 */
export async function isSigned(file: Blob): Promise<boolean> {
  const b = new Uint8Array(await file.arrayBuffer()), w = [...'/ByteRange'].map((c) => c.charCodeAt(0));
  for (let i = b.indexOf(w[0]); i >= 0; i = b.indexOf(w[0], i + 1)) if (w.every((c, k) => b[i + k] === c)) return true;
  return false;
}

/** Lets the browser paint between units of heavy work. */
export const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

export async function zip(outputs: Output[], name: string): Promise<Output> {
  const JSZip = (await import('jszip')).default;
  const z = new JSZip();
  const used = new Set<string>();
  for (const o of outputs) {
    let n = o.name;
    for (let i = 2; used.has(n.toLowerCase()); i++) n = o.name.replace(/(\.[^.]+)?$/, ` (${i})$1`);
    used.add(n.toLowerCase());
    z.file(n, o.blob);
  }
  return { name, blob: await z.generateAsync({ type: 'blob', compression: 'DEFLATE' }) };
}

/** Turns any thrown value into something worth showing. */
export function explain(err: unknown): UserError {
  if (err instanceof UserError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  if (/encrypted/i.test(msg) || name === 'PasswordException')
    return new UserError('This PDF is password-protected. Unlock it first, then try again.', { label: 'Unlock PDF', href: '/tools/unlock' });
  if (name === 'InvalidPDFException' || /No PDF header|Failed to parse|Invalid PDF|reading 'Pages'|Expected instance of PDF/i.test(msg))
    return new UserError('This file is damaged or isn’t really a PDF. Repair may be able to recover it.', { label: 'Repair PDF', href: '/tools/repair' });
  if (/memory|allocation|Invalid array length|canvas/i.test(msg))
    return new UserError('Your browser ran out of memory on this file. Close some tabs, or split the PDF and work on smaller parts.');
  return new UserError(msg ? `That didn’t work: ${msg}` : 'That didn’t work. Try again with a different file.');
}

/**
 * Parses "1-3, 5, 8-" style input into 0-based indices, in the order typed.
 * Throws with a specific message rather than dropping what it can't read.
 */
export function parseRanges(input: string, total: number): number[][] {
  const groups: number[][] = [];
  for (const raw of input.split(/[,;]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const m = part.match(/^(\d+)?\s*(?:([-–—])\s*(\d+)?)?$/);
    if (!m || (!m[1] && !m[3])) throw new UserError(`“${part}” isn’t a page or range. Try something like 1-3, 5, 8-${Math.max(9, total)}.`);
    const from = m[1] ? +m[1] : 1;
    const to = m[2] ? (m[3] ? +m[3] : total) : from;
    if (Math.min(from, to) < 1 || Math.max(from, to) > total)
      throw new UserError(`“${part}” is outside this document, which has ${total} page${total === 1 ? '' : 's'}.`);
    const step = from <= to ? 1 : -1;
    const g: number[] = [];
    for (let p = from; step > 0 ? p <= to : p >= to; p += step) g.push(p - 1);
    groups.push(g);
  }
  return groups;
}

export function formatRanges(indices: Iterable<number>): string {
  const s = [...indices].map((i) => i + 1).sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const start = s[i];
    while (s[i + 1] === s[i] + 1) i++;
    out.push(start === s[i] ? `${start}` : `${start}-${s[i]}`);
  }
  return out.join(', ');
}

export type Family = 'sans' | 'serif' | 'mono';
export const CSS_FAMILY: Record<Family, string> = {
  sans: 'Arial, Helvetica, sans-serif',
  serif: '"Times New Roman", Times, serif',
  mono: '"Courier New", Courier, monospace',
};

/** Line spacing for text boxes, the same on screen and in the saved PDF. */
export const LINE_HEIGHT = 1.2;

export const canvasBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('canvas export failed'))), type, q));

export const OCR_LANGS: [string, string][] = [
  ['eng', 'English'], ['urd', 'Urdu'], ['ara', 'Arabic'], ['hin', 'Hindi'], ['ben', 'Bengali'], ['fas', 'Persian'], ['spa', 'Spanish'], ['fra', 'French'],
  ['deu', 'German'], ['ita', 'Italian'], ['por', 'Portuguese'], ['nld', 'Dutch'], ['pol', 'Polish'], ['rus', 'Russian'], ['ukr', 'Ukrainian'], ['tur', 'Turkish'],
  ['chi_sim', 'Chinese (Simplified)'], ['chi_tra', 'Chinese (Traditional)'], ['jpn', 'Japanese'], ['kor', 'Korean'], ['vie', 'Vietnamese'], ['ind', 'Indonesian'],
];
