import { MAX_CHARS, arr, askStream, doc, refuse, route, str } from '@/lib/server/ai';

export const maxDuration = 120;
export const POST = route(async (body) => {
  const messages = arr(body.messages).slice(-12).map((m) => ({ role: m?.role === 'assistant' ? 'Assistant' : 'User', content: str(m?.content, 8000) }));
  if (!messages.at(-1)?.content.trim()) refuse('Type a question first.');
  const docs = arr(body.documents).slice(0, 20).map((d) => ({ name: str(d?.name, 200) || 'document', text: str(d?.text, MAX_CHARS) }));
  if (!docs.some((d) => d.text.trim())) refuse('Add a PDF first.');
  if (docs.reduce((s, d) => s + d.text.length, 0) > MAX_CHARS + 1000) refuse('These documents are too long to send at once. Remove one, or split it.', 413);
  const many = docs.length > 1;
  const stream = await askStream(`${docs.map((d) => doc(d.text, d.name)).join('\n\n')}

Answer the user's last message about the ${many ? 'documents' : 'document'} above, in the language they wrote it in. Be direct and brief: lead with the answer. Use Markdown lists or tables only when they help.
Page starts are marked as [Page n]. After each fact, cite where it is, exactly like ${many ? '[exact file name, p. 3]' : '[p. 3]'}.${many ? ' Where documents disagree, say so and show both.' : ''}

${messages.map((m) => `${m.role}: ${m.content}`).join('\n\n')}`);
  const enc = new TextEncoder();
  // Wait for the first words before answering, so failures still arrive as proper errors.
  const it = stream[Symbol.asyncIterator](), first = await it.next();
  return new Response(new ReadableStream({
    async start(c) {
      try {
        for (let r = first; !r.done; r = await it.next()) c.enqueue(enc.encode(r.value.text()));
      } catch { c.enqueue(enc.encode('\n\n*The answer was cut off. Ask again to get the rest.*')); }
      c.close();
    },
  }), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
});
