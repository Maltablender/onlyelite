// Only Elite · service worker : reçoit les notifications de ton responsable
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  const title = d.title || 'Only Elite';
  const opt = {
    body: d.body || 'Ouvre ton espace.',
    icon: d.icon || '/icon-192.png',
    badge: d.badge || '/badge-96.png',
    tag: d.tag || 'oe',
    renotify: true,
    vibrate: [120, 60, 120, 60, 240],
    timestamp: d.at || Date.now(),
    data: { url: d.url || '/' },
    actions: [{ action: 'open', title: 'Voir la tâche' }]
  };
  e.waitUntil(self.registration.showNotification(title, opt));
});
// on ouvre l'espace sur la tâche concernée (elle s'affiche en bleu)
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if (new URL(c.url).origin === self.location.origin) { try { await c.focus(); } catch (_) {} try { c.postMessage({ oe: 'open-day', url }); } catch (_) {} return; } }
    await self.clients.openWindow(url);
  })());
});
