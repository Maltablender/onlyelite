/* QG — démarrage et écran de connexion */
(function () {
  let mode = 'login', first = false;
  const form = $('#authForm'), err = $('#authErr'), go = $('#authGo');
  function paintAuth() {
    $$('#authTabs button').forEach((b, i) => { const on = b.dataset.mode === mode; b.classList.toggle('on', on); if (on) $('#authTabs').style.setProperty('--i', i); });
    go.textContent = mode === 'login' ? 'Se connecter' : 'Créer mon compte';
    $('#authPass').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    $('#authCodeField').hidden = mode === 'login' || first;
    $('#authSub').textContent = mode === 'login' ? "Votre quartier général, rien qu'à vous deux." : first ? 'Premier compte : choisis ton pseudo et ton mot de passe.' : 'Choisis ton pseudo, ton mot de passe, et entre le code de ton ami.';
    err.textContent = '';
  }
  const eye = $('#authEye'); eye.innerHTML = icon('eye');
  eye.addEventListener('click', () => {
    const p = $('#authPass'), show = p.type === 'password'; p.type = show ? 'text' : 'password';
    eye.innerHTML = icon(show ? 'eyeOff' : 'eye'); eye.setAttribute('aria-pressed', String(show)); eye.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
    Sound.play('tick'); p.focus();
  });
  $('#authTabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; mode = b.dataset.mode; Sound.play('tick'); paintAuth(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); Sound.unlock();
    const u = $('#authUser').value.trim().toLowerCase(), p = $('#authPass').value, code = $('#authCode').value;
    if (!u || !p) { err.textContent = 'Entre ton pseudo et ton mot de passe.'; return; }
    go.disabled = true; go.textContent = 'Un instant…'; err.textContent = '';
    try {
      const session = mode === 'login' ? await signIn(u, p) : await signUp(u, p, code);
      store.set('pwlen', p.length);
      Sound.play('success'); await enter(session);
    } catch (ex) {
      err.textContent = ex.message || 'Connexion impossible.'; Sound.play('error');
      const card = $('.auth-card'); card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
    } finally { go.disabled = false; paintAuth.keep = err.textContent; paintAuth(); err.textContent = paintAuth.keep; }
  });

  function show() {
    applyPrefs(); syncRooms(); startRealtime();
    $('#auth').hidden = true; $('#shell').hidden = false;
    const saved = store.get('view:' + uid(), null);
    const valid = saved && ((saved.type === 'dm' && S.dms.some((d) => d.id === saved.id)) || (['channel', 'voice'].includes(saved.type) && channelOf(saved.id)));
    Lock.boot();
    /* au lancement, jamais directement dans un serveur protégé : on part sur un serveur sans code */
    if (valid && saved.serverId && Lock.has(saved.serverId)) { renderDock(); Lock.safe(); } else setView(valid ? saved : { type: 'home' });
    const prevBuild = store.get('build', null); store.set('build', window.QG_BUILD);
    if (prevBuild && prevBuild !== window.QG_BUILD) setTimeout(() => toast('QG a été mis à jour'), 900);
  }
  async function enter(session) {
    S.session = session;
    const fresh = Promise.all([loadAll(), loadActivity().catch(() => {})]);   /* part tout de suite sur le réseau */
    if (hydrateSnap(session.user.id)) {
      /* lancement instantané : on affiche la copie locale, puis on met à jour dès que le serveur a répondu */
      show();
      fresh.then(() => {
        if (!S.me) { sb.auth.signOut().finally(() => location.reload()); return; }
        const v = S.view; if ((['channel', 'voice'].includes(v.type) && !channelOf(v.id)) || (v.type === 'dm' && !S.dms.some((d) => d.id === v.id))) goHome();
        else if (v.serverId && Lock.shut(v.serverId)) Lock.safe();
        syncRooms(); renderDock(); renderSide(); renderMembers(); refreshHead(); if (S.view.type === 'home') renderMain(); applyPrefs();
      }).catch(() => {});
      return;
    }
    await fresh;
    if (!S.me) { await sb.auth.signOut(); throw new Error("Ce compte n'existe pas sur QG."); }
    show();
  }
  sb.auth.onAuthStateChange((ev, session) => {
    if (session) S.session = session;
    Vault.push(session);
    if (ev === 'SIGNED_OUT' && S.me) location.reload();
  });
  document.addEventListener('pointerdown', () => Sound.unlock(), { once: true });

  /* mises à jour automatiques : au lancement, puis quand la fenêtre est en arrière-plan et que rien n'est en cours */
  async function checkUpdate(atLaunch) {
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return false;
      const v = (await r.json()).v; if (!v || !window.QG_BUILD || v === window.QG_BUILD) return false;
      if (sessionStorage.getItem('qg-upd') === v) return false;
      if (!atLaunch && (S.call || S.incoming || S.pending.length || $('#composerInput')?.value || $('.modal-wrap'))) return false;
      if ('caches' in window) { try { const c = await caches.open('qg-shell-v1'); await Promise.all((await c.keys()).map((k) => c.delete(k))); } catch (_) { /* cache indisponible */ } }
      sessionStorage.setItem('qg-upd', v); location.replace(location.pathname + '?v=' + encodeURIComponent(v)); return true;
    } catch (_) { return false; }
  }
  /* sur téléphone, une appli rouverte reprend là où elle était sans se relancer : on vérifie donc aussi au retour */
  document.addEventListener('visibilitychange', () => { if (document.hidden || matchMedia('(pointer:coarse)').matches) checkUpdate(false); });
  setInterval(() => { if (document.hidden) checkUpdate(false); }, 10 * 60000);

  (async () => {
    checkUpdate(true);   /* en arrière-plan : le démarrage n'attend plus le réseau */
    Vault.start();
    try {
      const { data } = await sb.auth.getSession();
      if (data.session) { await enter(data.session); }
      else { first = (await registerStatus()).first; if (first) mode = 'register'; $('#auth').hidden = false; paintAuth(); setTimeout(() => $('#authUser').focus(), 300); }
    } catch (ex) {
      $('#auth').hidden = false; paintAuth(); err.textContent = ex.message && /existe pas/.test(ex.message) ? ex.message : 'Impossible de joindre le serveur. Vérifie ta connexion internet.';
    }
    $('#boot').classList.add('gone');
  })();
})();

/* Téléphone : aucun zoom possible (pincement et double appui), et l'écran reste à la verticale quand le système le permet */
(function () {
  if (!matchMedia('(pointer:coarse)').matches) return;
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((n) => document.addEventListener(n, (e) => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  let last = 0;
  document.addEventListener('touchend', (e) => { const now = Date.now(); if (now - last < 320 && !e.target.closest('input,textarea,[contenteditable]')) e.preventDefault(); last = now; }, { passive: false });
  const lock = () => { try { screen.orientation && screen.orientation.lock && screen.orientation.lock('portrait').catch(() => {}); } catch (_) { /* non géré par ce téléphone */ } };
  lock(); document.addEventListener('visibilitychange', () => { if (!document.hidden) lock(); });
})();

/* Téléphone : glisser le doigt vers la droite ouvre le panneau (conversations, ou salons du serveur où l'on se trouve) ;
   le glisser vers la gauche le referme. Le panneau suit le doigt. */
(function () {
  const phone = () => matchMedia('(max-width:860px)').matches;
  const shell = () => document.getElementById('shell');
  const panels = () => [document.getElementById('dock'), document.getElementById('side')].filter(Boolean);
  /* seul un contenu réellement décalé vers la droite (carrousel déjà avancé) garde le geste pour lui */
  const scrollsX = (n) => { for (; n && n !== document.body; n = n.parentElement) { if (n.scrollLeft > 4 && n.id !== 'feed') return true; } return false; };
  let g = null;
  const width = () => { const s = document.getElementById('side'); return s ? 80 + s.offsetWidth + 16 : 320; };
  const free = () => panels().forEach((p) => { p.style.transition = ''; p.style.transform = ''; });
  document.addEventListener('touchstart', (e) => {
    g = null; const sh = shell(); if (!sh || !phone() || e.touches.length !== 1 || sh.hidden) return;
    const t = e.target; if (!t.closest || t.closest('.modal-wrap, #lightbox, #popHost, #turn, input[type=range], .tiles, video')) return;
    const open = sh.classList.contains('nav-open'); if (!open && scrollsX(t)) return;
    g = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), open, on: false, dx: 0, w: width() };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!g) return; if (e.touches.length !== 1 || S.dragging) { if (g.on) free(); g = null; return; }
    const dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
    if (!g.on) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { g = null; return; }           /* geste vertical : on laisse défiler */
      if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      if ((g.open && dx > 0) || (!g.open && dx < 0)) { g = null; return; }
      g.on = true; const sel = getSelection && getSelection(); if (sel && sel.removeAllRanges) sel.removeAllRanges();
    }
    if (e.cancelable) e.preventDefault();                                                     /* le geste est pour QG : pas de « page précédente » du navigateur */
    g.dx = dx; const off = g.open ? Math.max(-g.w, Math.min(0, dx)) : Math.max(-g.w, Math.min(0, dx - g.w));
    panels().forEach((p) => { p.style.transition = 'none'; p.style.transform = `translateX(${off}px)`; });
  }, { passive: false });
  const end = () => {
    if (!g) return; const s = g; g = null; if (!s.on) return;
    const fast = Date.now() - s.t < 320 && Math.abs(s.dx) > 36, far = Math.abs(s.dx) > s.w * 0.33;
    const open = (fast || far) ? !s.open : s.open;
    panels().forEach((p) => { p.style.transition = ''; void p.offsetWidth; p.style.transform = ''; });
    shell().classList.toggle('nav-open', open);
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', () => { if (g && g.on) free(); g = null; }, { passive: true });
})();
