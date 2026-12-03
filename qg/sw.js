/* QG — cache de démarrage : l'appli s'ouvre depuis le cache, les mises à jour passent par version.json */
const C = 'qg-shell-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
const keep = (key, res) => { if (res && res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(C).then((c) => c.put(key, copy)).catch(() => {}); } return res; };
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url); if (u.origin !== location.origin) return;
  if (/(version\.json|sw\.js|\.exe)$/.test(u.pathname)) return;
  if (r.mode === 'navigate') {
    const key = new URL('./', self.registration.scope).href;
    if (u.searchParams.has('v')) e.respondWith(fetch(r.url, { cache: 'no-store' }).then((res) => keep(key, res)).catch(() => caches.match(key)));
    else e.respondWith(caches.match(key).then((hit) => hit || fetch(r).then((res) => keep(key, res))));
    return;
  }
  e.respondWith(caches.match(r).then((hit) => hit || fetch(r).then((res) => keep(r, res))));
});
