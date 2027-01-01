import { arr, askJson, doc, form, list, N, needText, route, S, str } from '@/lib/server/ai';

export const maxDuration = 120;
export const POST = route(async (body) => {
  const text = needText(body.text), revised = body.revised ? needText(body.revised) : '';
  const role = str(body.role, 100);
  const d = await askJson(`${doc(text, revised ? 'original' : 'contract')}${revised ? `\n\n${doc(revised, 'revised')}` : ''}

${revised ? 'Compare the revised contract with the original. Report changes that shift risk, money, deadlines, liability, ownership or the right to end the agreement. Ignore wording changes with no effect.' : 'Review this contract for clauses that could hurt the person signing it: liability, one-sided termination, penalties, automatic renewal, ownership of work, payment terms, indemnity.'}
Read it from the side of ${role || 'the person who received it'}. Quote the contract word for word in "quote"${revised ? ' (from the revised version) and "before" (from the original, or empty if the clause is new)' : ''}. Explain in plain language a non-lawyer understands. Only include real findings.
Reply with JSON: {"summary":"2 or 3 sentences","clauses":[{"title":"…","severity":"high"|"medium"|"low","page":3,"quote":"…",${revised ? '"before":"…",' : ''}"why":"…","ask":"wording or change to ask for"}],"fair":["points that are fair or in their favour"],"questions":["questions to put to a lawyer"]}`, form({ summary: S, clauses: list(form({ title: S, severity: S, page: N, quote: S, ...(revised && { before: S }), why: S, ask: S })), fair: list(S), questions: list(S) }), (d) => !!d.summary);
  const rank = { high: 0, medium: 1, low: 2 } as Record<string, number>;
  return {
    summary: str(d.summary),
    clauses: arr(d.clauses).map((c) => ({ title: str(c?.title, 200), severity: c?.severity in rank ? c.severity : 'medium', page: Number(c?.page) || 0, quote: str(c?.quote), before: revised ? str(c?.before) : '', why: str(c?.why), ask: str(c?.ask) })).sort((a, b) => rank[a.severity] - rank[b.severity]),
    fair: arr(d.fair).map((x) => str(x)).filter(Boolean), questions: arr(d.questions).map((x) => str(x)).filter(Boolean),
  };
});
