// Offline cache for the app shell. Bump VERSION on every release.
const VERSION = 'macaudit-v2';
const SHELL = [
  './', './index.html', './styles.css', './manifest.webmanifest', './icon.svg', './icon-180.png', './icon-512.png',
  './src/ui/app.js', './src/session/model.js', './src/session/store.js', './src/session/files.js', './src/report/report.js',
  './src/parsers/index.js', './src/parsers/plist.js',
  './src/rules/config.js', './src/rules/checks.js', './src/rules/manual.js', './src/rules/assess.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Cache first (works offline at the seller's), refresh in the background.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
});
