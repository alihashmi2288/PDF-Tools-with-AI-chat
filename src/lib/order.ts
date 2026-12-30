import type { FieldBox } from './engine/makeform';

/** Left to right, line by line; the same way round as the page is read. */
export function readingOrder(boxes: FieldBox[]): FieldBox[] {
  const out: FieldBox[] = [];
  for (const page of [...new Set(boxes.map((b) => b.page))].sort((a, b) => a - b)) {
    const rest = boxes.filter((b) => b.page === page).sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
    while (rest.length) {
      const top = rest[0], mid = top.y + top.h / 2, line = rest.filter((b) => Math.abs(b.y + b.h / 2 - mid) <= Math.max(6, Math.min(b.h, top.h) * 0.5));
      out.push(...line.sort((a, b) => a.x - b.x));
      for (const b of line) rest.splice(rest.indexOf(b), 1);
    }
  }
  return out;
}
