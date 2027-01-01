import type { Kf8, Mobi } from '@lingo-reader/mobi-parser';
import { PDFDocument } from 'pdf-lib';
import { type Progress, UserError, baseName, missingNote } from './core';
import { type PageSetup, htmlToPdf } from './html';
import { esc } from './import';
import { putMarks } from './outline';

/** The parts of the library's reader used here. It types them as private. */
interface Reader { loadTextBuffer(i: number): Uint8Array; decode(b: ArrayBufferLike): string; loadResource(i: number): { type?: string; raw: Uint8Array }; palmdocHeader: { numTextRecords: number }; exth?: { coverOffset?: number; fixedLayout?: string } }
interface Item { label: string; href: string; children?: Item[] }
interface Chapter { doc: Document; id: string }

const PICTURES = /^image\/(png|jpe?g|gif|bmp|webp|svg\+xml)$/;
const kindOf = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0x47 && b[1] === 0x49 ? 'image/gif' : b[0] === 0x42 && b[1] === 0x4d ? 'image/bmp' : '');
const dataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(b); });

/** A picture from the newer kind of book. A drawing can't load the photos inside it once it's shown as a picture, so they're put into it, or used in its place when there's nothing else in it, as on most covers. */
async function picture(src: string): Promise<Blob> {
  const b = await (await fetch(src)).blob(), real = kindOf(new Uint8Array(await b.slice(0, 4).arrayBuffer())); if (real) return b.slice(0, b.size, real); if (b.type !== 'image/svg+xml') return b;
  let t = await b.text(); const inside = [...new Set([...t.matchAll(/href\s*=\s*["'](blob:[^"']+)["']/g)].map((m) => m[1]))], svg = new DOMParser().parseFromString(t, 'text/html');
  if (inside.length === 1 && svg.querySelectorAll('image').length === 1 && !svg.querySelector('path,rect,circle,ellipse,line,polyline,polygon,text,use')) return picture(inside[0]);
  for (const u of inside) t = t.replaceAll(u, await dataUrl(await picture(u))); return new Blob([t], { type: b.type });
}

/** Says which kind of Kindle book it is, or why it can't be read. */
async function kind(file: File): Promise<'old' | 'new'> {
  const b = new Uint8Array(await file.slice(0, 1 << 20).arrayBuffer()), v = new DataView(b.buffer), word = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  if (!b.length) throw new UserError('This file is empty.');
  if (/DRMION/.test(word(0, 12)) || word(0, 3) === 'TPZ') throw new UserError('This book is copy-protected (DRM), or in a Kindle format that only Kindle apps can open, so it can’t be converted.');
  if (word(0, 4) === 'CONT') throw new UserError('This is a KFX book, a Kindle format this tool can’t read. It opens MOBI and AZW3 books.');
  if (b.length < 82 || word(60, 8) !== 'BOOKMOBI') throw new UserError('This doesn’t look like a MOBI or AZW3 book.');
  const at = v.getUint32(78); if (at + 40 > b.length) throw new UserError('This book is damaged and couldn’t be read.');
  if (v.getUint16(at + 12) !== 0) throw new UserError('This book is copy-protected (DRM), so it can’t be converted.');
  if (v.getUint32(at + 36) === 8) return 'new';
  // Some files carry both an old and a new copy of the book. A note in the header points to the new one.
  const len = v.getUint32(at + 20), ex = at + 16 + len; if (v.getUint32(at + 128) & 0x40 && word(ex, 4) === 'EXTH') { let p = ex + 12; for (let n = v.getUint32(ex + 8); n > 0 && p + 12 <= b.length; n--) { const size = v.getUint32(p + 4); if (v.getUint32(p) === 121 && v.getUint32(p + 8) !== 0xffffffff) return 'new'; if (size < 8) break; p += size; } }
  return 'old';
}

/** Reads an older book's records. Covers plain text and the usual PalmDOC packing; the rarer Huffman kind is left to the library. */
function records(b: Uint8Array): (Reader & { title: string; author: string }) | null {
  const v = new DataView(b.buffer, b.byteOffset, b.length), count = v.getUint16(76), starts = Array.from({ length: count }, (_, i) => v.getUint32(78 + i * 8)), rec = (i: number) => (i >= 0 && i < count ? b.subarray(starts[i], starts[i + 1] ?? b.length) : new Uint8Array(0)), h = rec(0), at = new DataView(h.buffer, h.byteOffset, h.length), packed = at.getUint16(0);
  if (packed !== 1 && packed !== 2) return null; if ((starts[Math.min(count, at.getUint16(8) + 1)] ?? 0) > b.length) throw new UserError('This book is cut short, so part of it is missing. Download it again and retry.');
  const len = at.getUint32(20), utf = at.getUint32(28) === 65001, dec = new TextDecoder(utf ? 'utf-8' : 'windows-1252'), flags = len >= 228 && h.length >= 244 ? at.getUint32(240) : 0, first = at.getUint32(108), exth: Reader['exth'] = {}, authors: string[] = [], say = (x: Uint8Array) => dec.decode(x).trim(); let title = say(h.subarray(at.getUint32(84), at.getUint32(84) + Math.min(1000, at.getUint32(88))));
  if (at.getUint32(128) & 0x40) { let p = 16 + len + 12; for (let n = at.getUint32(16 + len + 8); n > 0 && p + 8 <= h.length; n--) { const type = at.getUint32(p), size = at.getUint32(p + 4); if (size < 8 || p + size > h.length) break; const d = h.subarray(p + 8, p + size); if (type === 100) authors.push(say(d)); if (type === 503) title = say(d); if (type === 201 && size === 12) exth.coverOffset = at.getUint32(p + 8); p += size; } }
  const trim = (d: Uint8Array) => { let end = d.length; for (let f = flags >>> 1; f; f >>>= 1) if (f & 1) { let size = 0; for (let i = Math.max(0, end - 4); i < end; i++) { if (d[i] & 0x80) size = 0; size = (size << 7) | (d[i] & 0x7f); } end -= size; } if (flags & 1 && end > 0) end -= (d[end - 1] & 3) + 1; return d.subarray(0, Math.max(0, end)); };
  const unpack = (d: Uint8Array) => { const o: number[] = []; for (let i = 0; i < d.length;) { const c = d[i++]; if (c === 0 || (c >= 9 && c < 0x80)) o.push(c); else if (c <= 8) { for (let k = 0; k < c && i < d.length; k++) o.push(d[i++]); } else if (c >= 0xc0) o.push(32, c ^ 0x80); else { const w = ((c << 8) | (d[i++] ?? 0)) & 0x3fff, back = w >> 3; if (!back || back > o.length) throw new UserError('This book is damaged and couldn’t be read.'); for (let k = (w & 7) + 3; k > 0; k--) o.push(o[o.length - back]); } } return Uint8Array.from(o); };
  return { title, author: authors.join(', '), exth, palmdocHeader: { numTextRecords: Math.min(at.getUint16(8), count - 1) }, decode: (x) => dec.decode(x), loadTextBuffer: (i) => { const d = trim(rec(i + 1)); return packed === 2 ? unpack(d) : d; }, loadResource: (i) => ({ raw: rec(first + i) }) };
}

/** Older books are one long text, with pictures by number and links by position. */
function oldBook(r: Reader): { toc: Item[]; chapters: Chapter[]; pictures: (n: number) => Blob | null } {
  const parts = Array.from({ length: r.palmdocHeader.numTextRecords }, (_, i) => r.loadTextBuffer(i)), all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
  let raw = ''; for (let i = 0; i < all.length; i += 0x8000) raw += String.fromCharCode(...all.subarray(i, i + 0x8000));
  const spots = new Set<number>(); for (const m of raw.matchAll(/filepos\s*=\s*["']?(\d+)/gi)) spots.add(Number(m[1]));
  // Each place that a link points to gets a name, put between words and tags, never inside a tag.
  let out = '', last = 0; for (const spot of [...spots].filter((s) => s < raw.length).sort((a, b) => a - b)) { const open = raw.lastIndexOf('<', spot - 1), shut = raw.lastIndexOf('>', spot - 1), put = open > shut ? raw.indexOf('>', spot) + 1 || spot : spot; if (put < last) { out += `<a id="filepos${spot}"></a>`; continue; } out += `${raw.slice(last, put)}<a id="filepos${spot}"></a>`; last = put; }
  out += raw.slice(last); const text = r.decode(Uint8Array.from(out, (c) => c.charCodeAt(0)).buffer), body = text.replace(/^[\s\S]*?<body[^>]*>/i, '').replace(/<\/body>[\s\S]*$/i, '');
  const chapters = body.split(/<mbp:pagebreak[^>]*>(?:\s*<\/mbp:pagebreak>)?/i).map((h, i) => { const doc = new DOMParser().parseFromString(h, 'text/html'); doc.querySelectorAll('a[filepos]').forEach((a) => a.setAttribute('href', `#filepos${Number(a.getAttribute('filepos'))}`)); return { doc, id: String(i) }; });
  // The contents list is an ordinary page of the book that the header points to.
  const guide = text.match(/<reference[^>]*type\s*=\s*["']?toc["']?[^>]*>/i)?.[0].match(/filepos\s*=\s*["']?(\d+)/i)?.[1], page = guide && chapters.find((c) => c.doc.getElementById(`filepos${Number(guide)}`)), toc: Item[] = [], deep = (a: Element) => { let n = 0; for (let e = a.parentElement; e; e = e.parentElement) if (/^(BLOCKQUOTE|UL|OL)$/.test(e.nodeName)) n++; const w = parseInt(a.closest('p[width],div[width]')?.getAttribute('width') ?? '0') || 0; return n + Math.min(4, Math.round(w / 24)); };
  // A guide can point just after a page break, so the page after it is the contents page too.
  const links = page ? [...page.doc.querySelectorAll('a[filepos]')].map((a) => ({ label: a.textContent?.replace(/\s+/g, ' ').trim() ?? '', href: `filepos:${a.getAttribute('filepos')}`, deep: deep(a) })).filter((l) => l.label) : [], low = Math.min(...links.map((l) => l.deep)), stack: { deep: number; list: Item[] }[] = [{ deep: low, list: toc }];
  for (const l of links) { while (stack.length > 1 && l.deep < stack[stack.length - 1].deep) stack.pop(); const top = stack[stack.length - 1], up = top.list[top.list.length - 1]; if (l.deep > top.deep && up) { up.children ??= []; stack.push({ deep: l.deep, list: up.children }); } stack[stack.length - 1].list.push({ label: l.label, href: l.href }); }
  return { toc, chapters, pictures: (n) => { try { const p = r.loadResource(n - 1).raw, t = kindOf(p); return t ? new Blob([p as BlobPart], { type: t }) : null; } catch { return null; } } };
}

export async function mobiToPdf(file: File, setup: PageSetup, progress?: Progress): Promise<{ bytes: Uint8Array; notes: string[] }> {
  const type = await kind(file), notes: string[] = []; if (file.size > 300 * 1024 * 1024) throw new UserError('This book is larger than 300 MB, which is too much to convert here.');
  const plain = type === 'old' ? records(new Uint8Array(await file.arrayBuffer())) : null; let book: Kf8 | Mobi | null = null;
  if (!plain) { const lib = await import('@lingo-reader/mobi-parser'), warn = console.warn; console.warn = () => {}; /* the library writes the book's file name to the console */ try { book = type === 'new' ? await lib.initKf8File(file) : await lib.initMobiFile(file); } catch { throw new UserError('This book is damaged and couldn’t be read.'); } finally { console.warn = warn; } }
  // The library stops at a stylesheet link it doesn't know, or a page with no head. Stylesheets aren't used here, so it's given the page without them.
  if (book && type === 'new') { const lib = book as unknown as { replace(s: string): unknown }, was = lib.replace.bind(book); lib.replace = (s) => was(`<head></head><body>${s.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? s.replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>|<head[\s\S]*?<\/head>|<\/?html[^>]*>/gi, '')}</body>`); }
  try {
    const r = plain ?? (book as unknown as { mobiFile: Reader }).mobiFile, meta = book?.getMetadata(), old = type === 'old' ? oldBook(r) : null, toc = old?.toc ?? ((book!.getToc() ?? []) as Item[]), title = plain?.title || meta?.title?.trim() || baseName(file.name), author = plain?.author ?? (meta?.author ?? []).join(', '), chapters = old?.chapters ?? [];
    if (!old) for (const c of book!.getSpine()) { const html = (book as Kf8).loadChapter(c.id)?.html; if (!html) continue; const doc = new DOMParser().parseFromString(html, 'text/html'); chapters.push({ id: c.id, doc });
      // Books often use the same names in every chapter. All chapters end up in one document, so each gets names of its own.
      doc.querySelectorAll('[id]').forEach((e) => { e.id = `c${c.id}-${e.id}`; }); doc.querySelectorAll('a[href^="#"]').forEach((a) => a.setAttribute('href', `#c${c.id}-${a.getAttribute('href')!.slice(1)}`)); }
    /** Where a link inside the book leads, as the name of a place in the finished pages. */
    const place = (href: string): string | null => {
      const p = href.match(/^filepos:(\d+)/); if (p) return `filepos${Number(p[1])}`; if (old || !/^kindle:pos/i.test(href)) return null; let to; try { to = book!.resolveHref(href); } catch { return null; }
      const c = to && chapters.find((x) => x.id === to.id); if (!c) return null; let el: Element | null = null; try { el = to!.selector ? c.doc.querySelector(to!.selector.replace(/^\[id="/i, `[id="c${c.id}-`)) : null; } catch { /* the whole chapter, then */ } if (!el || el === c.doc.body) return `chapter-${c.id}`; return (el.id ||= `spot-${c.id}-${c.doc.querySelectorAll('[id^="spot-"]').length}`);
    };
    toc.forEach(function name(t: Item) { place(t.href); t.children?.forEach(name); }); // names the places before the pages are drawn
    let lost = 0, body = '', shown = false; const cache = new Map<string, string>(), jobs: { el: Element; key: string; get: () => Promise<Blob | null> }[] = [];
    for (const { doc } of chapters) {
      doc.querySelectorAll('script,style,link,video,audio,iframe,object').forEach((n) => { if (/video|audio/i.test(n.nodeName)) lost++; n.remove(); });
      doc.querySelectorAll('a[href]').forEach((a) => { const h = a.getAttribute('href')!; if (/^(https?:|mailto:|#)/i.test(h)) return; const to = place(h); if (to) a.setAttribute('href', `#${to}`); else a.removeAttribute('href'); });
      doc.querySelectorAll('img,image').forEach((el) => { const n = el.getAttribute('recindex'), src = el.getAttribute('src') ?? el.getAttribute('xlink:href') ?? el.getAttribute('href') ?? ''; if (old && n) jobs.push({ el, key: n, get: async () => old.pictures(parseInt(n)) }); else if (/^blob:/.test(src)) jobs.push({ el, key: src, get: () => picture(src) }); else if (!/^data:/.test(src)) { el.remove(); lost++; } el.removeAttribute('width'); el.removeAttribute('height'); });
    }
    for (const j of jobs) { let url = cache.get(j.key); if (url === undefined) { const b = await j.get().catch(() => null); url = b && PICTURES.test(b.type) ? await dataUrl(b) : ''; cache.set(j.key, url); } if (!url) { j.el.remove(); lost++; } else j.el.setAttribute(j.el.nodeName.toLowerCase() === 'img' ? 'src' : 'href', url); }
    for (const { doc, id } of chapters) if (doc.body.textContent?.trim() || doc.body.querySelector('img,image')) { shown = true; body += `<section id="chapter-${id}">${doc.body.innerHTML}</section>`; }
    if (!shown) throw new UserError('No text or pictures were found in this book.');
    let cover = ''; const c = Number(r.exth?.coverOffset ?? NaN); if (c >= 0 && c < 0xffffffff) { try { const p = r.loadResource(c).raw, t = kindOf(p); if (t) cover = await dataUrl(new Blob([p as BlobPart], { type: t })); } catch { /* the title is shown instead */ } }
    const first = chapters.find(({ doc }) => doc.body.textContent?.trim() || doc.body.querySelector('img,image')), opens = !first!.doc.body.textContent?.trim(); // the book already starts with its cover
    const front = opens ? '' : cover && ![...cache.values()].includes(cover) ? `<div class="cover-picture"><img src="${cover}" alt=""></div>` : `<div class="cover"><h1 dir="auto">${esc(title)}</h1><p dir="auto">${esc(author)}</p></div>`;
    let anchors = new Map<string, { page: number; y: number }>();
    const made = await htmlToPdf(front + body, { margin: 60, ...setup, title, css: 'body{font:15px/1.6 "Times New Roman",serif} section{break-before:page} .cover{padding-top:34%;text-align:center} .cover h1{font-size:36px} .cover-picture{text-align:center} img{max-width:100%}', sealed: true, under: true, links: true, onDone: (d) => { anchors = d.anchors; const m = missingNote(d.missing); if (m) notes.push(m); } }, progress);
    const doc = await PDFDocument.load(made), marks: Parameters<typeof putMarks>[1] = [], tall = doc.getPage(0).getHeight(), add = (l: Item[], level: number) => l.forEach((t) => { const to = place(t.href), a = to ? anchors.get(to) : undefined; if (a && t.label?.trim()) marks.push({ id: `m${marks.length}`, title: t.label.trim(), level, page: a.page, y: tall - a.y }); if (t.children) add(t.children, level + 1); }); add(toc, 0);
    if (marks.length) putMarks(doc, marks); else notes.push('This book has no contents list, so no bookmarks were added.');
    if (lost) notes.push(`${lost} picture${lost === 1 ? '' : 's'}, sound${lost === 1 ? '' : 's'} or video${lost === 1 ? '' : 's'} couldn’t be shown.`); if (r.exth?.fixedLayout === 'true') notes.push('This book has a fixed page design, which isn’t kept. The words and pictures are laid out as ordinary text.');
    return { bytes: await doc.save(), notes };
  } finally { try { book?.destroy(); } catch { /* nothing to tidy */ } }
}
