/* QG — navigation, colonnes, amis, réglages, serveurs */
function setView(v) {
  /* serveur protégé par un code : on le demande d'abord ; la base ne livre rien tant qu'il n'est pas saisi */
  if (v.serverId && Lock.shut(v.serverId)) {
    if (!S.view || !document.querySelector('#main > *') || S.view.serverId === v.serverId) setView({ type: 'home' });
    Lock.ask(v.serverId).then(async (ok) => { if (!ok) return; try { await loadAll(); syncRooms(); } catch (_) { /* on entre quand même */ } renderDock(); setView(v); });
    return;
  }
  if (S.view && S.view.serverId && S.view.serverId !== v.serverId) Lock.close(S.view.serverId);
  const prev = S.view, oldConv = convId();
  if (oldConv) { S.msgCache.delete(oldConv); S.msgCache.set(oldConv, { messages: S.messages.slice(-120), hasMore: S.hasMore || S.messages.length > 120 }); while (S.msgCache.size > 6) S.msgCache.delete(S.msgCache.keys().next().value); }   /* pour un retour instantané */
  S.view = v; S.replyTo = null; S.pending = [];
  if (v.serverId) store.set('lastChan:' + v.serverId, v.id);
  store.set('view:' + uid(), v);
  $('#shell').classList.remove('nav-open');
  const sameCtx = (prev.serverId || null) === (v.serverId || null) && !!$('#side .side-list');
  if ($('#dock .dock-item')) markDock(); else renderDock();
  const rowThere = v.type === 'home' || !v.id || !!$(`#side [data-chan="${v.id}"],#side [data-dm="${v.id}"]`) || (v.type === 'dm' && isNotes(v.id));
  /* un salon et ses sous-catégories forment une famille : en changer redessine la liste pour déplier les bonnes sous-catégories */
  const fam = (x) => { const c = x && x.id && channelOf(x.id); return c ? (c.parent_id && channelOf(c.parent_id) ? c.parent_id : c.id) : null; };
  if (sameCtx && rowThere && fam(prev) === fam(v)) markSide();          /* même serveur : rien n'est redessiné, la sélection glisse simplement */
  else if (sameCtx) renderSide();               /* salon tout juste créé, ou autre famille de salons à déplier */
  else {
    renderSide(); renderMembers();
    const sd = $('#side'); sd.classList.remove('enter'); void sd.offsetWidth; sd.classList.add('enter'); clearTimeout(setView.t); setView.t = setTimeout(() => sd.classList.remove('enter'), 700);
  }
  if ((prev.serverId || null) !== (v.serverId || null)) applyPrefs();
  if (!swapMain(prev, v)) renderMain();
}
function markDock() {
  const v = S.view, home = v.type === 'home' || v.type === 'dm';
  $$('#dock .dock-item').forEach((b) => { if (b.dataset.home != null) b.classList.toggle('on', home); else if (b.dataset.server) b.classList.toggle('on', v.serverId === b.dataset.server); });
}
function markSide() {
  const v = S.view;
  $$('#side .side-list .row').forEach((r) => r.classList.toggle('on', r.dataset.friends != null ? v.type === 'home' : r.dataset.notes != null ? v.type === 'dm' && isNotes(v.id) : (r.dataset.dm || r.dataset.chan) === v.id));
  placePill(true);
}
/* la surbrillance du salon actif est un seul élément qui glisse d'une ligne à l'autre */
function placePill(anim) {
  const list = $('#side .side-list'); if (!list) return; let pill = list.querySelector('.side-pill');
  if (!pill) { pill = el('<i class="side-pill"></i>'); list.prepend(pill); anim = false; }
  const on = list.querySelector('.row.on'); if (!on) { pill.style.opacity = 0; return; }
  if (!anim) pill.style.transition = 'none';
  pill.style.opacity = 1; pill.style.transform = `translate(${on.offsetLeft}px,${on.offsetTop}px)`; pill.style.width = on.offsetWidth + 'px'; pill.style.height = on.offsetHeight + 'px';
  if (!anim) { void pill.offsetWidth; pill.style.transition = ''; }
}
function goHome() { setView({ type: 'home' }); }
function openServer(sid) {
  const chans = S.channels.filter((c) => c.server_id === sid);
  const last = chans.find((c) => c.id === store.get('lastChan:' + sid, null) && c.kind === 'text');
  const c = last || chans.find((x) => x.kind === 'text') || chans[0];
  if (c) setView({ type: c.kind === 'voice' ? 'voice' : 'channel', id: c.id, serverId: sid }); else setView({ type: 'channel', id: null, serverId: sid });
}
async function openDm(otherId) {
  let dm = dmWith(otherId);
  if (!dm) {
    const { data, error } = await sb.rpc('alc_open_dm', { p_other: otherId });
    if (error) return toast("Impossible d'ouvrir la conversation.", 'err');
    await loadAll(); dm = S.dms.find((d) => d.id === data);
  }
  if (dm) setView({ type: 'dm', id: dm.id });
}

/* ---------- dock ---------- */
/* groupes de serveurs : rangement personnel, enregistré sur l'appareil */
const Folders = {
  key: () => 'folders:' + uid(),
  list() { return store.get(Folders.key(), []).map((f) => ({ ...f, servers: (f.servers || []).filter((id) => serverOf(id)) })).filter((f) => f.servers.length >= 2); },
  save(l) { store.set(Folders.key(), l.filter((f) => f.servers.length >= 2)); renderDock(); },
  of: (sid) => Folders.list().find((f) => f.servers.includes(sid)),
  remove(sid) { Folders.save(Folders.list().map((f) => ({ ...f, servers: f.servers.filter((x) => x !== sid) }))); },
  edit(f, isNew) {
    let color = safeColor(f.color, ACCENTS[1]);
    openModal({
      title: isNew ? 'Nouveau groupe de serveurs' : 'Modifier le groupe', width: 420,
      body: `<label class="field"><span>Nom du groupe</span><input id="fdName" maxlength="24" value="${esc(f.name || '')}" placeholder="Jeux, Travail, Perso…" autofocus></label>
        <div class="field" style="margin:0"><span>Couleur</span><div class="swatches" id="fdColor">${ACCENTS.map((c) => `<button class="sw ${c === color ? 'on' : ''}" style="--c:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}</div></div>`,
      foot: `${isNew ? '' : '<button class="btn danger" id="fdDel" style="margin-right:auto">Défaire le groupe</button>'}<button class="btn" data-close>Annuler</button><button class="btn primary" id="fdOk">${isNew ? 'Créer le groupe' : 'Enregistrer'}</button>`,
      onMount(w, close) {
        $('#fdColor', w).onclick = (e) => { const b = e.target.closest('.sw'); if (!b) return; color = b.dataset.c; $$('.sw', w).forEach((x) => x.classList.toggle('on', x === b)); Sound.play('pop'); };
        const ok = () => { const l = Folders.list().filter((x) => x.id !== f.id); l.push({ ...f, name: $('#fdName', w).value.trim() || 'Groupe', color, open: true }); close(); Folders.save(l); Sound.play('success'); };
        $('#fdOk', w).onclick = ok; $('#fdName', w).onkeydown = (e) => { if (e.key === 'Enter') ok(); };
        if (!isNew) $('#fdDel', w).onclick = () => { close(); Folders.save(Folders.list().filter((x) => x.id !== f.id)); Sound.play('off'); };
      },
    });
  },
};
function renderDock() {
  const v = S.view, homeOn = v.type === 'home' || v.type === 'dm';
  const dmUnread = S.dms.reduce((n, d) => n + (unreadOn(d.id) ? 1 : 0), 0);
  const pend = S.friendships.filter((f) => f.status === 'pending' && f.addressee === uid()).length;
  const unreadOf = (s) => S.channels.some((c) => c.server_id === s.id && unreadOn(c.id));
  const inner = (s, live = true) => (s.icon_url && safeUrl(s.icon_url) ? `<span class="av-m">${mediaHTML(s.icon_url, live)}</span>` : esc(s.name.trim().slice(0, 2).toUpperCase()));
  const tile = (s) => `<button class="dock-item ${v.serverId === s.id ? 'on' : ''}" data-server="${s.id}" title="${esc(s.name)}">${inner(s)}${unreadOf(s) ? '<i class="badge" style="min-width:12px;width:12px;height:12px;padding:0"></i>' : ''}${Lock.has(s.id) ? `<i class="lockb ${Lock.open(s.id) ? 'open' : ''}" title="Protégé par ton code">${icon('lock')}</i>` : ''}</button>`;
  const folders = Folders.list(), done = new Set(); let srv = '';
  S.servers.forEach((s) => {
    const f = folders.find((x) => x.servers.includes(s.id)); if (!f) { srv += tile(s); return; }
    if (done.has(f.id)) return; done.add(f.id); const list = f.servers.map(serverOf).filter(Boolean), c = safeColor(f.color, ACCENTS[1]);
    srv += f.open
      ? `<div class="dock-group" style="--fc:${c}"><button class="dock-folder-head" data-folder="${esc(f.id)}" title="${esc(f.name)} · cliquer pour replier"><span>${esc(f.name.slice(0, 7))}</span></button>${list.map(tile).join('')}</div>`
      : `<button class="dock-folder ${list.some((s2) => s2.id === v.serverId) ? 'on' : ''}" data-folder="${esc(f.id)}" style="--fc:${c}" title="${esc(f.name)} · ${list.length} serveurs"><span class="ff-grid">${list.slice(0, 4).map((s2) => `<i class="ff-i">${inner(s2, false)}</i>`).join('')}</span>${list.some(unreadOf) ? '<i class="badge" style="min-width:12px;width:12px;height:12px;padding:0"></i>' : ''}</button>`;
  });
  setHTML($('#dock'), `
    <button class="dock-item ${homeOn ? 'on' : ''}" data-home title="Amis et messages privés">${icon('users')}${dmUnread + pend ? `<i class="badge">${dmUnread + pend}</i>` : ''}</button>
    <i class="dock-sep"></i>${srv}
    <button class="dock-item ghost" data-new-server title="Créer ou rejoindre un serveur">${icon('plus')}</button>
    <i class="dock-spacer"></i>
    <button class="dock-item ghost" data-settings title="Réglages" style="border-style:solid">${icon('gear')}</button>`);
}
const dockDrag = { moved: false };
$('#dock').addEventListener('click', (e) => {
  if (dockDrag.moved) { dockDrag.moved = false; return; }
  const b = e.target.closest('button'); if (!b) return; Sound.play('tick');
  if (b.dataset.folder) { const l = Folders.list(), f = l.find((x) => x.id === b.dataset.folder); if (f) { f.open = !f.open; Folders.save(l); } return; }
  if (b.dataset.home != null) goHome(); else if (b.dataset.server) openServer(b.dataset.server);
  else if (b.dataset.newServer != null) serverModal(); else if (b.dataset.settings != null) settingsModal();
});
/* glisser un serveur sur un autre pour créer un groupe, sur un groupe pour l'y ajouter, ou hors d'un groupe pour l'en sortir */
$('#dock').addEventListener('pointerdown', (e) => {
  const from = e.target.closest('[data-server]'); if (!from || e.button) return;
  const sid = from.dataset.server, x0 = e.clientX, y0 = e.clientY; let ghost = null, target = null;
  /* au doigt : un appui long (sans bouger) est nécessaire pour déplacer un serveur ; sinon la barre défile normalement */
  const touch = e.pointerType === 'touch'; let held = !touch;
  const hold = touch ? setTimeout(() => { held = true; try { navigator.vibrate && navigator.vibrate(12); } catch (_) { /* pas de vibreur */ } from.classList.add('lifting'); }, 420) : 0;
  const move = (ev) => {
    if (!ghost) {
      if (!held) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 9) { clearTimeout(hold); end(null); } return; }
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      ghost = from.cloneNode(true); ghost.classList.add('dock-ghost'); document.body.append(ghost); from.classList.add('lifting'); Sound.play('pop');
    }
    ev.preventDefault(); ghost.style.left = ev.clientX - 23 + 'px'; ghost.style.top = ev.clientY - 23 + 'px';
    const el = document.elementFromPoint(ev.clientX, ev.clientY), t = el && (el.closest('#dock [data-server]') || el.closest('#dock [data-folder]') || el.closest('#dock .dock-group'));
    const nt = t && t !== from ? t : null; if (nt !== target) { target?.classList.remove('drop-target'); target = nt; target?.classList.add('drop-target'); }
  };
  const end = (ev) => {
    clearTimeout(hold); document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', end); document.removeEventListener('pointercancel', end);
    if (!ghost) { if (touch) from.classList.remove('lifting'); return; } ghost.remove(); from.classList.remove('lifting'); target?.classList.remove('drop-target'); dockDrag.moved = true; setTimeout(() => { dockDrag.moved = false; }, 300);
    const l = Folders.list(), mine = l.find((f) => f.servers.includes(sid));
    const fid = target && (target.dataset.folder || target.querySelector?.('[data-folder]')?.dataset.folder), tsid = target && target.dataset.server;
    const strip = () => l.forEach((f) => { f.servers = f.servers.filter((x) => x !== sid); });
    if (fid) { const f = l.find((x) => x.id === fid); if (f && !f.servers.includes(sid)) { strip(); f.servers.push(sid); f.open = true; Folders.save(l); Sound.play('success'); toast(`Ajouté au groupe ${f.name}`); } return; }
    if (tsid && tsid !== sid) {
      const tf = l.find((f) => f.servers.includes(tsid));
      if (tf) { if (tf !== mine) { strip(); tf.servers.push(sid); Folders.save(l); Sound.play('success'); } return; }
      strip(); store.set(Folders.key(), l.filter((f) => f.servers.length >= 2)); return Folders.edit({ id: crypto.randomUUID(), name: '', color: ACCENTS[1], servers: [tsid, sid], open: true }, true);
    }
    const inDock = ev && document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#dock .dock-group');
    if (mine && !inDock) { strip(); Folders.save(l); Sound.play('off'); toast('Serveur sorti du groupe'); }
  };
  document.addEventListener('pointermove', move, { passive: false }); document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
});

/* ---------- colonne latérale ---------- */
function renderSide() {
  if (S.dragging) return;   /* on ne redessine pas pendant qu'un salon est déplacé */
  const v = S.view; let head, list;
  if (v.serverId) {
    const s = serverOf(v.serverId); if (!s) return;
    const chans = S.channels.filter((c) => c.server_id === s.id), manage = canManageChannels(s.id);
    /* sous-catégories : rangées sous leur salon, affichées quand ce salon (ou l'une d'elles) est ouvert */
    const kids = (c) => chans.filter((k) => k.parent_id === c.id), top = (c) => !c.parent_id || !chans.some((p) => p.id === c.parent_id);
    const cur = channelOf(v.id), openFam = cur ? (cur.parent_id && chans.some((p) => p.id === cur.parent_id) ? cur.parent_id : cur.id) : null;
    const family = (c) => { const ks = kids(c); if (!ks.length) return row(c); const open = openFam === c.id;
      return row(c, ks, open) + (open ? `<div class="subs">${ks.map((k) => row(k)).join('')}</div>` : ''); };
    const row = (c, ks = null, open = false) => {
      const on = v.id === c.id, peers = c.kind === 'voice' ? roomPeers(c.id) : [], sub = !top(c);
      const kidUnread = ks && !open && ks.some((k) => unreadOn(k.id));
      if (sub) return `<button class="row sub ${on ? 'on' : ''} ${unreadOn(c.id) ? 'unread' : ''}" data-chan="${c.id}" data-kind="${c.kind}" data-parent="${c.parent_id}"><span class="branch"></span><span class="emo">${emo(c.emoji)}</span><span class="name">${esc(c.name)}</span>${pipHTML(c.id)}${c.private ? `<span class="lock" title="Privé">${icon('lock')}</span>` : ''}</button>` +
        (peers.length ? `<div class="voice-peers sub">${peers.map((p) => `<div class="voice-peer person" data-vp="${p.uid}" style="--c:${safeColor(prof(p.uid).accent)}">${avatar(prof(p.uid), 22)}<span>${esc(prof(p.uid).display_name)}</span>${p.muted ? icon('micOff') : ''}</div>`).join('')}</div>` : '');
      return `<button class="row ${on ? 'on' : ''} ${unreadOn(c.id) || kidUnread ? 'unread' : ''} ${ks ? 'has-subs' : ''} ${open ? 'open' : ''}" data-chan="${c.id}" data-kind="${c.kind}" data-parent=""><span class="emo">${emo(c.emoji)}</span><span class="name">${esc(c.name)}</span>${ks ? `<span class="subs-n" title="${ks.length} sous-catégorie${ks.length > 1 ? 's' : ''}">${ks.length}</span>` : ''}${pipHTML(c.id)}${c.private ? `<span class="lock" title="Salon privé">${icon('lock')}</span>` : ''}${manage ? `<span class="gear" data-edit-chan="${c.id}" title="Modifier">${icon('gear')}</span>` : ''}</button>` +
        (peers.length ? `<div class="voice-peers">${peers.map((p) => `<div class="voice-peer person" data-vp="${p.uid}" style="--c:${safeColor(prof(p.uid).accent)}">${avatar(prof(p.uid), 22)}<span>${esc(prof(p.uid).display_name)}</span>${p.muted ? icon('micOff') : ''}</div>`).join('')}</div>` : '');
    };
    head = `<h2>${esc(s.name)}</h2><button class="icon-btn" data-server-settings title="Réglages du serveur">${icon('more')}</button>`;
    list = `<div class="side-label"><span>Salons</span>${manage ? `<button data-add-chan="text" title="Nouveau salon">${icon('plus')}</button>` : ''}</div>${chans.filter((c) => c.kind === 'text' && top(c)).map(family).join('')}
      <div class="side-label"><span>Vocal</span>${manage ? `<button data-add-chan="voice" title="Nouveau salon vocal">${icon('plus')}</button>` : ''}</div>${chans.filter((c) => c.kind === 'voice' && top(c)).map(family).join('')}`;
  } else {
    const pend = S.friendships.filter((f) => f.status === 'pending' && f.addressee === uid()).length;
    const dms = S.dms.filter((d) => d.user_a !== d.user_b).map((d) => ({ d, o: dmOther(d) })).sort((a, b) => (unreadOn(b.d.id) ? 1 : 0) - (unreadOn(a.d.id) ? 1 : 0));
    head = '<span class="logo-tile mini">QG</span><h2>QG</h2>';
    list = `<button class="row ${v.type === 'home' ? 'on' : ''}" data-friends><span class="emo">${icon('users')}</span><span class="name">Amis</span>${pend ? `<i class="badge">${pend}</i>` : ''}</button>
      <button class="row ${v.type === 'dm' && isNotes(v.id) ? 'on' : ''}" data-notes><span class="emo">📝</span><span class="name">Mes notes</span></button>
      <div class="side-label"><span>Messages privés</span></div>
      ${dms.map(({ d, o }) => `<button class="row person ${v.id === d.id ? 'on' : ''} ${unreadOn(d.id) ? 'unread' : ''}" data-dm="${d.id}" style="--c:${safeColor(o.accent)}">${avatar(o, 32, true)}<span class="name">${esc(o.display_name)}<span class="sub">@${esc(o.username)}</span></span>${pipHTML(d.id)}</button>`).join('') || '<p style="padding:8px 12px;font-size:13px;color:var(--ink-3)">Ajoute un ami pour lui écrire.</p>'}`;
  }
  const c = S.call;
  const callbar = c ? `<div class="callbar"><div class="callbar-top" data-goto-call><i class="pulse"></i><div style="min-width:0"><b>Appel en cours</b><span>${esc(c.title)}</span></div></div>
    <div class="callbar-ctl">
      <button class="icon-btn ${c.muted ? 'off' : ''}" data-call="mute" title="Micro (${esc(MuteKey.get().label)}) · clic droit : choisir le micro">${icon(c.muted ? 'micOff' : 'mic')}</button>
      <button class="icon-btn ${c.deaf ? 'off' : ''}" data-call="deaf" title="Son · clic droit : choisir le casque">${icon(c.deaf ? 'headOff' : 'head')}</button>
      <button class="icon-btn ${c.cam ? 'on' : ''}" data-call="cam" title="Caméra · clic droit : choisir la caméra">${icon(c.cam ? 'video' : 'videoOff')}</button>
      <button class="icon-btn ${c.screen ? 'on' : ''}" data-call="screen" title="Partager l'écran">${icon('screen')}</button>
      <button class="icon-btn off" data-call="end" title="Raccrocher">${icon('phoneOff')}</button>
    </div></div>` : '';
  /* même page, même appel : ce qui est déjà là ne rejoue pas son animation d'entrée, et la liste garde sa position */
  const side = $('#side'), key = (S.view.serverId || 'accueil') + '|' + (c ? c.id : ''), keep = side.querySelector('.side-list')?.scrollTop || 0;
  const fresh = renderSide.key !== key; side.classList.toggle('noanim', !fresh); renderSide.key = key;
  if (setHTML(side, `<div class="side-head">${head}</div><div class="side-list">${list}</div><div class="clock">${clockHTML()}</div>${callbar}
    <div class="me person" style="--c:${safeColor(S.me.accent)}">${avatar(S.me, 36, true)}<button class="me-id" data-settings><b>${esc(S.me.display_name)}</b><span>@${esc(S.me.username)}</span></button>
    <button class="icon-btn" data-settings title="Réglages">${icon('gear')}</button></div>`, fresh)) { const l = side.querySelector('.side-list'); if (l && keep) l.scrollTop = keep; }
  placePill(false);
}
$('#side').addEventListener('click', (e) => {
  const t = e.target;
  const ec = t.closest('[data-edit-chan]'); if (ec) { e.stopPropagation(); return channelModal(channelOf(ec.dataset.editChan)); }
  const ac = t.closest('[data-add-chan]'); if (ac) return channelModal(null, ac.dataset.addChan);
  const cc = t.closest('[data-call]'); if (cc) return callAction(cc.dataset.call);
  if (t.closest('[data-goto-call]')) return gotoCall();
  if (t.closest('[data-settings]')) return settingsModal();
  if (t.closest('[data-server-settings]')) return serverSettingsModal(S.view.serverId);
  if (chanDrag.justDropped) { chanDrag.justDropped = false; return; }
  if (t.closest('[data-friends]')) { Sound.play('tick'); return goHome(); }
  if (t.closest('[data-notes]')) { Sound.play('tick'); return openNotes(); }
  const dm = t.closest('[data-dm]'); if (dm) { Sound.play('tick'); return setView({ type: 'dm', id: dm.dataset.dm }); }
  const ch = t.closest('[data-chan]'); if (ch) {
    Sound.play('tick'); const c = channelOf(ch.dataset.chan);
    setView({ type: c.kind === 'voice' ? 'voice' : 'channel', id: c.id, serverId: c.server_id });
  }
});
$('#scrim').addEventListener('click', () => $('#shell').classList.remove('nav-open'));

async function openNotes() {
  let dm = notesDm();
  if (!dm) { const { data, error } = await sb.rpc('alc_open_dm', { p_other: uid() }); if (error) return toast("Impossible d'ouvrir tes notes.", 'err'); await loadAll(); dm = S.dms.find((d) => d.id === data); }
  if (dm) setView({ type: 'dm', id: dm.id });
}

/* ---------- déplacer un salon : maintenir, puis glisser vers le haut ou le bas ---------- */
const chanDrag = { justDropped: false };
$('#side').addEventListener('pointerdown', (e) => {
  const first = e.target.closest('[data-chan]'); if (!first || e.button || e.target.closest('.gear') || !S.view.serverId || !canManageChannels(S.view.serverId)) return;
  const id = first.dataset.chan, kind = first.dataset.kind, y0 = e.clientY; let row = first, active = false, rows = [], from = 0, to = 0, h = 0, startY = y0;
  const begin = (y) => {
    if (active) return; clearTimeout(timer);
    row = $(`#side [data-chan="${id}"]`); if (!row) return;            /* la liste a pu être redessinée entre-temps */
    active = true; S.dragging = true; startY = y; rows = $$(`#side [data-chan][data-kind="${kind}"]`).filter((r) => (r.dataset.parent || '') === (row.dataset.parent || '')); if (!row.dataset.parent) $('#side').classList.add('hide-subs'); from = to = rows.indexOf(row); h = row.offsetHeight + 2;
    row.classList.add('dragging'); $('#side').classList.add('sorting'); const pill = $('.side-pill'); if (pill) pill.style.opacity = 0; Sound.play('pop');
    window.getSelection()?.removeAllRanges();
  };
  /* le déplacement démarre si on maintient le clic, ou dès qu'on tire le salon vers le haut ou le bas */
  /* au doigt (téléphone) : il faut maintenir un peu plus longtemps sans bouger ; bouger avant fait simplement défiler la liste */
  const touch = e.pointerType === 'touch', x0 = e.clientX;
  const timer = setTimeout(() => { begin(y0); if (active && touch) { try { navigator.vibrate && navigator.vibrate(12); } catch (_) { /* pas de vibreur */ } } }, touch ? 420 : 110);
  const move = (ev) => {
    if (!active && touch) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 9) end(ev); return; }
    if (!active) { if (Math.abs(ev.clientY - y0) > 2) begin(y0); if (!active) return; }
    ev.preventDefault(); const dy = ev.clientY - startY; row.style.transform = `translateY(${dy}px) scale(1.03)`;
    to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / h)));
    rows.forEach((r, i) => { if (r === row) return; r.style.transform = i > from && i <= to ? `translateY(${-h}px)` : i < from && i >= to ? `translateY(${h}px)` : ''; });
  };
  const end = async (ev) => {
    end.y = ev && ev.clientY; clearTimeout(timer); document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', end); document.removeEventListener('pointercancel', end);
    if (!active) return; chanDrag.justDropped = true; setTimeout(() => { chanDrag.justDropped = false; }, 400);
    S.dragging = false; $('#side').classList.remove('sorting', 'hide-subs');
    if (to === from) { rows.forEach((r) => { r.style.transform = ''; }); row.classList.remove('dragging'); placePill(false); if (Math.abs(startY - (end.y ?? startY)) < 4) chanDrag.justDropped = false; return; }
    const ids = rows.map((r) => r.dataset.chan); ids.splice(to, 0, ids.splice(from, 1)[0]);
    const base = kind === 'voice' ? 1000 : 0; ids.forEach((cid, i) => { const c = channelOf(cid); if (c) c.position = base + i; });
    S.channels.sort((a, b) => a.position - b.position); renderSide(); Sound.play('success');
    const res = await Promise.all(ids.map((cid, i) => sb.from('alc_channels').update({ position: base + i }).eq('id', cid)));
    if (res.some((r) => r.error)) { toast("L'ordre n'a pas pu être enregistré.", 'err'); softReload(); }
  };
  document.addEventListener('pointermove', move, { passive: false }); document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
});
document.addEventListener('dragstart', (e) => { if (e.target.closest?.('#side')) e.preventDefault(); });
/* pendant qu'un salon est tenu au doigt, la liste ne défile pas et le menu d'appui long du téléphone ne s'ouvre pas */
document.addEventListener('touchmove', (e) => { if ((S.dragging || $('.dock-ghost') || $('#dock .lifting')) && e.cancelable) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', (e) => { if (S.dragging && e.target.closest?.('#side')) { e.preventDefault(); e.stopPropagation(); } }, true);

/* ---------- membres ---------- */
function renderMembers() {
  const sid = S.view.serverId, box = $('#members');
  const show = !!sid && store.get('showMembers', true);
  box.hidden = !show; $('#shell').classList.toggle('with-members', show);
  if (!show) return;
  const mem = S.members.filter((m) => m.server_id === sid);
  const roles = S.roles.filter((r) => r.server_id === sid);
  const groups = [...roles.map((r) => ({ r, list: mem.filter((m) => m.role_id === r.id) })), { r: { name: 'Sans rôle', color: '#9aa4b8' }, list: mem.filter((m) => !roles.some((r) => r.id === m.role_id)) }];
  setHTML(box, groups.filter((g) => g.list.length).map((g) => `<div class="side-label"><span>${esc(g.r.name)} · ${g.list.length}</span></div>` +
    g.list.map((m) => { const p = prof(m.user_id); return `<button class="row person" data-card="${p.id}" style="--c:${safeColor(p.accent)}">${avatar(p, 32, true)}<span class="name" style="color:${safeColor(g.r.color, '#f4f2fa')}">${esc(p.display_name)}</span>${p.id !== uid() && dmWith(p.id) ? pipHTML(dmWith(p.id).id, true) : ''}</button>`; }).join('')).join(''));
}
$('#members').addEventListener('click', (e) => { const r = e.target.closest('[data-card]'); if (!r) return; if (e.target.closest('.pip')) { closePops(); return openDm(r.dataset.card); } profileCard(r.dataset.card, r); });

function profileCard(id, anchor) {
  const p = prof(id), me = id === uid(), friend = friendsOf().some((f) => f.id === id);
  const pop = openPop(anchor, `<div class="card-banner" style="--c:${safeColor(p.accent)}">${p.banner_url ? `<span class="av-m">${mediaHTML(p.banner_url)}</span>` : ''}</div>${avatar(p, 68, true)}
    <div class="card-info"><b>${esc(p.display_name)}</b><span>@${esc(p.username)} · <span data-status="${p.id}">${S.online.has(p.id) ? 'En ligne' : 'Hors ligne'}</span></span>
    ${p.bio ? `<p>${esc(p.bio)}</p>` : ''}
    <div style="display:flex;gap:8px;margin-top:14px">${me ? '<button class="btn sm" data-a="edit">Modifier mon profil</button>' : friend ? `<button class="btn sm primary" data-a="msg">${icon('chat')}Message</button><button class="btn sm" data-a="call">${icon('phone')}Appeler</button>` : '<button class="btn sm primary" data-a="add">Ajouter en ami</button>'}</div></div>`, { cls: 'card-pop', align: anchor.closest && anchor.closest('.me') ? 'left' : 'right' });
  pop.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return; closePops();
    if (a === 'edit') settingsModal(); if (a === 'msg') openDm(id); if (a === 'call') { await openDm(id); startDmCall(); } if (a === 'add') addFriend(p.username);
  });
  return pop;
}

/* ---------- amis ---------- */
async function addFriend(name) {
  name = String(name || '').trim().toLowerCase().replace(/^@/, '');
  if (!name) return;
  if (name === S.me.username) return toast("C'est ton propre pseudo.", 'err');
  /* la recherche se fait côté serveur : personne ne peut parcourir la liste des comptes */
  const { data, error } = await sb.rpc('alc_add_friend', { p_username: name });
  if (error) return toast("La demande n'est pas partie.", 'err');
  if (data === 'none') return toast('Aucun compte avec ce pseudo.', 'err');
  if (data === 'self') return toast("C'est ton propre pseudo.", 'err');
  if (data === 'limit') return toast("Trop de recherches d'un coup. Réessaie dans un quart d'heure.", 'err');
  if (data === 'already') return toast('Vous êtes déjà amis.');
  if (data === 'pending') return toast('Demande déjà envoyée.');
  Sound.play('success'); toast(data === 'accepted' ? 'Vous êtes maintenant amis' : `Demande envoyée à ${name}`); softReload();
}
async function answerFriend(id, yes) {
  const q = yes ? sb.from('alc_friendships').update({ status: 'accepted' }).eq('id', id) : sb.from('alc_friendships').delete().eq('id', id);
  const { error } = await q; if (error) return toast('Action impossible.', 'err');
  if (yes) { Sound.play('success'); toast('Vous êtes maintenant amis'); } softReload();
}
function friendsView() {
  const fr = friendsOf(), inc = S.friendships.filter((f) => f.status === 'pending' && f.addressee === uid()), out = S.friendships.filter((f) => f.status === 'pending' && f.requester === uid());
  const others = [...S.profiles.values()].filter((p) => p.id !== uid() && !S.friendships.some((f) => [f.requester, f.addressee].includes(p.id)));
  return `<div class="view"><div class="friends">
    <h3>Amis</h3><p class="lead">Ajoute ton ami avec son pseudo, puis écrivez-vous ou appelez-vous.</p>
    <form class="add-friend" id="addFriendForm"><input id="addFriendInput" placeholder="Son pseudo" autocapitalize="none" spellcheck="false" maxlength="20"><button class="btn primary" type="submit">Envoyer</button></form>
    ${others.length ? `<div class="sect">Déjà au QG</div><div class="fr-list">${others.map((p) => `<div class="fr">${avatar(p, 42, true)}<div class="fr-id"><b>${esc(p.display_name)}</b><span>@${esc(p.username)}</span></div><button class="btn sm primary" data-add="${esc(p.username)}">Ajouter</button></div>`).join('')}</div>` : ''}
    ${inc.length ? `<div class="sect">Demandes reçues</div><div class="fr-list">${inc.map((f) => { const p = prof(f.requester); return `<div class="fr">${avatar(p, 42)}<div class="fr-id"><b>${esc(p.display_name)}</b><span>veut t'ajouter en ami</span></div><button class="btn sm primary" data-yes="${f.id}">Accepter</button><button class="btn sm" data-no="${f.id}">Refuser</button></div>`; }).join('')}</div>` : ''}
    ${out.length ? `<div class="sect">Demandes envoyées</div><div class="fr-list">${out.map((f) => { const p = prof(f.addressee); return `<div class="fr">${avatar(p, 42)}<div class="fr-id"><b>${esc(p.display_name)}</b><span>en attente de sa réponse</span></div><button class="btn sm" data-no="${f.id}">Annuler</button></div>`; }).join('')}</div>` : ''}
    <div class="sect">Mes amis · ${fr.length}</div>
    ${fr.length ? `<div class="fr-list">${fr.map((p) => `<div class="fr" data-person="${p.id}">${avatar(p, 42, true)}<div class="fr-id"><b>${esc(p.display_name)}</b><span data-status="${p.id}">${S.online.has(p.id) ? 'En ligne' : 'Hors ligne'}</span></div>
      <button class="icon-btn" data-msg="${p.id}" title="Message">${icon('chat')}</button><button class="icon-btn" data-callf="${p.id}" title="Appeler">${icon('phone')}</button><button class="icon-btn" data-unfriend="${p.id}" title="Retirer">${icon('x')}</button></div>`).join('')}</div>`
      : '<div class="empty"><b>Personne pour le moment</b>Envoie une demande avec le pseudo de ton ami. Dès qu\'il accepte, il apparaît ici.</div>'}
  </div></div>`;
}
function bindFriends(root) {
  const sendFriend = () => { const i = $('#addFriendInput'); if (!i.value.trim()) return i.focus(); addFriend(i.value); i.value = ''; };
  root.querySelector('#addFriendForm').onsubmit = (e) => { e.preventDefault(); sendFriend(); };
  root.querySelector('#addFriendInput').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendFriend(); } };
  root.onclick = async (e) => {
    const d = e.target.closest('button')?.dataset; if (!d) return;
    if (d.add) addFriend(d.add); if (d.yes) answerFriend(d.yes, true); if (d.no) answerFriend(d.no, false);
    if (d.msg) openDm(d.msg); if (d.callf) { await openDm(d.callf); startDmCall(); }
    if (d.unfriend && await confirmBox('Retirer cet ami ?', `${prof(d.unfriend).display_name} ne sera plus dans ta liste. Vos messages restent.`, 'Retirer')) {
      const f = S.friendships.find((x) => [x.requester, x.addressee].includes(d.unfriend)); if (f) answerFriend(f.id, false);
    }
  };
}

/* ---------- cadrage d'une photo, d'un GIF ou d'une vidéo ---------- */
function cropModal(file, shape) {
  return new Promise((res) => {
    const existing = !(file instanceof Blob), url = existing ? file.url : URL.createObjectURL(file), isV = existing ? !!file.video : file.type.startsWith('video/');
    let x = existing ? file.crop.x : 50, y = existing ? file.crop.y : 50, z = existing ? file.crop.z : 1, done = false;
    const m = openModal({
      title: shape === 'banner' ? 'Cadrer la bannière' : shape === 'wide' ? 'Cadrer le fond' : 'Cadrer la photo', width: 470,
      body: `<div class="crop ${shape}" id="cropBox">${isV ? `<video src="${url}" autoplay loop muted playsinline></video>` : `<img src="${url}" alt="" draggable="false">`}</div>
        <div class="set-row" style="border:0;padding-bottom:2px"><b style="font-size:13.5px">Zoom</b><input type="range" id="cropZ" min="1" max="3" step="0.01" value="${z}" style="flex:1;width:auto"></div>
        <p class="hint" style="margin:0;text-align:center;font-size:12.5px">Fais glisser pour placer, molette ou curseur pour zoomer.</p>`,
      foot: '<button class="btn" data-close>Annuler</button><button class="btn primary" id="cropOk">Valider le cadrage</button>',
      onMount(w, close) {
        const box = $('#cropBox', w), md = box.firstElementChild, zr = $('#cropZ', w), cl = (v) => Math.min(100, Math.max(0, v));
        const paint = () => { md.style.objectPosition = `${x}% ${y}%`; md.style.transformOrigin = `${x}% ${y}%`; md.style.transform = `scale(${z})`; }; paint();
        let drag = null;
        box.onpointerdown = (e) => { drag = { px: e.clientX, py: e.clientY, x, y }; box.setPointerCapture(e.pointerId); box.classList.add('grab'); };
        box.onpointermove = (e) => { if (!drag) return; const r = box.getBoundingClientRect(); x = cl(drag.x - ((e.clientX - drag.px) / r.width) * 130 / z); y = cl(drag.y - ((e.clientY - drag.py) / r.height) * 130 / z); paint(); };
        box.onpointerup = box.onpointercancel = () => { drag = null; box.classList.remove('grab'); };
        box.onwheel = (e) => { e.preventDefault(); z = Math.min(3, Math.max(1, z - e.deltaY * 0.0015)); zr.value = z; paint(); };
        zr.oninput = () => { z = +zr.value; paint(); };
        $('#cropOk', w).onclick = () => { done = true; close(); res({ x: Math.round(x), y: Math.round(y), z: +z.toFixed(2) }); };
      },
    });
    const obs = new MutationObserver(() => { if (!m.el.isConnected) { obs.disconnect(); if (!existing) URL.revokeObjectURL(url); if (!done) res(null); } }); obs.observe($('#modalHost'), { childList: true });
  });
}
/* choisir un fichier, le cadrer, l'envoyer : renvoie l'adresse prête à enregistrer */
async function pickMedia(input, shape) {
  const f = input.files[0]; input.value = ''; if (!f) return null;
  const isV = f.type.startsWith('video/'); if (!isV && !f.type.startsWith('image/')) { toast('Choisis une image, un GIF ou une vidéo.', 'err'); return null; }
  if (f.size > MAX_FILE) { toast('Fichier trop lourd (50 Mo maximum).', 'err'); return null; }
  const crop = await cropModal(f, shape); if (!crop) return null;
  const t = el('<div class="toast">Envoi en cours… 0 %</div>'); $('#toasts').append(t);
  try {
    const file = isV || f.type === 'image/gif' ? f : await slimImage(f);
    const poster = isV ? await videoPoster(f) : null, posterUrl = poster ? await uploadFile(poster) : '';
    const url = await uploadFile(file, (p) => { t.textContent = `Envoi en cours… ${Math.round(p * 100)} %`; });
    t.remove(); Sound.play('pop'); return mediaTag(url, crop, posterUrl);
  } catch (_) { t.remove(); toast("L'envoi a échoué. Vérifie ta connexion et réessaie.", 'err'); return null; }
}
/* menu sur une image déjà en place : changer, recadrer, supprimer */
function mediaMenu(anchor, url, shape, { change, set }) {
  if (!url || !mediaParts(url)) return change(anchor);
  const p = openPop(anchor, `<button class="mi" data-a="change">${icon('edit')}Changer</button><button class="mi" data-a="crop">${icon('screen')}Recadrer</button><button class="mi danger" data-a="del">${icon('trash')}Supprimer</button>`);
  p.onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return; closePops();
    if (a === 'change') return setTimeout(() => change(anchor), 30); if (a === 'del') { Sound.play('off'); return set(null); }
    const m = mediaParts(url), crop = await cropModal({ url: m.src, video: m.video, crop: m }, shape); if (crop) set(mediaTag(m.src, crop, m.poster));
  };
}

/* ---------- changer son mot de passe ---------- */
function passwordModal() {
  const score = (p) => { let n = 0; if (p.length >= 10) n++; if (p.length >= 14) n++; if (/[a-z]/.test(p) && /[A-Z]/.test(p)) n++; if (/\d/.test(p)) n++; if (/[^A-Za-z0-9]/.test(p)) n++; if (/^(.)\1+$/.test(p) || /^(?:0123|1234|azerty|qwerty|password|motdepasse)/i.test(p)) n = 0; return Math.min(4, n); };
  openModal({
    title: 'Changer mon mot de passe', width: 420,
    body: `<label class="field"><span>Mot de passe actuel</span><input id="pwOld" type="password" autocomplete="current-password" maxlength="72" autofocus></label>
      <label class="field" style="margin-bottom:8px"><span>Nouveau mot de passe · 10 caractères minimum</span><input id="pwNew" type="password" autocomplete="new-password" maxlength="72"></label>
      <div class="pw-meter" id="pwMeter" data-n="0"><i></i><i></i><i></i><i></i></div><p class="hint" id="pwHint" style="margin:6px 0 14px;min-height:18px">Une phrase de plusieurs mots est à la fois solide et facile à retenir.</p>
      <label class="field" style="margin:0"><span>Confirme le nouveau mot de passe</span><input id="pwNew2" type="password" autocomplete="new-password" maxlength="72"></label>`,
    foot: '<button class="btn" data-close>Annuler</button><button class="btn primary" id="pwSave">Enregistrer</button>',
    onMount(w, close) {
      const nw = $('#pwNew', w), hint = $('#pwHint', w), words = ['Trop court', 'Faible', 'Correct', 'Solide', 'Très solide'];
      nw.oninput = () => { const n = nw.value.length < 10 ? 0 : score(nw.value); $('#pwMeter', w).dataset.n = n; hint.textContent = nw.value ? words[n] : 'Une phrase de plusieurs mots est à la fois solide et facile à retenir.'; };
      let busy = false;
      const save = async () => {
        if (busy) return; const old = $('#pwOld', w).value, p = nw.value, p2 = $('#pwNew2', w).value;
        if (!old) return $('#pwOld', w).focus();
        if (p.length < 10) return toast('Le nouveau mot de passe doit faire au moins 10 caractères.', 'err');
        if (p.toLowerCase().includes(S.me.username)) return toast('Le mot de passe ne doit pas contenir ton pseudo.', 'err');
        if (p === old) return toast("Le nouveau mot de passe est identique à l'ancien.", 'err');
        if (p !== p2) return toast('Les deux nouveaux mots de passe ne sont pas identiques.', 'err');
        busy = true; $('#pwSave', w).disabled = true;
        try {
          const chk = await sb.auth.signInWithPassword({ email: emailOf(S.me.username), password: old }); if (chk.error) { toast('Le mot de passe actuel est incorrect.', 'err'); return; }
          const up = await sb.auth.updateUser({ password: p }); if (up.error) { toast("Le mot de passe n'a pas pu être changé. Essaie-en un autre.", 'err'); return; }
          store.set('pwlen', p.length); Sound.play('success'); toast('Mot de passe changé'); close();
        } finally { busy = false; const b = $('#pwSave', w); if (b) b.disabled = false; }
      };
      $('#pwSave', w).onclick = save; $('#pwNew2', w).onkeydown = (e) => { if (e.key === 'Enter') save(); };
    },
  });
}

/* ---------- réglages perso ---------- */
function settingsModal() {
  const me = S.me;
  const m = openModal({
    title: 'Réglages', width: 520,
    body: `<div class="set-banner" id="setBannerBox" style="--c:${safeColor(me.accent)}">${me.banner_url ? `<span class="av-m">${mediaHTML(me.banner_url)}</span>` : ''}<button class="btn sm" id="setBannerBtn">Changer la bannière</button><input type="file" accept="image/*,video/mp4,video/webm" hidden id="setBanner"></div>
      <div class="av-edit under"><span id="setAvBox">${avatar(me, 92)}</span>
        <div><b style="font-size:18px">${esc(me.display_name)}</b><div style="color:var(--ink-3);font-size:13px">@${esc(me.username)}</div>
        <button class="btn sm" style="margin-top:8px" id="setAvatarBtn">Changer la photo</button><input type="file" accept="image/*,video/mp4,video/webm" hidden id="setAvatar"></div></div>
      <p class="hint" style="font-size:12.5px;margin:-6px 0 14px">Photo, GIF ou courte vidéo, pour la photo comme pour la bannière (50 Mo maximum). Tu choisis ensuite le cadrage.</p>
      <label class="field"><span>Nom affiché</span><input id="setName" maxlength="32" value="${esc(me.display_name)}"></label>
      <label class="field"><span>À propos</span><textarea id="setBio" rows="2" maxlength="190" placeholder="Quelques mots sur toi">${esc(me.bio)}</textarea></label>
      <div class="field"><span>Ta couleur</span><div class="swatches" id="setAccent">${ACCENTS.map((c) => `<button class="sw ${me.accent === c ? 'on' : ''}" style="--c:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}</div></div>
      <div class="field"><span>Ambiance · visible seulement par toi</span><div id="setTheme">${[['Couleurs', (t) => t.kind === 'blobs'], ['Photos', (t) => t.kind === 'photo'], ['Animées', (t) => t.kind === 'video' || t.kind === 'fx']].map(([label, test]) => `<div class="theme-row-label">${label}</div><div class="themes">${Object.entries(THEMES).filter(([, t]) => test(t)).map(([k, t]) => `<button class="theme ${S.prefs.theme === k ? 'on' : ''}" data-t="${k}" style="background:${themeThumb(t)}"><span>${t.name}</span></button>`).join('')}</div>`).join('')}</div></div>
      <div class="set-row"><div class="grow"><b>Sons</b><small>Envoi, réception, appels</small></div><input type="range" id="setVol" min="0" max="1" step="0.05" value="${S.prefs.volume}"><button class="switch ${S.prefs.sound ? 'on' : ''}" id="setSound" aria-label="Sons"></button></div>
      <div class="set-row"><div class="grow"><b>Animations</b><small>Fonds animés, vidéos, transitions</small></div><button class="switch ${S.prefs.motion !== false ? 'on' : ''}" id="setMotion" aria-label="Animations"></button></div>
      <div class="set-row"><div class="grow"><b>Ambiances vidéo en haute définition</b><small>Plus net, mais plus lourd à charger. À couper sur une connexion 4G.</small></div><button class="switch ${S.prefs.videoHD ? 'on' : ''}" id="setHD" aria-label="Vidéos en haute définition"></button></div>
      <div class="set-row"><div class="grow"><b>Alléger les photos</b><small>Compresse chaque photo avant l'envoi pour économiser la place et la 4G</small></div><button class="switch ${S.prefs.compress ? 'on' : ''}" id="setCompress" aria-label="Alléger les photos"></button></div>
      ${window.qgQuit ? `<div class="set-row"><div class="grow"><b>Quitter QG</b><small>La croix de la fenêtre range seulement QG près de l'horloge. Ici, tu le fermes pour de bon (l'appel en cours est coupé).</small></div><button class="btn sm danger" id="setQuit">Quitter</button></div>` : ''}
      <div class="set-row"><div class="grow"><b>Mot de passe</b><small ${store.get('pwlen', 99) < 10 ? 'style="color:var(--danger)"' : ''}>${store.get('pwlen', 99) < 10 ? 'Ton mot de passe actuel est court : c\'est le point faible de ton compte. Choisis-en un long et unique.' : 'Long et unique : c\'est la meilleure protection de ton compte.'}</small></div><button class="btn sm ${store.get('pwlen', 99) < 10 ? 'primary' : ''}" id="setPw">Changer</button></div>
      <div class="set-row"><div class="grow"><b>Touche pour couper le micro</b><small>Un appui coupe, un autre rouvre. Clique sur le bouton puis appuie sur la touche de ton choix.</small></div><button class="btn sm" id="setMuteKey" style="min-width:92px">${esc(MuteKey.get().label)}</button></div>
      <div class="set-row"><div class="grow"><b>Ne pas déranger</b><small>Plus aucun son ni aucune fenêtre de notification. Les petits voyants restent visibles.</small></div><button class="switch ${Mute.get().all ? 'on' : ''}" id="setQuiet" aria-label="Ne pas déranger"></button></div>
      <div class="set-row"><div class="grow"><b>Notifications Windows</b><small>${window.qgNotify ? "En bas à droite de l'écran, quand QG n'est pas devant toi" : window.QG_APP ? "Il faut la dernière version de l'application QG." : "Quand la fenêtre n'est pas au premier plan"}</small></div><button class="switch ${(window.qgNotify ? S.prefs.winNotif !== false : S.prefs.notif && !window.QG_APP) ? 'on' : ''}" id="setNotif" aria-label="Notifications" ${window.QG_APP && !window.qgNotify ? 'disabled style="opacity:.4;cursor:not-allowed"' : ''}></button></div>
      <div class="set-row" style="display:block"><b>Code d'invitation</b><small style="display:block;color:var(--ink-3);font-size:12.5px;margin-bottom:8px">À donner à ton ami pour qu'il crée son compte.</small>
        <div class="codebox"><span id="setCode">········</span><button class="btn sm" id="setCopy">${icon('copy')}Copier</button></div></div>
      <p style="margin-top:14px;font-size:12px;color:var(--ink-3)">QG version ${esc(window.QG_BUILD || '')} · les mises à jour s'installent toutes seules au lancement.</p>`,
    foot: `<button class="btn danger" id="setOut" style="margin-right:auto">${icon('out')}Se déconnecter</button><button class="btn primary" id="setSave">Enregistrer</button>`,
    onMount(w, close) {
      let accent = me.accent, avatarUrl = me.avatar_url;
      sb.rpc('alc_invite_code').then(({ data }) => { if (data) $('#setCode', w).textContent = data; });
      $('#setCopy', w).onclick = () => { navigator.clipboard?.writeText($('#setCode', w).textContent); toast('Code copié'); Sound.play('pop'); };
      $('#setAccent', w).onclick = (e) => { const b = e.target.closest('.sw'); if (!b) return; accent = b.dataset.c; $$('.sw', w).forEach((x) => x.classList.toggle('on', x === b)); document.documentElement.style.setProperty('--accent', accent); Sound.play('pop'); };
      $('#setTheme', w).onclick = (e) => { const b = e.target.closest('.theme'); if (!b) return; S.prefs.theme = b.dataset.t; $$('.theme', w).forEach((x) => x.classList.toggle('on', x === b)); savePrefs(); document.documentElement.style.setProperty('--accent', accent); Sound.play('pop'); };
      $('#setSound', w).onclick = (e) => { S.prefs.sound = !S.prefs.sound; e.currentTarget.classList.toggle('on', S.prefs.sound); savePrefs(); Sound.play('on'); };
      $('#setMotion', w).onclick = (e) => { S.prefs.motion = S.prefs.motion === false; e.currentTarget.classList.toggle('on', S.prefs.motion); const k = S.prefs.theme; S.prefs.theme = 'aurore'; applyPrefs(); S.prefs.theme = k; savePrefs(); document.documentElement.style.setProperty('--accent', accent); Sound.play(S.prefs.motion ? 'on' : 'off'); };
      $('#setHD', w).onclick = (e) => { S.prefs.videoHD = !S.prefs.videoHD; e.currentTarget.classList.toggle('on', S.prefs.videoHD); savePrefs(); document.documentElement.style.setProperty('--accent', accent); Sound.play(S.prefs.videoHD ? 'on' : 'off'); };
      $('#setCompress', w).onclick = (e) => { S.prefs.compress = !S.prefs.compress; e.currentTarget.classList.toggle('on', S.prefs.compress); savePrefs(); Sound.play(S.prefs.compress ? 'on' : 'off'); };
      $('#setVol', w).onchange = (e) => { S.prefs.volume = +e.target.value; savePrefs(); Sound.play('receive'); };
      if ($('#setQuit', w)) $('#setQuit', w).onclick = async () => { if (S.call && !await confirmBox('Quitter QG ?', 'Tu es en appel : il sera coupé.', 'Quitter')) return; try { window.qgQuit(); } catch (_) { /* hors application */ } };
      $('#setPw', w).onclick = () => passwordModal();
      $('#setMuteKey', w).onclick = (e) => {
        const b = e.currentTarget; if (MuteKey.capturing) return; MuteKey.capturing = true; b.textContent = 'Appuie…'; b.classList.add('primary');
        const done = (label) => { MuteKey.capturing = false; document.removeEventListener('keydown', grab, true); b.classList.remove('primary'); b.textContent = label || MuteKey.get().label; };
        const grab = (ev) => {
          ev.preventDefault(); ev.stopPropagation(); if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph'].includes(ev.key)) return;
          if (ev.key === 'Escape') return done();
          if (!ev.keyCode || ev.keyCode < 3) { toast("Cette touche n'est pas reconnue par Windows. Essaie-en une autre.", 'err'); return done(); }
          MuteKey.set({ code: ev.code || '', keyCode: ev.keyCode, label: MuteKey.label(ev) }); Sound.play('success'); done(); renderSide(); toast(`Micro : touche ${MuteKey.get().label}`);
        };
        document.addEventListener('keydown', grab, true);
      };
      $('#setQuiet', w).onclick = (e) => { const m = Mute.get(); m.all = !m.all; Mute.set(m); e.currentTarget.classList.toggle('on', m.all); Sound.play(m.all ? 'off' : 'on'); };
      $('#setNotif', w).onclick = async (e) => {
        const b = e.currentTarget;
        if (window.QG_APP && !window.qgNotify) return toast("Les notifications Windows arrivent avec la dernière version de l'application QG.");
        if (window.qgNotify) { S.prefs.winNotif = S.prefs.winNotif === false; b.classList.toggle('on', S.prefs.winNotif); savePrefs(); return Sound.play(S.prefs.winNotif ? 'on' : 'off'); }
        if (!S.prefs.notif) { if (!('Notification' in window)) return toast('Ce navigateur ne gère pas les notifications.', 'err'); const p = await Notification.requestPermission(); if (p !== 'granted') return toast('Notifications bloquées par le navigateur.', 'err'); }
        S.prefs.notif = !S.prefs.notif; b.classList.toggle('on', S.prefs.notif); savePrefs(); Sound.play('on');
      };
      let bannerUrl = me.banner_url;
      const paintAv = () => { $('#setAvBox', w).innerHTML = avatar({ ...me, avatar_url: avatarUrl }, 92); };
      const paintBanner = () => { const box = $('#setBannerBox', w); box.querySelector('.av-m')?.remove(); if (bannerUrl) box.insertAdjacentHTML('afterbegin', `<span class="av-m">${mediaHTML(bannerUrl)}</span>`); };
      const setAv = (u) => { avatarUrl = u; paintAv(); }, setBn = (u) => { bannerUrl = u; paintBanner(); };
      const chAv = (anchor) => chooseMedia(anchor || $('#setAvatarBtn', w), 'round', $('#setAvatar', w), setAv), chBn = (anchor) => chooseMedia(anchor || $('#setBannerBtn', w), 'banner', $('#setBanner', w), setBn);
      $('#setAvatarBtn', w).onclick = (e) => chAv(e.currentTarget);
      $('#setBannerBtn', w).onclick = (e) => { e.stopPropagation(); chBn(e.currentTarget); };
      $('#setAvBox', w).onclick = (e) => mediaMenu(e.currentTarget, avatarUrl, 'round', { change: chAv, set: setAv });
      $('#setBannerBox', w).onclick = (e) => { if (e.target.closest('button,input')) return; mediaMenu(e.currentTarget, bannerUrl, 'banner', { change: chBn, set: setBn }); };
      $('#setAvatar', w).onchange = async (e) => { const u = await pickMedia(e.target, 'round'); if (u) { avatarUrl = u; paintAv(); } };
      $('#setBanner', w).onchange = async (e) => { const u = await pickMedia(e.target, 'banner'); if (u) { bannerUrl = u; paintBanner(); } };
      $('#setOut', w).onclick = signOut;
      $('#setSave', w).onclick = async () => {
        const display_name = $('#setName', w).value.trim() || me.username;
        const { error } = await sb.from('alc_profiles').update({ display_name, bio: $('#setBio', w).value.trim(), accent, avatar_url: avatarUrl, banner_url: bannerUrl }).eq('id', uid());
        if (error) return toast('Enregistrement impossible.', 'err');
        Sound.play('success'); toast('Profil enregistré'); close(); softReload();
      };
      new MutationObserver((_, o) => { if (!w.isConnected) { o.disconnect(); applyPrefs(); } }).observe($('#modalHost'), { childList: true });
    },
  });
  return m;
}

/* ---------- serveurs ---------- */
function serverModal() {
  openModal({
    title: 'Nouveau serveur', width: 480,
    body: `<p class="hint">Un serveur est votre espace à vous : des salons par thème, un salon vocal, des rôles.</p>
      <label class="field"><span>Créer un serveur</span><div style="display:flex;gap:8px"><input id="srvName" maxlength="40" placeholder="Nom du serveur" autofocus><button class="btn primary" id="srvCreate">Créer</button></div></label>
      <label class="field" style="margin:0"><span>Ou rejoindre avec un code</span><div style="display:flex;gap:8px"><input id="srvCode" maxlength="12" placeholder="Code du serveur" autocapitalize="characters"><button class="btn" id="srvJoin">Rejoindre</button></div></label>`,
    onMount(w, close) {
      const done = async (id) => { close(); await loadAll(); syncRooms(); Sound.play('success'); openServer(id); };
      $('#srvCreate', w).onclick = async () => {
        const name = $('#srvName', w).value.trim(); if (!name) return $('#srvName', w).focus();
        const { data, error } = await sb.rpc('alc_create_server', { p_name: name }); if (error) return toast('Création impossible.', 'err'); done(data);
      };
      $('#srvJoin', w).onclick = async () => {
        const code = $('#srvCode', w).value.trim(); if (!code) return $('#srvCode', w).focus();
        const { data, error } = await sb.rpc('alc_join_server', { p_code: code }); if (error) return toast(/locked/.test(error.message || '') ? 'Ce serveur est fermé : son propriétaire ne laisse plus entrer personne.' : 'Ce code ne correspond à aucun serveur.', 'err'); done(data);
      };
      $('#srvName', w).onkeydown = (e) => { if (e.key === 'Enter') $('#srvCreate', w).click(); };
      $('#srvCode', w).onkeydown = (e) => { if (e.key === 'Enter') $('#srvJoin', w).click(); };
    },
  });
}
function delText(c) {
  const n = S.channels.filter((k) => k.parent_id === c.id).length;
  return `« ${c.name} » et tous ses messages seront effacés définitivement.` + (n ? ` Ses ${n > 1 ? n + ' sous-catégories' : 'sous-catégorie'} et leurs messages aussi.` : '');
}
function channelModal(chan, kind = 'text', parent = null) {
  const sid = S.view.serverId, editing = !!chan; kind = parent?.kind || chan?.kind || kind; let emoji = chan?.emoji || parent?.emoji || (kind === 'voice' ? '🎧' : '💬');
  const isSub = !!(parent || chan?.parent_id), par = parent || (chan?.parent_id && channelOf(chan.parent_id));
  openModal({
    title: editing ? (isSub ? 'Modifier la sous-catégorie' : 'Modifier le salon') : parent ? `Nouvelle sous-catégorie dans ${emo(parent.emoji)} ${esc(parent.name)}` : kind === 'voice' ? 'Nouveau salon vocal' : 'Nouveau salon', width: 440,
    body: `<div class="emoji-pick" id="chEmo">${(CH_EMOJIS.includes(emoji) ? CH_EMOJIS : CH_EMOJIS.slice(0, -1).concat(emoji)).map((x) => `<button class="${x === emoji ? 'on' : ''}" data-e="${x}">${x}</button>`).join('')}<button class="more" data-more title="Tous les emojis" aria-label="Choisir parmi tous les emojis">${icon('plus')}</button></div>
      <label class="field"><span>Nom</span><input id="chName" maxlength="32" value="${esc(chan?.name || '')}" placeholder="${isSub ? 'compétitif, solo…' : kind === 'voice' ? 'Salon vocal' : 'photos, sites, formations…'}" autofocus></label>
      ${kind === 'text' ? `<label class="field"><span>Description</span><input id="chTopic" maxlength="120" value="${esc(chan?.topic || '')}" placeholder="À quoi sert ce salon"></label>` : ''}
      <div class="set-row" style="border-top:1px solid var(--line)"><div class="grow"><b>Salon privé</b><small>Toi seul peux le voir et y entrer. Personne d'autre, même avec le lien.</small></div><button class="switch ${chan?.private ? 'on' : ''}" id="chPrivate" aria-label="Salon privé"></button></div>
      ${kind === 'text' ? `<div class="set-row"><div class="grow"><b>Liens en navigation privée</b><small>${window.qgOpenPrivate ? 'Dans ce salon, les liens et les vidéos sur lesquels tu cliques s\'ouvrent dans une fenêtre privée. Réglage personnel : il ne change rien pour ton ami.' : 'Disponible uniquement dans l\'application QG sur Windows.'}</small></div><button class="switch ${chan && Priv.on(chan.id) ? 'on' : ''}" id="chPrivLinks" aria-label="Liens en navigation privée" ${window.qgOpenPrivate ? '' : 'disabled'}></button></div>` : ''}`,
    foot: `${editing ? '<button class="btn danger" id="chDel" style="margin-right:auto">Supprimer</button>' : ''}<button class="btn" data-close>Annuler</button><button class="btn primary" id="chSave">${editing ? 'Enregistrer' : parent ? 'Créer la sous-catégorie' : 'Créer le salon'}</button>`,
    onMount(w, close) {
      $('#chEmo', w).onclick = (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.more != null) return allEmojiPop(b, (x) => {
          /* l'emoji choisi prend la dernière case de la grille et devient la sélection */
          emoji = x; const tiles = $$('#chEmo button[data-e]', w); let t = tiles.find((n) => n.dataset.e === x); if (!t) { t = tiles[tiles.length - 1]; t.dataset.e = x; t.textContent = x; }
          tiles.forEach((n) => n.classList.toggle('on', n === t)); Sound.play('pop');
        });
        emoji = b.dataset.e; $$('#chEmo button', w).forEach((x) => x.classList.toggle('on', x === b)); Sound.play('pop'); };
      let priv = editing ? !!chan.private : !!par?.private;   /* une sous-catégorie d'un salon privé est privée elle aussi */
      $('#chPrivate', w).onclick = (e) => { priv = !priv; e.currentTarget.classList.toggle('on', priv); Sound.play(priv ? 'on' : 'off'); };
      let privLinks = !!(chan && Priv.on(chan.id)); const pl = $('#chPrivLinks', w); if (pl) pl.onclick = () => { if (!window.qgOpenPrivate) return; privLinks = !privLinks; pl.classList.toggle('on', privLinks); Sound.play(privLinks ? 'on' : 'off'); };
      let saving = false;
      const save = async () => {
        if (saving) return;
        const name = $('#chName', w).value.trim(); if (!name) return $('#chName', w).focus(); saving = true;
        const row = { name, emoji, topic: $('#chTopic', w)?.value.trim() || '', private: priv, ...(priv ? { created_by: uid() } : {}) };
        const { data, error } = editing ? await sb.from('alc_channels').update(row).eq('id', chan.id).select().single()
          : await sb.from('alc_channels').insert({ ...row, kind, server_id: sid, ...(parent ? { parent_id: parent.id } : {}), position: S.channels.filter((c) => c.server_id === sid && (c.parent_id || null) === (parent?.id || null)).length }).select().single();
        if (error) { saving = false; return toast("Tu n'as pas le droit de gérer les salons.", 'err'); }
        if (data && data.kind === 'text' && window.qgOpenPrivate) Priv.set(data.id, privLinks);
        close(); Sound.play('success'); await loadAll(); syncRooms();
        if (!editing && data.kind === 'text') setView({ type: 'channel', id: data.id, serverId: sid }); else { renderSide(); refreshHead(); }
      };
      $('#chSave', w).onclick = save; $('#chName', w).onkeydown = (e) => { if (e.key === 'Enter') save(); };
      if (editing) $('#chDel', w).onclick = async () => {
        if (!await confirmBox(isSub ? 'Supprimer cette sous-catégorie ?' : 'Supprimer ce salon ?', delText(chan), 'Supprimer')) return;
        const { error } = await sb.from('alc_channels').delete().eq('id', chan.id); if (error) return toast('Suppression impossible.', 'err');
        close(); await loadAll(); if (!channelOf(S.view.id)) openServer(sid); else renderSide();
      };
    },
  });
}
function serverSettingsModal(sid) {
  const s = serverOf(sid); if (!s) return; const admin = isAdmin(sid), owner = isOwner(sid);
  let tab = 'general', iconUrl = s.icon_url, bgUrl = s.bg_url;
  const bgTheme = () => (typeof bgUrl === 'string' && bgUrl.startsWith('theme:') ? THEMES[bgUrl.slice(6)] || null : null);
  const body = () => {
    const roles = S.roles.filter((r) => r.server_id === sid), mem = S.members.filter((m) => m.server_id === sid);
    if (tab === 'roles') return `<p class="hint">Un rôle donne une couleur au pseudo et des droits. Clique sur un droit pour l'activer.</p>
      ${roles.map((r) => `<div class="role-row" data-role="${r.id}"><input type="color" value="${safeColor(r.color, '#9aa4b8')}" ${admin ? '' : 'disabled'}><input class="rn" value="${esc(r.name)}" maxlength="24" ${admin ? '' : 'disabled'}>
        ${admin ? `<button class="icon-btn" data-del-role title="Supprimer">${icon('trash')}</button>` : '<span></span>'}
        <div class="role-perms">${[['admin', 'Administrateur'], ['manage_channels', 'Gérer les salons'], ['send_messages', 'Écrire des messages']].map(([k, l]) => `<button class="chip ${r[k] ? 'on' : ''}" data-perm="${k}" ${admin ? '' : 'disabled'}>${l}</button>`).join('')}</div></div>`).join('')}
      ${admin ? `<button class="btn" id="roleAdd">${icon('plus')}Nouveau rôle</button>` : ''}`;
    if (tab === 'members') return mem.map((m) => { const p = prof(m.user_id); return `<div class="set-row" data-member="${p.id}">${avatar(p, 38)}<div class="grow"><b>${esc(p.display_name)}</b><small>${p.id === s.owner_id ? 'Propriétaire' : '@' + esc(p.username)}</small></div>
      <select style="width:150px;height:36px" ${admin ? '' : 'disabled'}><option value="">Sans rôle</option>${roles.map((r) => `<option value="${r.id}" ${m.role_id === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
      ${admin && p.id !== s.owner_id && p.id !== uid() ? `<button class="icon-btn" data-kick title="Retirer du serveur">${icon('x')}</button>` : ''}</div>`; }).join('');
    return `<div class="av-edit"><span class="av" style="--s:76px;border-radius:24px;cursor:${admin ? 'pointer' : 'default'}" id="srvIcon" title="Icône du serveur">${iconUrl ? `<span class="av-m">${mediaHTML(iconUrl)}</span>` : esc(s.name.slice(0, 2).toUpperCase())}</span>${admin ? '<input type="file" accept="image/*,video/mp4,video/webm" hidden id="srvIconIn">' : ''}
      <label class="field" style="flex:1;margin:0"><span>Nom du serveur</span><input id="srvRename" maxlength="40" value="${esc(s.name)}" ${admin ? '' : 'disabled'}></label></div>
      ${admin ? `<div class="field"><span>Fond du serveur · remplace l'ambiance quand on est dans ce serveur</span><div class="set-banner srv-bg" id="srvBgBox" style="--c:#2a2d3c;margin:0;height:104px">${bgTheme() ? `<span class="av-m" style="background:${themeThumb(bgTheme())}"></span><b class="bg-name">Ambiance · ${esc(bgTheme().name)}</b>` : bgUrl ? `<span class="av-m">${mediaHTML(bgUrl)}</span>` : ''}<button class="btn sm" id="srvBgBtn">${bgUrl ? 'Changer le fond' : 'Choisir un fond'}</button><input type="file" accept="image/*,video/mp4,video/webm" hidden id="srvBgIn"></div></div>` : ''}
      ${admin ? `<div class="set-row" style="border-top:1px solid var(--line);margin-bottom:10px"><div class="grow"><b>Serveur fermé</b><small>Plus personne ne peut entrer, même avec le code. Les membres actuels restent.</small></div><button class="switch ${s.locked ? 'on' : ''}" id="srvLock" aria-label="Serveur fermé"></button></div>` : ''}
      <div class="field"><span>Code pour inviter ton ami sur ce serveur</span><div class="codebox"><span>${esc(s.invite_code)}</span><button class="btn sm" id="srvCopy">${icon('copy')}Copier</button></div></div>
      <div style="display:flex;gap:8px;margin-top:20px">${admin ? '<button class="btn primary" id="srvSave">Enregistrer</button>' : ''}<span style="flex:1"></span>
      ${owner ? '<button class="btn danger" id="srvDelete">Supprimer le serveur</button>' : '<button class="btn danger" id="srvLeave">Quitter le serveur</button>'}</div>`;
  };
  openModal({
    title: s.name, width: 560,
    body: `<div class="seg" style="--n:3" id="ssTabs"><button class="on" data-t="general">Général</button><button data-t="roles">Rôles</button><button data-t="members">Membres</button><i class="seg-pill"></i></div><div id="ssBody"></div>`,
    onMount(w, close) {
      const paint = () => { $('#ssBody', w).innerHTML = body(); };
      /* fond du serveur : un fichier, un GIF, une des ambiances de QG, ou rien (chacun retrouve alors sa propre ambiance) */
      const themePop = () => {
        const rows = [['Couleurs', (x) => x.kind === 'blobs'], ['Photos', (x) => x.kind === 'photo'], ['Animées', (x) => x.kind === 'video' || x.kind === 'fx']];
        const p = openPop($('#srvBgBtn', w), `<div class="theme-pop">${rows.map(([label, test]) => `<div class="theme-row-label">${label}</div><div class="themes">${Object.entries(THEMES).filter(([, x]) => test(x)).map(([k, x]) => `<button class="theme ${bgUrl === 'theme:' + k ? 'on' : ''}" data-t="${k}" style="background:${themeThumb(x)}"><span>${x.name}</span></button>`).join('')}</div>`).join('')}</div>`, { align: 'right' });
        p.onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; closePops(); bgUrl = 'theme:' + b.dataset.t; Sound.play('pop'); paint(); };
      };
      const pickBg = (an) => chooseMedia(an, 'wide', $('#srvBgIn', w), (u) => { bgUrl = u; paint(); }, [['Choisir une ambiance de QG', 'eye', themePop], bgUrl && ['Retirer le fond (ambiance d\'origine)', 'trash', () => { bgUrl = null; Sound.play('off'); paint(); }, true]]);
      const refresh = async () => { await loadAll(); paint(); renderMembers(); renderSide(); renderDock(); };
      paint();
      $('#ssTabs', w).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; tab = b.dataset.t; $$('#ssTabs button', w).forEach((x, i) => { x.classList.toggle('on', x === b); if (x === b) $('#ssTabs', w).style.setProperty('--i', i); }); Sound.play('tick'); paint(); };
      w.addEventListener('click', async (e) => {
        const t = e.target;
        if (admin && t.closest('#srvIcon')) return mediaMenu(t.closest('#srvIcon'), iconUrl, 'round', { change: (an) => chooseMedia(an || t.closest('#srvIcon') || $('#srvIcon', w), 'round', $('#srvIconIn', w), (u) => { iconUrl = u; paint(); }), set: (u) => { iconUrl = u; paint(); } });
        if (t.closest('#srvBgBtn')) return pickBg(t.closest('#srvBgBtn'));
        if (t.closest('#srvBgBox') && !t.closest('input')) return mediaMenu(t.closest('#srvBgBox'), bgUrl, 'wide', { change: (an) => pickBg($('#srvBgBtn', w) || an), set: (u) => { bgUrl = u; paint(); } });
        if (t.closest('#srvLock')) { const on = !s.locked; s.locked = on; t.closest('#srvLock').classList.toggle('on', on); return setServerLocked(sid, on); }
        if (t.closest('#srvCopy')) { navigator.clipboard?.writeText(s.invite_code); toast('Code copié'); return Sound.play('pop'); }
        if (t.closest('#srvSave')) { const { error } = await sb.from('alc_servers').update({ name: $('#srvRename', w).value.trim() || s.name, icon_url: iconUrl, bg_url: bgUrl }).eq('id', sid); if (error) return toast('Enregistrement impossible.', 'err'); Sound.play('success'); toast('Serveur enregistré'); close(); return softReload(); }
        if (t.closest('#srvDelete')) { if (!await confirmBox('Supprimer ce serveur ?', 'Tous les salons et messages seront effacés définitivement.', 'Supprimer')) return; await sb.from('alc_servers').delete().eq('id', sid); close(); await loadAll(); return goHome(); }
        if (t.closest('#srvLeave')) { if (!await confirmBox('Quitter ce serveur ?', 'Il te faudra le code pour revenir.', 'Quitter')) return; await sb.from('alc_members').delete().eq('server_id', sid).eq('user_id', uid()); close(); await loadAll(); return goHome(); }
        if (t.closest('#roleAdd')) { await sb.from('alc_roles').insert({ server_id: sid, name: 'Nouveau rôle', color: '#c79bff', position: 0 }); Sound.play('pop'); return refresh(); }
        const rr = t.closest('[data-role]');
        if (rr && t.closest('[data-del-role]')) { await sb.from('alc_roles').delete().eq('id', rr.dataset.role); return refresh(); }
        const chip = t.closest('[data-perm]');
        if (rr && chip) { const on = !chip.classList.contains('on'); chip.classList.toggle('on', on); Sound.play(on ? 'on' : 'off'); const { error } = await sb.from('alc_roles').update({ [chip.dataset.perm]: on }).eq('id', rr.dataset.role); if (error) toast('Modification refusée.', 'err'); return refresh(); }
        const kick = t.closest('[data-kick]');
        if (kick) { const id = kick.closest('[data-member]').dataset.member; if (!await confirmBox('Retirer ce membre ?', `${prof(id).display_name} ne verra plus ce serveur.`, 'Retirer')) return; await sb.from('alc_members').delete().eq('server_id', sid).eq('user_id', id); return refresh(); }
      });
      w.addEventListener('change', async (e) => {
        const t = e.target, rr = t.closest('[data-role]'), mr = t.closest('[data-member]');
        if (t.id === 'srvIconIn') { const u = await pickMedia(t, 'round'); if (u) { iconUrl = u; paint(); } return; }
        if (t.id === 'srvBgIn') { const u = await pickMedia(t, 'wide'); if (u) { bgUrl = u; paint(); } return; }
        if (rr && t.type === 'color') { await sb.from('alc_roles').update({ color: t.value }).eq('id', rr.dataset.role); return refresh(); }
        if (rr && t.classList.contains('rn')) { await sb.from('alc_roles').update({ name: t.value.trim() || 'Rôle' }).eq('id', rr.dataset.role); return refresh(); }
        if (mr && t.tagName === 'SELECT') { const { error } = await sb.from('alc_members').update({ role_id: t.value || null }).eq('server_id', sid).eq('user_id', mr.dataset.member); if (error) toast('Modification refusée.', 'err'); else Sound.play('pop'); return refresh(); }
      });
    },
  });
}
