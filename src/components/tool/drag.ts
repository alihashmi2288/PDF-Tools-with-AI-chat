/** Follows a pointer over an element, giving its place as fractions of the element from the top left. */
export const clamp = (v: number) => Math.min(1, Math.max(0, v));
export function follow(e: React.PointerEvent, el: HTMLElement, mv: (x: number, y: number) => void, done?: () => void) {
  e.preventDefault(); e.stopPropagation();
  const f = (ev: PointerEvent) => { const r = el.getBoundingClientRect(); mv(clamp((ev.clientX - r.left) / r.width), clamp((ev.clientY - r.top) / r.height)); };
  const up = () => { window.removeEventListener('pointermove', f); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); done?.(); };
  window.addEventListener('pointermove', f); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
}
