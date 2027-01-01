import { UserError, type Progress } from './engine/core';

export const AI_LIMIT = 400_000;

/** The document's text with page markers. Long ones are cut, and the caller is told so it can say it. */
export async function textOf(file: File, max = AI_LIMIT, progress?: Progress) {
  const { plainText } = await import('./engine/layout');
  const text = await plainText(file, (v) => progress?.(v * 0.3, 'Reading the document'));
  return { text: text.slice(0, max), cut: text.length > max ? Math.round((max / text.length) * 100) : 0 };
}

export async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try { res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }); }
  catch (e) { if ((e as Error).name === 'AbortError') throw e; throw new UserError('Couldn’t reach the AI. Check your connection and try again.'); }
  if (!res.ok) throw Object.assign(new UserError((await res.json().catch(() => null))?.error ?? 'The AI didn’t answer. Try again in a moment.'), { pause: res.status === 429 ? Math.min(70, Number(res.headers.get('retry-after')) || 0) : 0 });
  return res;
}
/** Asks for an answer in a set form. Told to slow down, it waits as long as it was asked to and carries on, so a long document isn't lost halfway. `p` shows the wait and stops it when cancelled. */
export async function ask<T>(path: string, body: unknown, p: Progress, at: number): Promise<T> {
  for (let go = 0; ; go++) {
    try { return await (await post(path, body)).json(); } catch (e) {
      const pause = (e as { pause?: number }).pause; if (!pause || go === 3) throw e;
      for (let s = pause; s > 0; s--) { p(at, `The AI needs a short pause. Carrying on in ${s} second${s === 1 ? '' : 's'}`); await new Promise((ok) => setTimeout(ok, 1000)); }
      p(at, 'Carrying on');
    }
  }
}
export const cutNote = (pct: number) => `This document is very long, so the AI read only the first ${pct}% of it. Split it to cover the rest.`;
