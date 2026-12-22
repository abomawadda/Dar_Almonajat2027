// App shell offline: hashed assets from cache, pages from the network with the last shell as fallback.
// API traffic is never touched here; offline data lives in the app (core/data.tsx, core/outbox.ts).
const CACHE = 'shell-v1'
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.add('/')).then(() => self.skipWaiting())))
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('message', (e) => { if (Array.isArray(e.data)) e.waitUntil(caches.open(CACHE).then(async (c) => { for (const u of e.data) if (!(await c.match(u))) await c.add(u).catch(() => {}) })) })
const keep = (e, key, r) => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy))) } return r }
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).then((r) => keep(e, '/', r)).catch(() => caches.match('/')))
  else if (url.pathname.startsWith('/assets/')) e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => keep(e, e.request, r))))
})
