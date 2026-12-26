// Tenori-Loop service worker: keeps the app on the device so it opens and
// plays offline. build.py fills in VERSION and FILES.
const VERSION = '6a279afa040c';
const CACHE = 'tenori-loop-' + VERSION;
const FILES = [
  "./",
  "fonts/martian-mono-latin-400-normal.woff2",
  "fonts/martian-mono-latin-600-normal.woff2",
  "fonts/saira-semi-condensed-latin-500-normal.woff2",
  "fonts/saira-semi-condensed-latin-600-normal.woff2",
  "fonts/saira-semi-condensed-latin-700-normal.woff2",
  "icons/apple-touch-icon.png",
  "icons/favicon-32.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-192.png",
  "icons/icon-maskable-512.png",
  "icons/icon-maskable.svg",
  "icons/icon.svg",
  "manifest.webmanifest"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // 'reload' skips the HTTP cache, so a new version never stores stale files
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      // Every file of a version is in one cache and the page loads nothing
      // later, so a new version can take over at once; the page already open
      // keeps running the code it started with.
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((k) => k.startsWith('tenori-loop-') && k !== CACHE)
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // every page load inside the scope is the app itself
    event.respondWith(
      caches.match('./', { cacheName: CACHE }).then((hit) => hit || fetch(req))
    );
    return;
  }
  event.respondWith(
    caches.match(req, { cacheName: CACHE, ignoreSearch: true }).then((hit) => hit || fetch(req))
  );
});
