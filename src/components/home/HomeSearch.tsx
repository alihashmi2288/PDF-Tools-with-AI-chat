'use client';
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';

/** Looks like a search box, and opens the same search as the top bar and Ctrl+K. Safari doesn't focus a clicked button, so it focuses itself for the search to return to. Phones use the top bar's search button instead. */
export function HomeSearch() {
  const [keys, setKeys] = useState('');
  useEffect(() => { setKeys(/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'); }, []);
  return (
    <button type="button" className="home-search" aria-haspopup="dialog" onClick={(e) => { e.currentTarget.focus(); window.dispatchEvent(new Event('find-a-tool')); }}>
      <Search aria-hidden /><span>Search for a tool</span><kbd aria-hidden>{keys}</kbd>
    </button>
  );
}
