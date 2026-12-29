// Keeps visited tools working offline. Documents are never cached; only the app's own files are.
const CACHE = 'mittenfold-v1';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.add('/')).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
const keep = async (req, res) => { if (res.ok && res.type === 'basic') { const c = await caches.open(CACHE); await c.put(req, res.clone()); } return res; };
self.addEventListener('fetch', (e) => {
  const { request: r } = e, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  // Hashed build files never change, so the saved copy is always right.
  if (u.pathname.startsWith('/_next/static/')) return e.respondWith(caches.match(r).then((h) => h || fetch(r).then((x) => keep(r, x))));
  // Everything else: newest first, saved copy when there's no connection.
  if (r.mode === 'navigate' || u.pathname.startsWith('/vendor/') || /\.(svg|png|ico|webmanifest)$/.test(u.pathname))
    e.respondWith(fetch(r).then((x) => keep(r, x)).catch(async () => (await caches.match(r)) || (r.mode === 'navigate' ? caches.match('/') : undefined) || Response.error()));
});
