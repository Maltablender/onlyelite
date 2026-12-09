/* QG — clic droit partout, épingles, logiciels épinglés */

/* ---------- actions partagées ---------- */
async function togglePin(id) {
  const m = S.messages.find((x) => x.id === id); if (!m) return; const on = !m.pinned;
  const { error } = await sb.rpc('alc_pin', { p_msg: id, p_on: on }); if (error) return toast("Impossible d'épingler ce message.", 'err');
  m.pinned = on; rerenderMsg(id); Sound.play(on ? 'success' : 'off'); toast(on ? 'Message épinglé' : 'Épingle retirée');
}
async function pinsPop(anchor) {
  const conv = convId(); if (!conv) return; const col = S.view.type === 'dm' ? 'dm_id' : 'channel_id';
  const p = openPop(anchor, '<div class="pins"><b class="pins-title">Messages épinglés</b><div class="pins-list"><p class="pins-empty">Chargement…</p></div></div>', { align: 'right', cls: 'pins-pop' });
  const { data } = await sb.from('alc_messages').select('id,author_id,content,attachments,embeds,created_at').eq(col, conv).eq('pinned', true).order('created_at', { ascending: false }).limit(50);
  const box = p.querySelector('.pins-list'); if (!box) return;
  const thumb = (m) => {
    const a = (m.attachments || []).find((x) => /^(image|video)\//.test(x.type || '')), e = (m.embeds || [])[0];
    if (a && safeUrl(a.url)) return a.type.startsWith('image/') ? `<img class="pin-thumb" src="${esc(a.url)}" alt="" data-view="${esc(a.url)}" loading="lazy">` : `<video class="pin-thumb" src="${esc(a.url)}#t=0.5" muted preload="metadata" playsinline></video>`;
    if (e && e.type === 'youtube') return `<img class="pin-thumb" src="https://i.ytimg.com/vi/${esc(e.id)}/mqdefault.jpg" alt="" loading="lazy">`;
    if (e && safeUrl(e.type === 'image' ? e.url : e.image)) return `<img class="pin-thumb" src="${esc(e.type === 'image' ? e.url : e.image)}" alt="" loading="lazy" data-err="self">`;
    return '';
  };
  const label = (m) => m.content || (((m.attachments || [])[0] || {}).type || '').replace(/^image\/.*/, 'Photo').replace(/^video\/.*/, 'Vidéo').replace(/^audio\/.*/, 'Audio').replace(/^.*\/.*$/, ((m.attachments || [])[0] || {}).name || 'Fichier') || 'Pièce jointe';
  box.innerHTML = (data || []).length ? data.map((m) => `<div class="pin-item" data-jump="${m.id}" role="button" tabindex="0">${avatar(prof(m.author_id), 28, false, false)}<span class="pin-main"><b>${esc(prof(m.author_id).display_name)}</b><small>${fmtDay(m.created_at)} à ${fmtTime(m.created_at)}</small><span class="pin-text">${esc(label(m).slice(0, 220))}</span>${thumb(m)}</span><button class="icon-btn pin-off" data-unpin="${m.id}" title="Retirer l'épingle">${icon('x')}</button></div>`).join('')
    : '<p class="pins-empty">Rien d\'épinglé ici. Fais un clic droit sur un message, puis « Épingler ».</p>';
  p.onclick = async (e) => {
    const un = e.target.closest('[data-unpin]');
    if (un) { const id = un.dataset.unpin, { error } = await sb.rpc('alc_pin', { p_msg: id, p_on: false }); if (error) return toast('Impossible de retirer cette épingle.', 'err'); const m = S.messages.find((x) => x.id === id); if (m) { m.pinned = false; rerenderMsg(id); } un.closest('.pin-item').remove(); if (!box.querySelector('.pin-item')) box.innerHTML = '<p class="pins-empty">Plus rien d\'épinglé ici.</p>'; return Sound.play('off'); }
    const view = e.target.closest('[data-view]');
    if (view) { const all = $$('#popHost [data-view]'); closePops(); return openLightbox(all.map((x) => x.dataset.view), all.indexOf(view)); }
    const b = e.target.closest('[data-jump]'); if (!b) return; closePops(); jumpToMessage(b.dataset.jump);
  };
}
/* amène un message à l'écran et le fait briller ; s'il est plus haut que ce qui est chargé, on remonte le chercher */
/* choisir à la main le logo d'un fichier déjà envoyé ; il est retenu pour les prochains fichiers du même nom */
function pickLogo(m, i) {
  const a = (m.attachments || [])[i]; if (!a) return; const inp = el('<input type="file" accept="image/*" hidden>'); document.body.append(inp);
  inp.onchange = async () => {
    const f = inp.files[0]; inp.remove(); if (!f) return;
    try {
      const u = await uploadFile(await slimImage(f)), atts = m.attachments.map((x) => (Logos.key(x.name) === Logos.key(a.name) ? { ...x, icon: u } : x));
      const { error } = await sb.from('alc_messages').update({ attachments: atts }).eq('id', m.id); if (error) throw error;
      m.attachments = atts; Logos.set(a.name, u); rerenderMsg(m.id); Sound.play('success'); toast(`Logo enregistré pour ${a.name}`);
    } catch (_) { toast("Le logo n'a pas pu être enregistré.", 'err'); }
  };
  inp.click();
}
async function jumpToMessage(id) {
  let n = $(`#feed .msg[data-id="${id}"]`);
  for (let i = 0; !n && i < 8 && S.hasMore; i++) { await loadMore(); n = $(`#feed .msg[data-id="${id}"]`); }
  if (!n) return toast('Ce message est introuvable dans ce salon.', 'err');
  glideTo(n, () => { n.classList.remove('flash', 'spot'); void n.offsetWidth; n.classList.add('flash', 'spot'); Sound.play('pop'); setTimeout(() => n.classList.remove('spot'), 2600); });
}
/* défilement animé jusqu'à un message : départ et arrivée en douceur, durée selon la distance.
   Fait à la main, car Windows coupe le défilement doux du navigateur quand ses propres animations sont désactivées. */
function glideTo(n, done) {
  const f = $('#feed'); if (!f || !n) return; cancelAnimationFrame(glideTo.raf); glideTo.stop?.();
  const goal = () => { const a = n.getBoundingClientRect(), b = f.getBoundingClientRect(); return Math.max(0, Math.min(f.scrollHeight - f.clientHeight, f.scrollTop + (a.top + a.height / 2) - (b.top + b.height / 2))); };
  const from = f.scrollTop, dist = Math.abs(goal() - from);
  if (dist < 4 || S.prefs.motion === false) { f.scrollTop = goal(); return done?.(); }
  const dur = Math.max(520, Math.min(1500, 420 + dist * 0.22)), t0 = performance.now(), ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  let stopped = false; const stop = () => { stopped = true; f.classList.remove('gliding'); f.removeEventListener('wheel', stop); f.removeEventListener('pointerdown', stop); };
  glideTo.stop = stop; f.addEventListener('wheel', stop, { passive: true, once: true }); f.addEventListener('pointerdown', stop, { passive: true, once: true }); f.classList.add('gliding');
  const step = (now) => {
    if (stopped || !n.isConnected) return stop();
    const p = Math.min(1, (now - t0) / dur); f.scrollTop = from + (goal() - from) * ease(p);
    if (p < 1) glideTo.raf = requestAnimationFrame(step); else { stop(); done?.(); }
  };
  glideTo.raf = requestAnimationFrame(step);
}
async function deleteChannel(c) {
  if (!c || !await confirmBox(c.parent_id ? 'Supprimer cette sous-catégorie ?' : 'Supprimer ce salon ?', delText(c), 'Supprimer')) return;
  const { error } = await sb.from('alc_channels').delete().eq('id', c.id); if (error) return toast('Suppression impossible.', 'err');
  await loadAll(); if (!channelOf(S.view.id)) openServer(c.server_id); else renderSide();
}
async function setChannelPrivate(c, on) {
  const { error } = await sb.from('alc_channels').update({ private: on, created_by: uid() }).eq('id', c.id); if (error) return toast('Modification refusée.', 'err');
  Sound.play(on ? 'on' : 'off'); toast(on ? 'Salon privé : toi seul peux le voir' : 'Salon de nouveau visible par les membres'); softReload();
}
async function setServerLocked(sid, on) {
  const { error } = await sb.from('alc_servers').update({ locked: on }).eq('id', sid); if (error) return toast('Modification refusée.', 'err');
  Sound.play(on ? 'on' : 'off'); toast(on ? 'Serveur fermé : plus personne ne peut entrer, même avec le code' : 'Serveur rouvert aux invitations'); softReload();
}
async function deleteServer(sid) {
  if (!await confirmBox('Supprimer ce serveur ?', 'Tous les salons et messages seront effacés définitivement.', 'Supprimer')) return;
  const { error } = await sb.from('alc_servers').delete().eq('id', sid); if (error) return toast('Suppression impossible.', 'err'); await loadAll(); goHome(); renderDock();
}
async function leaveServer(sid) {
  if (!await confirmBox('Quitter ce serveur ?', 'Il te faudra le code pour revenir.', 'Quitter')) return;
  await sb.from('alc_members').delete().eq('server_id', sid).eq('user_id', uid()); await loadAll(); goHome(); renderDock();
}
function markManyRead(ids) { ids.forEach((id) => { S.lastRead[id] = new Date().toISOString(); delete S.unread[id]; }); store.set('read:' + uid(), S.lastRead); ids.forEach((id) => Notif.clear(id)); renderDock(); renderSide(); renderMembers(); }
const copyText = (t, msg = 'Copié') => { navigator.clipboard?.writeText(t); toast(msg); Sound.play('pop'); };
async function quickRename(title, value, max, save) {
  openModal({ title, width: 400, body: `<input id="qrIn" maxlength="${max}" value="${esc(value)}" autofocus>`, foot: '<button class="btn" data-close>Annuler</button><button class="btn primary" id="qrOk">Enregistrer</button>',
    onMount(w, close) { const go = async () => { const v = $('#qrIn', w).value.trim(); if (!v) return; close(); await save(v); }; $('#qrOk', w).onclick = go; $('#qrIn', w).onkeydown = (e) => { if (e.key === 'Enter') go(); }; setTimeout(() => $('#qrIn', w).select(), 80); } });
}

/* ---------- logiciels épinglés (application Windows uniquement) ---------- */
const Apps = {
  list: () => store.get('apps', []),
  save(l) { store.set('apps', l); refreshHead(); },
  html() {
    return '';   /* fonction suspendue : la sélection d'un logiciel faisait supprimer l'application par l'antivirus de Windows */
    return `<span class="apps">${Apps.list().map((a, i) => `<button class="app" data-app="${i}" title="Lancer ${esc(a.name)}">${a.icon ? `<img src="data:image/png;base64,${esc(a.icon)}" alt="">` : esc(a.name.charAt(0).toUpperCase())}</button>`).join('')}<button class="app add ${Apps.list().length ? '' : 'wide'}" data-app-add title="Épingler un logiciel de ton PC pour le lancer d'ici en un clic">${icon('plus')}${Apps.list().length ? '' : '<span>Épingler un logiciel</span>'}</button></span>`;
  },
  async launch(i) { const a = Apps.list()[i]; if (!a) return; Sound.play('open'); let ok = false; try { ok = await window.qgLaunch(a.path); } catch (_) { /* application fermée */ } if (!ok) toast(`Impossible de lancer ${a.name}. Le fichier a peut-être été déplacé.`, 'err'); else toast(`${a.name} se lance`); },
  add() { return; toast('Choisis un logiciel ou un raccourci de ton PC : il apparaîtra ici avec son logo, et un clic le lancera'); try { window.qgPickApp(); } catch (_) { /* application fermée */ } },
};
window.qgAppPicked = (info) => {
  if (!info || !info.path) return; const l = Apps.list();
  if (l.some((a) => a.path.toLowerCase() === info.path.toLowerCase())) return toast('Ce logiciel est déjà épinglé.');
  if (l.length >= 10) return toast('10 logiciels épinglés au maximum.', 'err');
  l.push({ name: String(info.name || 'Logiciel').slice(0, 40), path: info.path, icon: /^[A-Za-z0-9+/=]+$/.test(info.icon || '') ? info.icon : '' }); Apps.save(l); Sound.play('success'); toast(`${info.name} est épinglé`);
};
$('#main').addEventListener('click', (e) => {
  const a = e.target.closest('[data-app]'); if (a) { e.stopPropagation(); return Apps.launch(+a.dataset.app); }
  if (e.target.closest('[data-app-add]')) { e.stopPropagation(); return Apps.add(); }
  const pb = e.target.closest('[data-pins]'); if (pb) { e.stopPropagation(); return pinsPop(pb); }
}, true);

/* ---------- menus du clic droit ---------- */
function ctxItems(t) {
  const app = t.closest('[data-app]');
  if (app) { const i = +app.dataset.app, a = Apps.list()[i]; if (!a) return null; return [
    ['Lancer', 'send', () => Apps.launch(i)],
    ['Renommer', 'edit', () => quickRename('Renommer le raccourci', a.name, 40, (v) => { const l = Apps.list(); l[i].name = v; Apps.save(l); })],
    ['Retirer', 'trash', () => { const l = Apps.list(); l.splice(i, 1); Apps.save(l); }, true]]; }

  const msg = t.closest('#feed .msg');
  if (msg) {
    const m = S.messages.find((x) => x.id === msg.dataset.id); if (!m) return null; const mine = m.author_id === uid(), sid = S.view.serverId, url = (m.content.match(URL_RE) || [])[0], img = t.closest('[data-zoom]');
    return [
      ['Répondre', 'reply', () => { S.replyTo = m; renderReplyBar(); $('#composerInput')?.focus(); }],
      ['Réagir', 'smile', (pos) => { msg.classList.add('menu-open'); emojiPop(pos, (em) => toggleRx(m.id, em)); }],
      [m.pinned ? 'Retirer l\'épingle' : 'Épingler', 'pin', () => togglePin(m.id)],
      img && ['Ouvrir l\'image', 'screen', () => img.click()],
      img && ['Copier l\'image', 'copy', () => copyImage(img.currentSrc || img.src)],
      img && ['Enregistrer l\'image sous…', 'down', () => saveImage(img.currentSrc || img.src, img.alt || 'image')],
      m.content && ['Copier le texte', 'copy', () => copyText(m.content, 'Texte copié')],
      url && ['Copier le lien', 'copy', () => copyText(url, 'Lien copié')],
      mine && m.content && ['Modifier', 'edit', () => startEdit(m.id)],
      url && ['Ouvrir le lien', 'screen', () => (window.qgOpenExternal ? window.qgOpenExternal(url) : window.open(url, '_blank', 'noopener'))],
      url && window.qgOpenPrivate && ['Ouvrir en navigation privée', 'lock', async () => { let ok = false; try { ok = await window.qgOpenPrivate(url); } catch (_) { /* application fermée */ } if (!ok) toast("Impossible d'ouvrir une fenêtre privée sur ce PC.", 'err'); }],
      mine && t.closest('.att-file') && ['Choisir le logo de ce fichier', 'eye', () => pickLogo(m, +t.closest('.att-file').dataset.ai)],
      mine && t.closest('.att-app') && ['Changer le nom affiché', 'edit', () => { const i = +t.closest('.att-app').dataset.ai, at = m.attachments[i]; quickRename('Nom affiché', at.label || at.name.replace(/\.[a-z0-9]{1,6}$/i, ''), 40, async (v) => { const atts = m.attachments.map((x, j) => (j === i ? { ...x, label: v } : x)); const { error } = await sb.from('alc_messages').update({ attachments: atts }).eq('id', m.id); if (error) return toast('Modification impossible.', 'err'); m.attachments = atts; rerenderMsg(m.id); }); }],
      (mine || (sid && isAdmin(sid))) && ['Supprimer', 'trash', () => msg.querySelector('[data-del]')?.click(), true],
    ];
  }
  const ch = t.closest('#side [data-chan]');
  if (ch) {
    const c = channelOf(ch.dataset.chan); if (!c) return null; const manage = canManageChannels(c.server_id);
    return [
      ['Ouvrir', c.kind === 'voice' ? 'volume' : 'hash', () => ch.click()],
      c.kind === 'text' && ['Marquer comme lu', 'check', () => markManyRead([c.id])],
      c.kind === 'text' && (Mute.get().ch[c.id] ? ['Réactiver les notifications du salon', 'bell', () => Mute.toggle('ch', c.id, c.name)] : ['Couper les notifications du salon', 'belloff', () => Mute.toggle('ch', c.id, c.name)]),
      c.kind === 'text' && window.qgOpenPrivate && [Priv.on(c.id) ? 'Liens en navigation normale' : 'Liens toujours en navigation privée', 'lock', () => { const v = !Priv.on(c.id); Priv.set(c.id, v); Sound.play(v ? 'on' : 'off'); toast(v ? `Dans ${c.name}, tes liens s'ouvrent en navigation privée` : `Dans ${c.name}, tes liens s'ouvrent normalement`); }],
      manage && !c.parent_id && ['Créer une sous-catégorie', 'plus', () => channelModal(null, c.kind, c)],
      manage && c.parent_id && channelOf(c.parent_id) && ['Nouvelle sous-catégorie ici', 'plus', () => channelModal(null, c.kind, channelOf(c.parent_id))],
      manage && [c.parent_id ? 'Modifier la sous-catégorie' : 'Modifier le salon', 'edit', () => channelModal(c)],
      manage && ['Renommer', 'edit', () => quickRename('Renommer le salon', c.name, 32, async (v) => { const { error } = await sb.from('alc_channels').update({ name: v }).eq('id', c.id); if (error) toast('Modification refusée.', 'err'); softReload(); })],
      manage && [c.private ? 'Rendre visible aux membres' : 'Rendre privé (toi seul)', 'lock', () => setChannelPrivate(c, !c.private)],
      manage && ['Nouveau salon', 'plus', () => channelModal(null, c.kind)],
      manage && [c.parent_id ? 'Supprimer la sous-catégorie' : 'Supprimer le salon', 'trash', () => deleteChannel(c), true],
    ];
  }
  const fd = t.closest('#dock [data-folder]');
  if (fd) { const f = Folders.list().find((x) => x.id === fd.dataset.folder); if (!f) return null; return [
    [f.open ? 'Replier le groupe' : 'Déplier le groupe', 'hash', () => fd.click()],
    ['Renommer et changer la couleur', 'edit', () => Folders.edit(f, false)],
    ['Tout marquer comme lu', 'check', () => markManyRead(S.channels.filter((c) => f.servers.includes(c.server_id)).map((c) => c.id))],
    ['Défaire le groupe', 'trash', () => Folders.save(Folders.list().filter((x) => x.id !== f.id)), true]]; }
  const sv = t.closest('#dock [data-server]');
  if (sv) {
    const sid = sv.dataset.server, s = serverOf(sid); if (!s) return null; const admin = isAdmin(sid), owner = isOwner(sid);
    return [
      Folders.of(sid) && ['Sortir du groupe', 'out', () => Folders.remove(sid)],
      ['Ouvrir', 'hash', () => openServer(sid)],
      ['Marquer comme lu', 'check', () => markManyRead(S.channels.filter((c) => c.server_id === sid).map((c) => c.id))],
      Mute.get().sv[sid] ? ['Réactiver les notifications du serveur', 'bell', () => Mute.toggle('sv', sid, s.name)] : ['Couper les notifications de tout le serveur', 'belloff', () => Mute.toggle('sv', sid, s.name)],
      ...(Lock.has(sid)
        ? [Lock.open(sid) && ['Verrouiller maintenant', 'lock', () => { if (S.view.serverId === sid) goHome(); else Lock.close(sid); toast('Serveur verrouillé'); }],
           ['Changer le code d\'accès', 'lock', () => Lock.form(sid, 'change')], ['Retirer le code d\'accès', 'x', () => Lock.form(sid, 'remove')]]
        : [['Créer un code d\'accès', 'lock', () => Lock.form(sid, 'create')]]),
      ['Copier le code d\'invitation', 'copy', () => copyText(s.invite_code, 'Code copié')],
      admin && ['Réglages du serveur', 'gear', () => { if (S.view.serverId !== sid) openServer(sid); serverSettingsModal(sid); }],
      admin && ['Renommer', 'edit', () => quickRename('Renommer le serveur', s.name, 40, async (v) => { const { error } = await sb.from('alc_servers').update({ name: v }).eq('id', sid); if (error) toast('Modification refusée.', 'err'); softReload(); })],
      admin && [s.locked ? 'Rouvrir aux invitations' : 'Fermer le serveur (personne n\'entre)', 'lock', () => setServerLocked(sid, !s.locked)],
      owner ? ['Supprimer le serveur', 'trash', () => deleteServer(sid), true] : ['Quitter le serveur', 'out', () => leaveServer(sid), true],
    ];
  }
  if (t.closest('.me')) return [
    ['Modifier mon profil', 'edit', () => settingsModal()],
    ['Changer d\'ambiance', 'smile', () => settingsModal()],
    ['Mes notes', 'chat', () => openNotes()],
    ['Copier mon pseudo', 'copy', () => copyText(S.me.username, 'Pseudo copié')],
    ['Se déconnecter', 'out', () => signOut(), true],
  ];
  if (t.closest('[data-notes]')) return [['Ouvrir mes notes', 'chat', () => openNotes()]];
  const dmRow = t.closest('[data-dm]'), card = t.closest('[data-card]') || t.closest('[data-vp]'), fr = t.closest('[data-person]');
  const pid = dmRow ? dmOther(S.dms.find((d) => d.id === dmRow.dataset.dm) || {}).id : card ? card.dataset.card || card.dataset.vp : fr ? fr.dataset.person : null;
  if (pid) {
    if (pid === uid()) return [['Modifier mon profil', 'edit', () => settingsModal()]];
    const p = prof(pid), friend = friendsOf().some((f) => f.id === pid), anchor = dmRow || card || fr;
    return [
      ['Voir le profil', 'users', () => profileCard(pid, anchor)],
      friend && ['Envoyer un message', 'chat', () => openDm(pid)],
      friend && ['Appeler', 'phone', async () => { await openDm(pid); startDmCall(); }],
      ['Copier son pseudo', 'copy', () => copyText(p.username, 'Pseudo copié')],
      dmRow && ['Marquer comme lu', 'check', () => markManyRead([dmRow.dataset.dm])],
      dmWith(pid) && (Mute.get().dm[dmWith(pid).id] ? ['Réactiver ses notifications', 'bell', () => Mute.toggle('dm', dmWith(pid).id, p.display_name)] : ['Couper ses notifications', 'belloff', () => Mute.toggle('dm', dmWith(pid).id, p.display_name)]),
      !friend && ['Ajouter en ami', 'plus', () => addFriend(p.username)],
      friend && ['Retirer des amis', 'x', async () => { if (!await confirmBox('Retirer cet ami ?', `${p.display_name} ne sera plus dans ta liste. Vos messages restent.`, 'Retirer')) return; const f = S.friendships.find((x) => [x.requester, x.addressee].includes(pid)); if (f) answerFriend(f.id, false); }, true],
    ];
  }
  if (t.closest('#dock [data-home]')) return [['Amis', 'users', () => goHome()], ['Mes notes', 'chat', () => openNotes()]];
  if (t.closest('#side .side-list') && S.view.serverId && canManageChannels(S.view.serverId)) return [['Nouveau salon', 'plus', () => channelModal(null, 'text')], ['Nouveau salon vocal', 'volume', () => channelModal(null, 'voice')]];
  if (t.closest('#dock')) return [['Créer ou rejoindre un serveur', 'plus', () => serverModal()], ['Réglages', 'gear', () => settingsModal()]];
  return null;
}
/* clic droit sur les boutons micro, casque ou caméra : choisir ses périphériques */
function deviceMenu(e) {
  const b = e.target.closest?.('[data-call="mute"],[data-call="deaf"],[data-call="cam"]'); if (!b || !navigator.mediaDevices?.enumerateDevices) return false;
  e.preventDefault(); const pos = { left: e.clientX, right: e.clientX, top: e.clientY - 6, bottom: e.clientY - 6 };
  navigator.mediaDevices.enumerateDevices().then((all) => {
    const cur = Dev.get(), first = { mute: 'mic', deaf: 'out', cam: 'cam' }[b.dataset.call];
    const secs = [['mic', 'audioinput', 'Micro', 'Micro'], ['out', 'audiooutput', 'Casque ou haut-parleurs', 'Sortie audio'], ['cam', 'videoinput', 'Caméra', 'Caméra']].filter((x) => x[0] === first);   /* chaque bouton ne règle que son propre appareil */
    const html = secs.map(([key, kind, title, generic]) => {
      const list = all.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'); if (kind === 'audiooutput' && !('setSinkId' in HTMLMediaElement.prototype)) return '';
      const row = (id, label) => `<button class="mi ${((cur[key] || '') === id) ? 'sel' : ''}" data-dev="${key}" data-id="${esc(id)}">${icon((cur[key] || '') === id ? 'check' : key === 'mic' ? 'mic' : key === 'out' ? 'head' : 'video')}<span>${esc(label)}</span></button>`;
      return `<div class="vm-sec">${title}</div>${row('', 'Par défaut de Windows')}${list.map((d, i) => row(d.deviceId, (d.label || `${generic} ${i + 1}`).replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, ''))).join('')}`;
    }).join('');
    const pop = openPop(pos, html, { cls: 'ctx vm dev' });
    pop.onclick = async (ev) => {
      const r = ev.target.closest('[data-dev]'); if (!r) return; closePops(); const k = r.dataset.dev, id = r.dataset.id || null; Sound.play('pop');
      if (k === 'mic') await switchMic(id); else if (k === 'cam') await switchCam(id); else switchOut(id);
      toast(`${k === 'mic' ? 'Micro' : k === 'cam' ? 'Caméra' : 'Sortie audio'} : ${r.textContent.trim()}`);
    };
  }).catch(() => toast('Impossible de lister les périphériques.', 'err'));
  return true;
}
/* pendant un appel : clic droit sur quelqu'un (sa vignette ou son nom dans le salon vocal) pour régler son volume chez soi */
function voiceMenu(e) {
  const c = S.call, n = e.target.closest?.('#stage .tile[data-uid], #side [data-vp]'); if (!c || !n || e.target.closest('.pop')) return false;
  const pid = n.dataset.uid || n.dataset.vp, inRoom = roomPeers(c.id).find((x) => x.uid === pid); if (!inRoom && pid !== uid()) return false;
  e.preventDefault(); const p = prof(pid), pos = { left: e.clientX, right: e.clientX, top: e.clientY - 6, bottom: e.clientY - 6 };
  const isScreen = n.classList.contains('screen'), full = () => { if (document.fullscreenElement) document.exitFullscreen(); else n.requestFullscreen?.(); };
  if (pid === uid() && isScreen) {
    /* mon propre partage d'écran : ses réglages à lui */
    const has = !!c.screenStream?.getAudioTracks().length, on = has && c.screenStream.getAudioTracks()[0].enabled, mode = store.get('shareMode', 'detail');
    const pop = openPop(pos, `<div class="vm-head">${avatar(p, 30)}<b>Ton partage d'écran</b><span>${has ? (on ? 'Avec le son du PC' : 'Son coupé') : 'Sans le son'}</span></div>
      <button class="mi" data-a="change">${icon('screen')}<span>Partager autre chose (écran ou fenêtre)</span></button>
      <button class="mi" data-a="sound">${icon(has && on ? 'volume' : 'volume')}<span>${has ? (on ? 'Couper le son du partage' : 'Réactiver le son du partage') : 'Relancer le partage avec le son du PC'}</span></button>
      <div class="vm-sec">Qualité</div>
      <button class="mi ${mode === 'detail' ? 'sel' : ''}" data-a="detail">${icon(mode === 'detail' ? 'check' : 'eye')}<span>Priorité à la netteté (texte, bureau)</span></button>
      <button class="mi ${mode === 'motion' ? 'sel' : ''}" data-a="motion">${icon(mode === 'motion' ? 'check' : 'video')}<span>Priorité à la fluidité (jeux, vidéos)</span></button>
      <div class="vm-sec"></div>
      <button class="mi" data-a="full">${icon('eye')}<span>Voir en plein écran</span></button>
      <button class="mi danger" data-a="stop">${icon('x')}<span>Arrêter le partage</span></button>`, { cls: 'ctx vm dev' });
    pop.onclick = (ev) => {
      const a = ev.target.closest('[data-a]')?.dataset.a; if (!a) return; closePops();
      if (a === 'stop') toggleScreen(); else if (a === 'change') restartShare(); else if (a === 'sound') toggleShareSound(); else if (a === 'full') full();
      else { store.set('shareMode', a); applyShareMode(c); Sound.play('pop'); toast(a === 'motion' ? 'Partage réglé sur la fluidité' : 'Partage réglé sur la netteté'); }
    };
    return true;
  }
  if (pid === uid()) {
    const pop = openPop(pos, `<div class="vm-head">${avatar(p, 30)}<b>${esc(p.display_name)}</b><span>Toi</span></div><button class="mi" data-a="mute">${icon(c.muted ? 'mic' : 'micOff')}${c.muted ? 'Réactiver mon micro' : 'Couper mon micro'}</button><button class="mi" data-a="deaf">${icon('head')}${c.deaf ? 'Réentendre tout le monde' : 'Ne plus rien entendre'}</button>${c.screen ? `<button class="mi danger" data-a="stop">${icon('x')}Arrêter mon partage d'écran</button>` : ''}`, { cls: 'ctx vm' });
    pop.onclick = (ev) => { const a = ev.target.closest('[data-a]')?.dataset.a; if (!a) return; closePops(); if (a === 'mute') toggleMute(); else if (a === 'stop') toggleScreen(); else toggleDeaf(); };
    return true;
  }
  const v = Vol.get(pid), pct = (x) => Math.round(x * 100) + ' %', hasScreen = !!inRoom.screen, shareHasSound = hasScreen && !!c.peers.get(pid)?.audios.has(inRoom.screen);
  const slider = (key, label, val) => `<label class="vm-row"><span>${label}<b data-out="${key}">${pct(val)}</b></span><input type="range" min="0" max="2" step="0.05" value="${val}" data-vol="${key}" style="--p:${val * 50}%"></label>`;
  const pop = openPop(pos, `<div class="vm-head">${avatar(p, 30)}<b>${esc(p.display_name)}</b><span>${isScreen ? "Son partage d'écran · pour toi seul" : 'Réglages pour toi seul'}</span></div>
    ${isScreen ? '' : slider('mic', 'Volume de sa voix (micro)', v.mic) + `<button class="mi" data-a="mute">${icon(v.muted ? 'mic' : 'micOff')}<span>${v.muted ? 'Le réentendre' : 'Le rendre muet pour moi'}</span></button>`}
    ${shareHasSound ? slider('screen', "Son de son partage d'écran", v.screen) : hasScreen ? '<p class="vm-note">Son partage d\'écran est envoyé sans le son du PC : il n\'y a rien à régler de ce côté.</p>' : '<p class="vm-note">Le réglage du son de son partage d\'écran apparaît ici quand il partage son écran.</p>'}
    ${isScreen ? `<button class="mi" data-a="full">${icon('eye')}<span>Voir en plein écran</span></button>` : ''}
    <button class="mi" data-a="reset">${icon('check')}<span>Remettre à 100 %</span></button><button class="mi" data-a="profile">${icon('users')}<span>Voir le profil</span></button>`, { cls: 'ctx vm' });
  pop.oninput = (ev) => { const r = ev.target.closest('[data-vol]'); if (!r) return; const val = +r.value; r.style.setProperty('--p', val * 50 + '%'); pop.querySelector(`[data-out="${r.dataset.vol}"]`).textContent = pct(val); Vol.set(pid, { [r.dataset.vol]: val, ...(r.dataset.vol === 'mic' && val > 0 ? { muted: false } : {}) }); };
  pop.onclick = (ev) => {
    const a = ev.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'profile') { closePops(); return profileCard(pid, n); }
    if (a === 'full') { closePops(); return full(); }
    if (a === 'mute') { Vol.set(pid, { muted: !Vol.get(pid).muted }); Sound.play(Vol.get(pid).muted ? 'mute' : 'unmute'); }
    if (a === 'reset') { Vol.set(pid, { mic: 1, screen: 1, muted: false }); Sound.play('on'); }
    closePops(); renderStage();
  };
  return true;
}
document.addEventListener('contextmenu', (e) => {
  const t = e.target; if (!S.me) return;
  if (deviceMenu(e) || voiceMenu(e)) return;
  if (t.closest('input,textarea,.modal,.pop,video,.yt')) return;
  const items = (ctxItems(t) || []).filter(Boolean);
  if (!items.length) { if (window.QG_APP) e.preventDefault(); return; }
  e.preventDefault();
  const pos = { left: e.clientX, right: e.clientX, top: e.clientY - 6, bottom: e.clientY - 6 }, mEl = t.closest('#feed .msg');
  const quick = mEl ? `<div class="ctx-rx">${['👍', '❤️', '😂', '🔥', '😮', '😢'].map((x) => `<button data-rxq="${x}">${x}</button>`).join('')}</div>` : '';
  const p = openPop(pos, quick + items.map((it, i) => `<button class="mi ${it[3] ? 'danger' : ''}" data-i="${i}">${icon(it[1])}${esc(it[0])}</button>`).join(''), { cls: 'ctx' });
  mEl?.classList.add('menu-open');
  p.onclick = (ev) => {
    const r = ev.target.closest('[data-rxq]'); if (r) { closePops(); return toggleRx(mEl.dataset.id, r.dataset.rxq); }
    const b = ev.target.closest('[data-i]'); if (!b) return; closePops(); items[+b.dataset.i][2](pos);
  };
});

/* ---------- carte de profil au survol d'un membre ou de soi ---------- */
(() => {
  let timer = 0, live = null;
  document.addEventListener('mouseover', (e) => {
    const a = e.target.closest?.('#members [data-card], #side .me'); if (!a || S.dragging) return;
    const sel = a.dataset.card ? `#members [data-card="${a.dataset.card}"]` : '#side .me'; if (live && live.sel === sel && live.el.isConnected) return;
    clearTimeout(timer); timer = setTimeout(() => {
      const now = document.querySelector(sel + ':hover'); if (!now) return;
      if ($('#popHost .pop') && !(live && live.el.isConnected)) return;          /* un menu est déjà ouvert : on ne le remplace pas */
      if ($('.modal-wrap')) return;
      const el = profileCard(now.dataset.card || uid(), now); if (!el) return; el.classList.add('hover-card'); live = { sel, el, miss: 0 };
    }, 380);
  });
  document.addEventListener('mouseout', (e) => { if (e.target.closest?.('#members [data-card], #side .me')) clearTimeout(timer); });
  setInterval(() => {
    if (!live) return; if (!live.el.isConnected) { live = null; return; }
    if (live.el.matches(':hover') || document.querySelector(live.sel + ':hover')) { live.miss = 0; return; }
    if (++live.miss >= 2) { const gone = live.el; live = null; gone.classList.add('closing'); setTimeout(() => gone.remove(), 240); }
  }, 160);
})();
