/** A saved set of things to look for. Kept in this browser only, and never sent anywhere. */
export interface WordList { id: string; name: string; words: string[]; patterns: string[] }
const KEY = 'mittenfold-lists';

const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
export function readLists(): WordList[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(all) ? all.filter((l) => l && typeof l.id === 'string' && typeof l.name === 'string').map((l) => ({ id: l.id, name: l.name, words: strings(l.words), patterns: strings(l.patterns) })) : [];
  } catch { return []; }
}
/** False if the browser refuses, as some do in private windows. */
export function writeLists(all: WordList[]): boolean {
  try { if (all.length) localStorage.setItem(KEY, JSON.stringify(all)); else localStorage.removeItem(KEY); return true; } catch { return false; }
}
export const toWords = (text: string) => [...new Set(text.split('\n').map((w) => w.trim()).filter(Boolean))];
