'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Square, X } from 'lucide-react';
import { explain, type UserError } from '@/lib/engine/basics';
import { AI_LIMIT, cutNote, post, textOf } from '@/lib/ai-client';
import { FileDrop } from '@/components/tool/FileDrop';
import { CopyButton, PageView, Problem, useFiles, usePdf, useWidth } from '@/components/tool/common';
import { Prose } from './Prose';

interface Msg { role: 'user' | 'assistant'; content: string }
interface Doc { file: File; text?: string; error?: UserError }
const START = { one: ['Summarize this in five points', 'What dates and deadlines are mentioned?', 'What do I need to do next?'], many: ['How do these documents differ?', 'Do any of them contradict each other?', 'Make a table comparing the key figures'] };

export function Chat({ many }: { many?: boolean }) {
  const [files, setFiles] = useFiles();
  const [docs, setDocs] = useState<Doc[]>([]), [at, setAt] = useState(0), [msgs, setMsgs] = useState<Msg[]>([]), [q, setQ] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<UserError | null>(null);
  const [tab, setTab] = useState<'chat' | 'doc'>('chat');
  const stop = useRef<AbortController | null>(null), end = useRef<HTMLDivElement>(null), pane = useRef<HTMLDivElement>(null), known = useRef(new Map<File, Doc>());

  useEffect(() => {
    let live = true;
    const show = () => live && setDocs(files.map((f) => known.current.get(f) ?? { file: f }));
    show();
    for (const f of files) if (!known.current.has(f)) {
      known.current.set(f, { file: f });
      textOf(f, Infinity).then((r) => known.current.set(f, { file: f, text: r.text })).catch((e) => known.current.set(f, { file: f, error: explain(e) })).finally(show);
    }
    return () => { live = false; };
  }, [files]);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [msgs]);

  const ready = docs.length > 0 && docs.every((d) => d.text !== undefined || d.error), usable = docs.filter((d) => d.text);
  const total = usable.reduce((s, d) => s + d.text!.length, 0), share = Math.min(1, AI_LIMIT / Math.max(1, total));

  const send = async (text: string) => {
    if (!text.trim() || busy || !usable.length) return;
    const next: Msg[] = [...msgs, { role: 'user', content: text.trim() }];
    setMsgs([...next, { role: 'assistant', content: '' }]); setQ(''); setError(null); setBusy(true);
    const ctl = (stop.current = new AbortController());
    try {
      const res = await post('/api/chat', { messages: next, documents: usable.map((d) => ({ name: d.file.name, text: d.text!.slice(0, Math.floor(d.text!.length * share)) })) }, ctl.signal);
      const read = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      let answer = '';
      for (;;) { const { done, value } = await read.read(); if (done) break; answer += value; setMsgs([...next, { role: 'assistant', content: answer }]); }
      if (!answer) throw new Error('empty');
    } catch (e) {
      if (ctl.signal.aborted) setMsgs((m) => (m.at(-1)?.content ? m : m.slice(0, -1)));
      else { setMsgs(msgs); setQ(text); setError(explain(e)); }
    } finally { if (stop.current === ctl) setBusy(false); }
  };
  const cite = useRef((page: number, name?: string) => { void page; void name; });
  useEffect(() => { cite.current = (page, name) => {
    const i = name ? docs.findIndex((d) => d.file.name === name) : at;
    if (i >= 0) setAt(i);
    setTab('doc');
    setTimeout(() => { const el = pane.current?.querySelector<HTMLElement>(`[data-page="${page - 1}"]`); if (el) pane.current!.scrollTo({ top: el.offsetTop - 8, behavior: 'smooth' }); }, i >= 0 && i !== at ? 900 : 60);
  }; });
  const [onCite] = useState(() => (p: number, n?: string) => cite.current(p, n));
  const reset = () => { stop.current?.abort(); setFiles([]); setMsgs([]); setError(null); setAt(0); setBusy(false); };

  if (!files.length) return <FileDrop exts={['pdf']} multiple={many} onFiles={(f) => { setMsgs([]); setFiles(f); }}><p className="max-w-[46ch] text-soft">The text of {many ? 'these documents' : 'this document'} is sent to Google Gemini to answer your questions. Mittenfold doesn’t store it.</p></FileDrop>;
  const shown = docs[Math.min(at, docs.length - 1)];
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {docs.map((d, i) => <span key={i} className={`sheet flex max-w-full items-center ${i === at ? '!border-blue' : ''}`}><button className="max-w-60 truncate px-3 py-2 font-medium" onClick={() => setAt(i)}>{d.file.name}</button>{many && <button className="btn btn-quiet btn-icon" aria-label={`Remove ${d.file.name}`} onClick={() => { setFiles(files.filter((_, k) => k !== i)); setAt(0); }}><X /></button>}</span>)}
        {many && <FileDrop compact exts={['pdf']} multiple label="Add PDFs" onFiles={(f) => setFiles([...files, ...f].slice(0, 20))} />}
        <button className="btn btn-sm btn-quiet ml-auto" onClick={reset}>Start over</button>
      </div>
      <div className="seg mb-3 lg:hidden">{(['chat', 'doc'] as const).map((t) => <label key={t}><input type="radio" name="tab" checked={tab === t} onChange={() => setTab(t)} /><span>{t === 'chat' ? 'Chat' : 'Document'}</span></label>)}</div>
      <div className="grid gap-4 lg:h-[calc(100dvh-15rem)] lg:min-h-[32rem] lg:grid-cols-2">
        <div ref={pane} tabIndex={0} aria-label="Document" className={`relative h-[70dvh] overflow-y-auto rounded-md border border-line bg-well p-2 lg:block lg:h-auto ${tab === 'doc' ? '' : 'hidden'}`}>{shown && <Pages file={shown.file} />}</div>
        <section aria-label="Chat" className={`sheet flex h-[70dvh] min-w-0 flex-col lg:flex lg:h-auto ${tab === 'chat' ? '' : 'hidden'}`}>
          <div className="flex-1 space-y-5 overflow-y-auto p-5" aria-live="polite" aria-busy={busy}>
            {docs.filter((d) => d.error).map((d, i) => <div key={i}><p className="mb-1 font-semibold">{d.file.name}</p><Problem error={d.error!} files={[d.file]} /></div>)}
            {!ready && <p className="text-soft">Reading the document</p>}
            {share < 1 && <p className="note">{cutNote(Math.floor(share * 100))}</p>}
            {ready && usable.length > 0 && !msgs.length && <div className="grid justify-items-start gap-2"><p className="mb-1 text-lg font-bold">Ask anything about {usable.length > 1 ? 'these documents' : 'this document'}</p>{START[many ? 'many' : 'one'].map((s) => <button key={s} className="btn h-auto text-left font-medium" onClick={() => send(s)}>{s}</button>)}</div>}
            {msgs.map((m, i) => m.role === 'user' ? <p key={i} dir="auto" className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-lg bg-blue-wash px-4 py-2.5">{m.content}</p>
              : <div key={i}>{m.content ? <><Prose text={m.content} onCite={onCite} />{(!busy || i < msgs.length - 1) && <div className="mt-2"><CopyButton text={m.content} label="Copy" /></div>}</> : <p className="animate-pulse text-soft">Reading and thinking</p>}</div>)}
            <Problem error={error} />
            <div ref={end} />
          </div>
          <form className="flex items-end gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); send(q); }}>
            <textarea aria-label="Your question" dir="auto" rows={Math.min(5, q.split('\n').length)} className="field !resize-none" placeholder="Ask a question" value={q} maxLength={8000} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(q); } }} />
            {busy ? <button type="button" className="btn btn-icon !min-h-11 !w-11 shrink-0" aria-label="Stop" onClick={() => { stop.current?.abort(); setBusy(false); }}><Square /></button> : <button className="btn btn-main btn-icon !min-h-11 !w-11 shrink-0" aria-label="Send" disabled={!q.trim() || !ready || !usable.length}><ArrowUp /></button>}
          </form>
        </section>
      </div>
      <p className="mt-3 text-sm text-soft">Answers come from Google Gemini and can be wrong. Click a yellow page number to check it in the document.</p>
    </div>
  );
}

function Pages({ file }: { file: File }) {
  const { pdf } = usePdf(file);
  const [ref, w] = useWidth<HTMLDivElement>();
  return <div ref={ref} className="grid gap-3">{pdf && w > 0 && Array.from({ length: pdf.numPages }, (_, i) => <PageView key={i} pdf={pdf} index={i} width={w} />)}</div>;
}
