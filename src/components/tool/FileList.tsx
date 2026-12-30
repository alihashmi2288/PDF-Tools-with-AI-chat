'use client';
import { useEffect, useState } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, FileText, GripVertical, X } from 'lucide-react';
import { UserError, explain, formatSize } from '@/lib/engine/basics';
import { extOf } from '@/lib/tools';

const ids = new WeakMap<File, string>();
let seq = 0;
const idOf = (f: File) => { let i = ids.get(f); if (!i) ids.set(f, (i = `f${++seq}`)); return i; };

/** `buttons` adds up and down buttons beside the drag handles. `note` adds a line of its own under a file. */
export function FileList({ files, setFiles, order, buttons, note }: { files: File[]; setFiles: (f: File[]) => void; order: boolean; buttons?: boolean; note?: (f: File, i: number) => React.ReactNode }) {
  // The same file can be added twice on purpose, so ids are per position when it repeats.
  const keys = files.map((f, i) => (files.indexOf(f) === i ? idOf(f) : `${idOf(f)}-${i}`));
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  return (
    <div>
      <DndContext id="files" sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => { if (over && active.id !== over.id) setFiles(arrayMove(files, keys.indexOf(String(active.id)), keys.indexOf(String(over.id)))); }}>
        <SortableContext items={keys} strategy={verticalListSortingStrategy}>
          <ul className="grid gap-2">{files.map((f, i) => <FileRow key={keys[i]} id={keys[i]} file={f} drag={order && files.length > 1} remove={() => setFiles(files.filter((_, k) => k !== i))} note={note?.(f, i)}
            step={buttons && order && files.length > 1 ? (by) => { if (files[i + by]) setFiles(arrayMove(files, i, i + by)); } : undefined} first={!i} last={i === files.length - 1} />)}</ul>
        </SortableContext>
      </DndContext>
      {order && files.length > 2 && <button type="button" className="btn btn-quiet btn-sm mt-2" onClick={() => setFiles([...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })))}>Sort by name</button>}
    </div>
  );
}

function FileRow({ id, file, drag, remove, note, step, first, last }: { id: string; file: File; drag: boolean; remove: () => void; note?: React.ReactNode; step?: (by: number) => void; first?: boolean; last?: boolean }) {
  const s = useSortable({ id, disabled: !drag });
  const [info, setInfo] = useState<{ src?: string; pages?: number; locked?: boolean }>({});
  useEffect(() => {
    let live = true, url: string | undefined;
    (async () => {
      if (file.type.startsWith('image/')) url = URL.createObjectURL(file);
      else if (extOf(file.name) === 'pdf') {
        const { openPdf, thumbnail } = await import('@/lib/engine/pdfjs');
        const pdf = await openPdf(file);
        url = await thumbnail(await pdf.getPage(1), 120);
        if (live) setInfo((x) => ({ ...x, pages: pdf.numPages }));
        await pdf.destroy();
      }
      if (live && url) setInfo((x) => ({ ...x, src: url }));
    })().catch((e) => live && setInfo({ locked: explain(e) instanceof UserError && /password/.test(explain(e).message) }));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [file]);
  return (
    <li ref={s.setNodeRef} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }} className={`sheet flex items-center gap-x-3 p-2 pr-1 ${note ? 'flex-wrap' : ''} ${s.isDragging ? 'lift relative z-10' : ''}`}>
      {drag && <button type="button" {...s.attributes} {...s.listeners} aria-label={`Move ${file.name}`} className={`btn btn-quiet btn-icon -mr-2 cursor-grab touch-none ${step ? 'max-sm:hidden' : ''}`}><GripVertical /></button>}
      <span className="grid h-14 w-11 shrink-0 place-items-center overflow-hidden border border-line bg-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {info.src ? <img src={info.src} alt="" className="h-full w-full object-contain" /> : <FileText aria-hidden className="size-5 text-slate-500" />}
      </span>
      <span className="min-w-0 flex-1"><span className="block truncate font-medium" title={file.name}>{file.name}</span>
        <span className="block text-sm text-soft">{formatSize(file.size)}{info.pages ? `, ${info.pages} page${info.pages === 1 ? '' : 's'}` : ''}{info.locked ? ', password-protected' : ''}</span></span>
      {step && <span className="-mr-3 flex shrink-0"><button type="button" className="btn btn-quiet btn-icon" disabled={first} aria-label={`Move ${file.name} up`} onClick={() => step(-1)}><ArrowUp /></button><button type="button" className="btn btn-quiet btn-icon" disabled={last} aria-label={`Move ${file.name} down`} onClick={() => step(1)}><ArrowDown /></button></span>}
      <button type="button" className="btn btn-quiet btn-icon" aria-label={`Remove ${file.name}`} onClick={remove}><X /></button>
      {note && <span className="basis-full pl-14 empty:hidden sm:pl-24">{note}</span>}
    </li>
  );
}
