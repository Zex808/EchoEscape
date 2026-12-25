/* Echo Escapes landing page service worker.
   Keeps an offline copy of the landing page and its art. Same-origin GET requests only;
   it never touches the game under /play/ (the game manages itself) and sends nothing anywhere.
   Bump VERSION whenever site files change so old copies are cleared. */
const VERSION = 'echo-landing-v2';
const FILES = ['/', '/index.html', '/manifest.webmanifest', '/img/echo.webp', '/img/kali.webp', '/img/sprout.webp', '/img/alder.webp', '/img/zeroday.webp', '/img/icon-192.png', '/img/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/play')) return;
  // Network first, so updates show straight away; the cached copy is only the offline fallback.
  e.respondWith(fetch(e.request).then(res => {
    const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return res;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('/'))));
});
