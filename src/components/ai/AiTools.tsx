'use client';
import { useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { UserError, baseName, pdfBlob, type Progress } from '@/lib/engine/basics';
import { HEAD, MOST, cents, manySheets, oneSheet, sums, type Invoice, type Line } from '@/lib/engine/invoices';
import { ask, cutNote, textOf } from '@/lib/ai-client';
import { FileDrop } from '@/components/tool/FileDrop';
import { CopyButton, FileBar, Problem, Working, download, useFiles, useJob } from '@/components/tool/common';

const Notice = () => <p className="max-w-[46ch] text-soft">The document’s text is sent to Google Gemini. Mittenfold doesn’t store it.</p>;
const Seg = <T extends string>({ name, label, value, set, options }: { name: string; label: string; value: T; set: (v: T) => void; options: [T, string][] }) => (
  <fieldset><legend className="mb-1.5 font-semibold">{label}</legend><div className="seg">{options.map(([v, n]) => <label key={v}><input type="radio" name={name} checked={value === v} onChange={() => set(v)} /><span>{n}</span></label>)}</div></fieldset>
);

// ---------------------------------------------------------------- translate
const LANGS = ['Arabic', 'Bengali', 'Chinese (Simplified)', 'Chinese (Traditional)', 'Dutch', 'English', 'French', 'German', 'Hebrew', 'Hindi', 'Indonesian', 'Italian', 'Japanese', 'Korean', 'Pashto', 'Persian', 'Polish', 'Portuguese', 'Punjabi', 'Russian', 'Sindhi', 'Spanish', 'Swedish', 'Thai', 'Turkish', 'Ukrainian', 'Urdu', 'Vietnamese'];
const RTL = new Set(['Arabic', 'Hebrew', 'Pashto', 'Persian', 'Urdu', 'Sindhi']);
interface Para { kind: string; original: string; translated: string }

/** Splits on line ends so every part of a long document is translated, not just the start. */
function chunks(text: string, size = 9000) {
  const out: string[] = []; let cur = '';
  for (const line of text.split('\n')) for (let s = line; ; s = s.slice(size)) {
    if (cur.length + Math.min(s.length, size) > size && cur.trim()) { out.push(cur); cur = ''; }
    cur += `${s.slice(0, size)}\n`;
    if (s.length <= size) break;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export function Translate() {
  const [files, setFiles] = useFiles(), file = files[0];
  const [lang, setLang] = useState('Urdu'), [both, setBoth] = useState(false);
  const job = useJob<{ paras: Para[]; lang: string }>(), save = useJob<true>();
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles}><Notice /></FileDrop>;
  const startOver = () => { job.reset(); save.reset(); setFiles([]); };
  const go = () => job.run(async (p) => {
    const { text } = await textOf(file, Infinity, p), parts = chunks(text), paras: Para[] = [];
    if (parts.length > 60) throw new UserError('This document is too long to translate in one go. Split it into parts of about 200 pages first.', { label: 'Split PDF', href: '/tools/split' });
    for (const [i, t] of parts.entries()) {
      p(0.3 + (0.7 * i) / parts.length, parts.length > 1 ? `Translating part ${i + 1} of ${parts.length}` : 'Translating');
      paras.push(...(await ask<{ paragraphs: Para[] }>('/api/ai/translate', { text: t, language: lang })).paragraphs);
    }
    return { paras, lang };
  });
  const r = job.result, dir = r && RTL.has(r.lang) ? 'rtl' : 'ltr', plain = r?.paras.map((x) => x.translated).join('\n\n') ?? '';
  const pdf = () => save.run(async (p) => {
    const { htmlToPdf } = await import('@/lib/engine/html');
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const html = `<div dir="${dir}">${r!.paras.map((x) => (x.kind === 'heading' ? `<h2>${esc(x.translated)}</h2>` : `<p>${x.kind === 'item' ? '• ' : ''}${esc(x.translated)}</p>`)).join('')}</div>`;
    download({ name: `${baseName(file.name)}-${r!.lang.toLowerCase().replace(/\W+/g, '-')}.pdf`, blob: pdfBlob(await htmlToPdf(html, { width: 595.28, height: 841.89, margin: 56 }, p)) });
    return true;
  });
  return (
    <div><FileBar file={file} onReset={startOver} />
      <div className="sheet mb-5 flex flex-wrap items-end gap-4 p-5">
        <label className="grid min-w-56 gap-1.5"><span className="font-semibold">Translate into</span><select className="field" value={lang} onChange={(e) => setLang(e.target.value)}>{LANGS.map((l) => <option key={l}>{l}</option>)}</select></label>
        {!job.busy && <button className="btn btn-main" onClick={go}>Translate</button>}
        {r && <><button className="btn" disabled={save.busy} onClick={pdf}><Download />{save.busy ? 'Making the PDF' : 'Download PDF'}</button><CopyButton text={plain} /><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={both} onChange={(e) => setBoth(e.target.checked)} />Show the original</label></>}
        {job.busy && <div className="min-w-60 flex-1"><Working at={job.at} label={job.label} onCancel={job.reset} /></div>}
      </div>
      <Problem error={job.error ?? save.error} files={files} />
      {r && <article className="sheet lift p-6 sm:p-10">{r.paras.map((x, i) => (
        <div key={i} className={both ? 'grid gap-4 border-b border-line py-3 md:grid-cols-2' : 'mb-4 max-w-[72ch] data-[r]:ml-auto'} data-r={!both && dir === 'rtl' ? '' : undefined}>
          {both && <p dir="auto" className="text-soft">{x.original}</p>}
          <p dir={dir} className={x.kind === 'heading' ? 'text-xl font-bold' : dir === 'rtl' ? 'text-lg leading-loose' : ''}>{x.kind === 'item' && '• '}{x.translated}</p>
        </div>))}</article>}
    </div>
  );
}

// ---------------------------------------------------------------- contract
interface Scan { summary: string; clauses: { title: string; severity: 'high' | 'medium' | 'low'; page: number; quote: string; before: string; why: string; ask: string }[]; fair: string[]; questions: string[]; cut: number }
const RISK = { high: ['High risk', 'bg-bad text-white dark:text-black'], medium: ['Worth raising', 'bg-mark text-[#14181f]'], low: ['Minor', 'bg-well'] } as const;

export function Contract() {
  const [files, setFiles] = useFiles();
  const [mode, setMode] = useState<'one' | 'two'>('one'), [role, setRole] = useState('');
  const job = useJob<Scan>(), r = job.result;
  const [a, b] = files, two = mode === 'two';
  const startOver = () => { job.reset(); setFiles([]); };
  const go = () => job.run(async (p) => {
    const max = two ? 195_000 : 390_000, x = await textOf(a, max, p), y = two ? await textOf(b, max, p) : null;
    p(0.4, 'Reading every clause');
    return { ...(await ask<Scan>('/api/ai/contract-scan', { text: x.text, revised: y?.text, role })), cut: Math.min(x.cut || 100, y?.cut || 100) % 100 };
  });
  const slot = (i: number, title: string) => <section key={i}><h2 className="mb-2 text-lg">{title}</h2>{files[i] ? <div className="sheet flex items-center gap-3 p-4"><span className="min-w-0 flex-1 truncate font-medium">{files[i].name}</span><button className="btn btn-sm" onClick={() => { const n = [...files]; delete n[i]; setFiles(n); }}>Change</button></div> : <FileDrop exts={['pdf']} onFiles={(f) => { const n = [...files]; n[i] = f[0]; setFiles(n); }}><Notice /></FileDrop>}</section>;
  if (r) return (
    <div className="grid gap-6">
      <div className="sheet lift p-6"><p className="text-lg">{r.summary}</p>{r.cut > 0 && <p className="note mt-4">{cutNote(r.cut)}</p>}
        <div className="mt-4 flex flex-wrap gap-2"><CopyButton label="Copy report" text={[r.summary, ...r.clauses.map((c) => `${RISK[c.severity][0]}: ${c.title}${c.page ? ` (page ${c.page})` : ''}\n“${c.quote}”\n${c.why}\nAsk for: ${c.ask}`), 'Questions for a lawyer:\n' + r.questions.map((q) => `- ${q}`).join('\n')].join('\n\n')} /><button className="btn btn-sm btn-quiet" onClick={startOver}>Start over</button></div></div>
      {r.clauses.length ? r.clauses.map((c, i) => (
        <article key={i} className="sheet grid gap-3 p-6">
          <div className="flex flex-wrap items-center gap-3"><h2 className="text-lg">{c.title}</h2><span className={`rounded-sm px-2 py-0.5 text-sm font-semibold ${RISK[c.severity][1]}`}>{RISK[c.severity][0]}</span>{c.page > 0 && <span className="text-soft">page {c.page}</span>}</div>
          {c.before && <blockquote className="border-l-4 border-line pl-4 text-soft"><span className="font-semibold">Before: </span>{c.before}</blockquote>}
          {c.quote && <blockquote className="border-l-4 border-mark pl-4">{c.before && <span className="font-semibold">Now: </span>}{c.quote}</blockquote>}
          <p>{c.why}</p>{c.ask && <p><span className="font-semibold">Ask for: </span>{c.ask}</p>}
        </article>)) : <p className="sheet p-6">Nothing stood out as risky.</p>}
      <div className="grid gap-6 md:grid-cols-2">{([['Fair or in your favour', r.fair], ['Questions for a lawyer', r.questions]] as const).map(([t, l]) => l.length > 0 && <section key={t} className="sheet p-6"><h2 className="mb-3 text-lg">{t}</h2><ul className="list-disc space-y-1.5 pl-5">{l.map((x, i) => <li key={i}>{x}</li>)}</ul></section>)}</div>
      <p className="note">This is a quick first read by an AI, not legal advice. It can miss things. Have a lawyer check anything that matters.</p>
    </div>
  );
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid content-start gap-6">{slot(0, two ? 'Original contract' : 'Contract')}{two && slot(1, 'Revised contract')}</div>
      <div className="sheet grid content-start gap-5 self-start p-5">
        <Seg name="cm" label="What to check" value={mode} set={setMode} options={[['one', 'One contract'], ['two', 'What changed']]} />
        <label className="grid gap-1.5"><span className="font-semibold">Which side are you on?</span><input className="field" placeholder="For example, the tenant" value={role} maxLength={100} onChange={(e) => setRole(e.target.value)} /></label>
        <Problem error={job.error} files={files} />
        {job.busy ? <Working at={job.at} label={job.label} onCancel={job.reset} /> : <button className="btn btn-main min-h-12" disabled={!a || (two && !b)} onClick={go}>Check contract</button>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- invoice
/** One invoice's details, every one of them open to correction. */
function InvoiceForm({ inv, setInv }: { inv: Invoice; setInv: (v: Invoice) => void }) {
  const { sum, expect, off } = sums(inv);
  const setItem = (i: number, p: Partial<Line>) => setInv({ ...inv, items: inv.items.map((x, k) => { if (k !== i) return x; const n = { ...x, ...p }; return 'total' in p ? n : 'description' in p ? n : { ...n, total: cents(n.quantity * n.unitPrice) }; }) });
  const amount = (v: number, set: (n: number) => void, label: string) => <input type="number" step="any" aria-label={label} className="field !min-h-10 text-right tabular-nums" value={v} onChange={(e) => set(Number(e.target.value))} />;
  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{HEAD.map(([k, l]) => <label key={k} className="grid gap-1"><span className="font-semibold">{l}</span><input dir="auto" className="field" value={inv[k] as string} onChange={(e) => setInv({ ...inv, [k]: e.target.value })} /></label>)}</div>
      <div className="overflow-x-auto"><table className="w-full min-w-[40rem]"><thead><tr className="text-left"><th className="py-2">Description</th><th className="w-28 px-2">Quantity</th><th className="w-36 px-2">Unit price</th><th className="w-36 px-2">Total</th><th className="w-12"><span className="sr-only">Remove</span></th></tr></thead>
        <tbody>{inv.items.map((it, i) => <tr key={i}><td className="py-1"><input dir="auto" aria-label="Description" className="field !min-h-10" value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} /></td><td className="px-2">{amount(it.quantity, (quantity) => setItem(i, { quantity }), 'Quantity')}</td><td className="px-2">{amount(it.unitPrice, (unitPrice) => setItem(i, { unitPrice }), 'Unit price')}</td><td className="px-2">{amount(it.total, (total) => setItem(i, { total }), 'Total')}</td><td><button className="btn btn-quiet btn-icon" aria-label={`Remove ${it.description || 'line'}`} onClick={() => setInv({ ...inv, items: inv.items.filter((_, k) => k !== i) })}><Trash2 /></button></td></tr>)}</tbody></table>
        <button className="btn btn-sm mt-2" onClick={() => setInv({ ...inv, items: [...inv.items, { description: '', quantity: 1, unitPrice: 0, total: 0 }] })}><Plus />Add a line</button></div>
      <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_9rem] items-center gap-2"><dt>Lines add up to</dt><dd className="pr-3 text-right tabular-nums">{sum.toFixed(2)}</dd>{([['discount', 'Discount'], ['shipping', 'Shipping'], ['tax', 'Tax'], ['total', 'Total']] as const).map(([k, l]) => <div key={k} className="contents"><dt className={k === 'total' ? 'font-bold' : ''}>{l}</dt><dd>{amount(inv[k], (v) => setInv({ ...inv, [k]: v }), l)}</dd></div>)}</dl>
      {off && <p className="note">These lines come to {expect.toFixed(2)}, but the total says {inv.total.toFixed(2)}. Check for a misread number, or tax already included in the prices. <button className="font-semibold underline" onClick={() => setInv({ ...inv, total: expect })}>Use {expect.toFixed(2)}</button></p>}
    </div>
  );
}

interface Read { file: File; inv?: Invoice; error?: UserError; cut: number }
export function Invoices() {
  const [all, setFiles] = useFiles(), files = all.slice(0, MOST), n = files.length, many = n > 1;
  const [list, setList] = useState<Read[]>([]), [at, setAt] = useState(0), [seen, setSeen] = useState<Set<number>>(new Set([0]));
  const job = useJob<true>(), again = useJob<true>();
  const startOver = () => { job.reset(); again.reset(); setList([]); setAt(0); setSeen(new Set([0])); setFiles([]); };
  const read = async (file: File, p: Progress, name: string): Promise<Read> => {
    const { text, cut } = await textOf(file, 390_000, p);
    p(0.4, name); // stops here when cancelled, before anything is sent
    return { file, inv: await ask<Invoice>('/api/ai/extract-invoice', { text }), cut };
  };
  const go = () => job.run(async (p) => {
    const out: Read[] = [];
    for (const [i, file] of files.entries()) {
      // One that can't be read doesn't stop the others. It's shown with the reason.
      try { out.push(await read(file, (v, l) => p((i + v) / n, many ? `Invoice ${i + 1} of ${n}` : l), 'Reading the invoice')); }
      catch (e) { if (!many || !(e instanceof UserError)) throw e; out.push({ file, error: e, cut: 0 }); }
    }
    setList(out); return true;
  });
  const extra = all.length > MOST && <p className="note">You can read {MOST} invoices at a time. The first {MOST} are here, and the other {all.length - MOST} were left out.</p>;
  if (!n) return <FileDrop exts={['pdf']} multiple onFiles={setFiles}><Notice /></FileDrop>;
  if (!list.length) return (
    <div className="grid max-w-xl grid-cols-1 gap-4">
      {many ? <div className="flex items-center justify-between gap-3"><h2 className="text-xl">{n} invoices</h2><button className="btn btn-sm btn-quiet" onClick={startOver}>Start over</button></div> : <FileBar file={files[0]} onReset={startOver} />}
      {extra}
      {many && !job.busy && <ul className="divide-y divide-line border-y border-line">{files.map((f, i) => <li key={i} className="flex items-center gap-3 py-1"><span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span><button className="btn btn-quiet btn-icon" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, k) => k !== i))}><Trash2 /></button></li>)}</ul>}
      {!job.busy && n < MOST && <FileDrop compact exts={['pdf']} multiple onFiles={(f) => { job.reset(); setFiles([...files, ...f]); }} />}
      <p className="note">The text of {many ? `these ${n} invoices` : 'this 1 invoice'} will be sent to Google Gemini. Mittenfold doesn’t store it.</p>
      <Problem error={job.error} files={files} />
      {job.busy ? <Working at={job.at} label={job.label} onCancel={job.reset} /> : <button className="btn btn-main min-h-12 justify-self-start" onClick={go}>{many ? `Read ${n} invoices` : 'Read this invoice'}</button>}
    </div>
  );
  const cur = list[at], open = (i: number) => { again.reset(); setAt(i); setSeen((s) => new Set(s).add(i)); };
  const state = (r: Read, i: number) => (!r.inv ? 'Not read' : sums(r.inv).off ? 'Total doesn’t match' : seen.has(i) ? 'Opened' : 'Not opened yet');
  const unread = list.filter((r) => !r.inv).length, unseen = list.filter((r, i) => r.inv && !seen.has(i)).length;
  const put = (r: Read) => setList((l) => l.map((x) => (x.file === r.file ? r : x)));
  const save = async (type: 'xlsx' | 'csv') => download(many ? await manySheets(list.map((r) => ({ name: r.file.name, inv: r.inv }))) : await oneSheet(cur.inv!, baseName(cur.file.name), type));
  return (
    <div className="grid grid-cols-1 gap-4">
      {many ? <div className="flex items-center justify-between gap-3"><h2 className="text-xl">{n} invoices</h2><button className="btn btn-sm btn-quiet" onClick={startOver}>Start over</button></div> : <FileBar file={cur.file} onReset={startOver} />}
      {extra}
      {many && <nav aria-label="Invoices"><ol className="sheet max-h-72 divide-y divide-line overflow-y-auto">{list.map((r, i) => (
        <li key={i}><button className={`flex w-full items-baseline gap-3 px-4 py-2.5 text-start ${i === at ? 'bg-well font-semibold' : ''}`} aria-current={i === at || undefined} onClick={() => open(i)}>
          <span className="tabular-nums text-soft">{i + 1}</span><span className="min-w-0 flex-1 truncate">{r.inv?.vendor || r.file.name}</span><span className={`shrink-0 text-sm ${!r.inv || sums(r.inv).off ? 'font-semibold text-bad' : 'text-soft'}`}>{state(r, i)}</span></button></li>))}</ol></nav>}
      <div className="sheet lift grid grid-cols-1 gap-6 p-5 sm:p-8" data-testid="invoice">
        {many && <div className="flex flex-wrap items-center gap-3"><h3 className="min-w-0 flex-1 truncate text-lg">{at + 1}. {cur.file.name}</h3><button className="btn btn-sm" disabled={!at} onClick={() => open(at - 1)}>Previous</button><button className="btn btn-sm" disabled={at === n - 1} onClick={() => open(at + 1)}>Next</button></div>}
        {cur.cut > 0 && <p className="note">{cutNote(cur.cut)}</p>}
        {cur.inv ? <InvoiceForm key={at} inv={cur.inv} setInv={(inv) => put({ ...cur, inv })} /> : <div className="grid justify-items-start gap-3"><Problem error={again.error ?? cur.error!} files={[cur.file]} />
          {again.busy ? <Working at={again.at} label={again.label} onCancel={again.reset} /> : <button className="btn" onClick={() => again.run(async (p) => { put(await read(cur.file, p, 'Reading the invoice')); return true; })}>Try this one again</button>}</div>}
      </div>
      {many && (unseen > 0 || unread > 0) && <p className="note">{[unseen > 0 && `You haven’t opened ${unseen} of these yet, so check ${unseen === 1 ? 'it' : 'them'} before you use the numbers.`, unread > 0 && `${unread} couldn’t be read. ${unread === 1 ? 'It’s' : 'They’re'} listed in the summary without amounts.`].filter(Boolean).join(' ')}</p>}
      <div className="flex flex-wrap gap-3"><button className="btn btn-main min-h-12" disabled={unread === n} onClick={() => save('xlsx')}><Download />Download Excel</button>{!many && <button className="btn min-h-12" onClick={() => save('csv')}><Download />Download CSV</button>}</div>
      <p className="text-soft">{many ? 'The Excel file has a summary sheet and a sheet with every item. ' : ''}Check the numbers against the original before you use them.</p>
    </div>
  );
}

// ---------------------------------------------------------------- study
interface Study { title: string; cards: { front: string; back: string }[]; quiz: { question: string; options: string[]; answer: number; why: string }[]; points: string[]; cut: number }
export function StudyTool() {
  const [files, setFiles] = useFiles(), file = files[0];
  const [level, setLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('intermediate'), [count, setCount] = useState('12'), [tab, setTab] = useState<'cards' | 'quiz' | 'points'>('cards');
  const [at, setAt] = useState(0), [flip, setFlip] = useState(false), [picked, setPicked] = useState<Record<number, number>>({});
  const job = useJob<Study>(), r = job.result;
  const startOver = () => { job.reset(); setFiles([]); };
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles}><Notice /></FileDrop>;
  const go = () => { setAt(0); setFlip(false); setPicked({}); job.run(async (p) => { const { text, cut } = await textOf(file, 390_000, p); p(0.4, 'Writing cards and questions'); return { ...(await ask<Study>('/api/ai/study', { text, level, count: Number(count) })), cut }; }); };
  if (!r) return (
    <div className="max-w-xl"><FileBar file={file} onReset={startOver} /><div className="sheet grid gap-5 p-5">
      <Seg name="lv" label="Level" value={level} set={setLevel} options={[['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']]} />
      <Seg name="ct" label="Flashcards" value={count} set={setCount} options={[['8', '8'], ['12', '12'], ['20', '20'], ['30', '30']]} />
      <Problem error={job.error} files={files} />{job.busy ? <Working at={job.at} label={job.label} onCancel={job.reset} /> : <button className="btn btn-main min-h-12" onClick={go}>Make study material</button>}
    </div></div>
  );
  const card = r.cards[at], right = r.quiz.filter((q, i) => picked[i] === q.answer).length, clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ');
  const go2 = (d: number) => { setAt((at + d + r.cards.length) % r.cards.length); setFlip(false); };
  return (
    <div><FileBar file={file} onReset={startOver}><button className="btn btn-sm" onClick={job.reset}>Make a new set</button></FileBar>
      {r.cut > 0 && <p className="note mb-4">{cutNote(r.cut)}</p>}
      <div className="mb-5 max-w-md"><Seg name="tb" label={r.title || 'Study set'} value={tab} set={setTab} options={[['cards', 'Flashcards'], ['quiz', 'Quiz'], ['points', 'Key points']]} /></div>
      {tab === 'cards' && card && <div className="grid max-w-2xl gap-4">
        <button className="sheet lift grid min-h-72 place-items-center p-8 text-center" onClick={() => setFlip(!flip)} onKeyDown={(e) => { if (e.key === 'ArrowRight') go2(1); if (e.key === 'ArrowLeft') go2(-1); }}><span aria-live="polite" dir="auto" className={flip ? 'text-xl' : 'text-2xl font-bold'}>{flip ? card.back : card.front}</span></button>
        <div className="flex flex-wrap items-center gap-3"><button className="btn" onClick={() => go2(-1)}>Previous</button><button className="btn btn-main" onClick={() => setFlip(!flip)}>{flip ? 'Show question' : 'Show answer'}</button><button className="btn" onClick={() => go2(1)}>Next</button><span className="tabular-nums text-soft">{at + 1} of {r.cards.length}</span>
          <button className="btn btn-sm ml-auto" onClick={() => download({ name: `${baseName(file.name)}-anki.txt`, blob: new Blob([r.cards.map((c) => `${clean(c.front)}\t${clean(c.back)}`).join('\n')], { type: 'text/plain;charset=utf-8' }) })}><Download />For Anki</button></div>
      </div>}
      {tab === 'quiz' && <div className="grid max-w-3xl gap-5">{r.quiz.map((q, i) => { const done = picked[i] !== undefined; return (
        <fieldset key={i} className="sheet p-5"><legend className="float-left mb-3 w-full font-bold" dir="auto">{i + 1}. {q.question}</legend><div className="clear-both grid gap-2">{q.options.map((o, k) => <button key={k} dir="auto" disabled={done} className={`rounded-md border px-4 py-2.5 text-start ${done && k === q.answer ? 'border-good font-semibold text-good' : done && k === picked[i] ? 'border-bad text-bad' : 'border-line-strong enabled:hover:bg-well'}`} onClick={() => setPicked({ ...picked, [i]: k })}>{o}{done && k === q.answer && ' (correct)'}{done && k === picked[i] && k !== q.answer && ' (your answer)'}</button>)}</div>{done && <p className="mt-3" dir="auto">{q.why}</p>}</fieldset>); })}
        <p role="status" className="text-lg font-bold">{Object.keys(picked).length === r.quiz.length ? `You got ${right} of ${r.quiz.length}.` : `${Object.keys(picked).length} of ${r.quiz.length} answered`}</p></div>}
      {tab === 'points' && <div className="sheet max-w-3xl p-6"><ul className="list-disc space-y-2.5 pl-5">{r.points.map((p, i) => <li key={i} dir="auto">{p}</li>)}</ul><div className="mt-4"><CopyButton text={r.points.map((p) => `- ${p}`).join('\n')} /></div></div>}
    </div>
  );
}
