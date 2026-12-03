/* QG — comptes, chargement des données, temps réel */
const emailOf = (u) => `${u}@alcove.local`;
const AUTH_ERR = {
  username_invalid: 'Pseudo : 3 à 20 caractères, lettres, chiffres, point, tiret ou underscore.',
  password_short: 'Le mot de passe doit faire au moins 6 caractères.',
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
async function signOut() { try { if (S.call) await leaveCall(true); } catch (_) { /* on sort quand même */ } await sb.auth.signOut(); location.reload(); }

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
  /* copie locale : au prochain lancement, l'écran s'affiche tout de suite avec ces données, puis se rafraîchit */
  if (S.session && S.me) store.set('snap:' + S.session.user.id, { p: q[0].data, f: S.friendships, d: S.dms, s: S.servers, r: S.roles, m: S.members, c: S.channels });
}
function hydrateSnap(id) {
  const k = store.get('snap:' + id, null); if (!k || !Array.isArray(k.p)) return false;
  S.profiles = new Map(k.p.map((p) => [p.id, p])); S.friendships = k.f || []; S.dms = k.d || []; S.servers = k.s || []; S.roles = k.r || []; S.members = k.m || []; S.channels = k.c || [];
  S.me = S.profiles.get(id) || null; return !!S.me;
}
async function loadActivity() {
  const me = S.session.user.id, { data } = await sb.rpc('alc_last_activity');
  S.lastRead = store.get('read:' + me, {});
  S.unread = {};
  (data || []).forEach((r) => {
    const seen = S.lastRead[r.conv];
    if (r.last_author !== me && (!seen || new Date(r.last_at) > new Date(seen))) S.unread[r.conv] = S.unread[r.conv] || 1;
  });
}
function markRead(conv) {
  if (!conv) return;
  S.lastRead[conv] = new Date().toISOString(); store.set('read:' + uid(), S.lastRead);
  Notif.clear(conv);
  if (S.unread[conv]) { delete S.unread[conv]; renderDock(); renderSide(); renderMembers(); }
}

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
  db.subscribe((st) => { if (st === 'SUBSCRIBED' && startRealtime.was) { softReload(); if (convId()) loadMessages(true); } if (st === 'SUBSCRIBED') startRealtime.was = true; });

  presenceCh = sb.channel('alc-presence', { config: { presence: { key: uid() }, broadcast: { self: false } } });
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

  userCh = sb.channel('alc-user:' + uid(), { config: { broadcast: { self: false } } });
  userCh.on('broadcast', { event: 'ring' }, ({ payload }) => onRing(payload));
  userCh.on('broadcast', { event: 'cancel' }, ({ payload }) => onRingCancel(payload));
  userCh.on('broadcast', { event: 'decline' }, ({ payload }) => onRingDeclined(payload));
  userCh.subscribe();
}
const sendTyping = (() => { let last = 0; return () => { const c = convId(); if (!c || Date.now() - last < 1800) return; last = Date.now(); presenceCh?.send({ type: 'broadcast', event: 'typing', payload: { conv: c, uid: uid() } }); }; })();

/* envoi d'un signal vers le canal personnel de quelqu'un (sonnerie) */
async function signalUser(target, event, payload) {
  const ch = sb.channel('alc-user:' + target, { config: { broadcast: { self: false } } });
  await new Promise((res) => { const t = setTimeout(res, 4000); ch.subscribe((st) => { if (st === 'SUBSCRIBED') { clearTimeout(t); res(); } }); });
  await ch.send({ type: 'broadcast', event, payload });
  setTimeout(() => sb.removeChannel(ch), 800);
}

function notifyDesktop(title, body, onClick) {
  if (window.qgFlash && !document.hasFocus()) { try { window.qgFlash(); } catch (_) { /* hors application */ } }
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
