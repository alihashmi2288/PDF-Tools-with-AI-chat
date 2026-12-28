import { arr, askJson, doc, form, list, needText, refuse, route, S, str } from '@/lib/server/ai';

export const maxDuration = 120;
export const POST = route(async (body) => {
  const text = needText(body.text), language = str(body.language, 40);
  if (text.length > 20_000) refuse('That section is too long to translate in one go.', 413);
  if (!/^[\p{L} ()-]{2,40}$/u.test(language)) refuse('Choose a language to translate into.');
  const d = await askJson(`${doc(text)}

Translate the document into ${language}. Keep every paragraph, heading, list item, number, name and unit, in the original order; leave nothing out and add nothing. Join lines that were only broken by the page width. Leave out [Page n] markers.
Reply with JSON: {"paragraphs":[{"kind":"heading"|"text"|"item","original":"…","translated":"…"}]}`, form({ paragraphs: list(form({ kind: S, original: S, translated: S })) }), (d) => arr(d.paragraphs).some((p) => p?.translated));
  const paragraphs = arr(d.paragraphs).map((p) => ({ kind: ['heading', 'item'].includes(p?.kind) ? p.kind : 'text', original: str(p?.original, 20_000), translated: str(p?.translated, 20_000) })).filter((p) => p.translated);
  if (!paragraphs.length) refuse('The translation came back empty. Try again.', 502);
  return { paragraphs };
});
