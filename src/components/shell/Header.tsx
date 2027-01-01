'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { Menu, Moon, Search, Sun, X } from 'lucide-react';
import { Logo, Name } from '@/components/ui/Logo';
import { CATEGORIES, TOOLS, searchTools, toolPath } from '@/lib/tools';
import { ToolIcon } from './ToolIcon';

export function Header() {
  const path = usePathname();
  const menu = useRef<HTMLDialogElement>(null), find = useRef<HTMLDialogElement>(null);
  const { resolvedTheme, setTheme } = useTheme();
  const [ready, setReady] = useState(false), [mac, setMac] = useState(false), [finding, setFinding] = useState(false);
  const openFind = () => { setFinding(true); if (!find.current?.open) find.current?.showModal(); };
  useEffect(() => { setReady(true); setMac(/Mac|iPhone|iPad/.test(navigator.platform)); }, []);
  useEffect(() => { menu.current?.close(); find.current?.close(); }, [path]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); menu.current?.close(); openFind(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const dark = ready && resolvedTheme === 'dark';
  const outside = (e: React.MouseEvent<HTMLDialogElement>) => { if (e.target === e.currentTarget) e.currentTarget.close(); };

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-desk/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-1 px-4 sm:gap-2 sm:px-6">
        <Link href="/" className="flex items-center gap-2 rounded-md sm:mr-2"><Logo size={32} /><span className="max-[349px]:hidden"><Name size={20} /></span><span className="sr-only">Mittenfold</span></Link>
        <button className="btn btn-quiet btn-sm whitespace-nowrap max-sm:px-2" onClick={() => menu.current?.showModal()}><Menu />All tools</button>
        <nav aria-label="Popular" className="hidden items-center whitespace-nowrap min-[72rem]:flex">
          {['merge', 'compress', 'edit', 'sign', 'chat'].map((s) => TOOLS.find((t) => t.slug === s)!).map((t) => (
            <Link key={t.slug} href={toolPath(t)} aria-current={path === toolPath(t) ? 'page' : undefined} className="rounded-md px-3 py-2 text-[.9375rem] font-medium text-soft hover:text-ink aria-[current=page]:text-ink">{t.name}</Link>
          ))}
        </nav>
        <div className="flex-1" />
        <button className="btn btn-sm whitespace-nowrap font-medium text-soft" onClick={openFind}>
          <Search /><span className="hidden sm:inline">Find a tool</span><span className="sr-only sm:hidden">Find a tool</span>
          <kbd className="hidden font-sans text-sm sm:inline">{ready ? (mac ? '⌘K' : 'Ctrl K') : ''}</kbd>
        </button>
        <button className="btn btn-quiet btn-icon" aria-label={dark ? 'Use light theme' : 'Use dark theme'} onClick={() => setTheme(dark ? 'light' : 'dark')}>{dark ? <Sun /> : <Moon />}</button>
      </div>

      <dialog ref={menu} onClick={outside} aria-label="All tools" className="m-0 mx-auto mt-2 max-h-[calc(100dvh-1rem)] w-[min(80rem,calc(100vw-1rem))] max-w-none overflow-y-auto rounded-lg border border-line bg-sheet text-ink backdrop:bg-black/50">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-sheet px-5 py-3">
          <p className="text-lg font-bold">All tools</p>
          <button className="btn btn-quiet btn-icon" aria-label="Close" onClick={() => menu.current?.close()}><X /></button>
        </div>
        <nav aria-label="All tools" className="columns-1 gap-8 p-5 sm:columns-2 lg:columns-3 xl:columns-4">
          {CATEGORIES.map((c) => (
            <div key={c.id} className="mb-6 break-inside-avoid">
              <p className="mb-1 px-2 font-bold">{c.name}</p>
              <ul>{TOOLS.filter((t) => t.cat === c.id).map((t) => (
                <li key={t.slug}><Link href={toolPath(t)} onClick={() => menu.current?.close()} className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-well"><ToolIcon name={t.icon} className="size-5 text-blue-text" />{t.name}</Link></li>
              ))}</ul>
            </div>
          ))}
        </nav>
      </dialog>

      <dialog ref={find} onClick={outside} onClose={() => setFinding(false)} aria-label="Find a tool" className="m-0 mx-auto mt-[10dvh] w-[min(38rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-lg border border-line bg-sheet text-ink backdrop:bg-black/50">
        <Finder on={finding} close={() => find.current?.close()} />
      </dialog>
    </header>
  );
}

/** The list is only drawn while open, so every tool's description isn't repeated in every page. */
function Finder({ on, close }: { on: boolean; close: () => void }) {
  const [q, setQ] = useState(''), [at, setAt] = useState(0);
  const router = useRouter(), list = useRef<HTMLUListElement>(null);
  const found = on ? searchTools(q) : [];
  const go = (i: number) => { const t = found[i]; if (t) { setQ(''); setAt(0); close(); router.push(toolPath(t)); } };
  const move = (i: number) => { setAt(i); list.current?.children[i]?.scrollIntoView({ block: 'nearest' }); };
  return (
    <>
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search aria-hidden className="size-5 text-soft" />
        <input autoFocus value={q} role="combobox" aria-expanded aria-controls="found" aria-activedescendant={found[at] ? `f-${found[at].slug}` : undefined} aria-label="What do you want to do?" placeholder="What do you want to do?"
          className="h-14 flex-1 bg-transparent text-lg outline-none placeholder:text-soft" onChange={(e) => { setQ(e.target.value); setAt(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); move(Math.min(found.length - 1, at + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); move(Math.max(0, at - 1)); }
            if (e.key === 'Enter') { e.preventDefault(); go(at); }
          }} />
      </div>
      <ul ref={list} id="found" role="listbox" aria-label="Tools" className="max-h-[55dvh] overflow-y-auto p-2">
        {found.map((t, i) => (
          <li key={t.slug} id={`f-${t.slug}`} role="option" aria-selected={i === at} onMouseMove={() => at !== i && setAt(i)} onClick={() => go(i)} className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 aria-selected:bg-blue-wash">
            <ToolIcon name={t.icon} className="size-5 shrink-0 text-blue-text" />
            <span><span className="font-semibold">{t.name}</span><span className="block text-sm text-soft">{t.desc}</span></span>
          </li>
        ))}
        {on && !found.length && <li className="px-3 py-6 text-soft">No tool matches “{q}”. Try a simpler word, like “sign” or “smaller”.</li>}
      </ul>
    </>
  );
}
