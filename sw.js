/* Deposit demo — service worker for installability and offline fallback. */
const CACHE_NAME = 'deposit-demo-shell-v7';
const APP_SHELL = [
  './',
  './index.html',
  './styles.css?v=7',
  './app.js?v=7',
  './manifest.webmanifest',
  './assets/favicon.svg',
  './assets/tax-banner.svg',
  './assets/fonts/inter-cyrillic.woff2',
  './assets/fonts/inter-latin-ext.woff2',
  './assets/fonts/inter-latin.woff2',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  // Network first: while the local server is running, updates are picked up
  // immediately. The cached app shell is the offline fallback.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, copy).catch(() => {});
            if (request.mode === 'navigate') {
              cache.put('./index.html', response.clone()).catch(() => {});
            }
          });
        }
        return response;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const fallback = await cache.match('./index.html');
          if (fallback) return fallback;
        }
        return Response.error();
      })
  );
});
