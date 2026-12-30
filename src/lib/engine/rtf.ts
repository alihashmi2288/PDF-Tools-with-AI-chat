import { type Progress, UserError, baseName, missingNote } from './core';
import { plainFont } from './fonts';
import { type PageSetup, htmlToPdf } from './html';
import { PAPER, esc } from './import';

/*
 * Rich Text Format. The file is read into plain HTML of our own making, with every piece of its text escaped,
 * and that is laid out by the same code as the other conversions.
 */
interface Look { f: number; fs: number; b: boolean; i: boolean; af: number; afs: number; ab: boolean; ai: boolean; u: boolean; s: boolean; v: '' | 'super' | 'sub'; cf: number; hl: number; caps: boolean; small: boolean; hide: boolean; gone: boolean }
interface Para { align: string; li: number; ri: number; fi: number; sb: number; sa: number; sl: number; mult: boolean; rtl: boolean; table: boolean; fill: number; line: boolean; style: number; close: boolean }
interface State { look: Look; para: Para; uc: number; dest: string; dbch: boolean; link: string; out: Flow }
interface Cell { x: number; fill: number; b: [boolean, boolean, boolean, boolean]; h: '' | 'first' | 'more'; v: '' | 'first' | 'more'; mid: string }
interface Pic { kind: string; w: number; h: number; gw: number; gh: number; sx: number; sy: number; hex: string; bin: string }
interface Row { cells: Cell[]; html: string[]; left: number; rtl: boolean }
interface Flow { blocks: string[]; run: string; /** How the last words were styled. */ open: string; mark: string; rows: Row[]; cell: string[]; done: string[]; last: { style: number; close: boolean; sa: number } | null }

const LOOK: Look = { f: -1, fs: 24, b: false, i: false, af: -1, afs: 0, ab: false, ai: false, u: false, s: false, v: '', cf: 0, hl: 0, caps: false, small: false, hide: false, gone: false };
const PARA: Para = { align: '', li: 0, ri: 0, fi: 0, sb: 0, sa: 0, sl: 0, mult: false, rtl: false, table: false, fill: 0, line: false, style: 0, close: false };
const flow = (): Flow => ({ blocks: [], run: '', open: '', mark: '', rows: [], cell: [], done: [], last: null });
const PAGES: Record<number, string> = { 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255', 1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258', 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 65001: 'utf-8', 866: 'ibm866' };
const CHARSET: Record<number, number> = { 77: 10000, 128: 932, 129: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250 };
const SPECIAL: Record<string, string> = { emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', zwj: '\u200d', zwnj: '\u200c', ltrmark: '\u200e', rtlmark: '\u200f' };
// Bullets drawn with letters of a symbol font.
const SYMBOL: Record<number, string> = { 0xb7: '•', 0xa7: '▪', 0x6f: 'o', 0xd8: '➢', 0xfc: '✓', 0x76: '❖', 0xa8: '◻', 0xe0: '→', 0x2d: '-' };
const SKIP = new Set(['stylesheet', 'info', 'listtable', 'listoverridetable', 'revtbl', 'rsidtbl', 'generator', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'nonshppict', 'shprslt', 'objdata', 'objclass', 'xmlnstbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'filetbl', 'bkmkstart', 'bkmkend', 'annotation', 'atnid', 'atnauthor', 'atndate', 'comment', 'ftnsep', 'ftnsepc', 'aftnsep', 'aftnsepc', 'ftncn', 'aftncn', 'xe', 'tc', 'private', 'pgdsctbl', 'fchars', 'lchars', 'listpicture', 'picprop', 'blipuid', 'sn', 'pntxta', 'pntxtb', 'template', 'userprops', 'docvar', 'falt', 'panose', 'fontemb', 'fontfile', 'mmathPr', 'nesttableprops', 'nonesttables', 'expandedcolortbl', 'passwordhash', 'wgrffmtfilter', 'pnseclvl', 'defchp', 'defpap']);
const HEADERS = /^(header|footer)[lrf]?$/;

export interface RtfPage { html: string; css: string; width: number; height: number; margins: [number, number, number, number]; lost: { pictures: number; headers: boolean; nested: boolean } }

export function readRtf(bytes: Uint8Array): RtfPage {
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const start = s.indexOf('{\\rtf'); if (start < 0 || start > 200) throw new UserError('This doesn’t look like an RTF file.');
  const fonts = new Map<number, { name: string; page: number; symbol: boolean }>(), colours: string[] = [], decoders = new Map<number, TextDecoder>(), notes: string[] = [], lost = { pictures: 0, headers: false, nested: false };
  let ansi = 1252, deff = 0, W = 12240, H = 15840, mL = 1800, mR = 1800, mT = 1440, mB = 1440, land = false, skip = 0, codes: number[] = [], codesPage = 0, font: { n: number; name: string; charset: number; page: number } | null = null, rgb: [number, number, number, boolean] = [0, 0, 0, false], row: Row = { cells: [], html: [], left: 0, rtl: false }, def: Cell = cell(), pic = null as Pic | null, inst = '', marker = '', fresh = false;
  function cell(): Cell { return { x: 0, fill: 0, b: [false, false, false, false], h: '', v: '', mid: '' }; }
  const main = flow(); let st: State = { look: { ...LOOK }, para: { ...PARA }, uc: 1, dest: '', dbch: false, link: '', out: main }, border: ((on: boolean) => void) | null = null, sect = false; const stack: State[] = [];
  const px = (twips: number) => Math.round((twips / 15) * 100) / 100, hexOf = (n: number) => colours[n] || '';

  const styleOf = (k: Look, rtl: boolean) => {
    const f = fonts.get(rtl && k.af >= 0 ? k.af : k.f >= 0 ? k.f : deff), size = (rtl && k.afs) || k.fs, bold = rtl && k.af >= 0 ? k.ab || k.b : k.b, it = rtl && k.af >= 0 ? k.ai || k.i : k.i;
    return [`font-size:${Math.round(((size / 2) * 4) / 3 * (k.v ? 0.62 : 1) * 100) / 100}px`, `font-family:${f ? plainFont(f.name || 'Arial') : "'Times New Roman',serif"}`, bold ? 'font-weight:700' : '', it ? 'font-style:italic' : '', k.u || k.s ? `text-decoration:${k.u ? 'underline' : ''}${k.s ? ' line-through' : ''}` : '', k.v ? `line-height:0;vertical-align:${k.v}` : '', hexOf(k.cf) ? `color:${hexOf(k.cf)}` : '', hexOf(k.hl) ? `background:${hexOf(k.hl)}` : '', k.caps ? 'text-transform:uppercase' : '', k.small ? 'font-variant:small-caps' : ''].filter(Boolean).join(';');
  };
  /** Adds words in the present style. */
  const say = (t: string) => {
    if (!t || st.look.hide || st.look.gone) return;
    if (st.dest === 'fldinst') { inst += t; return; }
    if (st.dest === 'fonttbl') { if (font) font.name += t; return; }
    if (st.dest === 'colortbl') { for (const c of t) if (c === ';') { colours.push(rgb[3] ? `#${rgb.slice(0, 3).map((v) => Number(v).toString(16).padStart(2, '0')).join('')}` : ''); rgb = [0, 0, 0, false]; } return; }
    if (st.dest === 'marker') { marker += t; return; }
    if (st.dest) return;
    for (const part of t.match(/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc][\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\s\u200c\u200d]*|[^\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]+/g) ?? []) {
      const open = `${st.link ? `<a href="${esc(st.link)}">` : ''}<span style="${esc(styleOf(st.look, /^[\u0590-\u08ff\ufb1d-\ufefc]/.test(part)))}">`, end = `</span>${st.link ? '</a>' : ''}`, o = st.out;
      // Programs often cut a word into pieces that look the same. Joined again, Arabic and Urdu letters connect as they should.
      if (o.open === open && o.run.endsWith(end)) o.run = o.run.slice(0, -end.length) + esc(part) + end; else o.run += open + esc(part) + end;
      o.open = open;
    }
  };
  const flush = () => { if (!codes.length) return; const b = new Uint8Array(codes), p = codesPage; codes = []; let d = decoders.get(p); if (!d) decoders.set(p, (d = new TextDecoder(PAGES[p] ?? 'windows-1252'))); say(d.decode(b)); };
  const byte = (n: number) => {
    const f = st.dest === 'fonttbl' ? null : fonts.get(st.look.f >= 0 ? st.look.f : deff);
    if (f?.symbol) { flush(); say(SYMBOL[n] ?? (n > 160 ? '•' : String.fromCharCode(n))); return; }
    const p = st.dest === 'fonttbl' && font ? CHARSET[font.charset] ?? ansi : f?.page || ansi; if (p !== codesPage) flush(); codesPage = p; codes.push(n);
  };

  /** Ends a paragraph and keeps it, in the page or in the table cell it belongs to. */
  const para = (always: boolean) => {
    flush(); const o = st.out, p = st.para; if (!o.run && !o.mark && !always) return;
    // Items of one list can ask for no gap between them.
    const joined = p.close && o.last?.close && o.last.style === p.style && !fresh, above = joined ? -px(o.last!.sa) : px(p.sb); o.last = { style: p.style, close: p.close, sa: p.sa };
    const css = [`margin:${above}px ${px(p.rtl ? p.li : p.ri)}px ${px(p.sa)}px ${px(p.rtl ? p.ri : p.li)}px`, p.fi ? `text-indent:${px(p.fi)}px` : '', p.align ? `text-align:${p.align}` : p.rtl ? 'text-align:right' : '', p.sl && p.mult ? `line-height:${Math.round((p.sl / 240) * 1.2 * 100) / 100}` : p.sl ? `line-height:${px(Math.abs(p.sl))}px` : '', fresh ? 'break-before:page' : '', hexOf(p.fill) ? `background:${hexOf(p.fill)}` : '', p.line ? 'border-bottom:1px solid #888' : ''].filter(Boolean).join(';');
    // The marker of a list item sits in the space its hanging indent leaves.
    const mark = o.mark.trim() ? `<span style="display:inline-block;text-indent:0;min-width:${p.fi < 0 ? px(-p.fi) : 24}px;${esc(styleOf(st.look, false))}">${esc(o.mark.trim())}</span>` : '';
    const html = `<p dir="${p.rtl ? 'rtl' : 'ltr'}" style="${css}">${mark}${o.run || (mark ? '' : `<span style="${esc(styleOf(st.look, false))}">&nbsp;</span>`)}</p>`;
    o.run = ''; o.mark = ''; if (o === main) fresh = sect = false;
    if (p.table) o.cell.push(html); else { closeTable(o); o.blocks.push(html); }
  };
  const closeCell = () => { const o = st.out; para(!o.cell.length); o.done.push(o.cell.join('')); o.cell = []; };
  const closeRow = () => { const o = st.out; if (!o.done.length && !row.cells.length) return; o.rows.push({ cells: row.cells.map((c) => ({ ...c })), left: row.left, rtl: row.rtl, html: o.done }); o.done = []; };
  const closeTable = (o: Flow) => {
    if (o.done.length) { o.rows.push({ cells: row.cells.map((c) => ({ ...c })), left: row.left, rtl: row.rtl, html: o.done }); o.done = []; }
    if (!o.rows.length) return; const rows = o.rows; o.rows = [];
    for (const r of rows) for (let i = 0; i < r.html.length; i++) r.cells[i] ??= { ...cell(), x: (r.cells[i - 1]?.x ?? r.left) + 1440 };
    const near = (a: number, b: number) => Math.abs(a - b) < 30, edges = [...new Set(rows.flatMap((r) => [r.left, ...r.cells.map((c) => c.x)]))].sort((a, b) => a - b).filter((v, i, l) => !i || !near(v, l[i - 1])), at = (x: number) => { const i = edges.findIndex((e) => near(e, x)); return i < 0 ? edges.length - 1 : i; };
    let html = `<table dir="${rows[0].rtl ? 'rtl' : 'ltr'}" style="table-layout:fixed;border-collapse:collapse;width:${px(edges.at(-1)! - edges[0])}px;max-width:none;margin:0 0 8px"><colgroup>${edges.slice(1).map((e, i) => `<col style="width:${px(e - edges[i])}px">`).join('')}</colgroup>`;
    rows.forEach((r, ri) => {
      html += '<tr>'; let from = at(r.left); if (from) html += `<td colspan="${from}" style="border:0"></td>`;
      r.cells.forEach((c, i) => {
        let to = at(c.x), body = r.html[i] ?? ''; if (c.h === 'more') { return; }
        for (let k = i + 1; r.cells[k]?.h === 'more'; k++) { to = at(r.cells[k].x); body += r.html[k] && !/^<p[^>]*><span[^>]*>&nbsp;<\/span><\/p>$/.test(r.html[k]) ? r.html[k] : ''; }
        const span = Math.max(1, to - from), was = from; from = Math.max(from + 1, to); if (c.v === 'more') return;
        let down = 1; if (c.v === 'first') for (let k = ri + 1; k < rows.length; k++) { const m = rows[k].cells.find((x, j) => near(j ? rows[k].cells[j - 1].x : rows[k].left, edges[was]) && x.v === 'more'); if (!m) break; down++; }
        html += `<td${span > 1 ? ` colspan="${span}"` : ''}${down > 1 ? ` rowspan="${down}"` : ''} style="padding:2px 7px;${c.b.map((b, k) => `border-${['top', 'right', 'bottom', 'left'][k]}:${b ? '1px solid #444' : '0'}`).join(';')}${hexOf(c.fill) ? `;background:${hexOf(c.fill)}` : ''}${c.mid ? `;vertical-align:${c.mid}` : ''}">${body}</td>`;
      });
      html += '</tr>';
    });
    o.blocks.push(`${html}</table>`);
  };

  const picture = () => {
    const p = pic!; pic = null; if (!p.kind) { lost.pictures++; return; }
    let b64: string; if (p.bin) b64 = btoa(p.bin); else { const h = p.hex.length & ~1, out: string[] = []; for (let i = 0; i < h; i += 0x4000) { let t = ''; for (let k = i; k < Math.min(h, i + 0x4000); k += 2) t += String.fromCharCode(parseInt(p.hex.slice(k, k + 2), 16)); out.push(t); } b64 = btoa(out.join('')); }
    if (b64.length < 40 || st.look.hide) return;
    const w = px(p.gw || p.w * 15) * (p.sx / 100), h = px(p.gh || p.h * 15) * (p.sy / 100); st.out.run += `<img src="data:image/${p.kind};base64,${b64}" style="${w ? `width:${w}px;` : ''}${h && w ? `aspect-ratio:${w}/${h};` : ''}height:auto;max-width:100%">`;
  };

  /** What happens when a group that holds something special ends. */
  const close = (was: State) => {
    if (was.dest === st.dest && was.out === st.out) return;
    if (was.dest === 'pict' && pic) picture();
    else if (was.dest === 'fldinst') { const m = inst.match(/HYPERLINK\s+(?:\\[a-z]\s+)*"?([^"\s]+)"?/i); if (m && /^(https?:|mailto:)/i.test(m[1])) st.link = m[1]; inst = ''; }
    else if (was.dest === 'marker') { if (!st.dest) st.out.mark = marker; marker = ''; }
    else if (was.dest === 'fonttbl' && font) { addFont(); }
    if (was.out !== st.out) { const o = was.out, inner = stackEnd(was); if (o === noteFlow) { notes.push(inner); noteFlow = null; } else if (inner) { st.out.blocks.push(`<div style="border:1px solid #c5cad3;padding:6px 10px;margin:0 0 8px">${inner}</div>`); } }
  };
  const stackEnd = (was: State) => { const now = st; st = was; para(false); closeTable(was.out); st = now; return was.out.blocks.join(''); };
  const addFont = () => { if (!font) return; const name = font.name.replace(/;.*$/, '').trim(); if (name || !fonts.has(font.n)) fonts.set(font.n, { name, page: font.page || CHARSET[font.charset] || 0, symbol: font.charset === 2 || /^(symbol|wingdings|webdings)/i.test(name) }); font = null; };
  let noteFlow: Flow | null = null;

  const word = (w: string, n: number | null) => {
    const on = n !== 0, v = n ?? 0, k = st.look, p = st.para;
    if (SPECIAL[w]) { flush(); say(SPECIAL[w]); return; }
    if (st.dest === 'pict' && pic) { switch (w) { case 'pngblip': pic.kind = 'png'; break; case 'jpegblip': pic.kind = 'jpeg'; break; case 'picw': pic.w = v; break; case 'pich': pic.h = v; break; case 'picwgoal': pic.gw = v; break; case 'pichgoal': pic.gh = v; break; case 'picscalex': pic.sx = v || 100; break; case 'picscaley': pic.sy = v || 100; break; } return; }
    if (st.dest === 'fonttbl' || st.dest === 'colortbl') flush();
    if (st.dest === 'fonttbl') { switch (w) { case 'f': addFont(); font = { n: v, name: '', charset: 0, page: 0 }; break; case 'fcharset': if (font) font.charset = v; break; case 'cpg': if (font && PAGES[v]) font.page = v; break; } return; }
    if (st.dest === 'colortbl') { if (w === 'red') { rgb[0] = v & 255; rgb[3] = true; } else if (w === 'green') { rgb[1] = v & 255; rgb[3] = true; } else if (w === 'blue') { rgb[2] = v & 255; rgb[3] = true; } return; }
    if (w !== 'u') flush();
    switch (w) {
      case 'ansicpg': if (PAGES[v]) ansi = v; break; case 'mac': ansi = 10000; break; case 'deff': deff = v; break; case 'uc': st.uc = v; break;
      case 'paperw': W = v; break; case 'paperh': H = v; break; case 'margl': mL = v; break; case 'margr': mR = v; break; case 'margt': mT = Math.abs(v); break; case 'margb': mB = Math.abs(v); break; case 'landscape': land = true; break;
      case 'plain': st.look = { ...LOOK, gone: k.gone }; break;
      case 'f': k.f = v; break; case 'fs': k.fs = v || 24; break; case 'af': if (!st.dbch) k.af = v; break; case 'afs': k.afs = v; break; case 'b': k.b = on; break; case 'i': k.i = on; break; case 'ab': k.ab = on; break; case 'ai': k.ai = on; break;
      case 'dbch': st.dbch = true; break; case 'loch': case 'hich': case 'ltrch': case 'rtlch': st.dbch = false; break;
      case 'ul': case 'uld': case 'uldash': case 'uldb': case 'ulth': case 'ulw': case 'ulwave': case 'uldashd': case 'uldashdd': k.u = on; break; case 'ulnone': k.u = false; break; case 'strike': case 'striked': k.s = on; break;
      case 'super': k.v = on ? 'super' : ''; break; case 'sub': k.v = on ? 'sub' : ''; break; case 'nosupersub': k.v = ''; break;
      case 'cf': k.cf = v; break; case 'highlight': case 'cb': case 'chcbpat': k.hl = v; break; case 'caps': k.caps = on; break; case 'scaps': k.small = on; break; case 'v': k.hide = on; break; case 'deleted': k.gone = on; break;
      case 'pard': st.para = { ...PARA }; break;
      case 'ql': p.align = 'left'; break; case 'qr': p.align = 'right'; break; case 'qc': p.align = 'center'; break; case 'qj': case 'qd': p.align = 'justify'; break;
      case 'li': case 'lin': p.li = v; break; case 'ri': case 'rin': p.ri = v; break; case 'fi': p.fi = v; break; case 'sb': p.sb = v; break; case 'sa': p.sa = v; break; case 'sl': p.sl = v; break; case 'slmult': p.mult = v === 1; break; case 'rtlpar': p.rtl = true; break; case 'ltrpar': p.rtl = false; break; case 'cbpat': p.fill = v; break; case 's': p.style = v; break; case 'contextualspace': p.close = on; break; case 'brdrb': p.line = true; border = null; break;
      case 'intbl': p.table = true; break; case 'itap': if (v > 1) lost.nested = true; p.table = v > 0 || p.table; break; case 'pagebb': fresh = true; break;
      case 'par': para(true); break; case 'line': case 'lbr': if (!st.dest) st.out.run += '<br>'; break; case 'softline': break; case 'tab': say('\t'); break;
      case 'page': case 'column': if (st.dest) break; if (st.out.run) para(false); fresh ||= w === 'page'; break;
      case 'sbknone': case 'sbkcol': if (sect) fresh = false; break; case 'sect': para(false); closeTable(st.out); fresh = sect = true; break;
      case 'trowd': row = { cells: [], html: [], left: 0, rtl: false }; def = cell(); border = null; break;
      case 'trleft': row.left = v; break; case 'rtlrow': row.rtl = true; break; case 'cellx': row.cells.push({ ...def, x: v }); def = cell(); border = null; break;
      case 'clbrdrt': case 'clbrdrr': case 'clbrdrb': case 'clbrdrl': { const i = 'trbl'.indexOf(w[6]), d = def; border = (y) => { d.b = d.b.map((q, z) => (z === i ? y : q)) as Cell['b']; }; break; }
      case 'brdrs': case 'brdrth': case 'brdrdb': case 'brdrdot': case 'brdrdash': case 'brdrhair': border?.(true); border = null; break; case 'brdrnone': case 'brdrnil': case 'brdrtbl': border?.(false); border = null; break;
      case 'clcbpat': def.fill = v; break; case 'clmgf': def.h = 'first'; break; case 'clmrg': def.h = 'more'; break; case 'clvmgf': def.v = 'first'; break; case 'clvmrg': def.v = 'more'; break; case 'clvertalc': def.mid = 'middle'; break; case 'clvertalb': def.mid = 'bottom'; break;
      case 'cell': st.para.table = true; closeCell(); break; case 'nestcell': st.para.table = true; para(false); break; case 'row': closeRow(); break;
      case 'chftn': say(String(notes.length + 1)); break;
      case 'u': { flush(); say(String.fromCharCode(n === null ? 63 : n < 0 ? n + 65536 : n)); skip = st.uc; break; }
    }
  };
  /** A group that starts with a name of its own. True when what's inside should be passed over or handled apart. */
  const open = (w: string, star: boolean): boolean => {
    if (st.dest === 'skip') return true;
    if (HEADERS.test(w)) { lost.headers = true; st.dest = 'skip'; return true; }
    switch (w) {
      case 'fonttbl': case 'colortbl': case 'fldinst': st.dest = w; return true;
      case 'pict': flush(); st.dest = 'pict'; pic = { kind: '', w: 0, h: 0, gw: 0, gh: 0, sx: 100, sy: 100, hex: '', bin: '' }; return true;
      case 'listtext': case 'pntext': st.dest = 'marker'; marker = ''; return true;
      case 'shppict': case 'ud': case 'field': case 'fldrslt': case 'rtf': case 'object': case 'result': case 'pn': if (w === 'pn') st.dest = 'skip'; else if (w === 'shppict' || w === 'ud') st.dest = stack.at(-1)?.dest === 'skip' ? 'skip' : ''; return w !== 'rtf';
      case 'shp': case 'do': return true; case 'shpinst': case 'sp': case 'sv': st.dest = 'shape'; return true;
      case 'shptxt': case 'dptxbxtext': flush(); st.dest = ''; st.out = flow(); st.para = { ...PARA }; return true;
      case 'footnote': { flush(); say(''); noteFlow = flow(); st.out = noteFlow; st.para = { ...PARA }; return true; }
      case 'upr': return true;
    }
    if (SKIP.has(w) || star) { st.dest = 'skip'; return true; }
    return false;
  };

  const re = /[{}\\\r\n]/g; let i = start, first = false, star = false; const parents: string[] = [];
  while (i < s.length) {
    const c = s[i];
    if (c === '{') { flush(); stack.push(st); st = { ...st, look: { ...st.look }, para: { ...st.para } }; skip = 0; first = true; star = false; i++; if (parents.at(-1) === 'upr' && !s.startsWith('{\\*\\ud', i - 1)) st.dest = 'skip'; parents.push(''); if (stack.length > 2000) throw new UserError('This RTF file is damaged.'); continue; }
    if (c === '}') { flush(); const was = st, up = stack.pop(); parents.pop(); i++; skip = 0; first = false; if (!up) break; st = up; close(was); if (!stack.length) break; continue; }
    if (c === '\r' || c === '\n') { i++; continue; }
    if (c !== '\\') {
      re.lastIndex = i; const e = re.exec(s)?.index ?? s.length; let t = s.slice(i, e); i = e; first = false;
      if (skip) { const k = Math.min(skip, t.length); t = t.slice(k); skip -= k; } if (!t) continue;
      if (st.dest === 'pict') { if (pic) pic.hex += t.replace(/[^0-9a-f]/gi, ''); continue; } if (st.dest === 'skip' || st.dest === 'shape') continue;
      for (let q = 0; q < t.length; q++) byte(t.charCodeAt(q)); continue;
    }
    const d = s[i + 1] ?? '';
    if (d === "'") { const h = parseInt(s.slice(i + 2, i + 4), 16); i += 4; first = false; if (skip) { skip--; continue; } if (st.dest === 'skip' || st.dest === 'shape' || st.dest === 'pict' || Number.isNaN(h)) continue; byte(h); continue; }
    if (!/[a-z]/i.test(d)) {
      i += 2; if (d === '*') { star = true; continue; } first = false; if (skip) { skip--; continue; } if (st.dest === 'skip' || st.dest === 'shape') continue;
      if (d === '~') { flush(); say('\u00a0'); } else if (d === '_') { flush(); say('\u2011'); } else if (d === '-') { flush(); say('\u00ad'); } else if (d === '\n' || d === '\r') { if (st.dest === '') para(true); if (d === '\r' && s[i] === '\n') i++; } else if ('\\{}'.includes(d)) byte(d.charCodeAt(0)); continue;
    }
    let e = i + 1; while (e < s.length && /[a-z]/i.test(s[e])) e++; const name = s.slice(i + 1, e); let ne = e; if (s[ne] === '-') ne++; while (s[ne] >= '0' && s[ne] <= '9') ne++; const num = ne > e && /\d/.test(s.slice(e, ne)) ? Number(s.slice(e, ne)) : null; if (num === null) ne = e; i = s[ne] === ' ' ? ne + 1 : ne;
    if (name === 'bin') { const raw = s.slice(i, i + (num ?? 0)); i += num ?? 0; if (st.dest === 'pict' && pic) pic.bin = raw; continue; }
    if (skip && name !== 'u') { skip--; continue; } skip = 0;
    if (first) { first = false; parents[parents.length - 1] = name; if (open(name, star)) { star = false; continue; } star = false; }
    if (st.dest === 'skip' || (st.dest === 'shape' && name !== 'pict')) continue;
    word(name, num);
  }
  while (stack.length) { const was = st; st = stack.pop()!; close(was); }
  st = { ...st, out: main }; para(false); closeTable(main);
  if (!main.blocks.length) throw new UserError('This RTF file has no text or pictures in it.');
  if (land && W < H) [W, H] = [H, W];
  const foot = notes.length ? `<hr style="width:33%;margin:18px 0 8px"><div>${notes.join('')}</div>` : '';
  return { html: main.blocks.join('') + foot, css: `p{margin:0;white-space:pre-wrap;tab-size:48px;line-height:1.2;min-height:1em} td{overflow-wrap:break-word} body{line-height:1.2}`, width: W / 20, height: H / 20, margins: [mT / 20, mR / 20, mB / 20, mL / 20], lost };
}

export async function rtfToPdf(file: File, o: { paper: string }, progress?: Progress): Promise<{ bytes: Uint8Array; notes: string[] }> {
  const r = readRtf(new Uint8Array(await file.arrayBuffer())), notes: string[] = [];
  const setup: PageSetup = { width: r.width, height: r.height, margins: r.margins, css: r.css, title: baseName(file.name), sealed: true, under: true, onDone: (d) => { const m = missingNote(d.missing); if (m) notes.push(m); } };
  if (o.paper !== 'own') { const [w, h] = PAPER[o.paper]; [setup.width, setup.height] = r.width > r.height ? [h, w] : [w, h]; }
  // A page size nobody could print on means the file doesn't really say.
  if (setup.width! < 100 || setup.height! < 100 || setup.margins![1] + setup.margins![3] > setup.width! - 72 || setup.margins![0] + setup.margins![2] > setup.height! - 72) { const [w, h] = PAPER[o.paper === 'own' ? 'a4' : o.paper]; Object.assign(setup, { width: w, height: h, margins: [54, 54, 54, 54] }); }
  const bytes = await htmlToPdf(r.html, setup, progress);
  if (r.lost.pictures) notes.push(`${r.lost.pictures} ${r.lost.pictures === 1 ? 'picture is' : 'pictures are'} stored in a Windows drawing format that can’t be shown here, so ${r.lost.pictures === 1 ? 'it was' : 'they were'} left out.`);
  if (r.lost.headers) notes.push('The page headers and footers were left out.');
  if (r.lost.nested) notes.push('A table inside another table was laid out as lines of text.');
  return { bytes, notes };
}
