import { arr, askJson, doc, form, list, N, needText, refuse, route, S, str } from '@/lib/server/ai';

export const maxDuration = 120;
export const POST = route(async (body) => {
  const count = Math.min(40, Math.max(5, Number(body.count) || 12)), level = ['beginner', 'intermediate', 'advanced'].includes(body.level) ? body.level : 'intermediate';
  const d = await askJson(`${doc(needText(body.text), 'study material')}

Make revision material from the document for a student at ${level} level, in the document's own language, covering the whole document rather than just its start.
- ${count} flashcards: one idea each, short answers.
- ${Math.min(10, Math.ceil(count / 2))} multiple-choice questions: 4 options, one clearly right, wrong options plausible, a one-sentence explanation.
- 5 to 8 key points.
Reply with JSON: {"title":"…","cards":[{"front":"…","back":"…"}],"quiz":[{"question":"…","options":["…","…","…","…"],"answer":0,"why":"…"}],"points":["…"]}`, form({ title: S, cards: list(form({ front: S, back: S })), quiz: list(form({ question: S, options: list(S), answer: N, why: S })), points: list(S) }));
  const cards = arr(d.cards).map((c) => ({ front: str(c?.front), back: str(c?.back) })).filter((c) => c.front && c.back);
  const quiz = arr(d.quiz).map((q) => ({ question: str(q?.question), options: arr(q?.options).map((o) => str(o, 500)).slice(0, 6), answer: Number(q?.answer), why: str(q?.why) })).filter((q) => q.question && q.options.length > 1 && q.options[q.answer] !== undefined);
  if (!cards.length && !quiz.length) refuse('Nothing to study was found in this document. Try one with more text.', 422);
  return { title: str(d.title, 200), cards, quiz, points: arr(d.points).map((p) => str(p)).filter(Boolean) };
});
