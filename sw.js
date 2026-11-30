// Service worker: precache everything, cache-first, same-origin only (design 5). Bump VERSION on every deploy.
const VERSION = 6;
const CACHE = `pa-v${VERSION}`;
importScripts('precache.js');

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(self.PRECACHE)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('pa-v') && k !== CACHE).map((k) => caches.delete(k)))));
});

self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const fromCache = () => caches.match(e.request, { ignoreSearch: true });
  // On a local dev server, network first so edits show up; offline still falls back to the cache.
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) e.respondWith(fetch(e.request).catch(() => fromCache().then((h) => h || caches.match('./'))));
  else e.respondWith(fromCache().then((hit) => hit || fetch(e.request).catch(() => caches.match('./'))));
});
