/** Must match the name in public/sw.js. */
const CACHE = 'mittenfold-v1';
const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<undefined>((r) => setTimeout(r, ms))]);

/**
 * Saves this page and everything it needs, so it works without a connection. `load` fetches the parts that otherwise wait until they're
 * needed. Resolves to true only once every file is saved and the service worker is there to serve them.
 */
export async function saveForOffline(load: () => Promise<unknown>): Promise<boolean> {
  await load();
  if (!('serviceWorker' in navigator) || !('caches' in window)) return false;
  if (!(await within(navigator.serviceWorker.ready, 15_000))) return false;
  if (!navigator.serviceWorker.controller) await within(new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })), 10_000);
  if (!navigator.serviceWorker.controller) return false;
  const here = location.pathname, page = await (await fetch(here)).text(), files: string[] = await (await fetch('/vendor/pdfjs/files.json')).json();
  const seen = performance.getEntriesByType('resource').map((e) => new URL(e.name)).filter((u) => u.origin === location.origin && u.pathname.startsWith('/_next/static/')).map((u) => u.pathname);
  const all = [...new Set([here, '/vendor/pdfjs/files.json', ...files, ...seen, ...(page.match(/\/_next\/static\/[^"'\\\s)]+/g) ?? [])])];
  const cache = await caches.open(CACHE);
  const save = async (url: string) => { if (url !== here && (await cache.match(url))) return true; const r = await fetch(url); if (!r.ok) return false; await cache.put(url, r); return true; };
  for (let i = 0; i < all.length; i += 12) if (!(await Promise.all(all.slice(i, i + 12).map(save))).every(Boolean)) return false;
  return true;
}
