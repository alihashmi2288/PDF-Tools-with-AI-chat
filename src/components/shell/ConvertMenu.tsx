'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronDown } from 'lucide-react';
import { CATEGORIES, TOOLS, toolByPath, toolBySlug, toolPath } from '@/lib/tools';
import { ToolIcon } from './ToolIcon';

const LISTS = [
  { id: 'to', tools: ['docx-to-pdf', 'image-to-pdf', 'excel-to-pdf', 'pptx-to-pdf', 'html-to-pdf'] },
  { id: 'from', tools: ['pdf-to-docx', 'pdf-to-images', 'pdf-to-xlsx', 'pdf-to-pptx', 'pdf-to-txt'] },
].map((l) => ({ id: l.id, name: CATEGORIES.find((c) => c.id === l.id)!.name, count: TOOLS.filter((t) => t.cat === l.id).length, tools: l.tools.map((s) => toolBySlug(s)!) }));
/** People look for "JPG", and the tool's own name only says "image". */
const KINDS: Record<string, string> = { 'image-to-pdf': 'JPG, PNG', 'pdf-to-images': 'JPG, PNG' };

/** The top bar's "Convert PDF" menu: the five most wanted tools each way, and a link to the rest. */
export function ConvertMenu() {
  const path = usePathname();
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', press); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', press); document.removeEventListener('keydown', key); };
  }, [open]);

  // Already on the home page: switch its group there, since the page itself doesn't change.
  const seeAll = (e: React.MouseEvent, id: string) => {
    close();
    if (path !== '/' || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); window.location.replace(`#${id}`);
    const groups = document.querySelector('.groups');
    if (groups && groups.getBoundingClientRect().top < 64) groups.scrollIntoView({ block: 'start' });
  };
  const here = toolByPath(path)?.cat;
  return (
    <div ref={box} className="relative" onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close(); }}>
      {/* Safari doesn't focus a clicked button, and the menu closes when focus leaves it. */}
      <button ref={button} type="button" aria-expanded={open} aria-controls="convert-menu" onClick={(e) => { e.currentTarget.focus(); setOpen(!open); }}
        className={`flex cursor-pointer items-center gap-1 rounded-md px-2 py-2 text-[.9375rem] font-medium hover:text-ink min-[80rem]:px-3 aria-expanded:text-ink ${here === 'to' || here === 'from' ? 'text-ink' : 'text-soft'}`}>
        Convert PDF<ChevronDown aria-hidden className={`size-4 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id="convert-menu" className="convert-menu">
          {LISTS.map((l) => (
            <div key={l.id}>
              <p id={`convert-${l.id}`}>{l.name}</p>
              <ul aria-labelledby={`convert-${l.id}`}>{l.tools.map((t) => (
                <li key={t.slug}><Link href={toolPath(t)} onClick={close} aria-current={path === toolPath(t) ? 'page' : undefined}><ToolIcon name={t.icon} className="size-5 shrink-0 text-blue-text" />{t.name}{KINDS[t.slug] && <small>{KINDS[t.slug]}</small>}</Link></li>
              ))}</ul>
              <Link href={`/#${l.id}`} className="all" onClick={(e) => seeAll(e, l.id)}>See all {l.count}<span className="sr-only"> {l.name} tools</span></Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
