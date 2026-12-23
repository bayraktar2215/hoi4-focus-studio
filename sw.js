// Lets the app open without a connection. Icons need no handling here: their URLs carry a
// version and the browser's own cache keeps them.
const CACHE_NAME = 'focus-studio-v12';
const SHELL_URLS = ['/', '/sim.js', '/map.js', '/super.js', '/film.js', '/manifest.json', '/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((c) => c.addAll(SHELL_URLS).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !SHELL_URLS.includes(url.pathname)) return;
  e.respondWith(
    fetch(e.request).then((resp) => {
      if (resp.ok && !resp.redirected && !url.search) {
        const clone = resp.clone();
        e.waitUntil(caches.open(CACHE_NAME).then((c) => c.put(url.pathname, clone)).catch(() => {}));
      }
      return resp;
    }).catch(async () => (await caches.match(url.pathname)) || Response.error())
  );
});
