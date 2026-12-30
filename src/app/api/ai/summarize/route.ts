import { arr, askJson, doc, form, list, N, needText, refuse, route, S, str } from '@/lib/server/ai';
import { toolBySlug } from '@/lib/tools';

export const maxDuration = 120;

const FACT = form({ text: S, page: N, quote: S }), PICK = form({ text: S, from: N });
const KEYS = ['points', 'dates', 'actions'] as const;
const SIZE = { short: { points: 'exactly 5', dates: 'up to 5', actions: 'up to 4', most: 5 }, medium: { points: '8 to 12', dates: 'up to 10', actions: 'up to 8', most: 12 }, long: { points: '18 to 25', dates: 'up to 20', actions: 'up to 15', most: 25 } } as const;

export const POST = route(async (body) => {
  if (!toolBySlug('summarize-pdf')) refuse('This tool isn’t available yet.', 404);
  const size = SIZE[body.length as keyof typeof SIZE] ?? SIZE.medium;
  const said = typeof body.language === 'string' && /^[\p{L} ()]{2,40}$/u.test(body.language) ? body.language : '', language = said ? `in ${said}` : 'in the document’s own main language';
  const kinds = `- points: ${size.points} main points, the most important ones, covering all of it rather than just the start. One or two plain sentences each.
- dates: ${size.dates} important dates, deadlines and amounts of money, each with what it is for.
- actions: ${size.actions} decisions that were made and things somebody has to do, with who and by when if it says so.
Leave dates or actions as an empty list if there are none. Don’t say the same thing twice.`;

  if (Array.isArray(body.parts)) { // putting the parts of a long document together
    const all = body.parts.flatMap((p: any) => KEYS.flatMap((k) => arr(p?.[k]).map((f) => ({ kind: k, text: str(f?.text, 1200), page: Math.round(Number(f?.page)) || 0 })))).filter((f: { text: string }) => f.text);
    if (!all.length) refuse('Nothing to summarize was found.', 422);
    const text = needText(`${arr(body.parts).map((p, i) => `Part ${i + 1}: ${str(p?.overview)}`).join('\n')}\n\n${all.map((f: { kind: string; text: string; page: number }, i: number) => `[${i + 1}] (${f.kind}, page ${f.page}) ${f.text}`).join('\n')}`);
    const d = await askJson(`${doc(text, 'notes on one long document')}

These are notes made from the parts of one document, in order. Write one summary of the whole document, ${language}.
- overview: one sentence saying what the document is and what matters most in it.
${kinds}
For each item, "from" is the number in square brackets of the note it rests on most. Use only what the notes say.`, form({ overview: S, points: list(PICK), dates: list(PICK), actions: list(PICK) }), (x) => !!str(x.overview).trim() && arr(x.points).length > 0);
    // Each item keeps the place of the note it came from, so a page number can't be made up at this step.
    const pick = (v: unknown) => arr(v).map((x) => ({ text: str(x?.text, 1200).trim(), from: Math.round(Number(x?.from)) - 1 })).filter((x) => x.text && all[x.from]).slice(0, size.most);
    return { overview: str(d.overview, 800).trim(), points: pick(d.points), dates: pick(d.dates), actions: pick(d.actions) };
  }

  const pages = arr(body.pages).map((p) => ({ page: Math.round(Number(p?.page)) || 0, text: typeof p?.text === 'string' ? (p.text as string) : '' })).filter((p) => p.page > 0 && p.text.trim());
  needText(pages.map((p) => p.text).join('\n'));
  const known = new Set(pages.map((p) => p.page));
  const d = await askJson(`${pages.map((p) => doc(p.text, `page ${p.page}`)).join('\n')}

Summarize these pages of one document, ${language}.
- overview: one sentence saying what this is and what matters most in it.
${kinds}
For each item, "page" is the number of the page it comes from, and "quote" is 5 to 12 words copied exactly, in the original language, from that page to show where it is.`, form({ overview: S, points: list(FACT), dates: list(FACT), actions: list(FACT) }), (x) => !!str(x.overview).trim() && arr(x.points).length > 0);
  const facts = (v: unknown) => arr(v).map((f) => ({ text: str(f?.text, 1200).trim(), page: known.has(Math.round(Number(f?.page))) ? Math.round(Number(f.page)) : 0, quote: str(f?.quote, 300).trim() })).filter((f) => f.text).slice(0, size.most);
  return { overview: str(d.overview, 800).trim(), points: facts(d.points), dates: facts(d.dates), actions: facts(d.actions) };
});
