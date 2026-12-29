'use client';
import { useEffect, useId, useState } from 'react';
import { type WordList, readLists, toWords, writeLists } from '@/lib/lists';
import { useApp } from '@/components/shell/Providers';

export interface Wanted { words: string; patterns: string[] }

/** What to look for: words, and kinds of detail. */
export function WantedForm({ value, onChange, disabled }: { value: Wanted; onChange: (v: Wanted) => void; disabled?: boolean }) {
  const [names, setNames] = useState<[string, string][]>([]);
  useEffect(() => { import('@/lib/engine/patterns').then((m) => setNames(m.PATTERNS.map((p) => [p.id, p.name]))); }, []);
  return (
    <>
      <label className="grid gap-1.5"><span className="font-semibold">Words and phrases</span><textarea className="field h-28" disabled={disabled} placeholder="One on each line" value={value.words} onChange={(e) => onChange({ ...value, words: e.target.value })} /></label>
      <fieldset disabled={disabled} className="grid gap-1.5"><legend className="mb-1.5 font-semibold">Private details</legend>
        {names.map(([id, name]) => <label key={id} className="flex items-center gap-3"><input type="checkbox" checked={value.patterns.includes(id)} onChange={(e) => onChange({ ...value, patterns: e.target.checked ? [...value.patterns, id] : value.patterns.filter((p) => p !== id) })} />{name}</label>)}
      </fieldset>
    </>
  );
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Lists of words and details kept in this browser. `current` is what a new list starts with. */
export function SavedLists({ onUse, current, busy }: { onUse: (l: WordList) => void; current?: Wanted; busy?: boolean }) {
  const { toast } = useApp(), id = useId();
  const [lists, setLists] = useState<WordList[]>([]), [draft, setDraft] = useState<(Wanted & { id: string; name: string }) | null>(null), [sure, setSure] = useState('');
  useEffect(() => { setLists(readLists()); }, []);
  // Read again before each change, in case another tab has changed the lists.
  const change = (next: (all: WordList[]) => WordList[]) => { const all = next(readLists()); if (!writeLists(all)) { toast('This browser won’t let the site save anything, so the list wasn’t saved.', 'bad'); return false; } setLists(all); return true; };
  const save = () => {
    if (!draft) return;
    const words = toWords(draft.words), name = draft.name.trim();
    if (!name) { toast('Give the list a name.', 'bad'); return; }
    if (!words.length && !draft.patterns.length) { toast('Add at least one word or private detail.', 'bad'); return; }
    const l = { id: draft.id || crypto.randomUUID(), name, words, patterns: draft.patterns };
    if (change((all) => (all.some((x) => x.id === l.id) ? all.map((x) => (x.id === l.id ? l : x)) : [...all, l]))) { setDraft(null); toast(`“${name}” saved.`); }
  };
  return (
    <details className="group" data-testid="lists">
      <summary className="cursor-pointer font-semibold">Saved lists{lists.length ? ` (${lists.length})` : ''}</summary>
      <div className="mt-3 grid gap-3">
        {!draft && lists.map((l) => (
          <div key={l.id} className="grid gap-2 border-b border-line pb-3" data-testid="list">
            <p className="min-w-0 break-words"><span className="font-medium">{l.name}</span><span className="block text-[.9375rem] text-soft">{[l.words.length && `${count(l.words.length, 'word')} or phrase${l.words.length === 1 ? '' : 's'}`, l.patterns.length && `${count(l.patterns.length, 'kind')} of detail`].filter(Boolean).join(', ')}</span></p>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-sm" disabled={busy} aria-label={`Use ${l.name}`} onClick={() => onUse(l)}>Use</button>
              <button className="btn btn-sm btn-quiet" aria-label={`Edit ${l.name}`} onClick={() => setDraft({ id: l.id, name: l.name, words: l.words.join('\n'), patterns: l.patterns })}>Edit</button>
              <button className="btn btn-sm btn-quiet" aria-label={sure === l.id ? `Delete ${l.name} for good` : `Delete ${l.name}`} onBlur={() => setSure('')} onClick={() => { if (sure !== l.id) setSure(l.id); else { setSure(''); change((all) => all.filter((x) => x.id !== l.id)); } }}>{sure === l.id ? 'Delete for good' : 'Delete'}</button>
            </div>
          </div>
        ))}
        {!draft && <button className="btn btn-sm justify-self-start" onClick={() => setDraft({ id: '', name: '', words: current?.words ?? '', patterns: current?.patterns ?? [] })}>New list</button>}
        {draft && <>
          <label className="grid gap-1.5" htmlFor={id}><span className="font-semibold">List name</span><input id={id} className="field" maxLength={80} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <WantedForm value={draft} onChange={(v) => setDraft({ ...draft, ...v })} />
          <div className="flex flex-wrap items-center gap-2"><button className="btn btn-main btn-sm" onClick={save}>Save list</button><button className="btn btn-sm btn-quiet" onClick={() => setDraft(null)}>Cancel</button></div>
          <p className="text-[.9375rem] text-soft">This list is saved in this browser. Other people who use this browser can see it.</p>
        </>}
      </div>
    </details>
  );
}
