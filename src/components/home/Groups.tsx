'use client';
import { useLayoutEffect, useRef } from 'react';

export interface Group { id: string; name: string; count?: number }

/** Chooses which tools show. The switching itself is CSS (see .shelf), so it works before this script has loaded.
 * The choice is kept in the address, so Back from a tool returns to the same group and a group can be linked to. */
export function Groups({ groups }: { groups: Group[] }) {
  const box = useRef<HTMLFieldSetElement>(null);
  useLayoutEffect(() => {
    const el = box.current!, shelf = el.parentElement!, first = groups[0].id;
    const input = (id: string) => el.querySelector<HTMLInputElement>(`input[value="${CSS.escape(id)}"]`);
    const keep = (id: string) => {
      const was = window.history.state, url = id === first ? location.pathname + location.search : `#${id}`;
      window.history.replaceState(null, '', url);
      // Next adds its own notes to the entry, but not while the page is still starting. Without them Back does nothing.
      if (!window.history.state && was) window.history.replaceState(was, '', url);
    };
    const open = () => { const at = input(location.hash.slice(1)); if (at) at.checked = true; };
    // A group picked before this script loaded wins over the address.
    const now = el.querySelector<HTMLInputElement>('input:checked')?.value;
    if (now && now !== first) keep(now); else open();

    // Plain listeners: React's onChange misses a choice after the address has set another one.
    const chose = (e: Event) => keep((e.target as HTMLInputElement).value);
    const link = (e: MouseEvent) => {
      const to = (e.target as Element).closest('a[href^="#"]')?.getAttribute('href')?.slice(1), at = to && input(to);
      if (!at) return;
      e.preventDefault(); at.checked = true; keep(to); at.focus({ preventScroll: true });
      if (el.getBoundingClientRect().top < 64) el.scrollIntoView({ block: 'start' });
    };
    // Safari doesn't count arrow keys here as keyboard use, so its focus ring would vanish.
    const keys = () => { el.dataset.keys = ''; }, mouse = () => { delete el.dataset.keys; };
    el.addEventListener('change', chose); el.addEventListener('keydown', keys); el.addEventListener('pointerdown', mouse);
    shelf.addEventListener('click', link); window.addEventListener('hashchange', open);
    return () => {
      el.removeEventListener('change', chose); el.removeEventListener('keydown', keys); el.removeEventListener('pointerdown', mouse);
      shelf.removeEventListener('click', link); window.removeEventListener('hashchange', open);
    };
  }, [groups]);
  return (
    <fieldset ref={box} className="groups">
      <legend className="sr-only">Show tools</legend>
      {groups.map((g, i) => (
        <label key={g.id}>
          <input type="radio" name="group" value={g.id} defaultChecked={!i} />
          <span>{g.name}{g.count ? <small>{g.count}</small> : null}</span>
        </label>
      ))}
    </fieldset>
  );
}
