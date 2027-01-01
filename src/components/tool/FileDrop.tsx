'use client';
import { useEffect, useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import { extOf } from '@/lib/tools';

export function FileDrop({ exts, multiple, onFiles, label, kinds: named, compact, slim, children }: {
  exts: string[]; multiple?: boolean; onFiles: (f: File[]) => void; label?: string; kinds?: string; compact?: boolean; children?: React.ReactNode;
  /** A low box for the home page. Files can then be dropped anywhere on the page. */
  slim?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false), [problem, setProblem] = useState('');
  const kinds = named ?? exts.map((e) => e.toUpperCase()).filter((e) => !['JPEG', 'HTM', 'MARKDOWN', 'LOG'].includes(e)).join(', ').replace(/, ([^,]*)$/, ' or $1');

  const add = (list: FileList | File[] | null) => {
    const all = [...(list ?? [])];
    if (!all.length) return;
    const ok = all.filter((f) => exts.includes(extOf(f.name)) || (exts.includes('pdf') && f.type === 'application/pdf'));
    const empty = ok.filter((f) => !f.size), use = ok.filter((f) => f.size);
    const bad = all.filter((f) => !ok.includes(f));
    setProblem(
      bad.length && exts.includes('eml') && bad.some((f) => extOf(f.name) === 'msg') ? 'MSG files can’t be opened here. In the new Outlook or Outlook on the web, open the email, choose Save as or Download, then EML. Classic Outlook can’t save EML files.'
      : bad.length ? `${bad.length === 1 ? `“${bad[0].name}” isn’t` : `${bad.length} files aren’t`} a type this tool opens. It takes ${kinds}.`
      : empty.length ? `“${empty[0].name}” is empty.`
      : !multiple && use.length > 1 ? 'This tool works on one file at a time, so only the first was added.' : '');
    if (use.length) onFiles(multiple ? use : use.slice(0, 1));
  };
  const pdf = exts.includes('pdf');
  // Fetch the PDF engine as soon as the person does anything, so the file opens at once without slowing the page's own start.
  useEffect(() => {
    if (!pdf || compact) return;
    const on = ['pointermove', 'pointerdown', 'keydown', 'dragenter'] as const;
    const stop = () => on.forEach((e) => window.removeEventListener(e, start));
    const start = () => { stop(); import('@/lib/engine/pdfjs').then((m) => m.getPdfjs()).catch(() => {}); import('@/lib/engine/core').catch(() => {}); fetch('/vendor/pdfjs/pdf.worker.min.mjs').catch(() => {}); };
    on.forEach((e) => window.addEventListener(e, start, { passive: true }));
    return stop;
  }, [pdf, compact]);
  const addRef = useRef(add);
  useEffect(() => { addRef.current = add; });
  useEffect(() => {
    if (compact) return;
    const paste = (e: ClipboardEvent) => { if (e.clipboardData?.files.length) addRef.current(e.clipboardData.files); };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [compact]);

  useEffect(() => {
    if (!slim) return;
    const files = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const on = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setOver(true); } };
    const off = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const put = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setOver(false); addRef.current(e.dataTransfer!.files); } };
    window.addEventListener('dragover', on); window.addEventListener('dragleave', off); window.addEventListener('drop', put);
    return () => { window.removeEventListener('dragover', on); window.removeEventListener('dragleave', off); window.removeEventListener('drop', put); };
  }, [slim]);

  const drop = slim ? {} : {
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(false); add(e.dataTransfer.files); },
  };
  const picker = <input ref={input} data-testid="file" type="file" hidden multiple={multiple} accept={exts.map((e) => `.${e}`).join(',')} onChange={(e) => { add(e.target.files); e.target.value = ''; }} />;
  const warn = problem && <p role="alert" className="mt-2 text-[.9375rem] text-bad">{problem}</p>;

  if (compact) return <div {...drop}>{picker}<button type="button" className="btn w-full" onClick={() => input.current?.click()}><FileUp />{label ?? 'Add more files'}</button>{warn}</div>;
  const fold = 'absolute -right-px -top-px bg-[linear-gradient(to_bottom_left,var(--desk)_49.5%,var(--line-strong)_49.5%_51.5%,var(--line)_51.5%)]';
  if (slim) return (
    <div>
      {picker}
      <div className={`sheet lift relative flex items-center gap-5 px-4 pb-4 pt-7 transition-colors sm:min-h-32 sm:px-7 sm:py-7 ${over ? '!border-blue !bg-blue-wash' : ''}`}>
        <span aria-hidden className={`${fold} size-6 sm:size-8`} />
        <button type="button" className="btn btn-main min-h-13 px-6 text-lg max-sm:w-full sm:shrink-0" onClick={() => input.current?.click()}><FileUp className="!size-6" />{label}</button>
        <p className="text-soft max-sm:hidden">{over ? 'Let go to add it' : 'or drop it anywhere on this page, and we’ll show the tools that can use it.'}</p>
      </div>
      {warn}
    </div>
  );
  return (
    <div {...drop}>
      {picker}
      <div className={`sheet lift relative grid min-h-72 place-items-center px-6 py-12 text-center transition-colors ${over ? '!border-blue !bg-blue-wash' : ''}`}>
        <span aria-hidden className={`${fold} size-12`} />
        <div className="grid justify-items-center gap-4">
          <button type="button" className="btn btn-main min-h-14 px-7 text-lg" onClick={() => input.current?.click()}><FileUp className="!size-6" />{label ?? (multiple ? 'Choose files' : 'Choose a file')}</button>
          <p className="text-soft">{over ? 'Let go to add it' : `or drop ${multiple && !named ? 'them' : 'it'} here. ${kinds}.`}</p>
          {children}
        </div>
      </div>
      {warn}
    </div>
  );
}
