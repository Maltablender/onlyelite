/* QG — cache de démarrage (l'appli s'ouvre depuis le cache, les mises à jour passent par version.json)
   et accès aux fichiers privés : les photos, vidéos et fichiers de QG ne sont lisibles que connecté.
   Chaque demande de fichier est ici complétée par la preuve de connexion du membre, que la page fournit à la demande. */
const C = 'qg-shell-v1', M = 'qg-media-v1';
const SB = 'https://inmzqkaerclawagbpofr.supabase.co', PUB = '/storage/v1/object/public/alcove/', KEY = 'sb_publishable_t-5OQk1H4K_Dxm9yx7nwjQ_XqPqryLi';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
const keep = (key, res) => { if (res && res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(C).then((c) => c.put(key, copy)).catch(() => {}); } return res; };

let tok = null, tokExp = 0;
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'qg-token') { tok = d.token || null; tokExp = (d.exp || 0) * 1000; }
  if (d.type === 'qg-signout') { tok = null; tokExp = 0; caches.delete(M).catch(() => {}); }
});
async function token(force) {
  if (!force && tok && Date.now() < tokExp - 30000) return tok;
  const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of list) {
    const got = await new Promise((res) => {
      const ch = new MessageChannel(), to = setTimeout(() => res(null), 1800);
      ch.port1.onmessage = (ev) => { clearTimeout(to); res(ev.data); };
      try { c.postMessage({ type: 'qg-token?' }, [ch.port2]); } catch (_) { clearTimeout(to); res(null); }
    });
    if (got && got.token) { tok = got.token; tokExp = (got.exp || 0) * 1000; return tok; }
  }
  return force ? null : tok;
}
async function trim() { try { const c = await caches.open(M), keys = await c.keys(); for (let i = 0; i < keys.length - 400; i++) await c.delete(keys[i]); } catch (_) { /* cache indisponible */ } }
async function media(r, u) {
  const path = u.pathname.slice(PUB.length), range = r.headers.get('range'), key = SB + PUB + path;
  const image = !range && !u.search && /\.(webp|png|jpe?g|gif|avif)$/i.test(path);
  if (image) { const hit = await caches.open(M).then((c) => c.match(key)).catch(() => null); if (hit) return hit; }
  const go = (t) => fetch(SB + '/storage/v1/object/authenticated/alcove/' + path + u.search, { headers: Object.assign({ Authorization: 'Bearer ' + t, apikey: KEY }, range ? { Range: range } : {}), mode: 'cors', credentials: 'omit' });
  let t = await token(false); if (!t) return fetch(r);
  let res = await go(t);
  if ([400, 401, 403].includes(res.status)) { t = await token(true); if (t) res = await go(t); }
  if (image && res.status === 200) { const copy = res.clone(); caches.open(M).then((c) => c.put(key, copy)).then(trim).catch(() => {}); }
  return res;
}

self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin === SB && u.pathname.startsWith(PUB)) { e.respondWith(media(r, u).catch(() => fetch(r))); return; }
  if (u.origin !== location.origin) return;
  if (/(version\.json|sw\.js|\.exe)$/.test(u.pathname)) return;
  if (r.mode === 'navigate') {
    const key = new URL('./', self.registration.scope).href;
    if (u.searchParams.has('v')) e.respondWith(fetch(r.url, { cache: 'no-store' }).then((res) => keep(key, res)).catch(() => caches.match(key)));
    else e.respondWith(caches.match(key).then((hit) => hit || fetch(r).then((res) => keep(key, res))));
    return;
  }
  e.respondWith(caches.match(r).then((hit) => hit || fetch(r).then((res) => keep(r, res))));
});
