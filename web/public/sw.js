// Offline shell for the PWA. API calls are never cached (the vault cache lives encrypted in IndexedDB).
const CACHE = 'darwish-pass-v3';
// The vault's page is where this worker was registered; its files are always under /app/.
const BASE = new URL(self.registration.scope).pathname;
const FILES = '/app/';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll([BASE, `${BASE}manifest.webmanifest`, ...['icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'].map((p) => FILES + p)])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || !(url.pathname.startsWith(BASE) || url.pathname.startsWith(FILES))) return;

  // Hashed build assets never change: cache first.
  if (url.pathname.startsWith(`${FILES}assets/`)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
            return res;
          }),
      ),
    );
    return;
  }

  // Pages and other files: network first, cached copy when offline.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req.mode === 'navigate' ? BASE : req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req.mode === 'navigate' ? BASE : req).then((hit) => hit || Response.error())),
  );
});
