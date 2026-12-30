'use client';
import { useEffect } from 'react';
import { CircleCheck, CircleHelp, Info, TriangleAlert } from 'lucide-react';
import type { Report, Signature } from '@/lib/engine/signatures';
import { FileDrop } from './FileDrop';
import { FileBar, Problem, Working, useFiles, useJob } from './common';

const s = (n: number) => (n === 1 ? '' : 's'), day = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }), moment = (d: Date) => d.toLocaleString(undefined, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
type Mark = 'ok' | 'bad' | 'unsure' | 'info';
const LOOK = { ok: [CircleCheck, 'text-good'], bad: [TriangleAlert, 'text-bad'], unsure: [CircleHelp, 'text-soft'], info: [Info, 'text-soft'] } as const;
/** One finding. The words carry the meaning; the mark only repeats it. */
function Row({ mark, title, children }: { mark: Mark; title: string; children?: React.ReactNode }) {
  const [Icon, colour] = LOOK[mark]; return <li data-mark={mark} className="flex gap-3"><Icon aria-hidden className={`mt-0.5 size-5 shrink-0 ${colour}`} /><div className="min-w-0"><p className="font-semibold">{title}</p>{children && <p className="text-soft">{children}</p>}</div></li>;
}

function One({ sig, n, all, pages }: { sig: Signature; n: number; all: Signature[]; pages?: number }) {
  const stamp = sig.kind === 'timestamp', word = stamp ? 'time stamp' : 'signature', when = sig.stamp?.ok === 'yes' && sig.stamp.time ? sig.stamp.time : sig.claimed, later = all.filter((x) => x !== sig && x.end > sig.end).length, seen = sig.matches !== 'unknown' || !!sig.from;
  const old = sig.to && when && when > sig.to, early = sig.from && when && when < sig.from, past = sig.to && new Date() > sig.to;
  const facts: [string, string | undefined][] = [
    ['Name', sig.signer], ['Organisation', sig.organisation !== sig.signer ? sig.organisation : undefined], ['Email', sig.email], ['Certificate issued by', sig.issuer],
    ['Certificate dates', sig.from && sig.to && `${day(sig.from)} to ${day(sig.to)}`], [stamp ? 'Stamped' : 'Signing time', sig.kind === 'timestamp' ? sig.stamp?.time && moment(sig.stamp.time) : sig.claimed ? moment(sig.claimed) : seen ? 'Not given' : undefined], ['Reason', sig.reason], ['Place', sig.place], ['Method', sig.method],
  ];
  return <section data-testid="signature" aria-label={`Signature ${n}`} className="grid gap-5 border-t border-line pt-6">
    <h3 className="text-xl [overflow-wrap:anywhere]">{all.length > 1 ? `${n}. ` : ''}{stamp ? 'Time stamp' : 'Signature'}{seen && <>: <bdi>{sig.signer}</bdi></>}</h3>
    <ul className="grid gap-4">
      {sig.content === 'same' ? <Row mark="ok" title="The signed content has not changed">The part of the file that was signed is exactly as it was.</Row>
        : sig.content === 'changed' ? <Row mark="bad" title="It has changed">{sig.why ?? 'The signed part of the file isn’t the same as when it was signed. Don’t rely on it.'}</Row>
        : <Row mark={sig.matches === 'no' ? 'bad' : 'unsure'} title={sig.matches === 'no' ? 'The signature itself is wrong' : 'This could not be checked'}>{sig.why} {sig.matches !== 'no' && 'That doesn’t mean it’s good or bad. Try Adobe Acrobat.'}</Row>}
      {sig.matches === 'yes' && <Row mark="ok" title={`The ${word} matches its certificate`} />}
      {sig.content === 'same' && (sig.after > 0
        ? <Row mark="bad" title="Content was added after signing">{later > 0 && `This includes ${later} later signature${s(later)} or time stamp${s(later)}. `}{sig.pagesThen && pages && sig.pagesThen !== pages ? `When it was signed it had ${sig.pagesThen} page${s(sig.pagesThen)}. Now it has ${pages}. ` : ''}The {word} doesn’t cover what was added. That could be another signature, a comment, or a change to what the pages show. Adobe Acrobat can show you the signed version.{sig.rule === 1 && ' The signer allowed no changes after signing.'}</Row>
        : <Row mark="ok" title="Nothing was added after signing">The {word} covers the whole file.</Row>)}
      {sig.content !== 'same' && sig.after > 0 && <Row mark="bad" title="Content was added after signing" />}
      {sig.weak && <Row mark="unsure" title="It uses an old, weak method (SHA-1)">Skilled people can fake files signed this way, so don’t rely on it for anything important.</Row>}
      <Row mark="unsure" title={stamp ? 'Who runs the time service: not confirmed by this tool' : 'Signer’s identity: not confirmed by this tool'}>{sig.selfSigned ? 'The signer made this certificate themself. Anyone can make one with any name on it.' : seen ? 'The name below is what the certificate says. We don’t check who stands behind it.' : ''}</Row>
      {(old || early || past) && <Row mark={old || early ? 'bad' : 'info'} title={old ? 'The certificate had expired before the signing time' : early ? 'The certificate wasn’t valid yet at the signing time' : 'The certificate has expired since'}>{!old && !early && (sig.stamp?.ok === 'yes' ? 'It was valid at the time in the time stamp.' : 'It was valid at the signing time given, but that time comes from the signer’s computer.')}</Row>}
      {!stamp && seen && (sig.stamp
        ? <Row mark={sig.stamp.ok === 'yes' ? 'ok' : sig.stamp.ok === 'no' ? 'bad' : 'unsure'} title={sig.stamp.ok === 'yes' ? 'It has a time stamp that fits this signature' : sig.stamp.ok === 'no' ? 'Its time stamp doesn’t fit this signature' : 'Its time stamp could not be checked'}>{sig.stamp.ok === 'yes' && sig.stamp.time ? `${moment(sig.stamp.time)}, from ${sig.stamp.by}. This tool doesn’t confirm who runs that service.` : sig.stamp.ok === 'no' ? 'Ignore the time it gives.' : ''}</Row>
        : sig.claimed && <Row mark="info" title="The signing time comes from the signer’s computer">It could be wrong, as there’s no time stamp from a time service.</Row>)}
      {sig.loose && <Row mark="unsure" title="It isn’t in the document’s own list of signatures">Someone may have removed it from the list, or the file was damaged. Other programs may not show it.</Row>}
    </ul>
    {seen && <dl className="grid gap-x-6 gap-y-2 bg-well p-4 sm:grid-cols-[max-content_minmax(0,1fr)]">{facts.map(([k, v]) => v && <div key={k} className="contents"><dt className="text-soft">{k}</dt><dd className="mb-1 [overflow-wrap:anywhere] sm:mb-0"><bdi>{v}</bdi></dd></div>)}</dl>}
  </section>;
}

export default function SignatureTool() {
  const [files, setFiles] = useFiles(), file = files[0], job = useJob<Report>(), { run, reset } = job;
  useEffect(() => { reset(); if (file) run(async (p) => (await import('@/lib/engine/signatures')).readSignatures(file, p)); }, [file, run, reset]);
  if (!file) return <FileDrop exts={['pdf']} onFiles={setFiles} />;
  if (job.error) return <div className="grid gap-4"><Problem error={job.error} files={files} /><FileDrop exts={['pdf']} onFiles={setFiles} /></div>;
  const r = job.result, list = r?.signatures ?? [], signed = list.filter((x) => x.kind === 'signature').length, stamps = list.length - signed;
  return <div><FileBar file={file} onReset={() => setFiles([])} />
    {!r ? <div className="sheet p-6"><Working at={job.at} label={job.label || 'Reading the file'} onCancel={() => setFiles([])} /></div> : <section data-testid="result" className="sheet lift grid gap-6 p-6 sm:p-8">
      <div className="grid gap-4"><h2 className="text-2xl">{list.length ? `This PDF has ${[signed && `${signed} digital signature${s(signed)}`, stamps && `${stamps} time stamp${s(stamps)}`].filter(Boolean).join(' and ')}` : 'This PDF has no digital signature'}</h2>
        {!list.length && <p>If you can see a signature on a page, it’s only a picture or typed text. Anyone could have put it there, and it can’t show whether the file was changed.</p>}
        {r.empty > 0 && <p>{r.empty === 1 ? 'There’s a place for a signature that' : `There are ${r.empty} places for signatures that`} nobody has signed{list.length ? ' yet' : ''}.</p>}
        {r.others > 0 && <p>It also holds something that looks like a signature for a different file, such as a signed PDF attached to this one. Save that file and check it by itself.</p>}
        {r.locked && list.length > 0 && <p>This PDF is locked, so a reason or place typed by the signer can’t be shown.</p>}
        {list.length > 0 && <p className="note">This does not check whether the certificate was cancelled or is on an official trust list. For legal use, also check it in Adobe Acrobat or with an official service.</p>}</div>
      {list.map((x, i) => <One key={i} sig={x} n={i + 1} all={list} pages={r.pages} />)}
    </section>}</div>;
}
