// Service Worker: App startet wie eine App, Oberfläche auch bei schlechtem Netz.
// Immer zuerst aus dem Netz (damit Updates sofort da sind), sonst aus dem Zwischenspeicher.
const C = 'artikel-v1';
const SHELL = ['./', 'index.html', 'app.js', 'vision.js', 'xlsx.js', 'config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'Messblatt%20A4.pdf'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== C).map(n => caches.delete(n)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // Supabase & CDNs nicht anfassen
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); if (r.ok) caches.open(C).then(c => c.put(e.request, cp)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
