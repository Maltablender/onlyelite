/* QG — comptes, chargement des données, temps réel */
const emailOf = (u) => `${u}@alcove.local`;
const AUTH_ERR = {
  username_invalid: 'Pseudo : 3 à 20 caractères, lettres, chiffres, point, tiret ou underscore.',
  password_short: 'Le mot de passe doit faire au moins 8 caractères.',
  too_many: "Trop d'essais. Par sécurité, les inscriptions sont bloquées un moment : réessaie dans 15 minutes.",
  code_invalid: "Ce code d'invitation n'est pas le bon.",
  username_taken: 'Ce pseudo est déjà pris.',
  server: "Le serveur n'a pas répondu. Réessaie dans un instant.",
};
async function registerStatus() {
  try { const { data } = await sb.functions.invoke('alc-register', { body: { action: 'status' } }); return data || { first: false }; }
  catch (_) { return { first: false }; }
}
async function signUp(username, password, code) {
  const res = await fetch(`${SB_URL}/functions/v1/alc-register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY },
    body: JSON.stringify({ username, password, code, display: username }),
  });
  const out = await res.json().catch(() => ({ error: 'server' }));
  if (!res.ok || out.error) throw new Error(AUTH_ERR[out.error] || AUTH_ERR.server);
  return signIn(username, password);
}
async function signIn(username, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email: emailOf(username.trim().toLowerCase()), password });
  if (error) throw new Error(/invalid/i.test(error.message) ? 'Pseudo ou mot de passe incorrect.' : 'Connexion impossible. Vérifie ta connexion internet.');
  return data.session;
}
async function signOut() { try { if (S.call) await leaveCall(true); } catch (_) { /* on sort quand même */ } Vault.out(); await sb.auth.signOut(); location.reload(); }

/* ---------- fichiers privés ---------- */
/* Les photos, vidéos et fichiers de QG ne sont lisibles que connecté. Le service worker ajoute la preuve de connexion
   à chaque demande de fichier ; la page la lui fournit ici. Vers l'extérieur (téléchargement dans le navigateur),
   on fabrique un lien signé valable quelques minutes. */
const Vault = {
  PUB: SB_URL + '/storage/v1/object/public/alcove/',
  path: (url) => (typeof url === 'string' && url.startsWith(Vault.PUB) ? decodeURIComponent(url.slice(Vault.PUB.length).split(/[?#]/)[0]) : null),
  push(session) { const c = navigator.serviceWorker && navigator.serviceWorker.controller; if (c) c.postMessage(session ? { type: 'qg-token', token: session.access_token, exp: session.expires_at } : { type: 'qg-token' }); },
  out() { const c = navigator.serviceWorker && navigator.serviceWorker.controller; if (c) c.postMessage({ type: 'qg-signout' }); },
  start() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.addEventListener('message', async (e) => {
      if (!e.data || e.data.type !== 'qg-token?' || !e.ports[0]) return;
      try { const { data } = await sb.auth.getSession(); e.ports[0].postMessage(data.session ? { token: data.session.access_token, exp: data.session.expires_at } : {}); } catch (_) { e.ports[0].postMessage({}); }
    });
    /* le service worker vient de prendre la main : les fichiers demandés juste avant sont redemandés avec lui */
    navigator.serviceWorker.addEventListener('controllerchange', () => { Vault.push(S.session); setTimeout(Vault.refresh, 400); });
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => { Vault.push(S.session); if (!navigator.serviceWorker.controller) setTimeout(Vault.refresh, 1200); }).catch(() => {});
  },
  refresh() {
    document.querySelectorAll('img,video,audio').forEach((n) => { const s = n.currentSrc || n.src; if (s && s.startsWith(Vault.PUB) && (n.tagName !== 'IMG' || !n.complete || !n.naturalWidth)) { n.src = s; } });
    if (typeof applyPrefs === 'function') { const ph = document.querySelector('.wp-photo'); if (ph && ph.dataset.id && String(ph.dataset.id).startsWith(Vault.PUB)) { delete ph.dataset.id; applyPrefs(); } }
  },
  /* lien signé de courte durée, pour ouvrir ou télécharger un fichier hors de QG */
  async signed(url, name) {
    const p = Vault.path(url); if (!p) return url;
    const { data, error } = await sb.storage.from('alcove').createSignedUrl(p, 300, name ? { download: name } : undefined);
    return error || !data ? null : data.signedUrl;
  },
};

/* ---------- chargement ---------- */
async function loadAll() {
  const q = await Promise.all([
    sb.from('alc_profiles').select('*'),
    sb.from('alc_friendships').select('*'),
    sb.from('alc_dms').select('*'),
    sb.from('alc_servers').select('*').order('created_at'),
    sb.from('alc_roles').select('*').order('position', { ascending: false }),
    sb.from('alc_members').select('*'),
    sb.from('alc_channels').select('*').order('position').order('created_at'),
  ]);
  const bad = q.find((r) => r.error); if (bad) throw bad.error;
  S.profiles = new Map(q[0].data.map((p) => [p.id, p]));
  S.friendships = q[1].data; S.dms = q[2].data; S.servers = q[3].data; S.roles = q[4].data; S.members = q[5].data; S.channels = q[6].data;
  if (S.session) S.me = S.profiles.get(S.session.user.id) || null;
  if (typeof Lock !== 'undefined') await Lock.load();
  /* copie locale : au prochain lancement, l'écran s'affiche tout de suite avec ces données, puis se rafraîchit */
  if (S.session && S.me) store.set('snap:' + S.session.user.id, { p: q[0].data, f: S.friendships, d: S.dms, s: S.servers, r: S.roles, m: S.members, c: S.channels });
}
function hydrateSnap(id) {
  const k = store.get('snap:' + id, null); if (!k || !Array.isArray(k.p)) return false;
  S.profiles = new Map(k.p.map((p) => [p.id, p])); S.friendships = k.f || []; S.dms = k.d || []; S.servers = k.s || []; S.roles = k.r || []; S.members = k.m || []; S.channels = k.c || [];
  S.me = S.profiles.get(id) || null; return !!S.me;
}
/* Non-lus : l'état « lu » est gardé par le serveur, avec son heure à lui. Ce qui est lu sur le PC l'est aussi sur le téléphone,
   et une horloge d'appareil en retard ne peut plus laisser de faux voyants. */
async function loadActivity() {
  const { data, error } = await sb.rpc('alc_unread'); if (error) return;
  const keep = S.unread || {}; S.unread = {};
  (data || []).forEach((r) => { if (!(markRead.local[r.conv] > Date.now() - 4000)) S.unread[r.conv] = r.n || 1; });
  if (S.view && convId() && S.unread[convId()] && userHere() && nearBottom()) markRead(convId());
  return keep;
}
/* l'utilisateur est-il devant QG ? (fenêtre visible et utilisée récemment) */
let lastInput = Date.now();
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((n) => addEventListener(n, () => { lastInput = Date.now(); }, { capture: true, passive: true }));
const userHere = () => !document.hidden && (document.hasFocus() || Date.now() - lastInput < 60000);
function markRead(conv) { markManyRead([conv], true); }
markRead.local = {};
function markManyRead(ids, quiet) {
  ids = (ids || []).filter(Boolean); if (!ids.length) return;
  let changed = false; const now = Date.now();
  ids.forEach((id) => { markRead.local[id] = now; if (S.unread[id]) { delete S.unread[id]; changed = true; } if (typeof Notif !== 'undefined') Notif.clear(id); });
  ids.forEach((id) => markManyRead.q.add(id)); clearTimeout(markManyRead.t); markManyRead.t = setTimeout(markManyRead.flush, 600);
  if (changed || !quiet) { renderDock(); renderSide(); renderMembers(); }
}
markManyRead.q = new Set();
markManyRead.flush = () => { const ids = [...markManyRead.q]; markManyRead.q.clear(); if (ids.length) sb.rpc('alc_mark_read', { p_convs: ids }).then(() => {}, () => {}); };
addEventListener('pagehide', markManyRead.flush);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { markManyRead.flush(); return; }
  if (!S.session) return;
  if (convId() && nearBottom()) markRead(convId());
  loadActivity().then(() => { renderDock(); renderSide(); renderMembers(); }, () => {});      /* ce qui a été lu sur un autre appareil entre-temps */
});

/* ---------- accès pratiques ---------- */
const friendsOf = () => S.friendships.filter((f) => f.status === 'accepted').map((f) => prof(f.requester === uid() ? f.addressee : f.requester));
const dmOther = (dm) => prof(dm.user_a === uid() ? dm.user_b : dm.user_a);
const dmWith = (other) => S.dms.find((d) => (d.user_a === other && d.user_b === uid()) || (d.user_b === other && d.user_a === uid()));
const notesDm = () => S.dms.find((d) => d.user_a === uid() && d.user_b === uid());
const serverOf = (id) => S.servers.find((s) => s.id === id);
const channelOf = (id) => S.channels.find((c) => c.id === id);
const memberOf = (sid, u = uid()) => S.members.find((m) => m.server_id === sid && m.user_id === u);
const roleOf = (sid, u = uid()) => { const m = memberOf(sid, u); return m ? S.roles.find((r) => r.id === m.role_id) : null; };
const isOwner = (sid) => serverOf(sid)?.owner_id === uid();
const isAdmin = (sid) => isOwner(sid) || !!roleOf(sid)?.admin;
const canManageChannels = (sid) => isAdmin(sid) || !!roleOf(sid)?.manage_channels;
const canSend = (sid) => { const r = roleOf(sid); return isOwner(sid) || !r || r.send_messages || r.admin; };
const convId = () => (['dm', 'channel'].includes(S.view.type) ? S.view.id : null);

/* ---------- temps réel ---------- */
let presenceCh = null, userCh = null;
const softReload = debounce(async () => {
  try { await loadAll(); } catch (_) { return; }
  if (!S.me) return;
  // la vue affichée existe-t-elle toujours ?
  const v = S.view;
  if ((v.type === 'channel' || v.type === 'voice') && !channelOf(v.id)) { goHome(); return; }
  if (v.type === 'dm' && !S.dms.find((d) => d.id === v.id)) { goHome(); return; }
  syncRooms(); renderDock(); renderSide(); renderMembers(); refreshHead();
  if (v.type === 'home') renderMain();
  applyPrefs();
}, 180);

function startRealtime() {
  const tables = ['alc_profiles', 'alc_friendships', 'alc_dms', 'alc_servers', 'alc_roles', 'alc_members', 'alc_channels'];
  const db = sb.channel('alc-db');
  tables.forEach((t) => db.on('postgres_changes', { event: '*', schema: 'public', table: t }, (p) => {
    softReload();
    if (t === 'alc_friendships' && p.eventType === 'INSERT' && p.new.addressee === uid()) { Sound.play('notify'); toast(`${prof(p.new.requester).display_name} veut t'ajouter en ami`); }
  }));
  db.on('postgres_changes', { event: '*', schema: 'public', table: 'alc_messages' }, onMessageChange);
  db.on('postgres_changes', { event: '*', schema: 'public', table: 'alc_reactions' }, onReactionChange);
  /* lu sur un autre appareil : le voyant s'éteint ici aussi */
  db.on('postgres_changes', { event: '*', schema: 'public', table: 'alc_reads' }, (p) => {
    const r = p.new; if (!r || r.user_id !== uid() || !S.unread[r.conv]) return;
    delete S.unread[r.conv]; if (typeof Notif !== 'undefined') Notif.clear(r.conv); renderDock(); renderSide(); renderMembers();
  });
  db.subscribe((st) => { if (st === 'SUBSCRIBED' && startRealtime.was) { softReload(); if (convId()) loadMessages(true); } if (st === 'SUBSCRIBED') startRealtime.was = true; });

  presenceCh = sb.channel('alc-presence', { config: { private: true, presence: { key: uid() }, broadcast: { self: false } } });
  presenceCh.on('presence', { event: 'sync' }, () => {
    S.online = new Set(Object.keys(presenceCh.presenceState()));
    $$('.av .dot').forEach((d) => d.classList.toggle('on', S.online.has(d.parentElement.dataset.uid)));
    $$('[data-status]').forEach((n) => { n.textContent = S.online.has(n.dataset.status) ? 'En ligne' : 'Hors ligne'; });
  });
  presenceCh.on('broadcast', { event: 'typing' }, ({ payload }) => {
    if (!payload || payload.uid === uid()) return;
    const k = payload.conv + '|' + payload.uid;
    clearTimeout(S.typing.get(k));
    S.typing.set(k, setTimeout(() => { S.typing.delete(k); renderTyping(); }, 3200));
    renderTyping();
  });
  presenceCh.subscribe((st) => { if (st === 'SUBSCRIBED') presenceCh.track({ at: Date.now() }); });

  userCh = sb.channel('alc-user:' + uid(), { config: { private: true, broadcast: { self: false } } });
  userCh.on('broadcast', { event: 'ring' }, ({ payload }) => onRing(payload));
  userCh.on('broadcast', { event: 'cancel' }, ({ payload }) => onRingCancel(payload));
  userCh.on('broadcast', { event: 'decline' }, ({ payload }) => onRingDeclined(payload));
  userCh.subscribe();
}
const sendTyping = (() => { let last = 0; return () => { const c = convId(); if (!c || Date.now() - last < 1800) return; last = Date.now(); presenceCh?.send({ type: 'broadcast', event: 'typing', payload: { conv: c, uid: uid() } }); }; })();

/* envoi d'un signal vers le canal personnel de quelqu'un (sonnerie) */
async function signalUser(target, event, payload) {
  const ch = sb.channel('alc-user:' + target, { config: { private: true, broadcast: { self: false } } });
  await new Promise((res) => { const t = setTimeout(res, 4000); ch.subscribe((st) => { if (st === 'SUBSCRIBED') { clearTimeout(t); res(); } }); });
  await ch.send({ type: 'broadcast', event, payload });
  setTimeout(() => sb.removeChannel(ch), 800);
}

function notifyDesktop(title, body, onClick) {
  if (window.qgFlash && !document.hasFocus()) { try { window.qgFlash(); } catch (_) { /* hors application */ } }
  /* application Windows récente : vraie notification Windows quand QG n'est pas devant (ou rangé près de l'horloge) */
  if (window.qgNotify) { if (S.prefs.winNotif === false) return; try { window.qgNotify(String(title).replace(/[\u0000-\u001f]/g, ' ').slice(0, 60), String(body).replace(/\s+/g, ' ').slice(0, 200)); } catch (_) { /* hors application */ } return; }
  if (!S.prefs.notif || !('Notification' in window) || Notification.permission !== 'granted' || document.hasFocus()) return;
  try { const n = new Notification(title, { body, icon: 'icon-192.png', tag: 'alcove' }); n.onclick = () => { window.focus(); onClick?.(); n.close(); }; } catch (_) { /* notifications refusées */ }
}

/* ---------- fichiers ---------- */
function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'bin';
    const path = `${uid()}/${crypto.randomUUID()}.${ext}`;
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${SB_URL}/storage/v1/object/${BUCKET}/${path}`);
    xhr.setRequestHeader('Authorization', 'Bearer ' + S.session.access_token);
    xhr.setRequestHeader('apikey', SB_KEY);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.setRequestHeader('cache-control', 'max-age=31536000');
    if (file.type) xhr.setRequestHeader('Content-Type', file.type);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onload = () => (xhr.status < 300 ? resolve(`${SB_URL}/storage/v1/object/public/${BUCKET}/${path}`) : reject(new Error('upload')));
    xhr.onerror = () => reject(new Error('upload'));
    xhr.send(file);
  });
}
/* allège une photo avant l'envoi : 2560 px max, WebP — garde l'original si le gain est faible */
async function slimImage(file) {
  if (!S.prefs.compress || !/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 350 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
    const blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.86));
    if (!blob || blob.type !== 'image/webp' || blob.size > file.size * 0.9) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp' });
  } catch (_) { return file; }
}
/* image fixe tirée d'une vidéo (affichée dans les listes de messages) */
function videoPoster(file) {
  return new Promise((res) => {
    const v = document.createElement('video'), u = URL.createObjectURL(file); let done = false;
    const end = (out) => { if (done) return; done = true; URL.revokeObjectURL(u); res(out); };
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = u;
    v.onloadeddata = () => { try { v.currentTime = Math.min(0.4, (v.duration || 1) / 2); } catch (_) { end(null); } };
    v.onseeked = () => { try { const k = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob((b) => end(b ? new File([b], 'apercu.jpg', { type: 'image/jpeg' }) : null), 'image/jpeg', 0.84); } catch (_) { end(null); } };
    v.onerror = () => end(null); setTimeout(() => end(null), 9000);
  });
}
function imageSize(file) {
  return new Promise((res) => {
    if (!file.type.startsWith('image/')) return res({});
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => { res({ w: img.naturalWidth, h: img.naturalHeight }); URL.revokeObjectURL(u); };
    img.onerror = () => { res({}); URL.revokeObjectURL(u); };
    img.src = u;
  });
}

/* ---------- logo d'un logiciel envoyé ---------- */
/* un .exe contient son icône officielle : on la lit dans le fichier, sans l'exécuter, pour l'afficher sur sa carte */
async function exeIcon(file) {
  try {
    const buf = await file.slice(0, Math.min(file.size, 80 * 1024 * 1024)).arrayBuffer(), dv = new DataView(buf), u8 = (o) => dv.getUint8(o), u16 = (o) => dv.getUint16(o, true), u32 = (o) => dv.getUint32(o, true);
    if (u16(0) !== 0x5A4D) return null; const pe = u32(0x3C); if (u32(pe) !== 0x4550) return null;
    const nsec = u16(pe + 6), opt = pe + 24, sec0 = opt + u16(pe + 20), rsrc = u32(opt + (u16(opt) === 0x20B ? 112 : 96) + 16); if (!rsrc) return null;
    const off = (rva) => { for (let i = 0; i < nsec; i++) { const s = sec0 + i * 40, va = u32(s + 12), size = Math.max(u32(s + 8), u32(s + 16)); if (rva >= va && rva < va + size) return rva - va + u32(s + 20); } throw new Error('rva'); };
    const base = off(rsrc), dir = (o) => { const n = u16(o + 12) + u16(o + 14), out = []; for (let i = 0; i < n; i++) out.push({ id: u32(o + 16 + i * 8), to: u32(o + 20 + i * 8) }); return out; };
    const sub = (e) => base + (e.to & 0x7fffffff), leaf = (e) => { const d = base + dir(sub(e))[0].to; return { at: off(u32(d)), size: u32(d + 4) }; };
    const types = dir(base), tIcon = types.find((e) => e.id === 3), tGroup = types.find((e) => e.id === 14); if (!tIcon || !tGroup) return null;
    const g = leaf(dir(sub(tGroup))[0]), count = u16(g.at + 4); let best = null;
    for (let i = 0; i < count; i++) { const e = g.at + 6 + i * 14, w = u8(e) || 256, bpp = u16(e + 6), it = { w, h: u8(e + 1) || 256, bpp, planes: u16(e + 4), id: u16(e + 12), score: w * 100 + bpp }; if (!best || it.score > best.score) best = it; }
    const ent = best && dir(sub(tIcon)).find((x) => x.id === best.id); if (!ent) return null;
    const d = leaf(ent), bytes = new Uint8Array(buf, d.at, d.size); let blob;
    if (bytes[0] === 0x89 && bytes[1] === 0x50) blob = new Blob([bytes], { type: 'image/png' });
    else { const head = new DataView(new ArrayBuffer(22)); head.setUint16(2, 1, true); head.setUint16(4, 1, true); head.setUint8(6, best.w & 255); head.setUint8(7, best.h & 255); head.setUint16(10, best.planes || 1, true); head.setUint16(12, best.bpp || 32, true); head.setUint32(14, d.size, true); head.setUint32(18, 22, true); blob = new Blob([head.buffer, bytes], { type: 'image/x-icon' }); }
    const url = URL.createObjectURL(blob), img = new Image(); await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; img.src = url; });
    const side = Math.max(64, Math.min(256, img.naturalWidth || best.w)), cv = document.createElement('canvas'); cv.width = cv.height = side; cv.getContext('2d').drawImage(img, 0, 0, side, side); URL.revokeObjectURL(url);
    const png = await new Promise((r) => cv.toBlob(r, 'image/png')); return png ? new File([png], 'logo.png', { type: 'image/png' }) : null;
  } catch (_) { return null; }
}
/* les autres lanceurs (.cmd, .bat, .lnk…) ne contiennent pas d'image : on retient le logo choisi une fois pour ce nom de fichier */
const Logos = {
  key: (name) => String(name || '').toLowerCase().replace(/\.[a-z0-9]{1,6}$/, '').trim(),
  all: () => store.get('logos:' + uid(), {}) || {},
  /* logos fournis avec QG pour les logiciels maison : affichés chez tout le monde, sans rien régler */
  builtin: { onde: 'logos/onde.png' },
  get(name) { const k = Logos.key(name), own = safeUrl(Logos.all()[k] || ''); if (own) return own; return Logos.builtin[k] ? safeUrl(new URL(Logos.builtin[k], location.href).href) || null : null; },
  set(name, url) { const m = Logos.all(); m[Logos.key(name)] = url; store.set('logos:' + uid(), m); },
};
const isProgram = (name) => /\.(exe|msi|cmd|bat|lnk|apk|appx|msix|jar|url)$/i.test(name || '');
async function logoFor(file) {
  if (!isProgram(file.name)) return null; const known = Logos.get(file.name);
  if (/\.exe$/i.test(file.name)) { const ic = await exeIcon(file); if (ic) { try { const u = await uploadFile(ic); Logos.set(file.name, u); return u; } catch (_) { /* envoi du logo impossible */ } } }
  return known;
}
