// Only Elite mobile : toujours la dernière version (réseau d'abord), installable sur l'écran d'accueil
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => { if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open('oe-m').then(x => x.put(e.request, c)).catch(() => {}); return r; }).catch(() => caches.match(e.request))); });
