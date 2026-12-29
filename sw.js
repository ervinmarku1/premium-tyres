const CACHE = 'autoservis-v1';
const ASSETS = ['./', './index.html', './style.css', './pos.css', './app.js', './fiscal.js', './qrcode.js', './manifest.webmanifest', './icon.svg', './sfondi.svg', './sfondi-hyrja.svg', './logo/logo.svg', './logo/logo-e-bardhe.svg', './logo/logo-bardh-e-zi.svg'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request).then(response => {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(event.request, copy));
      return response;
    }).catch(() => caches.match(event.request).then(cached => cached || caches.match('./index.html')))
  );
});
