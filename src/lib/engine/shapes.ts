/*
 * The outlines OpenDocument shapes are drawn with. They're little programs: a path whose numbers can be sums
 * that depend on the shape's size and its handles. This works them out and gives back an ordinary SVG path.
 */
type Num = (k: string) => number;
const WORK: Record<string, (...a: number[]) => number> = { abs: Math.abs, sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan, atan2: Math.atan2, min: Math.min, max: Math.max, if: (c, a, b) => (c > 0 ? a : b) };

/** Works out one sum. Only numbers, names, brackets and + - * / are understood, and nothing is ever run as code. */
function sum(text: string, name: Num): number {
  const t = text.match(/\d*\.?\d+(?:e[+-]?\d+)?|[?$]?[a-z_]\w*|\$\d+|[-+*/(),]/gi) ?? []; let i = 0, deep = 0;
  const atom = (): number => {
    if (++deep > 200) return 0; try { const x = t[i++]; if (x === undefined) return 0; if (x === '-') return -atom(); if (x === '+') return atom(); if (x === '(') { const v = add(); i++; return v; } if (/^[\d.]/.test(x)) return Number(x);
      if (t[i] === '(' && WORK[x.toLowerCase()]) { i++; const a = [add()]; while (t[i] === ',') { i++; a.push(add()); } i++; return WORK[x.toLowerCase()](...a); } return name(x); } finally { deep--; }
  };
  const times = () => { let v = atom(); while (t[i] === '*' || t[i] === '/') { const o = t[i++], b = atom(); v = o === '*' ? v * b : b ? v / b : 0; } return v; };
  const add = () => { let v = times(); while (t[i] === '+' || t[i] === '-') { const o = t[i++], b = times(); v = o === '+' ? v + b : v - b; } return v; };
  return add();
}

export interface Outline { d: string; /** Drawn without a fill, or without a line. */ fill: boolean; stroke: boolean }
export function enhancedPath(path: string, view: number[], modifiers: number[], sums: Map<string, string>, w: number, h: number): Outline[] | null {
  const [vx, vy, vw, vh] = view; if (!(vw > 0 && vh > 0) || path.length > 50000) return null;
  const known = new Map<string, number>(), busy = new Set<string>(), base: Record<string, number> = { left: vx, top: vy, right: vx + vw, bottom: vy + vh, width: vw, height: vh, logwidth: w * 26.458, logheight: h * 26.458, xstretch: 0, ystretch: 0, hasstroke: 1, hasfill: 1, pi: Math.PI };
  const name: Num = (k) => { if (k[0] === '$') return modifiers[Number(k.slice(1))] ?? 0; const n = k.replace(/^\?/, ''); if (k[0] !== '?' && n in base) return base[n]; const got = known.get(n); if (got !== undefined) return got; const s = sums.get(n); if (s === undefined || busy.has(n) || busy.size > 500) return 0; busy.add(n); const v = sum(s, name); busy.delete(n); known.set(n, v); return v; };
  const t = path.match(/[A-Z]|[?$]\w+|-?\d*\.?\d+(?:e[+-]?\d+)?|[a-z]+/gi) ?? [], X = (v: number) => Math.round((((v - vx) / vw) * w) * 100) / 100, Y = (v: number) => Math.round((((v - vy) / vh) * h) * 100) / 100, out: Outline[] = []; let cur: Outline = { d: '', fill: true, stroke: true }, x = 0, y = 0, i = 0;
  const isNum = () => i < t.length && !/^[A-Z]$/.test(t[i]), num = () => { const s = t[i++]; return s === undefined ? 0 : /^[-\d.]/.test(s) ? Number(s) : name(s); }, to = (c: string, a: number, b: number) => { cur.d += `${c}${X(a)} ${Y(b)} `; x = a; y = b; };
  /** Part of an oval, from one angle to another, in short straight steps. */
  const arc = (cx: number, cy: number, rx: number, ry: number, a: number, b: number, move: boolean) => { const n = Math.max(2, Math.ceil(Math.abs(b - a) / 0.1)); for (let k = 0; k <= n; k++) { const q = a + ((b - a) * k) / n; to(k || !move ? 'L' : 'M', cx + rx * Math.cos(q), cy + ry * Math.sin(q)); } };
  const angle = (px: number, py: number, cx: number, cy: number, rx: number, ry: number) => Math.atan2((py - cy) / (ry || 1), (px - cx) / (rx || 1)), RAD = Math.PI / 180;
  while (i < t.length) {
    const c = t[i++];
    switch (c) {
      case 'M': for (let first = true; isNum(); first = false) { const a = num(), b = num(); to(first ? 'M' : 'L', a, b); } break;
      case 'L': while (isNum()) { const a = num(), b = num(); to('L', a, b); } break;
      case 'C': while (isNum()) { const p = [num(), num(), num(), num()], a = num(), b = num(); cur.d += `C${X(p[0])} ${Y(p[1])} ${X(p[2])} ${Y(p[3])} ${X(a)} ${Y(b)} `; x = a; y = b; } break;
      case 'Q': while (isNum()) { const p = [num(), num()], a = num(), b = num(); cur.d += `Q${X(p[0])} ${Y(p[1])} ${X(a)} ${Y(b)} `; x = a; y = b; } break;
      case 'X': case 'Y': for (let flat = c === 'X'; isNum(); flat = !flat) { const a = num(), b = num(), k = 0.5523, x0 = x, y0 = y; cur.d += flat ? `C${X(x0 + (a - x0) * k)} ${Y(y0)} ${X(a)} ${Y(b - (b - y0) * k)} ${X(a)} ${Y(b)} ` : `C${X(x0)} ${Y(y0 + (b - y0) * k)} ${X(a - (a - x0) * k)} ${Y(b)} ${X(a)} ${Y(b)} `; x = a; y = b; } break;
      case 'T': case 'U': while (isNum()) { const cx = num(), cy = num(), rx = num(), ry = num(), a = num(), b = num(), whole = Math.abs(b - a) >= 359.9; arc(cx, cy, rx, ry, whole ? 0 : a * RAD, whole ? 2 * Math.PI : (b < a ? b + 360 : b) * RAD, c === 'U'); } break;
      case 'A': case 'B': case 'W': case 'V': while (isNum()) { const x1 = num(), y1 = num(), x2 = num(), y2 = num(), x3 = num(), y3 = num(), x4 = num(), y4 = num(), cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, rx = Math.abs(x2 - x1) / 2, ry = Math.abs(y2 - y1) / 2; if (!rx && !ry) continue; const a = angle(x3, y3, cx, cy, rx, ry); let b = angle(x4, y4, cx, cy, rx, ry); if (c === 'W' || c === 'V') { if (b <= a + 1e-9) b += 2 * Math.PI; } else if (b >= a - 1e-9) b -= 2 * Math.PI; arc(cx, cy, rx, ry, a, b, c === 'B' || c === 'V'); } break;
      case 'G': while (isNum()) { const rx = num(), ry = num(), a = num() * RAD, s = num() * RAD, cx = x - rx * Math.cos(a), cy = y - ry * Math.sin(a); arc(cx, cy, rx, ry, a, a + s, false); } break;
      case 'Z': cur.d += 'Z '; break; case 'F': cur.fill = false; break; case 'S': cur.stroke = false; break; case 'N': if (cur.d) out.push(cur); cur = { d: '', fill: true, stroke: true }; break;
      default: while (isNum()) i++;
    }
    if (cur.d.length > 200000) return null;
  }
  if (cur.d) out.push(cur); return out.length && out.every((o) => !/NaN|Infinity/.test(o.d)) ? out : null;
}
