'use client';
import { useState } from 'react';
import { X } from 'lucide-react';
import { FileDrop } from '@/components/tool/FileDrop';
import { useApp } from '@/components/shell/Providers';
import { ToolIcon } from '@/components/shell/ToolIcon';
import { TOOLS, extOf, takes, toolPath, toolsFor } from '@/lib/tools';
import { formatSize } from '@/lib/engine/size';

const EXTS = [...new Set(TOOLS.flatMap(takes))];
const FIRST = ['edit', 'compress', 'sign', 'organize', 'pdf-to-docx', 'split', 'ocr', 'redact', 'chat', 'protect'];

/** Drop anything, then choose from only the tools that can use it. */
export function Start() {
  const { send } = useApp();
  const [files, setFiles] = useState<File[]>([]);
  if (!files.length) return <FileDrop exts={EXTS} multiple slim label="Choose a file" kinds="PDF, Word, Excel, PowerPoint, images, e-books and more" onFiles={setFiles} />;
  const kinds = [...new Set(files.map((f) => extOf(f.name)))];
  const many = files.length > 1, multi = new Set(['merge', 'compress', 'flatten-pdf', 'compare', 'workspace', 'contract-scanner', 'svg-pdf', 'redact', 'invoice-extractor', 'workflow', 'bates-numbering', 'mix-pdf']);
  let tools = toolsFor(files[0].name).filter((t) => kinds.every((k) => takes(t).includes(k)) && (!many || multi.has(t.slug) || t.cat === 'to') && (many || !['merge', 'compare', 'workspace'].includes(t.slug)));
  tools = [...tools].sort((a, b) => (FIRST.indexOf(a.slug) + 1 || 99) - (FIRST.indexOf(b.slug) + 1 || 99));
  return (
    <div className="sheet lift p-5" data-testid="chosen">
      <div className="mb-4 flex items-center gap-3 border-b border-line pb-3">
        <p className="min-w-0 flex-1"><span className="block truncate text-lg font-bold">{many ? `${files.length} files` : files[0].name}</span><span className="text-soft">{formatSize(files.reduce((s, f) => s + f.size, 0))}. What would you like to do?</span></p>
        <button className="btn btn-quiet btn-icon" aria-label="Choose something else" onClick={() => setFiles([])}><X /></button>
      </div>
      {tools.length ? <ul className="grid max-h-[20.625rem] gap-x-3 overflow-y-auto sm:grid-cols-2">{tools.map((t) => <li key={t.slug}><button className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left font-medium hover:bg-well" onClick={() => send(files, toolPath(t))}><ToolIcon name={t.icon} className="size-5 shrink-0 text-blue-text" />{t.name}</button></li>)}</ul>
        : <p className="text-soft">No single tool takes this mix of files. Convert each to PDF first, then merge them.</p>}
    </div>
  );
}
