/* QG — code d'accès personnel sur un serveur.
   Le code est vérifié par la base : tant qu'il n'est pas saisi, elle ne livre aucun message de ce serveur à ce compte.
   Le serveur se referme dès qu'on en sort (ou au bout de 10 minutes sans y être). */
const Lock = {
  map: new Map(),
  has: (sid) => Lock.map.has(sid),
  open: (sid) => Lock.map.get(sid) === true,
  shut: (sid) => Lock.map.has(sid) && Lock.map.get(sid) !== true,
  /* serveurs déverrouillés pendant cette session de l'appli (au lancement, aucun ne l'est) */
  live: new Set(),
  async load() {
    try {
      const { data, error } = await sb.rpc('alc_locks'); if (error) return;
      Lock.map = new Map((data || []).map((r) => [r.server_id, !!r.is_open && Lock.live.has(r.server_id)]));
      /* resté ouvert d'une session précédente : on le referme côté serveur aussi */
      (data || []).forEach((r) => { if (r.is_open && !Lock.live.has(r.server_id)) sb.rpc('alc_lock_close', { p_server: r.server_id }).then(() => {}, () => {}); });
      Lock.remember();
    } catch (_) { /* hors ligne : on garde l'état connu */ }
  },
  /* la liste des serveurs protégés est gardée sur l'appareil, pour que le tout premier affichage les sache fermés */
  remember() { try { store.set('locked:' + uid(), [...Lock.map.keys()]); } catch (_) { /* stockage indisponible */ } },
  boot() { (store.get('locked:' + uid(), []) || []).forEach((sid) => { if (!Lock.live.has(sid)) Lock.map.set(sid, false); }); },
  /* premier endroit où aller sans code : un serveur non protégé (dans l'ordre de la barre), sinon l'accueil */
  safe() {
    const order = $$('#dock [data-server]').map((b) => b.dataset.server).concat(S.servers.map((x) => x.id));
    const sid = order.find((id) => serverOf(id) && !Lock.has(id));
    if (sid) openServer(sid); else goHome();
  },
  /* l'appli passe en arrière-plan (fermée, réduite, téléphone verrouillé) : tout serveur protégé se referme */
  hide() {
    const cur = S.view && S.view.serverId, inCall = S.call && S.call.kind !== 'dm' ? channelOf(S.call.id)?.server_id : null;
    [...Lock.map.keys()].forEach((sid) => { if (Lock.open(sid) && sid !== inCall) Lock.close(sid); });   /* un appel en cours n'est jamais coupé */
    if (cur && Lock.has(cur) && cur !== inCall) Lock.safe();
  },
  msg: { bad: 'Code incorrect.', limit: 'Trop d\'essais. Réessaie dans un quart d\'heure.', short: 'Le code doit faire au moins 4 caractères.', none: "Ce serveur n'a pas de code." },
  /* demande le code ; résout à true si le serveur est ouvert */
  ask(sid) {
    const s = serverOf(sid); if (!s) return Promise.resolve(false);
    return new Promise((res) => {
      let ok = false;
      const m = openModal({
        title: 'Serveur protégé', width: 400,
        body: `<div class="lock-art">${icon('lock')}</div><p class="hint" style="text-align:center;margin:0 0 16px">Saisis ton code d'accès pour entrer dans <b>${esc(s.name)}</b>.</p>
          <label class="field" style="margin:0"><span>Code d'accès</span><span class="pw"><input id="lkCode" type="password" autocomplete="off" maxlength="64" autofocus></span></label><p class="lock-err" id="lkErr"></p>`,
        foot: '<button class="btn" data-close>Annuler</button><button class="btn primary" id="lkGo">Entrer</button>',
        onMount(w, close) {
          const inp = $('#lkCode', w), err = $('#lkErr', w); let busy = false;
          const go = async () => {
            if (busy || !inp.value) return inp.focus(); busy = true;
            const { data, error } = await sb.rpc('alc_lock_open', { p_server: sid, p_code: inp.value }); busy = false;
            if (error) { err.textContent = 'Vérification impossible. Vérifie ta connexion.'; return; }
            if (data === 'ok' || data === 'none') { ok = true; if (data === 'ok') { Lock.map.set(sid, true); Lock.live.add(sid); } else { Lock.map.delete(sid); Lock.remember(); } Sound.play('success'); close(); return; }
            err.textContent = Lock.msg[data] || 'Code incorrect.'; inp.value = ''; inp.focus(); Sound.play('error'); w.querySelector('.modal').classList.remove('shake'); void w.offsetWidth; w.querySelector('.modal').classList.add('shake');
          };
          $('#lkGo', w).onclick = go; inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
        },
      });
      const obs = new MutationObserver(() => { if (!m.el.isConnected) { obs.disconnect(); res(ok); } }); obs.observe($('#modalHost'), { childList: true });
    });
  },
  /* on quitte le serveur : il se referme, et ce qu'on en avait à l'écran est oublié */
  close(sid) {
    if (!Lock.open(sid)) return; Lock.map.set(sid, false); Lock.live.delete(sid);
    S.channels.filter((c) => c.server_id === sid).forEach((c) => { S.msgCache.delete(c.id); delete S.unread[c.id]; if (typeof Notif !== 'undefined') Notif.clear(c.id); });
    sb.rpc('alc_lock_close', { p_server: sid }).then(() => {}, () => {}); renderDock();
  },
  form(sid, mode) {
    const s = serverOf(sid); if (!s) return; const need = mode !== 'create', neu = mode !== 'remove';
    openModal({
      title: mode === 'create' ? "Créer un code d'accès" : mode === 'change' ? "Changer le code d'accès" : "Retirer le code d'accès", width: 420,
      body: `<p class="hint" style="margin:0 0 14px">${mode === 'remove' ? `Le serveur <b>${esc(s.name)}</b> s'ouvrira de nouveau sans code.` : `Ce code te sera demandé à chaque fois que tu ouvres <b>${esc(s.name)}</b>. Il ne concerne que ton compte : les autres membres ne sont pas touchés.`}</p>
        ${need ? '<label class="field"><span>Code actuel</span><input id="lkOld" type="password" autocomplete="off" maxlength="64" autofocus></label>' : ''}
        ${neu ? `<label class="field"><span>${need ? 'Nouveau code' : 'Code'} · 4 caractères minimum</span><input id="lkNew" type="password" autocomplete="off" maxlength="64" ${need ? '' : 'autofocus'}></label>
        <label class="field" style="margin:0"><span>Confirme le code</span><input id="lkNew2" type="password" autocomplete="off" maxlength="64"></label>
        <p class="hint" style="margin:10px 0 0;font-size:12px">Retiens-le bien : sans lui, ce serveur te reste fermé.</p>` : ''}<p class="lock-err" id="lkErr"></p>`,
      foot: `<button class="btn" data-close>Annuler</button><button class="btn ${mode === 'remove' ? 'danger' : 'primary'}" id="lkSave">${mode === 'remove' ? 'Retirer le code' : 'Enregistrer'}</button>`,
      onMount(w, close) {
        const err = $('#lkErr', w); let busy = false;
        const save = async () => {
          if (busy) return; const old = $('#lkOld', w)?.value || '', a = $('#lkNew', w)?.value || '', b = $('#lkNew2', w)?.value || '';
          if (need && !old) return $('#lkOld', w).focus();
          if (neu && a.length < 4) { err.textContent = Lock.msg.short; return; }
          if (neu && a !== b) { err.textContent = 'Les deux codes ne sont pas identiques.'; return; }
          busy = true;
          const q = mode === 'remove' ? sb.rpc('alc_lock_remove', { p_server: sid, p_code: old }) : sb.rpc('alc_lock_set', { p_server: sid, p_code: a, p_old: need ? old : null });
          const { data, error } = await q; busy = false;
          if (error) { err.textContent = "Enregistrement impossible. Vérifie ta connexion."; return; }
          if (data !== 'ok') { err.textContent = need && data === 'bad' ? 'Le code actuel est incorrect.' : Lock.msg[data] || 'Code refusé.'; return; }
          if (mode === 'remove') Lock.map.delete(sid); else { Lock.map.set(sid, true); Lock.live.add(sid); } Lock.remember();
          close(); Sound.play('success'); renderDock();
          toast(mode === 'remove' ? "Code d'accès retiré" : mode === 'create' ? "Serveur protégé par ton code" : "Code d'accès changé");
          if (mode !== 'remove' && S.view.serverId !== sid) Lock.close(sid);     /* créé depuis l'extérieur : il est verrouillé tout de suite */
        };
        $('#lkSave', w).onclick = save; w.querySelectorAll('input').forEach((i) => { i.onkeydown = (e) => { if (e.key === 'Enter') save(); }; });
      },
    });
  },
};
/* tant qu'on est dans un serveur protégé, son ouverture est prolongée ; si elle a expiré entre-temps, retour à l'accueil */
setInterval(async () => {
  const sid = S.view && S.view.serverId; if (!sid || !Lock.open(sid)) return;
  try { const { data, error } = await sb.rpc('alc_lock_touch', { p_server: sid }); if (!error && data === false) { Lock.map.set(sid, false); Lock.live.delete(sid); if (S.view.serverId === sid) Lock.safe(); renderDock(); } } catch (_) { /* hors ligne */ }
}, 4 * 60000);

/* Courte absence (lien ou vidéo ouverts depuis QG, puis retour) : le serveur reste ouvert.
   Absence de plus de 3 minutes, appli quittée ou relancée : il se referme et le code est redemandé. */
Lock.GRACE = 3 * 60000;
document.addEventListener('visibilitychange', () => {
  if (!S.session) return;
  if (document.hidden) { Lock.hiddenAt = Date.now(); return; }
  const away = Lock.hiddenAt ? Date.now() - Lock.hiddenAt : 0; Lock.hiddenAt = 0;
  if (away > Lock.GRACE) { Lock.hide(); return; }
  const sid = S.view && S.view.serverId;                     /* retour rapide : l'ouverture est prolongée côté serveur */
  if (sid && Lock.open(sid)) sb.rpc('alc_lock_touch', { p_server: sid }).then(({ data, error }) => { if (!error && data === false) { Lock.map.set(sid, false); Lock.live.delete(sid); Lock.safe(); renderDock(); } }, () => {});
});
addEventListener('pagehide', (e) => { if (S.session && !e.persisted) Lock.hide(); });
