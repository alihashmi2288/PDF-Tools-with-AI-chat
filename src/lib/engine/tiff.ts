import { UserError } from './basics';
import { readFax } from './fax';

/** A page of a TIFF, unpacked and ready to go into a PDF. Everything here also runs in a worker. */
export interface TiffPage {
  w: number; h: number; /** 1 to 8, as TIFF numbers the ways a picture can be turned or mirrored. */ turn: number;
  /** Size on paper in points, or null when the file doesn't say. */
  size: [number, number] | null;
  kind: 'mono' | 'grey' | 'rgb' | 'cmyk' | 'jpeg'; /** Colours in a JPEG: 1 or 3. */ parts?: number;
  data: Uint8Array; /** All one colour. */ blank: boolean; /** Rows that couldn't be read. */ lost: number;
}
type Tags = Map<number, number[]>;
export interface Dir { tags: Tags; little: boolean; at: number }

const NAMES: Record<number, string> = { 6: 'old-style JPEG', 9: 'JBIG', 10: 'JBIG', 32766: 'NeXT', 32809: 'ThunderScan', 34661: 'JBIG', 34663: 'JBIG2', 34676: 'SGI LogLuv', 34677: 'SGI LogLuv', 34712: 'JPEG 2000', 33003: 'JPEG 2000', 33005: 'JPEG 2000', 34887: 'LERC', 34892: 'camera raw', 34925: 'LZMA', 50000: 'Zstandard', 50001: 'WebP', 50002: 'JPEG XL', 52546: 'JPEG XL' };
const READS = new Set([1, 2, 3, 4, 5, 7, 8, 32773, 32946]);
const cant = (page: number, what: string) => new UserError(`Page ${page} of this TIFF uses ${what}, which can’t be read here. Open it in the program that made it and save it as a TIFF with LZW or no compression.`);

/** Lists the pages, without the small previews some programs add. */
export function tiffPages(b: Uint8Array): Dir[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), mark = b.length > 8 ? String.fromCharCode(b[0], b[1]) : '', L = mark === 'II';
  if ((!L && mark !== 'MM') || ![42, 43].includes(v.getUint16(2, L))) throw new UserError('This doesn’t look like a TIFF file.');
  if (v.getUint16(2, L) === 43) throw new UserError('This is a BigTIFF, a kind made for files over 4 GB, which can’t be read here. Save it as an ordinary TIFF first.');
  const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4], dirs: Dir[] = [], small: Dir[] = [], seen = new Set<number>();
  try {
    for (let at = v.getUint32(4, L); at && !seen.has(at) && seen.size < 10000; ) {
      seen.add(at);
      const n = v.getUint16(at, L), tags: Tags = new Map();
      for (let i = 0; i < n; i++) {
        const e = at + 2 + i * 12, tag = v.getUint16(e, L), type = v.getUint16(e + 2, L), count = v.getUint32(e + 4, L), size = SIZE[type] ?? 0;
        if (!size || (tag > 700 && tag !== 33432 && tag > 40000)) continue;
        const p = size * count <= 4 ? e + 8 : v.getUint32(e + 8, L), out: number[] = [];
        if (p + size * count > b.length || count > 5e6) continue;
        for (let k = 0; k < count; k++) { const q = p + k * size; out.push(type === 3 ? v.getUint16(q, L) : type === 4 || type === 13 ? v.getUint32(q, L) : type === 5 ? v.getUint32(q, L) / (v.getUint32(q + 4, L) || 1) : type === 8 ? v.getInt16(q, L) : type === 9 ? v.getInt32(q, L) : type === 10 ? v.getInt32(q, L) / (v.getInt32(q + 4, L) || 1) : type === 11 ? v.getFloat32(q, L) : type === 12 ? v.getFloat64(q, L) : b[q]); }
        tags.set(tag, out);
      }
      if (tags.get(256) && tags.get(257)) { const kind = tags.get(254)?.[0] ?? 0, old = tags.get(255)?.[0] ?? 0; (kind & 5 || old === 2 ? small : dirs).push({ tags, little: L, at }); }
      at = v.getUint32(at + 2 + n * 12, L);
    }
  } catch { if (!dirs.length) throw new UserError('This TIFF is damaged. Part of the file is missing.'); }
  if (!dirs.length && small.length) return small;
  if (!dirs.length) throw new UserError('No picture was found in this TIFF. It may be damaged.');
  return dirs;
}

export async function readTiffPage(b: Uint8Array, d: Dir, page: number, inflate: (b: Uint8Array) => Promise<Uint8Array>): Promise<TiffPage> {
  const one = (t: number, or: number) => d.tags.get(t)?.[0] ?? or, w = one(256, 0), h = one(257, 0), comp = one(259, 1), spp = one(277, 1), photo = one(262, comp >= 2 && comp <= 4 ? 0 : 1), bits = d.tags.get(258) ?? [1], bps = bits[0];
  const planar = one(284, 1) === 2 && spp > 1, low = one(266, 1) === 2, predictor = one(317, 1), format = one(339, 1), extra = d.tags.get(338)?.[0] ?? 0;
  if (!READS.has(comp)) throw cant(page, `${NAMES[comp] ?? `compression type ${comp}`} compression`);
  if (!w || !h) throw new UserError(`Page ${page} of this TIFF is damaged.`);
  if (w * h > 250e6) throw new UserError(`Page ${page} is ${w} by ${h} dots, which is too large to open in a browser.`);
  if (format === 3 || bps === 32 || bps === 64) throw cant(page, 'numbers with decimals for its colours, as scientific images do');
  if (![1, 2, 4, 8, 16].includes(bps) || bits.some((x) => x !== bps)) throw cant(page, `${bits.join(', ')} bits for each colour`);
  if (![0, 1, 2, 3, 4, 5, 6].includes(photo)) throw cant(page, ({ 8: 'CIELab colours', 9: 'ICCLab colours', 10: 'ITULab colours', 32803: 'raw camera data', 34892: 'raw camera data' } as Record<number, string>)[photo] ?? `colour type ${photo}`);
  const unit = one(296, 2), xr = one(282, 0), yr = one(283, 0), per = unit === 3 ? 72 / 2.54 : 72, size: [number, number] | null = unit !== 1 && xr > 1 && yr > 1 ? [(w / xr) * per, (h / yr) * per] : null, common = { w, h, turn: one(274, 1), size };

  const tiled = d.tags.has(322), bw = tiled ? one(322, w) : w, bh = tiled ? one(323, h) : Math.min(h, one(278, h)), off = d.tags.get(tiled ? 324 : 273), len = d.tags.get(tiled ? 325 : 279);
  if (!off) throw new UserError(`Page ${page} of this TIFF has no picture in it. The file may be damaged.`);
  const block = (i: number) => { const a = off[i], n = len?.[i] ?? b.length - a; if (a >= b.length) return null; return b.subarray(a, Math.min(b.length, a + n)); };
  const across = Math.ceil(w / bw), down = Math.ceil(h / bh);

  if (comp === 7) {
    if (bps !== 8 || (photo !== 1 && photo !== 0 && photo !== 2 && photo !== 6) || planar) throw cant(page, 'an unusual kind of JPEG compression');
    const tables = d.tags.get(347), whole = (i: number) => { const s = block(i); if (!s || s[0] !== 0xff || s[1] !== 0xd8) throw new UserError(`Page ${page} of this TIFF is damaged.`); return jpegWith(s, tables, spp === 3 ? (photo === 2 ? 0 : 1) : null); };
    // One piece goes into the PDF exactly as it is. Many pieces have to be put together first.
    if (off.length === 1 && !tiled && photo !== 0) { const data = whole(0), pic = await createImageBitmap(new Blob([data as BlobPart], { type: 'image/jpeg' })).catch(() => null); if (!pic) throw new UserError(`Page ${page} of this TIFF is damaged.`); pic.close(); return { ...common, kind: 'jpeg', parts: spp, data, blank: false, lost: 0 }; }
    const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true })!;
    for (let i = 0; i < off.length; i++) { const pic = await createImageBitmap(new Blob([whole(i) as BlobPart], { type: 'image/jpeg' }), { colorSpaceConversion: 'none' }).catch(() => null); if (!pic) throw new UserError(`Page ${page} of this TIFF is damaged.`); g.drawImage(pic, (i % across) * bw, Math.floor(i / across) * bh); pic.close(); }
    const px = g.getImageData(0, 0, w, h).data, rgb = new Uint8Array(w * h * 3); for (let i = 0, o = 0; i < px.length; i += 4) { rgb[o++] = px[i]; rgb[o++] = px[i + 1]; rgb[o++] = px[i + 2]; }
    if (photo === 0) for (let i = 0; i < rgb.length; i++) rgb[i] = 255 - rgb[i];
    return { ...common, ...slim(rgb, w, h), lost: 0 };
  }

  // ---- unpack every block into rows of samples as they are stored
  const own = planar ? 1 : spp, [sh, sv] = photo === 6 ? [d.tags.get(530)?.[0] ?? 2, d.tags.get(530)?.[1] ?? 2] : [1, 1];
  const line = photo === 6 && !planar ? Math.ceil(bw / sh) * (sh * sv + 2) : Math.ceil((bw * bps * own) / 8), full = Math.ceil((w * bps * own) / 8), planes = planar ? spp : 1, raw = Array.from({ length: planes }, () => new Uint8Array(photo === 6 && !planar ? line * Math.ceil(h / sv) : full * h)); let lost = 0;
  if (photo === 6 && (tiled || planar || bps !== 8)) throw cant(page, 'an unusual kind of YCbCr colour');
  for (let p = 0; p < planes; p++) for (let i = 0; i < across * down; i++) {
    const src = block(p * across * down + i), row = Math.floor(i / across) * bh, rows = tiled ? bh : Math.min(bh, h - row), lines = photo === 6 ? Math.ceil(rows / sv) : rows, want = line * lines; let out: Uint8Array | null = null;
    if (src) {
      if (comp >= 2 && comp <= 4) { const t4 = one(292, 0); if (comp === 3 && t4 & 2) throw cant(page, 'uncompressed fax mode'); const r = readFax(src, { width: bw, rows, kind: comp === 2 ? 'rows' : comp === 4 ? 'g4' : t4 & 1 ? 'g3-2d' : 'g3', low }); out = r.bits; lost += Math.max(0, Math.min(rows, h - row) - r.good); }
      else {
        const s = low && comp !== 8 && comp !== 32946 ? flip(src) : src;
        out = comp === 5 ? lzw(s, want, page) : comp === 32773 ? packbits(s, want) : comp === 8 || comp === 32946 ? await inflate(s).catch(() => new Uint8Array(0)) : s;
        if (out.length < want) { lost += Math.min(rows, Math.ceil((want - out.length) / line)); const f = new Uint8Array(want).fill(photo === 0 || photo === 5 ? 0 : 255); f.set(out); out = f; }
      }
    } else { lost += rows; continue; }
    if (predictor === 2) undo(out, line, lines, own, bps, d.little); else if (predictor !== 1) throw cant(page, 'an unusual kind of prediction');
    if (!tiled) { raw[p].set(out.subarray(0, Math.min(want, raw[p].length - (photo === 6 ? Math.floor(row / sv) : row) * line)), (photo === 6 ? Math.floor(row / sv) : row) * line); continue; }
    const x = ((i % across) * bw * bps * own) / 8, take = Math.min(line, full - x);
    for (let y = 0; y < rows && row + y < h; y++) raw[p].set(out.subarray(y * line, y * line + take), (row + y) * full + x);
  }
  if (lost >= h * planes) throw new UserError(`Page ${page} of this TIFF is damaged, and nothing on it could be read.`);
  lost = Math.ceil(lost / planes);

  // ---- and turn the samples into dots
  if (bps === 1 && spp === 1 && photo < 2) {
    const m = raw[0]; if (photo === 0) for (let i = 0; i < m.length; i++) m[i] = ~m[i];
    // Spare bits at the end of each row are white, so they never show.
    const spare = full * 8 - w; if (spare) for (let y = 1; y <= h; y++) m[y * full - 1] |= (1 << spare) - 1;
    return { ...common, kind: 'mono', data: m, blank: m.every((x) => x === m[0]), lost };
  }
  const n = w * h, hi = d.little ? 1 : 0;
  /** The sample `k` of dot x, y, as 0 to 255, or as its plain number for a palette. */
  const at = (x: number, y: number, k: number, plain = false) => {
    const m = raw[planar ? k : 0], s = planar ? x : x * spp + k;
    if (bps === 8) return m[y * full + s]; if (bps === 16) return m[y * full + s * 2 + hi];
    const v = (m[y * full + ((s * bps) >> 3)] >> (8 - bps - ((s * bps) & 7))) & ((1 << bps) - 1); return plain ? v : (v * 255) / ((1 << bps) - 1);
  };
  if (photo === 5) { if (spp < 4) throw cant(page, 'an unusual set of inks'); const o = new Uint8Array(n * 4); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) o[i++] = at(x, y, k); return { ...common, kind: 'cmyk', data: o, blank: o.every((v, i) => v === o[i & 3]), lost }; }
  const rgb = new Uint8Array(n * 3), base = photo === 2 ? 3 : 1, alpha = photo !== 6 && spp > base && (extra === 1 || extra === 2) ? base : -1, map = d.tags.get(320), wide = !map?.some((v) => v > 255) ? 1 : map.every((v) => !(v & 255)) ? 256 : 257;
  if (photo === 3 && !map) throw new UserError(`Page ${page} of this TIFF is damaged: its list of colours is missing.`);
  if (photo === 6) {
    const m = raw[0], clip = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = Math.floor(y / sv) * line + Math.floor(x / sh) * (sh * sv + 2), Y = m[u + (y % sv) * sh + (x % sh)], B = m[u + sh * sv] - 128, R = m[u + sh * sv + 1] - 128; rgb[i++] = clip(Y + 1.402 * R); rgb[i++] = clip(Y - 0.344136 * B - 0.714136 * R); rgb[i++] = clip(Y + 1.772 * B); }
  } else for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r: number, g: number, c: number;
    if (photo === 3) { const v = at(x, y, 0, true), q = 1 << bps; r = map![v] / wide; g = map![q + v] / wide; c = map![2 * q + v] / wide; }
    else if (photo === 2) { r = at(x, y, 0); g = at(x, y, 1); c = at(x, y, 2); } else r = g = c = photo === 0 ? 255 - at(x, y, 0) : at(x, y, 0);
    if (alpha >= 0) { const a = at(x, y, alpha), k = extra === 2 ? a / 255 : 1; r = Math.min(255, r * k + 255 - a); g = Math.min(255, g * k + 255 - a); c = Math.min(255, c * k + 255 - a); }
    rgb[i++] = r; rgb[i++] = g; rgb[i++] = c;
  }
  return { ...common, ...slim(rgb, w, h), lost };
}

/** Stores a picture without colour as grey, and one with only black and white as single bits. */
function slim(rgb: Uint8Array, w: number, h: number): Pick<TiffPage, 'kind' | 'data' | 'blank'> {
  let two = true, blank = true;
  for (let i = 0; i < rgb.length; i += 3) { if (rgb[i] !== rgb[i + 1] || rgb[i] !== rgb[i + 2]) return { kind: 'rgb', data: rgb, blank: false }; if (rgb[i] !== 0 && rgb[i] !== 255) two = false; if (rgb[i] !== rgb[0]) blank = false; }
  if (!two) { const g = new Uint8Array(w * h); for (let i = 0; i < g.length; i++) g[i] = rgb[i * 3]; return { kind: 'grey', data: g, blank }; }
  const step = (w + 7) >> 3, m = new Uint8Array(step * h).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!rgb[(y * w + x) * 3]) m[y * step + (x >> 3)] &= ~(128 >> (x & 7));
  return { kind: 'mono', data: m, blank };
}

const flip = (s: Uint8Array) => s.map((v) => { v = (v >> 4) | (v << 4); v = ((v & 0xcc) >> 2) | ((v & 0x33) << 2); return ((v & 0xaa) >> 1) | ((v & 0x55) << 1); });

/** A JPEG kept apart from its tables is made whole, with a note saying how its colours are stored. */
function jpegWith(s: Uint8Array, tables: number[] | undefined, colours: 0 | 1 | null) {
  const t = tables ? tables.slice(2, -2) : [], note = colours === null || hasAdobe(s) ? [] : [0xff, 0xee, 0, 14, 0x41, 0x64, 0x6f, 0x62, 0x65, 0, 100, 0, 0, 0, 0, colours], out = new Uint8Array(s.length + t.length + note.length);
  out.set([0xff, 0xd8]); out.set(note, 2); out.set(t, 2 + note.length); out.set(s.subarray(2), 2 + note.length + t.length); return out;
}
function hasAdobe(s: Uint8Array) { for (let i = 2; i + 9 < s.length && s[i] === 0xff && s[i + 1] !== 0xda; i += 2 + (s[i + 2] << 8) + s[i + 3]) if (s[i + 1] === 0xee && s[i + 4] === 0x41 && s[i + 5] === 0x64) return true; return false; }

function packbits(s: Uint8Array, want: number) {
  const o = new Uint8Array(want); let n = 0;
  for (let i = 0; i < s.length && n < want; ) { const c = s[i++]; if (c < 128) { const e = Math.min(c + 1, want - n, s.length - i); o.set(s.subarray(i, i + e), n); i += c + 1; n += e; } else if (c > 128) { const e = Math.min(257 - c, want - n); o.fill(s[i++], n, n + e); n += e; } }
  return n < want ? o.subarray(0, n) : o;
}

function lzw(s: Uint8Array, want: number, page: number) {
  if (s[0] === 0 && s[1] & 1) throw cant(page, 'a very old kind of LZW compression');
  const o = new Uint8Array(want), start = new Int32Array(4097), size = new Int32Array(4097); let n = 0, bits = 9, next = 258, old = -1, buf = 0, have = 0, was = 0, wasLen = 0;
  for (let i = 0; n < want; ) {
    while (have < bits && i < s.length) { buf = ((buf << 8) | s[i++]) & 0xffffff; have += 8; }
    if (have < bits) break;
    const code = (buf >> (have - bits)) & ((1 << bits) - 1); have -= bits;
    if (code === 257) break;
    if (code === 256) { bits = 9; next = 258; old = -1; continue; }
    const at = n; let len: number;
    if (code < 256) { o[n++] = code; len = 1; }
    else if (code < next) { len = size[code]; for (let k = 0, a = start[code]; k < len && n < want; k++) o[n++] = o[a + k]; }
    else if (code === next && old >= 0) { len = wasLen + 1; for (let k = 0; k < wasLen && n < want; k++) o[n++] = o[was + k]; if (n < want) o[n++] = o[was]; }
    else break;
    // Every new entry is what came before plus one more, which already lie side by side in the output.
    if (old >= 0 && next < 4096) { start[next] = was; size[next] = wasLen + 1; next++; if (next >= (1 << bits) - 1 && bits < 12) bits++; }
    old = code; was = at; wasLen = len;
  }
  return n < want ? o.subarray(0, n) : o;
}

/** Each sample was stored as its difference from the one to its left. */
function undo(m: Uint8Array, line: number, rows: number, spp: number, bps: number, little: boolean) {
  if (bps === 8) { for (let y = 0; y < rows; y++) for (let i = y * line + spp, e = (y + 1) * line; i < e; i++) m[i] += m[i - spp]; return; }
  if (bps !== 16) return;
  const l = little ? 0 : 1, h = 1 - l;
  for (let y = 0; y < rows; y++) for (let i = y * line + spp * 2, e = (y + 1) * line; i < e; i += 2) { const v = (m[i + l] | (m[i + h] << 8)) + (m[i + l - spp * 2] | (m[i + h - spp * 2] << 8)); m[i + l] = v; m[i + h] = v >> 8; }
}

/** Notes each row's difference from its neighbours, whichever is smallest, as PNG does. It packs far better that way. */
export function smooth(m: Uint8Array, line: number, step: number, upOnly = false): Uint8Array {
  const rows = m.length / line, o = new Uint8Array((line + 1) * rows), none = new Uint8Array(line);
  for (let y = 0; y < rows; y++) {
    const r = m.subarray(y * line, (y + 1) * line), up = y ? m.subarray((y - 1) * line, y * line) : none; let kind = 2;
    if (!upOnly) { let best = Infinity; for (const k of [0, 1, 2, 4]) { let t = 0; for (let i = 0; i < line; i += 3) { const v = guess(k, r, up, i, step); t += v < 128 ? v : 256 - v; } if (t < best) { best = t; kind = k; } } }
    const at = y * (line + 1); o[at] = kind;
    for (let i = 0; i < line; i++) o[at + 1 + i] = guess(kind, r, up, i, step);
  }
  return o;
}
function guess(k: number, r: Uint8Array, up: Uint8Array, i: number, s: number) {
  if (k === 0) return r[i]; const a = i >= s ? r[i - s] : 0; if (k === 1) return (r[i] - a) & 255; const b = up[i]; if (k === 2) return (r[i] - b) & 255;
  const c = i >= s ? up[i - s] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return (r[i] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
}

// ---- writing -----------------------------------------------------------------

export interface TiffOut { w: number; h: number; dpi: number; kind: 'mono' | 'grey' | 'rgb'; /** Packed with Deflate. */ data: Uint8Array }
/** One file holding every page, or just one. */
export function writeTiff(pages: TiffOut[]): Blob {
  const parts: BlobPart[] = [], head = new Uint8Array(8), hv = new DataView(head.buffer); let at = 8, link: [DataView, number] = [hv, 4]; head.set([0x49, 0x49, 42, 0]); parts.push(head);
  for (const [i, p] of pages.entries()) {
    parts.push(p.data as BlobPart); if (p.data.length % 2) parts.push(new Uint8Array(1)); const start = at; at += p.data.length + (p.data.length % 2);
    const three = p.kind === 'rgb', tags: [number, number, number, number][] = [[254, 4, 1, pages.length > 1 ? 2 : 0], [256, 4, 1, p.w], [257, 4, 1, p.h], [258, 3, three ? 3 : 1, p.kind === 'mono' ? 1 : 8], [259, 3, 1, 8], [262, 3, 1, three ? 2 : 1], [273, 4, 1, start], [277, 3, 1, three ? 3 : 1], [278, 4, 1, p.h], [279, 4, 1, p.data.length], [282, 5, 1, 0], [283, 5, 1, 0], [296, 3, 1, 2], [297, 3, 2, i | (pages.length << 16)], ...(p.kind === 'mono' ? [] : [[317, 3, 1, 2] as [number, number, number, number]])];
    const dir = new Uint8Array(2 + tags.length * 12 + 4 + 8 + 6), v = new DataView(dir.buffer), extra = at + 2 + tags.length * 12 + 4; v.setUint16(0, tags.length, true);
    tags.forEach(([t, type, n, val], k) => { const e = 2 + k * 12; v.setUint16(e, t, true); v.setUint16(e + 2, type, true); v.setUint32(e + 4, n, true); if (type === 5) val = extra; if (t === 258 && three) val = extra + 8; if (type === 3 && n === 1) v.setUint16(e + 8, val, true); else v.setUint32(e + 8, val >>> 0, true); });
    v.setUint32(extra - at, Math.round(p.dpi * 100), true); v.setUint32(extra - at + 4, 100, true); for (let k = 0; k < 3; k++) v.setUint16(extra - at + 8 + k * 2, 8, true);
    link[0].setUint32(link[1], at, true); link = [v, 2 + tags.length * 12]; parts.push(dir); at += dir.length;
  }
  return new Blob(parts, { type: 'image/tiff' });
}
export { slim };
/** The differences `undo` puts back. */
export function differ(m: Uint8Array, line: number, spp: number) { for (let y = m.length / line - 1; y >= 0; y--) for (let i = (y + 1) * line - 1, e = y * line + spp; i >= e; i--) m[i] -= m[i - spp]; return m; }
