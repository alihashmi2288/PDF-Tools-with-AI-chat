import type { Address, Attachment, Email } from 'postal-mime';
import { PDFDocument } from 'pdf-lib';
import { type Output, type Progress, UserError, baseName, breathe, loadPdf, missingNote, pdfBlob } from './core';
import { plainFonts } from './fonts';
import { type PageSetup, htmlToPdf } from './html';
import { esc, imagesToPdf } from './import';
import { type Mark, putMarks } from './outline';
import { tiffsToPdf } from './tiffpdf';

/*
 * Email comes from strangers, so nothing in it is trusted. It is cleaned by DOMPurify, everything that would be fetched from
 * the internet is taken out and counted, and what is left is laid out in a frame that may not run or load anything at all.
 */
export interface Letter { file: File; mail: Email; when: number; attached: { name: string; type: string; bytes: Uint8Array }[]; html: string; blocked: number; active: number; sealed: boolean }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** The date in the sender's own time zone, as the email gives it. */
export function mailDate(raw: string) {
  const m = raw.match(/(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\s+(\d{4})\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([+-]\d{4}|[A-Za-z]{1,5})?/), k = m ? MONTHS.findIndex((x) => x.slice(0, 3).toLowerCase() === m[2].toLowerCase()) : -1;
  if (!m || k < 0) return raw.trim();
  const z = m[6] ?? '', zone = /^[+-]\d{4}$/.test(z) ? (z.slice(1) === '0000' ? 'UTC' : `UTC${z[0]}${z.slice(1, 3)}:${z.slice(3)}`) : /^(GMT|UTC?|Z)$/i.test(z) ? 'UTC' : z;
  return `${DAYS[new Date(Date.UTC(+m[3], k, +m[1])).getUTCDay()]}, ${+m[1]} ${MONTHS[k]} ${m[3]}, ${m[4].padStart(2, '0')}:${m[5]}${zone ? ` (${zone})` : ''}`;
}

const bytesOf = (a: Attachment) => (typeof a.content === 'string' ? new TextEncoder().encode(a.content) : a.content instanceof Uint8Array ? a.content : new Uint8Array(a.content));
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/tiff': 'tif', 'text/plain': 'txt', 'text/html': 'html', 'text/calendar': 'ics', 'text/csv': 'csv', 'message/rfc822': 'eml' };
/** A name that can't climb out of its folder or hide what kind of file it is. */
const safeName = (s: string) => s.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').replace(/[. ]+$/, '').slice(-150) || 'attachment';
const sizeText = (n: number) => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`);

export async function openLetter(file: File, deep = 0): Promise<Letter> {
  const raw = await file.arrayBuffer(), head = new Uint8Array(raw, 0, Math.min(8, raw.byteLength));
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11) throw new UserError('This is an Outlook MSG file with a different ending. In the new Outlook or Outlook on the web, open the email, choose Save as or Download, then EML.');
  const [{ default: PostalMime }, { default: DOMPurify }] = await Promise.all([import('postal-mime'), import('dompurify')]);
  let mail: Email; try { mail = await PostalMime.parse(raw, { forceRfc822Attachments: true }); } catch { throw new UserError('This email couldn’t be read. It may be damaged.'); }
  if (!mail.headers.some((h) => /^(from|to|date|subject|received|message-id|mime-version)$/.test(h.key))) throw new UserError('This doesn’t look like an email file.');

  let blocked = 0, active = 0; const used = new Set<Attachment>();
  const local = (url: string): string | null => {
    const u = url.trim().replace(/^["']|["']$/g, '').trim();
    if (/^data:image\//i.test(u)) return u;
    if (/^cid:/i.test(u)) { let id = u.slice(4); try { id = decodeURIComponent(id); } catch { /* used as it is */ } const a = mail.attachments.find((x) => x.contentId?.replace(/^<|>$/g, '') === id); if (!a || !/^image\//i.test(a.mimeType)) return null; used.add(a); return `data:${a.mimeType};base64,${base64(bytesOf(a))}`; }
    if (/^(https?:|ftp:|\/\/)/i.test(u)) blocked++;
    return null;
  };
  const css = (s: string) => plainFonts(s
    // Written with escapes, u\72l( is still url(, so escapes of plain letters are undone first.
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (m, h: string) => { const c = parseInt(h, 16); return c > 31 && c < 127 ? String.fromCharCode(c) : m; }).replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@import[^;]*;?/gi, () => { blocked++; return ''; }).replace(/@font-face\s*\{[^}]*\}/gi, (m) => { if (/url\(/i.test(m)) blocked++; return ''; })
    .replace(/(?:-webkit-)?image-set\([^;}]*/gi, 'none').replace(/url\(\s*("[^"]*"|'[^']*'|[^)]*)\s*\)/gi, (_, u: string) => { const l = local(u); return l ? `url("${l}")` : 'none'; })
    // The page is white paper, whatever theme this device uses.
    .replace(/prefers-color-scheme\s*:\s*dark/gi, 'max-width:0'));

  let html: string;
  if (mail.html?.trim()) {
    const before = new DOMParser().parseFromString(mail.html, 'text/html');
    active = before.querySelectorAll('script,iframe,frame,object,embed,applet,form,meta[http-equiv=refresh i]').length + Array.from(before.querySelectorAll('*')).filter((e) => Array.from(e.attributes).some((a) => /^on/i.test(a.name) || /^\s*(javascript|vbscript):/i.test(a.value))).length;
    blocked += before.querySelectorAll('link[href][rel~=stylesheet i]').length;
    const clean = DOMPurify.sanitize(mail.html, { WHOLE_DOCUMENT: true, RETURN_DOM: true, FORCE_BODY: false, ADD_ATTR: ['background', 'bgcolor'], ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|cid:|data:image\/|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
      FORBID_TAGS: ['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'form', 'input', 'button', 'select', 'option', 'textarea', 'link', 'meta', 'base', 'audio', 'video', 'source', 'track', 'picture', 'dialog', 'template', 'noscript'], FORBID_ATTR: ['srcset', 'sizes', 'poster', 'action', 'formaction', 'ping', 'autofocus', 'popover', 'name'], KEEP_CONTENT: true }) as HTMLElement, root = clean.ownerDocument.createElement('mf-mail'), body = clean.querySelector('body') ?? clean;
    for (const s of Array.from(clean.querySelectorAll('style'))) s.textContent = css(s.textContent ?? '');
    for (const e of Array.from(clean.querySelectorAll<HTMLElement>('*'))) {
      if (e.hasAttribute('style')) e.setAttribute('style', css(e.getAttribute('style')!));
      if (e.hasAttribute('face')) e.setAttribute('face', plainFonts(`font-family:${e.getAttribute('face')}`).slice(12));
      if (e.hasAttribute('background')) { const l = local(e.getAttribute('background')!); if (l) e.setAttribute('background', l); else e.removeAttribute('background'); }
      const tag = e.tagName.toLowerCase();
      if (tag === 'img' || tag === 'image') {
        const at = e.hasAttribute('src') ? 'src' : e.hasAttribute('href') ? 'href' : 'xlink:href', was = blocked, l = local(e.getAttribute(at) ?? '');
        if (l) { e.setAttribute(at, l); continue; }
        // Pictures a dot wide are there to tell the sender the email was opened. Others leave a note in their place.
        const w = parseInt(e.getAttribute('width') ?? ''), h = parseInt(e.getAttribute('height') ?? '');
        if (tag !== 'img' || w <= 3 || h <= 3 || /(?:^|;)\s*(?:display\s*:\s*none|(?:width|height)\s*:\s*[0-3](?:px)?\s*(?:;|$))/i.test(e.getAttribute('style') ?? '')) { e.remove(); continue; }
        const note = clean.ownerDocument.createElement('span'); note.className = 'mf-gone'; note.textContent = e.getAttribute('alt')?.trim() || (blocked > was ? 'Picture not loaded' : 'Picture missing from the email'); e.replaceWith(note);
      } else if (tag === 'use' || tag === 'feimage') e.remove();
    }
    root.setAttribute('style', `${body.getAttribute('style') ?? ''};display:block !important`); if (body.getAttribute('bgcolor')) root.style.backgroundColor = body.getAttribute('bgcolor')!;
    if (body.getAttribute('dir')) root.setAttribute('dir', body.getAttribute('dir')!);
    const styles = Array.from(clean.querySelectorAll('style')).map((s) => { const t = s.outerHTML; s.remove(); return t; }).join('');
    root.innerHTML = body.innerHTML; html = styles + root.outerHTML;
  } else if (mail.text?.trim()) html = `<mf-mail dir="auto" class="mf-text">${esc(mail.text.replace(/\s+$/, '')).replace(/https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]]/g, (u) => `<a href="${u}">${u}</a>`)}</mf-mail>`;
  else html = '';
  // A message sent on inside this one is shown below it, with its own details at the top.
  const inside: Letter[] = [];
  if (deep < 5) for (const a of mail.attachments) if (a.mimeType.toLowerCase() === 'message/rfc822' && a.disposition !== 'attachment') { const l = await openLetter(new File([bytesOf(a) as BlobPart], 'forwarded.eml'), deep + 1).catch(() => null); if (l) { used.add(a); inside.push(l); blocked += l.blocked; active += l.active; html += `<p class="mf-fwd">Forwarded message</p>${heading(l)}${l.html}`; } }
  const sealed = !html && mail.attachments.some((a) => /pkcs7-mime|pgp-encrypted|octet-stream/i.test(a.mimeType) && /p7m|asc|encrypted/i.test(`${a.filename} ${a.mimeType}`));
  if (!html) html = `<p class="mf-none">${sealed ? 'The message is encrypted, so its text can’t be shown.' : 'This email has no text.'}</p>`;

  const names = new Set<string>(), attached = [...mail.attachments.filter((a) => !used.has(a)), ...inside.flatMap((l) => l.attached.map((a): Attachment => ({ filename: a.name, mimeType: a.type, disposition: 'attachment', content: a.bytes })))].map((a, i) => {
    let name = safeName(a.filename ?? ''); if (!a.filename) name = `attachment-${i + 1}.${EXT[a.mimeType.toLowerCase()] ?? 'bin'}`;
    for (let k = 2, base = name; names.has(name.toLowerCase()); k++) name = base.replace(/(\.[^.]*)?$/, (x) => ` (${k})${x}`);
    names.add(name.toLowerCase()); return { name, type: a.mimeType.toLowerCase(), bytes: bytesOf(a) };
  });
  const date = mail.headers.find((h) => h.key === 'date')?.value ?? '', when = Date.parse(date.replace(/\([^)]*\)/g, ''));
  return { file, mail, when, attached, html, blocked, active, sealed };
}

function base64(b: Uint8Array) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); }

const people = (l: (Address | undefined)[] | undefined): string => (l ?? []).filter(Boolean).map((a) => (a!.group ? `${a!.name}: ${people(a!.group)}` : a!.name && a!.name !== a!.address ? `${a!.name} <${a!.address}>` : a!.address || a!.name)).join(', ');
export const subjectOf = (l: Pick<Letter, 'mail'>) => l.mail.subject?.trim() || 'No subject';

/** The details at the top. Every part is styled on the spot, so nothing in the message can restyle or hide it. */
function heading(l: Pick<Letter, 'mail' | 'attached'>) {
  const look = (s: string) => ` style="${`all:initial;font-family:Arial,sans-serif;color:#111;${s}`.replace(/;/g, ' !important;')}"`, date = l.mail.headers.find((h) => h.key === 'date')?.value;
  const row = (k: string, v: string) => `<div dir="ltr"${look('display:block;position:relative;font-size:13px;line-height:19px;padding-left:92px;margin:0 0 3px 0;')}><span${look('position:absolute;left:0;top:0;font-size:13px;line-height:19px;color:#5a6070;')}>${k}</span><bdi${look('font-size:13px;line-height:19px;overflow-wrap:anywhere;unicode-bidi:isolate;')}>${esc(v)}</bdi></div>`;
  return `<div${look('display:block;margin:0 0 18px 0;padding:0 0 12px 0;border-bottom:1px solid #9aa1af;')}><div dir="auto"${look('display:block;font-size:22px;line-height:28px;font-weight:700;margin:0 0 12px 0;overflow-wrap:anywhere;')}>${esc(subjectOf(l))}</div>${row('From', people([l.mail.from]) || 'Not given')}${row('To', people(l.mail.to) || 'Not given')}${l.mail.cc?.length ? row('Cc', people(l.mail.cc)) : ''}${l.mail.bcc?.length ? row('Bcc', people(l.mail.bcc)) : ''}${row('Date', date ? mailDate(date) : 'Not given')}${l.attached.length ? row('Attachments', l.attached.map((a) => `\u2068${a.name}\u2069 (${sizeText(a.bytes.length)})`).join(', ').replace(/[\u2068\u2069]/g, '')) : ''}</div>`;
}

const CSS = 'mf-mail{display:block} .mf-text{white-space:pre-wrap;font:14px/1.5 Arial,sans-serif} .mf-none{color:#5a6070} .mf-fwd{color:#5a6070;margin:26px 0 8px;font:13px/1.4 Arial,sans-serif} .mf-gone{display:inline-block;border:1px solid #c5cad3;color:#5a6070;padding:2px 6px;font:11px/15px Arial,sans-serif} td,th{border:0;padding:0} table{margin:0;max-width:none} img{max-width:100%}';

async function letterPdf(l: Letter, setup: PageSetup, progress?: Progress) {
  let missing: string[] = [];
  const bytes = await htmlToPdf(`${heading(l)}<mf-mail id="mf-body" style="display:block !important">${l.html}</mf-mail>`, { ...setup, css: CSS, title: subjectOf(l), sealed: true, under: true, fence: 'mf-body', onDone: (r) => { missing = r.missing; } }, progress);
  return { bytes, missing };
}

const isPicture = (a: { name: string; type: string }) => /^image\/(jpeg|jpg|png|gif|webp|bmp|x-ms-bmp)$/.test(a.type) || /\.(jpe?g|png|gif|webp|bmp)$/i.test(a.name), isTiff = (a: { name: string; type: string }) => a.type === 'image/tiff' || /\.tiff?$/i.test(a.name), isPdf = (a: { name: string; type: string }) => a.type === 'application/pdf' || /\.pdf$/i.test(a.name);

export async function emailsToPdf(files: File[], o: { join: boolean; add: boolean; setup: PageSetup; paper: string }, progress: Progress) {
  const letters: Letter[] = [], failed: { name: string; why: string }[] = [], outputs: Output[] = [], notes: string[] = [], missing = new Set<string>();
  const trouble = (name: string, e: unknown) => { if (!(e instanceof UserError)) throw e; if (files.length === 1) throw e; failed.push({ name, why: e.message }); };
  for (const [i, f] of files.entries()) { progress((i / files.length) * 0.15, f.name); try { letters.push(await openLetter(f)); } catch (e) { trouble(f.name, e); } await breathe(); }
  if (o.join) letters.sort((a, b) => (Number.isNaN(a.when) ? Infinity : a.when) - (Number.isNaN(b.when) ? Infinity : b.when) || 0);
  let doc = await PDFDocument.create(), marks: Mark[] = [], total = 0;
  const put = async (bytes: Uint8Array | PDFDocument, title: string, level: number) => { const src = bytes instanceof Uint8Array ? await PDFDocument.load(bytes) : bytes, at = doc.getPageCount(); for (const p of await doc.copyPages(src, src.getPageIndices())) doc.addPage(p); marks.push({ id: `m${marks.length}`, title, level, page: at }); };
  for (const [i, l] of letters.entries()) {
    const say = (v: number, t?: string) => progress(0.15 + ((i + v) / letters.length) * 0.85, letters.length > 1 ? l.file.name : t);
    try {
      const r = await letterPdf(l, o.setup, say); r.missing.forEach((c) => missing.add(c));
      const extra: { name: string; pdf: Uint8Array | PDFDocument }[] = []; 
      if (o.add) for (const a of l.attached) {
        try {
          const f = new File([a.bytes as BlobPart], a.name, { type: a.type });
          if (isPdf(a)) { const p = await loadPdf(f); extra.push({ name: a.name, pdf: p }); }
          else if (isPicture(a)) extra.push({ name: a.name, pdf: await imagesToPdf([f], { page: o.paper, margin: 24, orientation: 'auto' }) });
          else if (isTiff(a)) extra.push({ name: a.name, pdf: new Uint8Array(await (await tiffsToPdf([f], { join: true, page: 'own', exact: false }, () => {})).outputs[0].blob.arrayBuffer()) });
        } catch (e) { notes.push(`${a.name} couldn’t be added: ${e instanceof UserError ? e.message : 'the file may be damaged.'}`); }
      }
      if (!o.join && !extra.length) { outputs.push({ name: `${baseName(l.file.name)}.pdf`, blob: pdfBlob(r.bytes) }); total++; continue; }
      if (!o.join) { doc = await PDFDocument.create(); marks = []; doc.setTitle(subjectOf(l)); }
      await put(r.bytes, subjectOf(l), 0); for (const x of extra) await put(x.pdf, x.name, 1);
      total++;
      if (!o.join) { putMarks(doc, marks); outputs.push({ name: `${baseName(l.file.name)}.pdf`, blob: pdfBlob(await doc.save()) }); }
    } catch (e) { trouble(l.file.name, e); }
    await breathe();
  }
  if (!total) throw new UserError(`None of these emails could be converted. ${failed[0].name}: ${failed[0].why}`);
  if (o.join) { putMarks(doc, marks); outputs.push({ name: letters.length === 1 ? `${baseName(letters[0].file.name)}.pdf` : 'emails.pdf', blob: pdfBlob(await doc.save()) }); }
  const blocked = letters.reduce((n, l) => n + l.blocked, 0), active = letters.reduce((n, l) => n + l.active, 0), held = letters.reduce((n, l) => n + l.attached.length, 0);
  if (missing.size) notes.push(missingNote([...missing])!);
  const safety = [blocked ? `${blocked} ${blocked === 1 ? 'item' : 'items'} the email wanted to load from the internet, such as pictures, fonts or styles, ${blocked === 1 ? 'was' : 'were'} blocked.` : '', active ? `${active} ${active === 1 ? 'part that could run or collect something was' : 'parts that could run or collect something were'} removed.` : ''].filter(Boolean).join(' ');
  return { outputs, failed, message: `${total === 1 ? 'One email' : `${total} emails`} converted to PDF.${safety ? ` ${safety}` : ''}${held ? ` ${held === 1 ? 'There is 1 attachment' : `There are ${held} attachments`}, listed at the top${o.add ? '' : ' of the page'}.` : ''}`, notes };
}

/** Every attachment, as it is, in one ZIP. Nothing is opened. */
export async function attachmentsZip(files: File[], progress: Progress): Promise<{ output: Output; count: number }> {
  const zip = new (await import('jszip')).default(), used = new Set<string>(); let count = 0;
  for (const [i, f] of files.entries()) {
    progress(i / files.length, f.name); const l = await openLetter(f).catch((e) => { if (files.length === 1) throw e; return null; }); if (!l?.attached.length) continue;
    let dir = files.length > 1 ? safeName(baseName(f.name)) : ''; for (let k = 2, b = dir; dir && used.has(dir); k++) dir = `${b} (${k})`; used.add(dir);
    for (const a of l.attached) { zip.file(dir ? `${dir}/${a.name}` : a.name, a.bytes); count++; }
  }
  if (!count) throw new UserError(files.length === 1 ? 'This email has no attachments.' : 'These emails have no attachments.');
  return { output: { name: `${files.length === 1 ? baseName(files[0].name) : 'emails'}-attachments.zip`, blob: await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }) }, count };
}
