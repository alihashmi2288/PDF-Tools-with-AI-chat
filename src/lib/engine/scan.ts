/*
 * Finding a sheet of paper in a photo, and flattening it. Plain sums on pixels, so it can run in a worker and be tested by itself.
 */
export type Point = [x: number, y: number];
/** Top left, top right, bottom right, bottom left, each from 0 to 1 across the photo. */
export type Quad = [Point, Point, Point, Point];
export type Look = 'colour' | 'grey' | 'mono';
export interface Pixels { data: Uint8ClampedArray; width: number; height: number }
export const WHOLE: Quad = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** Averages a photo down to a small copy. */
function shrink(p: Pixels, most: number) {
  const k = Math.min(1, most / Math.max(p.width, p.height)), w = Math.max(1, Math.round(p.width * k)), h = Math.max(1, Math.round(p.height * k)), out = [0, 1, 2].map(() => new Float32Array(w * h)), d = p.data;
  for (let y = 0; y < h; y++) { const y0 = Math.floor((y * p.height) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * p.height) / h)); for (let x = 0; x < w; x++) { const x0 = Math.floor((x * p.width) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * p.width) / w)); let r = 0, g = 0, b = 0, n = 0; const sx = Math.max(1, (x1 - x0) >> 2), sy = Math.max(1, (y1 - y0) >> 2); for (let j = y0; j < y1; j += sy) for (let i = x0; i < x1; i += sx) { const o = (j * p.width + i) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++; } out[0][y * w + x] = r / n; out[1][y * w + x] = g / n; out[2][y * w + x] = b / n; } }
  return { w, h, ch: out };
}
function blur(a: Float32Array, w: number, h: number) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length), K = [1, 4, 6, 4, 1];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -2; k <= 2; k++) s += a[y * w + Math.min(w - 1, Math.max(0, x + k))] * K[k + 2]; t[y * w + x] = s / 16; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -2; k <= 2; k++) s += t[Math.min(h - 1, Math.max(0, y + k)) * w + x] * K[k + 2]; o[y * w + x] = s / 16; }
  return o;
}

interface Line { t: number; r: number; v: number }
const cross = (a: Line, b: Line): Point | null => { const d = Math.sin(b.t - a.t); return Math.abs(d) < 0.2 ? null : [(a.r * Math.sin(b.t) - b.r * Math.sin(a.t)) / d, (b.r * Math.cos(a.t) - a.r * Math.cos(b.t)) / d]; };

/** The four corners of the paper, or null when no sheet stands out clearly enough. */
export function findPaper(photo: Pixels): Quad | null {
  const { w, h, ch } = shrink(photo, 380), soft = ch.map((c) => blur(c, w, h)), mag = new Float32Array(w * h), dir = new Float32Array(w * h), light = new Float32Array(w * h);
  for (let i = 0; i < light.length; i++) light[i] = soft[0][i] * 0.3 + soft[1][i] * 0.59 + soft[2][i] * 0.11;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) for (const c of soft) { const o = y * w + x, gx = c[o + 1] - c[o - 1] + (c[o + 1 - w] - c[o - 1 - w] + c[o + 1 + w] - c[o - 1 + w]) / 2, gy = c[o + w] - c[o - w] + (c[o + w - 1] - c[o - w - 1] + c[o + w + 1] - c[o - w + 1]) / 2, m = Math.hypot(gx, gy); if (m > mag[o]) { mag[o] = m; dir[o] = Math.atan2(gy, gx); } }
  // Only the ridge of each edge counts, and an edge has to stand out from the grain around it.
  const all = Array.from(mag).sort((a, b) => a - b), floor = Math.max(5, all[Math.floor(all.length * 0.8)]), edge = new Float32Array(w * h);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const o = y * w + x, m = mag[o]; if (m < floor) continue; const dx = Math.round(Math.cos(dir[o])), dy = Math.round(Math.sin(dir[o])); if (m >= mag[o + dy * w + dx] && m >= mag[o - dy * w - dx]) edge[o] = m; }
  // Every edge point votes for the lines it could be on.
  const T = 180, R = Math.ceil(Math.hypot(w, h)), votes = new Float32Array(T * 2 * R), cos = Array.from({ length: T }, (_, i) => Math.cos((i * Math.PI) / T)), sin = Array.from({ length: T }, (_, i) => Math.sin((i * Math.PI) / T)), cap = floor * 3;
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const o = y * w + x, m = edge[o]; if (!m) continue; const a = Math.round((dir[o] * T) / Math.PI); for (let k = -5; k <= 5; k++) { const t = (((a + k) % T) + T) % T, r = Math.round(x * cos[t] + y * sin[t]) + R; votes[t * 2 * R + r] += Math.min(m, cap); } }
  const peaks = (ok: (deg: number) => boolean) => {
    const list: Line[] = []; for (let t = 0; t < T; t++) if (ok(t)) for (let r = 2; r < 2 * R - 2; r++) { const v = votes[t * 2 * R + r] + (votes[t * 2 * R + r - 1] + votes[t * 2 * R + r + 1]) / 2; if (v > floor * 25) list.push({ t: (t * Math.PI) / T, r: r - R, v }); }
    list.sort((a, b) => b.v - a.v); const keep: Line[] = [];
    for (const l of list) { if (keep.length === 16) break; const mid: Point = Math.abs(Math.sin(l.t)) > 0.7 ? [w / 2, (l.r - (w / 2) * Math.cos(l.t)) / Math.sin(l.t)] : [(l.r - (h / 2) * Math.sin(l.t)) / Math.cos(l.t), h / 2]; if (!keep.some((k) => { let d = Math.abs(k.t - l.t); d = Math.min(d, Math.PI - d); return d < 0.14 && Math.abs(mid[0] * Math.cos(k.t) + mid[1] * Math.sin(k.t) - k.r) < 5; })) keep.push(l); }
    return keep;
  };
  // Two families of lines, about square to each other. The paper can lie at any angle up to 45 degrees.
  const flat = peaks((t) => t > 40 && t < 140), tall = peaks((t) => t < 50 || t > 130);
  /** How much of a side lies on a real edge, and whether the inside is the lighter part. */
  const side = (a: Point, b: Point, cx: number, cy: number) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(12, Math.round(len / 4)), nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len, inward = (cx - a[0]) * nx + (cy - a[1]) * ny > 0 ? 1 : -1; let hit = 0, seen = 0, bright = 0;
    for (let i = 1; i < n; i++) { const x = a[0] + ((b[0] - a[0]) * i) / n, y = a[1] + ((b[1] - a[1]) * i) / n; if (x < 3 || y < 3 || x > w - 4 || y > h - 4) continue; seen++; let on = false; for (let k = -2; k <= 2 && !on; k++) { const o = Math.round(y + ny * k) * w + Math.round(x + nx * k); on = edge[o] > 0 && Math.abs(Math.cos(dir[o]) * nx + Math.sin(dir[o]) * ny) > 0.9; } if (on) hit++; const at = (d: number) => light[Math.min(h - 1, Math.max(0, Math.round(y + ny * d * inward))) * w + Math.min(w - 1, Math.max(0, Math.round(x + nx * d * inward)))]; if (at(5) > at(-5) + 2) bright++; }
    return seen < n * 0.5 ? null : { on: hit / seen, bright: bright / seen };
  };
  let top: { score: number; q: Point[]; lines: Line[] } | null = null;
  for (let i = 0; i < flat.length; i++) for (let j = i + 1; j < flat.length; j++) for (let k = 0; k < tall.length; k++) for (let l = k + 1; l < tall.length; l++) {
    const four = [cross(flat[i], tall[k]), cross(flat[i], tall[l]), cross(flat[j], tall[l]), cross(flat[j], tall[k])]; if (four.some((p) => !p || p[0] < -w * 0.04 || p[1] < -h * 0.04 || p[0] > w * 1.04 || p[1] > h * 1.04)) continue;
    const q = four as Point[], turn = q.map((p, n) => { const a = q[(n + 1) % 4], b = q[(n + 2) % 4]; return (a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0]); }); if (!(turn.every((v) => v > 0) || turn.every((v) => v < 0))) continue;
    const area = Math.abs(q.reduce((s, p, n) => s + p[0] * q[(n + 1) % 4][1] - q[(n + 1) % 4][0] * p[1], 0)) / 2 / (w * h); if (area < 0.12 || area > 0.985) continue;
    const len = q.map((p, n) => Math.hypot(q[(n + 1) % 4][0] - p[0], q[(n + 1) % 4][1] - p[1])); if (Math.min(len[0], len[2]) < Math.max(len[0], len[2]) * 0.45 || Math.min(len[1], len[3]) < Math.max(len[1], len[3]) * 0.45) continue;
    const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4, s = q.map((p, n) => side(p, q[(n + 1) % 4], cx, cy)); if (s.some((v) => !v || v.on < 0.45)) continue;
    const on = s.reduce((a, v) => a + v!.on, 0) / 4, low = Math.min(...s.map((v) => v!.on)), bright = s.reduce((a, v) => a + v!.bright, 0) / 4, score = (on * 0.6 + low * 0.4) * (0.55 + 0.45 * bright) * (0.75 + 0.25 * Math.sqrt(area));
    if (!top || score > top.score) top = { score, q, lines: [flat[i], tall[l], flat[j], tall[k]] };
  }
  if (!top || top.score < 0.6) return null;
  // Each side is then fitted again to the edge points beside it, for corners finer than one small pixel.
  const fine = top.lines.map((l, n) => { const a = top!.q[n], b = top!.q[(n + 1) % 4], pts: Point[] = [], len = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const o = y * w + x; if (!edge[o] || Math.abs(x * Math.cos(l.t) + y * Math.sin(l.t) - l.r) > 2.5 || Math.abs(Math.cos(dir[o] - l.t)) < 0.92) continue; const u = ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / len / len; if (u < 0.04 || u > 0.96) continue; const dx = Math.round(Math.cos(dir[o])), dy = Math.round(Math.sin(dir[o])), m0 = mag[o - dy * w - dx], m1 = mag[o], m2 = mag[o + dy * w + dx], den = m0 - 2 * m1 + m2, off = den ? Math.max(-0.5, Math.min(0.5, (m0 - m2) / 2 / den)) : 0; pts.push([x + dx * off, y + dy * off]); }
    let line = l; for (let pass = 0; pass < 3 && pts.length > 10; pass++) { const use = pts.filter((p) => Math.abs(p[0] * Math.cos(line.t) + p[1] * Math.sin(line.t) - line.r) < [2.5, 1.5, 1][pass]); if (use.length < 10) break; const mx = use.reduce((s, p) => s + p[0], 0) / use.length, my = use.reduce((s, p) => s + p[1], 0) / use.length; let xx = 0, xy = 0, yy = 0; for (const p of use) { xx += (p[0] - mx) ** 2; xy += (p[0] - mx) * (p[1] - my); yy += (p[1] - my) ** 2; } let t = 0.5 * Math.atan2(2 * xy, xx - yy) + Math.PI / 2; if (Math.cos(t - line.t) < 0) t += Math.PI; line = { t, r: mx * Math.cos(t) + my * Math.sin(t), v: line.v }; } return line; });
  const q = [cross(fine[3], fine[0]), cross(fine[0], fine[1]), cross(fine[1], fine[2]), cross(fine[2], fine[3])].map((p, n) => p ?? top!.q[n]);
  return arrange(q.map(([x, y]) => [Math.min(1, Math.max(0, (x + 0.5) / w)), Math.min(1, Math.max(0, (y + 0.5) / h))] as Point), w / h);
}

/** Puts corners in reading order, whichever way round they were found. */
export function arrange(q: Point[], ratio = 1): Quad {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4, round = [...q].sort((a, b) => Math.atan2(a[1] - cy, (a[0] - cx) * ratio) - Math.atan2(b[1] - cy, (b[0] - cx) * ratio));
  let first = 0, best = Infinity; round.forEach((p, i) => { const v = p[0] * ratio + p[1]; if (v < best) { best = v; first = i; } }); return [0, 1, 2, 3].map((i) => round[(first + i) % 4]) as Quad;
}
/** Corners that cross over or fold in can't be a sheet of paper. */
export const usable = (q: Quad) => { const t = q.map((p, n) => { const a = q[(n + 1) % 4], b = q[(n + 2) % 4]; return (a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0]); }); return t.every((v) => v > 0.0005); };

/** The sums that take a point of the flat page (0 to 1) to a point in the photo. */
function lens(q: Quad, W: number, H: number) {
  const [a, b, c, d] = q.map(([x, y]) => [x * W, y * H]), dx1 = b[0] - c[0], dx2 = d[0] - c[0], sx = a[0] - b[0] + c[0] - d[0], dy1 = b[1] - c[1], dy2 = d[1] - c[1], sy = a[1] - b[1] + c[1] - d[1], den = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  return { a: b[0] - a[0] + g * b[0], b: d[0] - a[0] + h * d[0], c: a[0], d: b[1] - a[1] + g * b[1], e: d[1] - a[1] + h * d[1], f: a[1], g, h };
}
/** The real width and height of the paper, worked out from how its sides narrow with distance. */
export function paperSize(q: Quad, W: number, H: number): { w: number; h: number } {
  const p = q.map(([x, y]) => [x * W, y * H]), side = (i: number, j: number) => Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]), w = Math.max(side(0, 1), side(3, 2)), h = Math.max(side(0, 3), side(1, 2)), m = lens(q, W, H), cx = W / 2, cy = H / 2;
  // Columns of the lens with the middle of the photo as the origin. The two sides of a sheet are square to each other, which gives the focal length.
  const u = [m.a - cx * m.g, m.d - cy * m.g, m.g], v = [m.b - cx * m.h, m.e - cy * m.h, m.h], big = Math.max(W, H), solved = -(u[0] * v[0] + u[1] * v[1]) / (u[2] * v[2]) / big / big;
  // When the sheet is tilted one way only, that sum says nothing, so the lens of a normal phone camera is used.
  const far = (Math.abs(m.g * m.h) > 0.01 && solved > 0.3 && solved < 9 ? solved : 0.77 ** 2) * big * big, ratio = Math.sqrt(((u[0] ** 2 + u[1] ** 2) / far + u[2] ** 2) / ((v[0] ** 2 + v[1] ** 2) / far + v[2] ** 2));
  return ratio > w / h ? { w: h * ratio, h } : { w, h: w / ratio };
}

/** Flattens the paper, turns it, and gives it its look. `most` limits the longer side in pixels. */
export function flatten(photo: Pixels, q: Quad, o: { turn: number; look: Look; even: boolean; most: number }): Pixels {
  const { data: s, width: W, height: H } = photo, size = paperSize(q, W, H), k = Math.min(1, o.most / Math.max(size.w, size.h)), fw = Math.max(8, Math.round(size.w * k)), fh = Math.max(8, Math.round(size.h * k)), side = o.turn % 180 !== 0, w = side ? fh : fw, h = side ? fw : fh, out = new Uint8ClampedArray(w * h * 4), m = lens(q, W, H);
  // When the page comes out much smaller than the photo, several points are averaged so thin lines don't break up.
  // A hair is left off each side, where paper and desk blend into one dark line.
  const trim = q.every((p, n) => Math.abs(p[0] - WHOLE[n][0]) < 0.002 && Math.abs(p[1] - WHOLE[n][1]) < 0.002) ? 0 : 0.004, many = Math.min(3, Math.max(1, Math.round(1 / k)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let n = 0; n < many * many; n++) {
      const X = trim + ((x + ((n % many) + 0.5) / many) / w) * (1 - 2 * trim), Y = trim + ((y + (Math.floor(n / many) + 0.5) / many) / h) * (1 - 2 * trim), [u, v] = o.turn === 90 ? [Y, 1 - X] : o.turn === 180 ? [1 - X, 1 - Y] : o.turn === 270 ? [1 - Y, X] : [X, Y], z = m.g * u + m.h * v + 1, px = Math.min(W - 1.001, Math.max(0, (m.a * u + m.b * v + m.c) / z - 0.5)), py = Math.min(H - 1.001, Math.max(0, (m.d * u + m.e * v + m.f) / z - 0.5)), x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, i = (y0 * W + x0) * 4, j = i + W * 4, A = (1 - fx) * (1 - fy), B = fx * (1 - fy), C = (1 - fx) * fy, D = fx * fy;
      r += s[i] * A + s[i + 4] * B + s[j] * C + s[j + 4] * D; g += s[i + 1] * A + s[i + 5] * B + s[j + 1] * C + s[j + 5] * D; b += s[i + 2] * A + s[i + 6] * B + s[j + 2] * C + s[j + 6] * D;
    }
    const at = (y * w + x) * 4, n = many * many; out[at] = r / n; out[at + 1] = g / n; out[at + 2] = b / n; out[at + 3] = 255;
  }
  const page = { data: out, width: w, height: h }; if (o.even || o.look === 'mono') even(page, o.look === 'mono'); if (o.look !== 'colour') grey(page, o.look === 'mono'); return page;
}

/** Evens out shadows: the paper's own brightness is measured in small squares, and each part is lifted to the same white. */
function even(p: Pixels, strong: boolean) {
  const { data: d, width: w, height: h } = p, cell = Math.max(8, Math.round(Math.max(w, h) / 48)), cw = Math.ceil(w / cell), ch = Math.ceil(h / cell), g = [0, 1, 2].map(() => new Float32Array(cw * ch)), lum = new Float32Array(cw * ch);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { const hist = [0, 1, 2].map(() => new Uint32Array(256)); let n = 0; for (let y = j * cell; y < Math.min(h, (j + 1) * cell); y += 2) for (let x = i * cell; x < Math.min(w, (i + 1) * cell); x += 2) { const o = (y * w + x) * 4; hist[0][d[o]]++; hist[1][d[o + 1]]++; hist[2][d[o + 2]]++; n++; } hist.forEach((q, c) => { let v = 255, s = 0; for (; v > 0; v--) { s += q[v]; if (s >= n * 0.15) break; } g[c][j * cw + i] = v; }); lum[j * cw + i] = g[0][j * cw + i] * 0.3 + g[1][j * cw + i] * 0.59 + g[2][j * cw + i] * 0.11; }
  const sorted = Array.from(lum).sort((a, b) => a - b), white = sorted[Math.floor(sorted.length * 0.9)] || 1, least = white * 0.22;
  // A square far darker or more colourful than the paper around it is part of a picture, so it borrows the light of its neighbours.
  const paper = lum.map((v, i) => { const hi = Math.max(g[0][i], g[1][i], g[2][i]), lo = Math.min(g[0][i], g[1][i], g[2][i]); return v >= least && hi - lo < hi * 0.32 ? 1 : 0; });
  for (let pass = 0; pass < 2; pass++) for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { let near = 0; for (let y = Math.max(0, j - 2); y <= Math.min(ch - 1, j + 2); y++) for (let x = Math.max(0, i - 2); x <= Math.min(cw - 1, i + 2); x++) if (paper[y * cw + x]) near = Math.max(near, lum[y * cw + x]); if (paper[j * cw + i] && lum[j * cw + i] < near * 0.62) paper[j * cw + i] = 0; }
  // Paper is what can be reached from the brightest squares in small steps, so a light patch inside a picture isn't taken for paper.
  const reach = new Uint8Array(cw * ch), todo: number[] = []; lum.forEach((v, i) => { if (paper[i] && v >= white * 0.85) { reach[i] = 1; todo.push(i); } });
  while (todo.length) { const o = todo.pop()!, i = o % cw, j = (o / cw) | 0; for (const [x, y] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) { const n = y * cw + x; if (x >= 0 && y >= 0 && x < cw && y < ch && paper[n] && !reach[n] && Math.min(lum[n], lum[o]) > Math.max(lum[n], lum[o]) * (strong ? 0.55 : 0.72)) { reach[n] = 1; todo.push(n); } } }
  paper.forEach((_, i) => (paper[i] = reach[i]));
  for (let round = 0; round < cw + ch && paper.some((v) => !v); round++) { const was = paper.slice(); let moved = false; for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { const o = j * cw + i; if (was[o]) continue; let n = 0; const s = [0, 0, 0]; for (const [x, y] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) if (x >= 0 && y >= 0 && x < cw && y < ch && was[y * cw + x]) { n++; g.forEach((q, c) => (s[c] += q[y * cw + x])); } if (n) { g.forEach((q, c) => (q[o] = s[c] / n)); paper[o] = 1; moved = true; } } if (!moved) { g.forEach((q) => q.fill(white)); break; } }
  const soft = g.map((q) => blur(blur(q, cw, ch), cw, ch)), goal = strong ? 255 : 247;
  for (let y = 0; y < h; y++) { const fy = Math.min(ch - 1, Math.max(0, (y + 0.5) / cell - 0.5)), y0 = Math.min(ch - 1, fy | 0), y1 = Math.min(ch - 1, y0 + 1), b = fy - y0; for (let x = 0; x < w; x++) { const fx = Math.min(cw - 1, Math.max(0, (x + 0.5) / cell - 0.5)), x0 = Math.min(cw - 1, fx | 0), x1 = Math.min(cw - 1, x0 + 1), a = fx - x0, o = (y * w + x) * 4; for (let c = 0; c < 3; c++) { const q = soft[c], v = (q[y0 * cw + x0] * (1 - a) + q[y0 * cw + x1] * a) * (1 - b) + (q[y1 * cw + x0] * (1 - a) + q[y1 * cw + x1] * a) * b; d[o + c] = (d[o + c] * goal) / Math.max(24, v); } } }
}
function grey(p: Pixels, mono: boolean) {
  const d = p.data, w = p.width, h = p.height, g = new Uint8Array(w * h); for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
  if (mono) {
    // Sharpened a little first, so thin strokes in a soft photo survive the cut between black and white.
    const t = new Uint8Array(g.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * w + x, l = x ? g[o - 1] : g[o], r = x < w - 1 ? g[o + 1] : g[o], u = y ? g[o - w] : g[o], b = y < h - 1 ? g[o + w] : g[o]; t[o] = g[o] + (g[o] * 4 - l - r - u - b) * 0.35 < 176 ? 0 : 255; }
    // Single stray dots are grain, not ink.
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const o = y * w + x; g[o] = t[o]; if (!t[o]) { let n = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (!t[o + j * w + i]) n++; if (n < 3) g[o] = 255; } }
    for (let x = 0; x < w; x++) { g[x] = t[x]; g[(h - 1) * w + x] = t[(h - 1) * w + x]; } for (let y = 0; y < h; y++) { g[y * w] = t[y * w]; g[y * w + w - 1] = t[y * w + w - 1]; }
  }
  for (let i = 0; i < g.length; i++) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = g[i];
}
