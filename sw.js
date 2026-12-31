/* Monopoly service worker — cache-first so the game launches instantly offline.
   Bump CACHE_VERSION whenever any asset changes. */
const CACHE_VERSION = 'monopoly-v1.1.1';

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/base.css',
  './css/menu.css',
  './css/setup.css',
  './css/game.css',
  './css/board.css',
  './css/modals.css',
  './css/modals-extra.css',
  './css/responsive.css',
  './css/lang.css',
  './css/rtl.css',
  './js/data.js',
  './js/i18n.js',
  './js/locale-fr.js',
  './js/locale-ar.js',
  './js/engine.js',
  './js/fx.js',
  './js/app.js',
  './assets/fonts/space-grotesk-latin.woff2',
  './assets/fonts/space-grotesk-latin-ext.woff2',
  './assets/fonts/playfair-display-latin.woff2',
  './assets/fonts/playfair-display-latin-ext.woff2',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  // App shell navigations: serve the cached index.html first for offline reliability.
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then((cached) => {
        if (cached) return cached;
        return fetch(request).catch(() => caches.match('./'));
      })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      }).catch(() => cached || Response.error());
    })
  );
});
