/*
 * Reads black and white pages packed the way fax machines do it: ITU-T T.4 (Group 3) and T.6 (Group 4).
 * Rows come out packed eight dots to a byte, with 1 for black.
 */

// The codes for run lengths 0 to 63, then 64 to 1728 in steps of 64.
const WHITE = '00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 110100 110101 101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 0101011 0010011 0100100 0011000 00000010 00000011 00011010 00011011 00010010 00010011 00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 00101101 00000100 00000101 00001010 00001011 01010010 01010011 01010100 01010101 00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 00110011 00110100 11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 011001100 011001101 011010010 011010011 011010100 011010101 011010110 011010111 011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011';
const BLACK = '0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 00000100 00000111 000011000 0000010111 0000011000 0000001000 00001100111 00001101000 00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 000011001100 000011001101 000001101000 000001101001 000001101010 000001101011 000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 000001010110 000001010111 000001100100 000001100101 000001010010 000001010011 000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 000001011001 000000101011 000000101100 000001011010 000001100110 000001100111 0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 0000001001101 0000001110010 0000001110011 0000001110100 0000001110101 0000001110110 0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 0000001011011 0000001100100 0000001100101';
// 1792 to 2560, for both colours.
const LONG = '00000001000 00000001100 00000001101 000000010010 000000010011 000000010100 000000010101 000000010110 000000010111 000000011100 000000011101 000000011110 000000011111';
// How the edge above and the edge here lie: pass, across, then straight below and one to three dots to either side.
const PASS = 100, ACROSS = 101;
const MODES: [string, number][] = [['0001', PASS], ['001', ACROSS], ['1', 0], ['011', 1], ['000011', 2], ['0000011', 3], ['010', -1], ['000010', -2], ['0000010', -3]];

/** Every 13-bit beginning maps to what it stands for and how many bits that takes: value * 16 + bits. */
function table(codes: [string, number][]) { const t = new Int32Array(8192).fill(-1); for (const [c, v] of codes) { const from = parseInt(c, 2) << (13 - c.length); t.fill((v + 8) * 16 + c.length, from, from + (1 << (13 - c.length))); } return t; }
const runs = (list: string): [string, number][] => [...list.split(' ').map((c, i): [string, number] => [c, i < 64 ? i : (i - 63) * 64]), ...LONG.split(' ').map((c, i): [string, number] => [c, 1792 + i * 64])];
export const faxCodes = { white: runs(WHITE), black: runs(BLACK) };
let made: { runs: [Int32Array, Int32Array]; modes: Int32Array } | null = null;

export interface FaxOpts { width: number; rows: number; /** 'g4', or Group 3 in one or two dimensions, or the plain rows TIFF calls type 2. */ kind: 'g4' | 'g3' | 'g3-2d' | 'rows'; /** Bits run from the low end of each byte. */ low?: boolean }
export function readFax(src: Uint8Array, o: FaxOpts): { bits: Uint8Array; good: number } {
  made ??= { runs: [table(faxCodes.white), table(faxCodes.black)], modes: table(MODES) };
  const { width: W, rows: H } = o, step = (W + 7) >> 3, bits = new Uint8Array(step * H), end = src.length * 8; let pos = 0, good = 0;
  let b = src; if (o.low) { b = new Uint8Array(src.length); for (let i = 0; i < b.length; i++) { let v = src[i]; v = ((v & 0xf0) >> 4) | ((v & 0x0f) << 4); v = ((v & 0xcc) >> 2) | ((v & 0x33) << 2); b[i] = ((v & 0xaa) >> 1) | ((v & 0x55) << 1); } }
  const peek = (n: number) => { const i = pos >> 3; return ((((b[i] ?? 0) * 0x1000000 + ((b[i + 1] ?? 0) << 16) + ((b[i + 2] ?? 0) << 8) + (b[i + 3] ?? 0)) >>> 0) << (pos & 7)) >>> (32 - n); };
  const take = (t: Int32Array) => { const v = t[peek(13)]; if (v < 0) return null; pos += v & 15; return (v >> 4) - 8; };
  const run = (c: 0 | 1) => { let n = 0; for (;;) { const v = take(made!.runs[c]); if (v === null) return -1; n += v; if (v < 64) return n; if (n > W + 2560) return -1; } };
  // Where the colour changes along the row above, and along this one.
  let above = [W, W, W], here: number[] = [];
  const flat = () => { let x = 0, c: 0 | 1 = 0; here = []; while (x < W) { const n = run(c); if (n < 0) return false; x += n; if (x > W) return false; here.push(x); c = c ? 0 : 1; } return true; };
  const against = () => {
    let x = 0, c: 0 | 1 = 0, past = -1; here = [];
    while (x < W) {
      // The next change above that lies past this point and is to the other colour. Even places in the list turn black.
      let k: number = c; while (above[k] <= past && above[k] < W) k += 2;
      const b1 = above[k] ?? W, b2 = above[k + 1] ?? W, m = take(made!.modes);
      if (m === null) return false;
      if (m === PASS) { x = past = b2; continue; }
      if (m === ACROSS) { const p = run(c), q = p < 0 ? -1 : run(c ? 0 : 1); if (q < 0 || x + p + q > W) return false; here.push(x + p, x + p + q); x = past = x + p + q; continue; }
      const at = b1 + m; if (at < x || at > W) return false;
      here.push(at); x = past = at; c = c ? 0 : 1;
    }
    return true;
  };
  const mark = () => { const n = peek(12) === 1; if (n) pos += 12; return n; };
  /** Skips to just after the next end-of-line mark. */
  const seek = () => { while (pos < end) { if (peek(12) === 1) { pos += 12; return true; } pos++; } return false; };
  for (let y = 0; y < H && pos < end; y++) {
    let ok: boolean;
    if (o.kind === 'g4') { if (peek(12) === 1) break; ok = against(); }
    else if (o.kind === 'rows') { ok = flat(); pos = (pos + 7) & ~7; }
    else {
      // Rows may start with a mark, sometimes after filler that lines it up with a byte.
      let z = 0; while (z < 32 && pos + z < end && peek(1 + Math.min(z, 30)) === 0) z++;
      if (z >= 11 || y === 0) { const was = pos; let k = 0; while (pos < end && k < 4096 && peek(12) === 0) { pos++; k++; } if (!mark()) pos = was; else if (peek(12) === 1 || (o.kind === 'g3-2d' && peek(13) === 0x1001)) break; }
      const one = o.kind === 'g3-2d' ? (pos++, ((b[(pos - 1) >> 3] ?? 0) >> (7 - ((pos - 1) & 7))) & 1) : 1; ok = one ? flat() : against();
    }
    if (!ok) { if (o.kind === 'g4' || o.kind === 'rows') break; if (!seek()) break; pos -= 12; continue; }
    for (let i = 0; i < here.length; i += 2) for (let x = here[i], to = here[i + 1] ?? W; x < to; ) { if (!(x & 7) && to - x >= 8) { bits[y * step + (x >> 3)] = 255; x += 8; } else { bits[y * step + (x >> 3)] |= 128 >> (x & 7); x++; } }
    good++;
    // A run of no length isn't a change of colour.
    above = []; for (const v of here) if (above.length && above.at(-1) === v) above.pop(); else above.push(v);
    above.push(W, W, W);
  }
  return { bits, good };
}
