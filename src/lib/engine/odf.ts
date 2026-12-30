import type JSZipType from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { type Progress, UserError, baseName, missingNote } from './core';
import { plainFont } from './fonts';
import { type PageSetup, htmlToPdf, measureHtml } from './html';
import { PAPER, esc } from './import';
import { putMarks } from './outline';
import { enhancedPath } from './shapes';

/*
 * OpenDocument text (ODT) and slides (ODP), read by our own code into plain HTML with every word escaped.
 * Nothing is fetched: pictures come from inside the file or are left out.
 */
type Props = Record<string, string>;
type Piece = { css: string; text: string; link?: string } | { html: string } | { tab: true } | { br: true };
interface Lost { pictures: number; remote: number; turned: boolean; shapes: Set<string>; sizes: boolean }

const MOST = 400e6;
/** Opens the file, refusing one that would unpack to something enormous. */
async function openOdf(file: File, want: 'text' | 'presentation') {
  const JSZip = (await import('jszip')).default; let zip: JSZipType, total = 0;
  try { zip = await JSZip.loadAsync(await file.arrayBuffer()); } catch { throw new UserError(`This doesn’t look like an OpenDocument ${want === 'text' ? 'text file (.odt)' : 'presentation (.odp)'}. It may be damaged.`); }
  /** Counts bytes as they come out, because a file can lie about its own size. */
  const bytes = (path: string, most = 100e6) => new Promise<Uint8Array | null>((done, fail) => {
    const f = zip.file(path); if (!f) return done(null); const got: Uint8Array[] = []; let n = 0;
    const s = (f as unknown as { internalStream(t: string): { on(e: string, fn: (x: Uint8Array) => void): void; resume(): void; pause(): void } }).internalStream('uint8array');
    s.on('data', (d) => { n += d.length; total += d.length; if (n > most || total > MOST) { s.pause(); fail(new UserError('This file unpacks to far more than a document should, so it wasn’t opened.')); return; } got.push(d); });
    s.on('error', () => fail(new UserError('This file is damaged, so it can’t be read.'))); s.on('end', () => { const o = new Uint8Array(n); let at = 0; for (const g of got) { o.set(g, at); at += g.length; } done(o); }); s.resume();
  });
  const xml = async (path: string) => { const b = await bytes(path, 60e6); if (!b) return null; const t = new TextDecoder().decode(b); if (/<!(DOCTYPE|ENTITY)/i.test(t.slice(0, 4000)) && /<!ENTITY/i.test(t)) throw new UserError('This file is built in an unsafe way, so it wasn’t opened.'); const d = new DOMParser().parseFromString(t, 'text/xml'); if (d.getElementsByTagName('parsererror').length) throw new UserError('This file is damaged, so it can’t be read.'); return d; };
  const manifest = await xml('META-INF/manifest.xml').catch(() => null); if (manifest?.getElementsByTagNameNS('*', 'encryption-data').length) throw new UserError('This file is password-protected. Open it in its own program, save it without a password, then try again.');
  const kind = new TextDecoder().decode((await bytes('mimetype', 1000).catch(() => null)) ?? new Uint8Array()).trim(), content = await xml('content.xml');
  if (!content) throw new UserError('This doesn’t look like an OpenDocument file.');
  const body = one(content.documentElement, 'body'), has = body && kid(body, want);
  if (!has) { if (/spreadsheet/.test(kind) || (body && kid(body, 'spreadsheet'))) throw new UserError('This is a spreadsheet. Use Excel to PDF, which opens ODS files.'); throw new UserError(body && kid(body, 'presentation') ? 'This is a presentation. Use ODP to PDF.' : body && kid(body, 'text') ? 'This is a text document. Use ODT to PDF.' : 'This kind of OpenDocument file can’t be converted.'); }
  return { bytes, content, styles: await xml('styles.xml'), root: has };
}

const kids = (e: Element) => Array.from(e.children), kid = (e: Element, n: string) => kids(e).find((c) => c.localName === n), one = (e: Element, n: string) => e.getElementsByTagNameNS('*', n)[0] as Element | undefined;
/** An attribute by its short name, whatever prefix the file uses. */
const at = (e: Element | null | undefined, name: string) => { if (!e) return ''; const v = e.getAttribute(name); if (v !== null) return v; const l = name.split(':').pop()!; for (const a of Array.from(e.attributes)) if (a.localName === l && a.prefix === name.split(':')[0]) return a.value; return ''; };
const px = (s: string | undefined, or = 0) => { const m = s?.match(/^(-?[\d.]+)(cm|mm|in|pt|pc|px)?$/); return m ? Math.round(Number(m[1]) * ({ cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 4 / 3, pc: 16, px: 1 }[m[2] ?? 'px'] ?? 1) * 100) / 100 : or; };
const colour = (s: string | undefined) => (s && /^#[0-9a-f]{6}$/i.test(s) ? s : ''), RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const mostlyRtl = (s: string) => { const a = s.match(/\p{L}/gu) ?? []; return a.filter((c) => RTL.test(c)).length > a.length / 2; };
const roman = (n: number) => { let o = ''; for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) while (n >= v) { o += r; n -= v; } return o; };
const letter = (n: number) => { let o = ''; while (n > 0) { n--; o = String.fromCharCode(97 + (n % 26)) + o; n = Math.floor(n / 26); } return o; };
const numeral = (n: number, f: string) => (f === 'a' ? letter(n) : f === 'A' ? letter(n).toUpperCase() : f === 'i' ? roman(n) : f === 'I' ? roman(n).toUpperCase() : String(n));
const BULLET: Record<string, string> = { '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf076': '❖', '\uf0a8': '◻', '\uf0e0': '→', '\uf02d': '–', '\u25cf': '•', '\u25e6': '◦' };
const EDGE = ['top', 'right', 'bottom', 'left'];

class Reader {
  lost: Lost = { pictures: 0, remote: 0, turned: false, shapes: new Set(), sizes: false }; notes: string[] = []; heads: { id: string; title: string; level: number }[] = []; pages = { n: 1, of: 1 };
  private own = new Map<string, Element>(); private common = new Map<string, Element>(); private shared = new Map<string, Element>(); private fonts = new Map<string, string>(); private lists = new Map<string, Element>(); private cache = new Map<string, Props>(); private counts = new Map<string, number[]>(); private pics = new Map<string, string>(); private outline: Element | undefined; private looks = new Map<string, Map<string, string>>(); private heads0: number[] = [];
  /** True while reading headers, footers and slide masters, whose own styles live in another part of the file. */
  above = false; /** Sizes that can shrink together when a slide's text doesn't fit its box. */ slide = false;
  constructor(private bytes: (p: string, most?: number) => Promise<Uint8Array | null>, public content: Document, public styles: Document | null) {
    const take = (root: Element | undefined, into: Map<string, Element>) => { for (const s of root ? kids(root) : []) { if (s.localName === 'style') into.set(`${at(s, 'style:family')}|${at(s, 'style:name')}`, s); else if (s.localName === 'default-style') this.common.set(`default|${at(s, 'style:family')}`, s); else if (s.localName === 'list-style') this.lists.set(`${into === this.shared ? 'm|' : ''}${at(s, 'style:name')}`, s); else if (s.localName === 'outline-style') this.outline = s; } };
    if (styles) { take(kid(styles.documentElement, 'styles'), this.common); take(kid(styles.documentElement, 'automatic-styles'), this.shared); }
    take(kid(content.documentElement, 'automatic-styles'), this.own);
    for (const d of [styles, content]) for (const t of Array.from(d?.getElementsByTagNameNS('*', 'table-template') ?? [])) this.looks.set(at(t, 'table:name') || at(t, 'text:style-name'), new Map(kids(t).map((c) => [c.localName, at(c, 'table:style-name')])));
    for (const d of [styles, content]) for (const f of Array.from(d?.getElementsByTagNameNS('*', 'font-face') ?? [])) this.fonts.set(at(f, 'style:name'), at(f, 'svg:font-family'));
  }

  /** Every setting of a style, with the ones it takes from its parents. */
  props(family: string, name: string): Props {
    const key = `${this.above}|${family}|${name}`, hit = this.cache.get(key); if (hit) return hit;
    const chain: Element[] = []; let n = name; for (let i = 0; n && i < 40; i++) { const s = (this.above ? this.shared : this.own).get(`${family}|${n}`) ?? this.common.get(`${family}|${n}`) ?? this.shared.get(`${family}|${n}`); if (!s) break; chain.push(s); n = at(s, 'style:parent-style-name'); }
    const base = this.common.get(`default|${family}`); if (base) chain.push(base);
    const out: Props = {};
    for (const s of chain.reverse()) {
      for (const p of kids(s)) if (p.localName.endsWith('-properties')) for (const a of Array.from(p.attributes)) { const k = `${a.prefix}:${a.localName}`; if (/font-size/.test(k) && a.value.endsWith('%')) out[k] = `${(px(out[k] ?? '12pt') * 0.75 * parseFloat(a.value)) / 100}pt`; else out[k] = a.value; if (k === 'fo:margin' || k === 'fo:padding' || k === 'fo:border') for (const e of EDGE) delete out[`${k}-${e}`]; }
      for (const p of kids(s)) { const t = kid(p, 'tab-stops'); if (t) out['x:tabs'] = kids(t).map((x) => at(x, 'style:type') || 'left').join(','); const l = kid(p, 'list-style'); if (l) { const id = `in|${key}`; this.lists.set(id, l); out['x:list'] = id; } const b = kid(p, 'background-image'); if (b && at(b, 'xlink:href')) out['x:image'] = at(b, 'xlink:href'); }
      if (at(s, 'style:master-page-name')) out['x:master'] = at(s, 'style:master-page-name'); if (at(s, 'style:list-style-name')) out['x:list'] = at(s, 'style:list-style-name');
    }
    this.cache.set(key, out); return out;
  }

  textCss(p: Props, rtl = false): string {
    const pick = (k: string) => (rtl && p[`${k.replace(/^fo:/, 'style:')}-complex`]) || p[k], out: string[] = [], pos = p['style:text-position']?.split(' ');
    let size = pick('fo:font-size') ? px(pick('fo:font-size')) : 0; const raise = pos && pos[0] !== '0%' && !(pos[0] === '100%'); if (raise && pos[1] !== '100%') size = (size || 16) * (parseFloat(pos[1] ?? '58') / 100 || 0.58);
    if (size) out.push(this.slide ? `font-size:calc(var(--k,1)*${Math.round(size * 100) / 100}px)` : `font-size:${Math.round(size * 100) / 100}px`);
    const f = (rtl && (p['style:font-name-complex'] || p['style:font-family-complex'])) || p['style:font-name'] || p['fo:font-family']; if (f) out.push(`font-family:${plainFont(this.fonts.get(f) || f)}`);
    if (pick('fo:font-weight')) out.push(`font-weight:${/bold|[6-9]00/.test(pick('fo:font-weight')) ? 700 : 400}`); if (pick('fo:font-style')) out.push(`font-style:${/italic|oblique/.test(pick('fo:font-style')) ? 'italic' : 'normal'}`);
    const c = p['style:use-window-font-color'] === 'true' && !colour(p['fo:color']) ? '#000000' : colour(p['fo:color']); if (c) out.push(`color:${c}`); if (colour(p['fo:background-color'])) out.push(`background:${p['fo:background-color']}`); else if (p['fo:background-color'] === 'transparent') out.push('background:none');
    const u = p['style:text-underline-style'], s = p['style:text-line-through-style'] || (p['style:text-line-through-type'] === 'none' ? 'none' : p['style:text-line-through-type']); if (u || s) out.push(`text-decoration:${[u && u !== 'none' ? 'underline' : '', s && s !== 'none' ? 'line-through' : ''].filter(Boolean).join(' ') || 'none'}`);
    if (p['fo:text-transform']) out.push(`text-transform:${esc(p['fo:text-transform'])}`); if (raise) out.push(`line-height:0;vertical-align:${/^-|sub/.test(pos[0]) ? 'sub' : 'super'}`);
    return out.join(';');
  }
  private borders(p: Props) { return EDGE.map((e) => { const b = p[`fo:border-${e}`] ?? p['fo:border'], m = b?.match(/([\d.]+(?:pt|cm|in|mm|px)).*?(#[0-9a-f]{6})/i); return m && !/none|hidden/.test(b) ? `border-${e}:${Math.max(0.7, px(m[1]))}px ${/dash/.test(b) ? 'dashed' : /dot/.test(b) ? 'dotted' : 'solid'} ${m[2]}` : ''; }).filter(Boolean).join(';'); }
  private pads(p: Props, or = 0) { return EDGE.map((e) => `padding-${e}:${px(p[`fo:padding-${e}`] ?? p['fo:padding'], or)}px`).join(';'); }

  /** Pictures inside the file, as data. */
  async picture(e: Element): Promise<string | null> {
    const inside = kid(e, 'binary-data')?.textContent?.replace(/\s/g, ''), href = decodeURIComponentSafe(at(e, 'xlink:href').replace(/^\.\//, '')); if (/^[a-z]+:/i.test(href)) { this.lost.remote++; return null; }
    const key = href || inside?.slice(0, 200) || '', hit = this.pics.get(key); if (hit !== undefined) return hit || null;
    const b = inside ? Uint8Array.from(atob(inside), (c) => c.charCodeAt(0)) : href ? await this.bytes(href) : null, h = b ? String.fromCharCode(...b.subarray(0, 12)) : '';
    const type = h.startsWith('\x89PNG') ? 'png' : h.startsWith('\xff\xd8') ? 'jpeg' : h.startsWith('GIF8') ? 'gif' : h.startsWith('BM') ? 'bmp' : h.startsWith('RIFF') && h.slice(8) === 'WEBP' ? 'webp' : b && /<svg[\s>]/.test(new TextDecoder().decode(b.subarray(0, 2000))) ? 'svg+xml' : '';
    if (!b || !type) { this.pics.set(key, ''); return null; }
    let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); const url = `data:image/${type};base64,${btoa(s)}`; this.pics.set(key, url); return url;
  }

  /** The words of a paragraph as a flat list, so pieces that look the same can be joined. */
  private async pieces(e: Element, css: string, out: Piece[], link?: string): Promise<void> {
    for (const n of Array.from(e.childNodes)) {
      if (n.nodeType === 3) { const t = (n.nodeValue ?? '').replace(/[ \t\r\n]+/g, ' '); if (t) out.push({ css, text: t, link }); continue; }
      if (n.nodeType !== 1) continue; const c = n as Element, name = c.localName;
      switch (name) {
        case 'span': { const p = this.props('text', at(c, 'text:style-name')); if (p['text:display'] === 'none') break; await this.pieces(c, `${css};${this.textCss(p, mostlyRtl(c.textContent ?? ''))}`, out, link); break; }
        case 'a': if (c.namespaceURI?.includes('text')) { const h = at(c, 'xlink:href'); await this.pieces(c, css, out, /^(https?:|mailto:|#)/i.test(h) ? h.replace(/\|(outline|table|graphic|region)$/, '') : link); } else await this.pieces(c, css, out, link); break;
        case 's': out.push({ css, text: '\u00a0'.repeat(Math.min(500, Number(at(c, 'text:c')) || 1)), link }); break; case 'tab': out.push({ tab: true }); break; case 'line-break': out.push({ br: true }); break;
        case 'bookmark': case 'bookmark-start': case 'reference-mark-start': out.push({ html: `<span id="${esc(at(c, 'text:name'))}"></span>` }); break;
        case 'note': { const body = kid(c, 'note-body'); this.notes.push(''); const k = this.notes.length, mark = kid(c, 'note-citation')?.textContent || String(k); out.push({ html: `<span style="font-size:.62em;line-height:0;vertical-align:super">${esc(mark)}</span>` }); if (body) this.notes[k - 1] = `<div style="display:flex;gap:6px;font-size:13px"><span>${esc(mark)}</span><div>${await this.blocks(body)}</div></div>`; break; }
        case 'annotation': case 'annotation-end': case 'tracked-changes': case 'change': case 'change-start': case 'change-end': case 'soft-page-break': case 'bookmark-end': case 'reference-mark-end': case 'script': case 'forms': break;
        case 'page-number': out.push({ css, text: this.above ? String(this.pages.n + (Number(at(c, 'text:page-adjust')) || 0)) : c.textContent ?? '', link }); break; case 'page-count': out.push({ css, text: this.above ? String(this.pages.of) : c.textContent ?? '', link }); break;
        case 'ruby': { const b = kid(c, 'ruby-base'); if (b) await this.pieces(b, css, out, link); break; }
        case 'frame': case 'custom-shape': case 'rect': case 'ellipse': case 'line': case 'polyline': case 'polygon': case 'path': case 'g': case 'circle': case 'connector': case 'control': out.push({ html: await this.inline(c) }); break;
        default: await this.pieces(c, css, out, link);
      }
    }
  }
  private lay(list: Piece[]): string {
    let html = '', open = ''; const end = () => { if (open) html += open.startsWith('<a') ? '</span></a>' : '</span>'; open = ''; };
    list.forEach((p) => {
      if ('html' in p) { end(); html += p.html; } else if ('tab' in p) { end(); html += '<span style="white-space:pre">\t</span>'; } else if ('br' in p) { end(); html += '<br>'; }
      else { const o = `${p.link ? `<a href="${esc(p.link)}">` : ''}<span style="${esc(p.css)}">`; if (o !== open) { end(); html += o; open = o; } html += esc(p.text); }
    }); end(); return html;
  }

  /** A paragraph or heading. `list` gives the marker and indent when it's an item of a list. */
  async para(e: Element, list?: { mark: string; left: number; indent: number; css: string }): Promise<string> {
    const name = at(e, 'text:style-name') || at(e, 'text:cond-style-name'), p = this.props('paragraph', name), words = e.textContent ?? '', rl = /^rl/.test(p['style:writing-mode'] ?? '') || (!p['style:writing-mode'] || p['style:writing-mode'] === 'page' ? mostlyRtl(words) && !!words.trim() : false), out: Piece[] = [];
    await this.pieces(e, '', out);
    // Spaces at the start and beside each other count once, wherever the pieces were cut.
    let gap = true; for (const x of out) { if (!('text' in x)) { gap = 'br' in x; continue; } if (gap) x.text = x.text.replace(/^ +/, ''); if (x.text) gap = x.text.endsWith(' '); }
    // An item's own indent, set on the paragraph itself, comes before the list's.
    const self = list && this.direct(name); if (list && self) { if (at(self, 'fo:margin-left')) list.left = px(at(self, 'fo:margin-left')); if (at(self, 'fo:text-indent')) list.indent = px(at(self, 'fo:text-indent')); }
    const near = p['style:contextual-spacing'] === 'true', like = near ? this.parentOf(name) : '', joined = near && this.before === like; this.before = like;
    const lh = p['fo:line-height'], css = [this.textCss(p, rl)], side = (k: string) => px(p[`fo:margin-${k}`] ?? p['fo:margin']), al = p['fo:text-align'], left = list ? list.left : side('left'), indent = list ? list.indent : px(p['fo:text-indent']);
    css.push(`margin:${joined ? -this.gap : side('top')}px ${rl ? left : side('right')}px ${side('bottom')}px ${rl ? side('right') : left}px`); this.gap = side('bottom'); if (indent) css.push(`text-indent:${indent}px`); if (al) css.push(`text-align:${({ start: 'start', end: 'end', left: 'left', right: 'right', center: 'center', justify: 'justify' } as Props)[al] ?? 'start'}`);
    css.push(lh?.endsWith('%') ? `line-height:${Math.round(parseFloat(lh) * 1.17) / 100}` : px(lh) ? `line-height:${px(lh)}px` : p['style:line-height-at-least'] ? `line-height:max(1.17em,${px(p['style:line-height-at-least'])}px)` : 'line-height:1.17');
    const back = colour(p['fo:background-color']), edge = this.borders(p); css.push(back ? `background:${back}` : 'background:none'); if (edge) css.push(edge, this.pads(p)); if (this.begun && !this.above && !this.slide && (p['fo:break-before'] === 'page' || p['x:master'])) css.push('break-before:page'); if (!this.above && words.trim()) this.begun = true;
    let id = ''; const level = e.localName === 'h' ? Number(at(e, 'text:outline-level')) || 1 : 0; let mark = list?.mark ?? '';
    if (level && !this.above) { if (!list && at(e, 'text:is-list-header') !== 'true') mark = this.headNumber(level); if (words.trim()) { id = `mf-h${this.heads.length}`; this.heads.push({ id, title: `${mark ? `${mark} ` : ''}${words.replace(/\s+/g, ' ').trim()}`, level: level - 1 }); } }
    const lead = out.find((x) => 'text' in x && x.text.trim()) as { css: string } | undefined, same = (lead?.css.match(/(?:^|;)((?:font-size|color):[^;]+)/g) ?? []).join('');
    const m = mark ? `<span style="display:inline-block;text-indent:0;${esc(same.replace(/^;/, ''))};${list?.css ?? ''};${list && indent < 0 ? `min-width:${-indent}px` : 'margin-inline-end:8px'}">${esc(mark)}</span>` : '';
    // One tab to a stop on the right, or two through the middle, as contents pages, headers and footers use.
    const tabs = out.filter((x) => 'tab' in x).length, stops = (p['x:tabs'] ?? '').split(',').filter(Boolean); let body: string;
    if (tabs && tabs <= 2 && stops.length >= tabs && stops[tabs - 1] === 'right') { const parts: Piece[][] = [[]]; out.forEach((x) => { if ('tab' in x) parts.push([]); else parts.at(-1)!.push(x); }); css.push('display:flex;justify-content:space-between;gap:8px'); body = parts.map((q, i) => `<span style="${tabs === 2 ? `flex:1 1 0;text-align:${['start', 'center', 'end'][i]}` : ''}">${i ? '' : m}${this.lay(q)}</span>`).join(''); } else body = m + this.lay(out);
    const after = p['fo:break-after'] === 'page' ? '<div style="break-before:page"></div>' : '', tag = level ? `h${Math.min(6, level)}` : 'div'; // Not <p>, which can't hold a text box.
    return `<${tag}${id ? ` id="${id}"` : ''} dir="${rl ? 'rtl' : 'ltr'}" style="${esc(css.filter(Boolean).join(';'))}">${body || '&nbsp;'}</${tag}>${after}`;
  }
  private begun = false; private before = ''; private gap = 0;
  private styleOf(name: string) { return (this.above ? this.shared : this.own).get(`paragraph|${name}`); }
  /** What an automatic style sets by itself, without its parents. */
  private direct(name: string) { const s = this.styleOf(name); return s && kid(s, 'paragraph-properties'); }
  private parentOf(name: string) { return at(this.styleOf(name), 'style:parent-style-name') || name; }
  private headNumber(level: number) {
    const s = this.outline && kids(this.outline).find((x) => Number(at(x, 'text:level')) === level), f = at(s, 'style:num-format'); this.heads0.length = Math.max(this.heads0.length, level); this.heads0[level - 1] = (this.heads0[level - 1] ?? 0) + 1; this.heads0.length = level;
    if (!f) return ''; const show = Number(at(s, 'text:display-levels')) || 1; return at(s, 'style:num-prefix') + this.heads0.slice(level - show).map((n) => numeral(n || 1, f)).join('.') + at(s, 'style:num-suffix');
  }

  async list(e: Element, level = 1, style = '', fallback = ''): Promise<string> {
    const name = at(e, 'text:style-name') || style || fallback, ls = this.lists.get(`${this.above ? 'm|' : ''}${name}`) ?? this.lists.get(name) ?? this.lists.get(`m|${name}`), key = `${name}`, counts = this.counts.get(key) ?? []; if (level === 1 && at(e, 'text:continue-numbering') !== 'true' && !at(e, 'text:continue-list')) counts.length = 0; this.counts.set(key, counts);
    const lv = (n: number) => ls && kids(ls).find((x) => Number(at(x, 'text:level')) === n), s = lv(level), lp = s && kid(s, 'list-level-properties'), la = lp && kid(lp, 'list-level-label-alignment'), min = px(at(lp, 'text:min-label-width'), 0), left = la ? px(at(la, 'fo:margin-left')) : px(at(lp, 'text:space-before')) + min || (ls ? 0 : level * 24), indent = la ? px(at(la, 'fo:text-indent')) : -min;
    const tp = s && kid(s, 'text-properties'), tprops: Props = {}; for (const a of Array.from(tp?.attributes ?? [])) tprops[`${a.prefix}:${a.localName}`] = a.value; delete tprops['style:font-name']; delete tprops['fo:font-family']; if (tprops['fo:font-size']?.endsWith('%')) delete tprops['fo:font-size'];
    let html = ''; const start = Number(at(s, 'text:start-value')) || 1; counts.length = Math.max(counts.length, level);
    for (const item of kids(e)) {
      if (item.localName !== 'list-item' && item.localName !== 'list-header') continue; const header = item.localName === 'list-header'; let first = true;
      if (!header && kids(item)[0]?.localName !== 'list') { const v = at(item, 'text:start-value'); counts[level - 1] = v ? Number(v) : (counts[level - 1] ?? start - 1) + 1; counts.length = level; }
      for (const c of kids(item)) {
        if (c.localName === 'list') { html += await this.list(c, level + 1, name); continue; }
        if (c.localName !== 'p' && c.localName !== 'h') { html += await this.block(c); continue; }
        let mark = ''; if (first && !header && s) { if (s.localName === 'list-level-style-bullet') { const b = at(s, 'text:bullet-char'); mark = at(s, 'style:num-prefix') + (BULLET[b] ?? (/[\ue000-\uf8ff]/.test(b) ? '•' : b)) + at(s, 'style:num-suffix'); } else if (s.localName === 'list-level-style-image') mark = '•'; else { const f = at(s, 'style:num-format'), show = Number(at(s, 'text:display-levels')) || 1; if (f) mark = at(s, 'style:num-prefix') + counts.slice(Math.max(0, level - show), level).map((n, i, l) => numeral(n || 1, i === l.length - 1 ? f : at(lv(level - l.length + 1 + i), 'style:num-format') || f)).join('.') + at(s, 'style:num-suffix'); } }
        html += await this.para(c, { mark: mark.trim(), left, indent, css: this.textCss(tprops) }); first = false;
      }
    }
    return html;
  }

  async table(e: Element): Promise<string> {
    const p = this.props('table', at(e, 'table:style-name')), cols: number[] = [];
    const walk = (x: Element) => { for (const c of kids(x)) { if (c.localName === 'table-column') { const w = this.props('table-column', at(c, 'table:style-name')), n = Math.min(200, Number(at(c, 'table:number-columns-repeated')) || 1); for (let i = 0; i < n; i++) cols.push(px(w['style:column-width'])); } else if (/^table-(columns|header-columns|column-group)$/.test(c.localName)) walk(c); } }; walk(e);
    const rows: Element[] = [], gather = (x: Element) => { for (const c of kids(x)) { if (c.localName === 'table-row') { const n = Math.min(kids(c).some((q) => q.textContent?.trim()) ? 500 : 1, Number(at(c, 'table:number-rows-repeated')) || 1); for (let i = 0; i < n; i++) rows.push(c); } else if (/^table-(rows|header-rows|row-group)$/.test(c.localName)) gather(c); } }; gather(e);
    const total = cols.reduce((a, b) => a + b, 0), al = p['table:align'], width = px(p['style:width']) || total;
    let html = `<table dir="${/^rl/.test(p['style:writing-mode'] ?? '') ? 'rtl' : 'ltr'}" style="table-layout:${total ? 'fixed' : 'auto'};border-collapse:collapse;${width ? `width:${width}px;` : 'width:100%;'}max-width:${this.slide ? 'none' : '100%'};margin:${px(p['fo:margin-top'])}px ${al === 'center' ? 'auto' : al === 'right' ? '0' : `${px(p['fo:margin-right'])}px`} ${px(p['fo:margin-bottom'])}px ${al === 'center' || al === 'right' ? 'auto' : `${px(p['fo:margin-left'])}px`}"><colgroup>${cols.map((w) => `<col${w && total ? ` style="width:${(w / total) * 100}%"` : ''}>`).join('')}</colgroup>`;
    // A named table design gives its colours to the first row, every other row, and so on.
    const look = this.looks.get(at(e, 'table:template-name')), uses = (k: string) => at(e, `table:use-${k}`) === 'true', top = uses('first-row-styles') ? 1 : 0;
    const design = (i: number, k: number, wide: number): Props => { const o: Props = {}; if (!look) return o; for (const [n, on] of [['body', true], ['odd-columns', uses('banding-columns-styles') && k % 2 === 0], ['even-columns', uses('banding-columns-styles') && k % 2 === 1], ['odd-rows', uses('banding-rows-styles') && (i - top) % 2 === 0], ['even-rows', uses('banding-rows-styles') && (i - top) % 2 === 1], ['first-column', uses('first-column-styles') && !k], ['last-column', uses('last-column-styles') && k === wide - 1], ['last-row', uses('last-row-styles') && i === rows.length - 1], ['first-row', top && !i]] as [string, unknown][]) if (on && look.get(n)) Object.assign(o, this.props('table-cell', look.get(n)!)); return o; };
    for (const [ri, r] of rows.entries()) {
      let ci = -1; const rp = this.props('table-row', at(r, 'table:style-name')), h = px(rp['style:row-height'] ?? rp['style:min-row-height']); html += `<tr style="${h ? `height:${h}px;` : ''}${colour(rp['fo:background-color']) ? `background:${rp['fo:background-color']}` : ''}">`;
      for (const c of kids(r)) {
        ci++; if (c.localName !== 'table-cell') continue; const cp: Props = { ...design(ri, ci, cols.length), ...this.props('table-cell', at(c, 'table:style-name') || at(r, 'table:default-cell-style-name')) }, n = Math.min(200, Number(at(c, 'table:number-columns-repeated')) || 1), fill = colour(cp['fo:background-color']) || (cp['draw:fill'] !== 'none' ? colour(cp['draw:fill-color']) : '');
        const inside = await this.blocks(c), a = at(c, 'table:number-columns-spanned'), d = at(c, 'table:number-rows-spanned'), v = cp['style:vertical-align'] ?? cp['draw:textarea-vertical-align'];
        for (let i = 0; i < n; i++) html += `<td${Number(a) > 1 ? ` colspan="${Number(a)}"` : ''}${Number(d) > 1 ? ` rowspan="${Number(d)}"` : ''} style="border:0;${this.pads(cp, this.slide ? 5 : 0)};${this.borders(cp)}${fill ? `;background:${fill}` : ''};vertical-align:${v === 'middle' || v === 'bottom' ? v : 'top'};${esc(this.textCss(cp))}">${inside}</td>`;
      }
      html += '</tr>';
    }
    return `${html}</table>`;
  }

  async block(c: Element): Promise<string> {
    switch (c.localName) {
      case 'p': case 'h': return this.para(c); case 'list': return this.list(c); case 'table': return this.table(c);
      case 'section': case 'index-body': case 'index-title': case 'table-of-content': case 'alphabetical-index': case 'illustration-index': case 'table-index': case 'user-index': case 'bibliography': case 'object-index': return at(c, 'text:display') === 'none' ? '' : this.blocks(c);
      case 'numbered-paragraph': return this.blocks(c);
      case 'frame': case 'custom-shape': case 'rect': case 'ellipse': case 'line': case 'g': case 'path': case 'polygon': case 'polyline': case 'connector': case 'circle': return `<div>${await this.inline(c)}</div>`;
      default: return '';
    }
  }
  async blocks(e: Element): Promise<string> { let h = ''; for (const c of kids(e)) h += await this.block(c); return h; }

  /** A picture or text box in the flow of a text document. */
  private async inline(e: Element): Promise<string> {
    if (e.localName === 'g') { let h = ''; for (const c of kids(e)) h += await this.inline(c); return h; }
    const p = this.props('graphic', at(e, 'draw:style-name')), w = px(at(e, 'svg:width')), h = px(at(e, 'svg:height')), how = at(e, 'text:anchor-type'), pos = p['style:horizontal-pos'], wrap = p['style:wrap'], m = EDGE.map((k) => `${px(p[`fo:margin-${k}`] ?? p['fo:margin'])}px`).join(' ');
    const place = how === 'as-char' || !how ? 'display:inline-block;vertical-align:bottom;text-indent:0;' : pos === 'right' && wrap && wrap !== 'none' ? `float:right;margin:${m};` : wrap && !/none|run-through/.test(wrap) && pos !== 'center' ? `float:left;margin:${m};` : `display:block;width:fit-content;margin:4px ${pos === 'right' ? '0' : 'auto'} 4px ${pos === 'left' ? '0' : 'auto'};`;
    if (e.localName === 'frame') {
      let missed = false;
      for (const c of kids(e)) if (c.localName === 'image') { const src = await this.picture(c); if (src) return `<img src="${src}" style="${place}${w ? `width:${w}px;` : ''}${w && h ? `aspect-ratio:${w}/${h};` : ''}height:auto;max-width:100%">`; if (!/^[a-z]+:/i.test(at(c, 'xlink:href'))) missed = true; }
      const box = kid(e, 'text-box'); if (box) { const fill = colour(p['fo:background-color']) || (p['draw:fill'] === 'solid' ? colour(p['draw:fill-color']) : ''); return `<span style="${place}${w ? `width:${w}px;` : ''}max-width:100%;text-align:start;text-indent:0;${this.pads(p)};${this.borders(p)}${fill ? `;background:${fill}` : ''}"><div>${await this.blocks(box)}</div></span>`; }
      const t = kid(e, 'table'); if (t) return `<div>${await this.table(t)}</div>`; if (missed || kids(e).some((c) => /^object/.test(c.localName))) this.lost.pictures++; return '';
    }
    const s = this.shape(e, p, w, h); return `<span style="${place}position:relative;width:${w}px;min-height:${h}px;text-indent:0">${s}<span style="display:block;position:relative;padding:4px 8px">${await this.blocks(e)}</span></span>`;
  }

  /** The outline of a drawn shape. */
  shape(e: Element, p: Props, w: number, h: number, turn = 0): string {
    const fill = p['draw:fill'] === 'none' ? '' : colour(p['draw:fill-color']) , stroke = p['draw:stroke'] === 'none' || !p['draw:stroke'] ? '' : colour(p['svg:stroke-color']) || '#000000', sw = Math.max(1, px(p['svg:stroke-width'], 1)), g = kid(e, 'enhanced-geometry'), type = at(g, 'draw:type').replace(/^ooxml-/, ''), n = e.localName, clear = p['draw:opacity']?.endsWith('%') ? parseFloat(p['draw:opacity']) / 100 : 1, dash = p['draw:stroke'] === 'dash' ? ` stroke-dasharray="${sw * 4} ${sw * 3}"` : '';
    if (!fill && !stroke) return ''; if (!turn && (n === 'rect' || /^(rectangle|rect|flowchart-process|flowChartProcess|mso-spt202|)$/.test(type) && n === 'custom-shape') && !at(e, 'draw:corner-radius')) return `<span style="position:absolute;inset:0;${fill ? `background:${fill}${clear < 1 ? Math.round(clear * 255).toString(16).padStart(2, '0') : ''};` : ''}${stroke ? `border:${sw}px solid ${stroke}` : ''}"></span>`;
    const poly = (s: string) => `<polygon points="${s.split(' ').map((q) => q.split(',').map((v, i) => (Number(v) / 100) * (i ? h : w)).join(',')).join(' ')}"/>`, r = Math.min(w, h), vb = at(e, 'svg:viewBox').split(/[\s,]+/).map(Number); let body = '';
    const path = g && at(g, 'draw:enhanced-path') ? enhancedPath(at(g, 'draw:enhanced-path'), at(g, 'svg:viewBox').split(/[\s,]+/).map(Number), at(g, 'draw:modifiers').split(/[\s,]+/).map(Number), new Map(kids(g).filter((q) => q.localName === 'equation').map((q) => [at(q, 'draw:name'), at(q, 'draw:formula')])), w, h) : null;
    const POLY: Record<string, string> = { 'isosceles-triangle': '50,0 100,100 0,100', triangle: '50,0 100,100 0,100', 'right-triangle': '0,0 100,100 0,100', rtTriangle: '0,0 100,100 0,100', diamond: '50,0 100,50 50,100 0,50', 'flowchart-decision': '50,0 100,50 50,100 0,50', flowChartDecision: '50,0 100,50 50,100 0,50', 'right-arrow': '0,25 70,25 70,0 100,50 70,100 70,75 0,75', rightArrow: '0,25 70,25 70,0 100,50 70,100 70,75 0,75', 'left-arrow': '100,25 30,25 30,0 0,50 30,100 30,75 100,75', leftArrow: '100,25 30,25 30,0 0,50 30,100 30,75 100,75', 'down-arrow': '25,0 25,70 0,70 50,100 100,70 75,70 75,0', downArrow: '25,0 25,70 0,70 50,100 100,70 75,70 75,0', 'up-arrow': '25,100 25,30 0,30 50,0 100,30 75,30 75,100', upArrow: '25,100 25,30 0,30 50,0 100,30 75,30 75,100', hexagon: '25,0 75,0 100,50 75,100 25,100 0,50', pentagon: '50,0 100,38 82,100 18,100 0,38', parallelogram: '25,0 100,0 75,100 0,100', trapezoid: '25,0 75,0 100,100 0,100', star5: '50,0 61,38 100,38 69,59 82,100 50,75 18,100 31,59 0,38 39,38', chevron: '0,0 75,0 100,50 75,100 0,100 25,50', homePlate: '0,0 75,0 100,50 75,100 0,100', octagon: '29,0 71,0 100,29 100,71 71,100 29,100 0,71 0,29', plus: '33,0 67,0 67,33 100,33 100,67 67,67 67,100 33,100 33,67 0,67 0,33 33,33' };
    if (path) { const flip = at(g, 'draw:mirror-horizontal') === 'true', over = at(g, 'draw:mirror-vertical') === 'true', all = path.map((q) => `<path d="${q.d}"${q.fill ? '' : ' fill="none"'}${q.stroke ? '' : ' stroke="none"'}/>`).join(''); body = flip || over ? `<g transform="translate(${flip ? w : 0} ${over ? h : 0}) scale(${flip ? -1 : 1} ${over ? -1 : 1})">${all}</g>` : all; }
    else if (n === 'ellipse' || n === 'circle' || /^(ellipse|circle|flowchart-connector|flowChartConnector)$/.test(type)) body = `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}"/>`;
    else if (/round|flowchart-(alternate-process|terminator)|flowChart(AlternateProcess|Terminator)/i.test(type) || at(e, 'draw:corner-radius')) body = `<rect width="${w}" height="${h}" rx="${px(at(e, 'draw:corner-radius')) || r * (/erminator/.test(type) ? 0.5 : 0.17)}"/>`;
    else if (POLY[type]) body = poly(POLY[type]);
    else if ((n === 'polygon' || n === 'polyline') && at(e, 'draw:points') && vb[2] && vb[3]) body = `<g transform="scale(${w / vb[2]} ${h / vb[3]}) translate(${-vb[0]} ${-vb[1]})"><${n}${n === 'polyline' ? ' fill="none"' : ''} points="${esc(at(e, 'draw:points'))}" vector-effect="non-scaling-stroke"/></g>`;
    else if (n === 'path' && at(e, 'svg:d') && vb[2] >= 0) body = `<g transform="scale(${w / (vb[2] || 1)} ${h / (vb[3] || 1)}) translate(${-vb[0]} ${-vb[1]})"><path d="${esc(at(e, 'svg:d'))}" vector-effect="non-scaling-stroke"/></g>`;
    else if (g && !/^(rectangle|rect|)$/.test(type)) { this.lost.shapes.add(type); body = `<rect width="${w}" height="${h}"/>`; } else body = `<rect width="${w}" height="${h}"/>`;
    const big = turn ? Math.hypot(w, h) : 0, dx = turn ? (big - w) / 2 : 0, dy = turn ? (big - h) / 2 : 0, pad = sw;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad - dx} ${-pad - dy} ${(turn ? big : w) + pad * 2} ${(turn ? big : h) + pad * 2}" style="position:absolute;left:${-pad - dx}px;top:${-pad - dy}px;width:${(turn ? big : w) + pad * 2}px;height:${(turn ? big : h) + pad * 2}px;max-width:none;max-height:none"><g fill="${fill || 'none'}" fill-opacity="${clear}" stroke="${stroke || 'none'}" stroke-width="${sw}"${dash}${turn ? ` transform="rotate(${turn} ${w / 2} ${h / 2})"` : ''}>${body}</g></svg>`;
  }

  /** One slide object, set where the file puts it. */
  async object(e: Element, dx = 0, dy = 0): Promise<string> {
    const n = e.localName; if (n === 'g') { let h = ''; for (const c of kids(e)) h += await this.object(c, dx, dy); return h; }
    if (!/^(frame|custom-shape|rect|ellipse|circle|line|connector|polyline|polygon|path)$/.test(n)) return '';
    const own = at(e, 'presentation:style-name'), p = own ? this.props('presentation', own) : this.props('graphic', at(e, 'draw:style-name'));
    if (n === 'line' || n === 'connector') {
      const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((k) => px(at(e, `svg:${k}`))), sw = Math.max(1, px(p['svg:stroke-width'], 1)), c = colour(p['svg:stroke-color']) || '#000000', x = Math.min(x1, x2) - 12, y = Math.min(y1, y2) - 12, w = Math.abs(x1 - x2) + 24, h = Math.abs(y1 - y2) + 24; if (p['draw:stroke'] === 'none') return '';
      const head = (ax: number, ay: number, bx: number, by: number) => { const t = Math.atan2(by - ay, bx - ax), s = Math.max(7, sw * 3); return `<polygon fill="${c}" stroke="none" points="${bx},${by} ${bx - s * Math.cos(t - 0.45)},${by - s * Math.sin(t - 0.45)} ${bx - s * Math.cos(t + 0.45)},${by - s * Math.sin(t + 0.45)}"/>`; };
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" style="position:absolute;left:${x + dx}px;top:${y + dy}px;width:${w}px;height:${h}px;max-width:none;max-height:none"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${sw}"/>${p['draw:marker-end'] ? head(x1, y1, x2, y2) : ''}${p['draw:marker-start'] ? head(x2, y2, x1, y1) : ''}</svg>`;
    }
    const w = px(at(e, 'svg:width')), h = px(at(e, 'svg:height')) || px(p['fo:min-height']) || px(at(kid(e, 'text-box'), 'fo:min-height')); let x = px(at(e, 'svg:x')), y = px(at(e, 'svg:y')), turn = 0;
    // A turned object is placed by a list of moves and turns, each about the slide's corner.
    const tr = at(e, 'draw:transform'); if (tr) { let cx = w / 2, cy = h / 2, all = 0; for (const m of tr.matchAll(/(rotate|translate)\s*\(\s*(-?[\d.e-]+)([a-z]*)(?:[\s,]+(-?[\d.e-]+[a-z]*))?\s*\)/gi)) { if (m[1] === 'rotate') { const a = Number(m[2]); all += a; [cx, cy] = [cx * Math.cos(a) + cy * Math.sin(a), cy * Math.cos(a) - cx * Math.sin(a)]; } else { cx += px(m[2] + m[3]); cy += px(m[4]); } } x = cx - w / 2; y = cy - h / 2; turn = (-all * 180) / Math.PI; if (Math.abs(turn) < 0.05) turn = 0; }
    const at0 = `position:absolute;left:${x + dx}px;top:${y + dy}px;width:${w}px;`, box = n === 'frame' ? kid(e, 'text-box') : e;
    if (n === 'frame' && !box) {
      const t = kid(e, 'table'); if (t) return `<div style="${at0}">${await this.table(t)}</div>`; let any = false;
      for (const c of kids(e)) if (c.localName === 'image') { any = true; const src = await this.picture(c); if (!src) continue; if (!turn) return `<img src="${src}" style="${at0}height:${h}px;max-width:none;max-height:none">`; const big = Math.hypot(w, h); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(w - big) / 2} ${(h - big) / 2} ${big} ${big}" style="position:absolute;left:${x + dx + (w - big) / 2}px;top:${y + dy + (h - big) / 2}px;width:${big}px;height:${big}px;max-width:none;max-height:none"><image href="${src}" width="${w}" height="${h}" preserveAspectRatio="none" transform="rotate(${turn} ${w / 2} ${h / 2})"/></svg>`; }
      if (any || kids(e).some((c) => /^(object|plugin|applet)/.test(c.localName))) this.lost.pictures++; return '';
    }
    const words = !!box?.textContent?.trim(); if (words && turn) this.lost.turned = true;
    const lined = p['fo:text-align'], base = `${this.textCss(p)}${/^(start|end|left|right|center|justify)$/.test(lined ?? '') ? `;text-align:${lined}` : ''}`, v = p['draw:textarea-vertical-align'], fallback = p['x:list'] ?? ''; let inside = '';
    if (words) for (const c of kids(box!)) inside += c.localName === 'list' ? await this.list(c, 1, '', fallback) : await this.block(c);
    const fill = n === 'frame' ? { 'draw:fill': 'none', 'draw:stroke': 'none', ...p } : p;
    return `<div style="${at0}height:${h}px">${this.shape(e, fill, w, h, turn)}${inside ? `<div${/shrink|true/.test(p['draw:fit-to-size'] ?? '') || p['style:shrink-to-fit'] === 'true' ? ' data-fit' : ''} style="${esc(base)};position:absolute;inset:0;${this.pads(p)};display:flex;flex-direction:column;justify-content:${v === 'middle' ? 'center' : v === 'bottom' ? 'flex-end' : 'flex-start'}"><div>${inside}</div></div>` : ''}</div>`;
  }
}
const decodeURIComponentSafe = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

interface Paper { w: number; h: number; m: [number, number, number, number]; header: { min: number; gap: number } | null; footer: { min: number; gap: number } | null; fill: string }
function paperOf(styles: Document | null, master: Element | undefined): Paper {
  const name = at(master, 'style:page-layout-name') || at(master, 'style:page-master-name'), l = Array.from(styles?.getElementsByTagNameNS('*', 'page-layout') ?? []).find((x) => at(x, 'style:name') === name), p = l && kid(l, 'page-layout-properties'), all = px(at(p, 'fo:margin')), side = (k: string) => (at(p, `fo:margin-${k}`) ? px(at(p, `fo:margin-${k}`)) : all);
  const band = (k: 'header' | 'footer') => { const s = l && kid(l, `${k}-style`), q = s && kid(s, 'header-footer-properties'); return master && kid(master, k) && at(kid(master, k), 'style:display') !== 'false' ? { min: px(at(q, 'svg:height') || at(q, 'fo:min-height')), gap: px(at(q, k === 'header' ? 'fo:margin-bottom' : 'fo:margin-top')) } : null; };
  return { w: px(at(p, 'fo:page-width'), 793.7), h: px(at(p, 'fo:page-height'), 1122.5), m: [side('top'), side('right'), side('bottom'), side('left')], header: band('header'), footer: band('footer'), fill: colour(at(p, 'fo:background-color')) };
}
const mastersOf = (styles: Document | null) => new Map(Array.from(styles?.getElementsByTagNameNS('*', 'master-page') ?? []).map((m) => [at(m, 'style:name'), m]));
const tell = (l: Lost, extra: string[]) => {
  if (l.pictures) extra.push(`${l.pictures} ${l.pictures === 1 ? 'picture or chart is' : 'pictures or charts are'} stored in a way that can’t be shown here, so ${l.pictures === 1 ? 'it was' : 'they were'} left out.`);
  if (l.remote) extra.push(`${l.remote} ${l.remote === 1 ? 'picture is' : 'pictures are'} kept on the internet, not in the file, so ${l.remote === 1 ? 'it wasn’t' : 'they weren’t'} loaded.`);
  if (l.turned) extra.push('Text that is turned at an angle is shown level.'); if (l.shapes.size) extra.push('A few special shapes are shown as plain boxes.'); if (l.sizes) extra.push('This file mixes page sizes. Every page uses the first one.'); return extra;
};
const TEXT_CSS = 'body{font:16px/1.17 "Times New Roman",serif;color:#000} div,h1,h2,h3,h4,h5,h6{margin:0;font-size:inherit;line-height:1.17;tab-size:47px;font-weight:inherit} td{overflow-wrap:break-word}';

export async function odtToPdf(file: File, o: { paper: string }, progress?: Progress): Promise<{ bytes: Uint8Array; notes: string[] }> {
  const { bytes, content, styles, root } = await openOdf(file, 'text'), r = new Reader(bytes, content, styles), masters = mastersOf(styles), notes: string[] = [];
  const firstName = (() => { for (const e of Array.from(root.querySelectorAll('*'))) if ((e.localName === 'p' || e.localName === 'h' || e.localName === 'table') && !e.closest('tracked-changes')) return r.props(e.localName === 'table' ? 'table' : 'paragraph', at(e, e.localName === 'table' ? 'table:style-name' : 'text:style-name'))['x:master'] ?? ''; return ''; })();
  const first = masters.get(firstName) ?? masters.get('Standard') ?? [...masters.values()][0], next = masters.get(at(first, 'style:next-style-name')) ?? first, page = paperOf(styles, first), size = { w: page.w, h: page.h };
  if (o.paper !== 'own') { const [a, b] = PAPER[o.paper].map((v) => (v * 4) / 3); [size.w, size.h] = page.w > page.h ? [b, a] : [a, b]; }
  let body = await r.blocks(root); const foot = r.notes.filter(Boolean); if (foot.length) body += `<hr style="width:33%;margin:18px auto 8px 0">${foot.join('')}`;
  if (!body || !(root.textContent?.trim() || /<img|<svg/.test(body))) throw new UserError('This document is empty.');
  for (const m of masters.values()) if (m !== first && m !== next && Array.from(content.getElementsByTagNameNS('*', 'style')).some((s) => at(s, 'style:master-page-name') === at(m, 'style:name'))) { const q = paperOf(styles, m); if (Math.abs(q.w - page.w) > 2 || Math.abs(q.h - page.h) > 2) r.lost.sizes = true; }

  // The header and footer take the room they need, and the body gets what's left.
  const width = size.w - page.m[1] - page.m[3];
  const band = async (k: 'header' | 'footer', n: number, of: number) => { r.above = true; r.pages = { n, of }; const m = n === 1 ? first : next, e = m && ((n === 1 && kid(m, `${k}-first`)) || (n % 2 === 0 && at(kid(m, `${k}-left`), 'style:display') !== 'false' && kid(m, `${k}-left`)) || kid(m, k)), h = e ? await r.blocks(e) : ''; r.above = false; return h; };
  const tall = async (k: 'header' | 'footer') => { const s = page[k] ?? paperOf(styles, next)[k]; if (!s) return 0; const h = Math.max(await measureHtml(await band(k, 1, 1), width, TEXT_CSS), await measureHtml(await band(k, 2, 2), width, TEXT_CSS)); return Math.min(size.h * 0.35, Math.max(s.min, h) + s.gap); };
  const top = await tall('header'), low = await tall('footer'), PT = 0.75; let anchors = new Map<string, { page: number; y: number }>();
  const setup: PageSetup = { width: size.w * PT, height: size.h * PT, margins: [(page.m[0] + top) * PT, page.m[1] * PT, (page.m[2] + low) * PT, page.m[3] * PT], css: TEXT_CSS, title: baseName(file.name), sealed: true, under: true, links: true, onDone: (d) => { anchors = d.anchors; const m = missingNote(d.missing); if (m) notes.push(m); } };
  if (setup.width! < 72 || setup.height! < 72 || setup.margins![1] + setup.margins![3] > setup.width! - 40 || setup.margins![0] + setup.margins![2] > setup.height! - 60) setup.margins = [36, 36, 36, 36];
  const made = await htmlToPdf(body, setup, progress), doc = await PDFDocument.load(made), count = doc.getPageCount();
  for (const [k, room] of [['header', top], ['footer', low]] as const) {
    if (!room) continue; const strips: string[] = []; for (let n = 1; n <= count; n++) strips.push(await band(k, n, count)); if (!strips.some((s) => s.replace(/<[^>]*>|&nbsp;|\s/g, '') || /<img|<svg/.test(s))) continue;
    // Pages with the same words share one strip.
    const kinds = [...new Set(strips)], pdf = await PDFDocument.load(await htmlToPdf(kinds.map((s, i) => `<div${i ? ' style="break-before:page"' : ''}>${s || '&nbsp;'}</div>`).join(''), { width: width * PT, height: room * PT, margin: 0, css: TEXT_CSS, sealed: true, under: true })), use = pdf.getPageCount() === kinds.length ? await doc.embedPdf(pdf, pdf.getPageIndices()) : [];
    doc.getPages().forEach((p, i) => { const s = use[kinds.indexOf(strips[i])]; if (s) p.drawPage(s, { x: page.m[3] * PT, y: k === 'header' ? (size.h - page.m[0] - room) * PT : page.m[2] * PT }); });
  }
  if (r.heads.length > 1) { const list = r.heads.flatMap((h, i) => { const a = anchors.get(h.id); return a ? [{ id: `h${i}`, title: h.title, level: h.level, page: a.page, y: setup.height! - a.y }] : []; }); putMarks(doc, list); }
  tell(r.lost, notes); return { bytes: await doc.save(), notes };
}

export async function odpToPdf(file: File, progress?: Progress): Promise<{ bytes: Uint8Array; notes: string[] }> {
  const { bytes, content, styles, root } = await openOdf(file, 'presentation'), r = new Reader(bytes, content, styles), masters = mastersOf(styles), notes: string[] = [], slides = kids(root).filter((e) => e.localName === 'page'); r.slide = true;
  if (!slides.length) throw new UserError('There are no slides in this presentation.');
  const page = paperOf(styles, masters.get(at(slides[0], 'draw:master-page-name'))), named = (tag: string, name: string) => [styles, content].flatMap((d) => Array.from(d?.getElementsByTagNameNS('*', tag) ?? [])).find((x) => at(x, 'draw:name') === name);
  const back = async (p: Props): Promise<string> => {
    const f = p['draw:fill']; if (f === 'solid') return colour(p['draw:fill-color']) ? `<div style="position:absolute;inset:0;background:${p['draw:fill-color']}"></div>` : '';
    if (f === 'bitmap') { const im = named('fill-image', p['draw:fill-image-name']), src = im && (await r.picture(im)); return src ? `<img src="${src}" style="position:absolute;left:0;top:0;width:${page.w}px;height:${page.h}px;max-width:none;max-height:none">` : ''; }
    if (f === 'gradient') { const g = named('gradient', p['draw:fill-gradient-name']), a = colour(at(g, 'draw:start-color')), b = colour(at(g, 'draw:end-color')); if (!a || !b) return ''; const radial = /radial|ellipsoid|square|rectangular/.test(at(g, 'draw:style')), ang = 90 + (parseFloat(at(g, 'draw:angle')) || 0) / (/deg/.test(at(g, 'draw:angle')) ? 1 : 10), t = (ang * Math.PI) / 180; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${page.w} ${page.h}" style="position:absolute;left:0;top:0;width:${page.w}px;height:${page.h}px;max-width:none;max-height:none"><defs>${radial ? `<radialGradient id="g"><stop stop-color="${b}"/><stop offset="1" stop-color="${a}"/></radialGradient>` : `<linearGradient id="g" x1="${0.5 - Math.cos(t) / 2}" y1="${0.5 - Math.sin(t) / 2}" x2="${0.5 + Math.cos(t) / 2}" y2="${0.5 + Math.sin(t) / 2}"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`}</defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`; }
    return '';
  };
  let html = '';
  for (const [i, s] of slides.entries()) {
    const own = r.props('drawing-page', at(s, 'draw:style-name')); if (own['presentation:visibility'] === 'hidden') continue;
    const m = masters.get(at(s, 'draw:master-page-name')); let bg = await back(own), under = ''; r.pages = { n: i + 1, of: slides.length }; r.above = true;
    if (!bg && own['draw:fill'] !== 'none') bg = m ? await back(r.props('drawing-page', at(m, 'draw:style-name'))) : ''; if (!bg && own['draw:fill'] !== 'none' && m) bg = await back(r.props('presentation', `${at(m, 'style:name')}-background`));
    // Shapes that belong to the design are drawn first. Its sample text isn't.
    if (m && own['presentation:background-objects-visible'] !== 'false') for (const c of kids(m)) { const cls = at(c, 'presentation:class'); if (cls && !(/^(page-number|footer|date-time)$/.test(cls) && own[`presentation:display-${cls}`] === 'true')) continue; if (at(c, 'presentation:placeholder') === 'true' && !/^(page-number|footer|date-time)$/.test(cls)) continue; under += await r.object(c); }
    under = under.replace(/&lt;number&gt;/g, String(i + 1)); r.above = false; let over = '';
    for (const c of kids(s)) { if (c.localName === 'notes' || at(c, 'presentation:placeholder') === 'true') continue; over += await r.object(c); }
    html += `<section style="position:relative;width:${page.w}px;height:${page.h}px;overflow:hidden;${html ? 'break-before:page' : ''}">${bg}${under}${over}</section>`; progress?.((i / slides.length) * 0.4, `Slide ${i + 1}`);
  }
  if (!html) throw new UserError('Every slide in this presentation is hidden.');
  const out = await htmlToPdf(html, { width: page.w * 0.75, height: page.h * 0.75, margin: 0, title: baseName(file.name), css: 'body{font:24px/1.17 Arial,sans-serif;color:#000} div,h1,h2,h3,h4,h5,h6{margin:0;font-size:inherit;font-weight:inherit;line-height:1.17;tab-size:47px} section{contain:paint}', sealed: true, under: true, fit: true, onDone: (d) => { const n = missingNote(d.missing); if (n) notes.push(n); } }, (v, l) => progress?.(0.4 + v * 0.6, l));
  tell(r.lost, notes); return { bytes: out, notes };
}
