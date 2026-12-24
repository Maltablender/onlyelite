/* QG — appels, salons vocaux, caméra, partage d'écran (WebRTC pair à pair) */
/* même configuration réseau que les appels Only Elite : STUN + relais TURN (passe en 4G et derrière les box strictes) */
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:global.stun.twilio.com:3478' },
  { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' }];
/* débits plafonnés pour consommer très peu de données (4G) */
/* volume de chaque personne, réglé par celui qui écoute (micro et son du partage d'écran séparés), retenu sur l'appareil */
const Vol = {
  all: () => store.get('vol:' + uid(), {}) || {},
  get(pid) { const v = Vol.all()[pid] || {}; return { mic: Number.isFinite(v.mic) ? v.mic : 1, screen: Number.isFinite(v.screen) ? v.screen : 1, muted: !!v.muted }; },
  set(pid, patch) { const m = Vol.all(); m[pid] = { ...Vol.get(pid), ...patch }; store.set('vol:' + uid(), m); applyVolume(pid); },
};
let boostCtx = null;
/* périphériques choisis (micro, sortie audio, caméra), retenus sur l'appareil */
const Dev = {
  get: () => store.get('devices', {}) || {},
  set(kind, id) { const d = Dev.get(); if (id) d[kind] = id; else delete d[kind]; store.set('devices', d); },
  audio: () => ({ echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(Dev.get().mic ? { deviceId: { exact: Dev.get().mic } } : {}) }),
  video: () => ({ width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24 }, ...(Dev.get().cam ? { deviceId: { exact: Dev.get().cam } } : { facingMode: 'user' }) }),
  /* si l'appareil retenu a été débranché, on reprend celui par défaut plutôt que d'échouer */
  async open(kind) {
    const ask = () => navigator.mediaDevices.getUserMedia(kind === 'mic' ? { audio: Dev.audio() } : { video: Dev.video() });
    try { return await ask(); } catch (err) { if (!Dev.get()[kind] || !['OverconstrainedError', 'NotFoundError', 'NotReadableError'].includes(err && err.name)) throw err; Dev.set(kind, null); return ask(); }
  },
  sink(a) { const out = Dev.get().out; if (a && a.setSinkId) a.setSinkId(out || '').catch(() => {}); },
  sinkAll() { const c = S.call; if (c) c.peers.forEach((p) => p.audios.forEach((a) => Dev.sink(a))); const out = Dev.get().out || ''; [boostCtx, Sound.ctx && Sound.ctx()].forEach((x) => { try { x && x.setSinkId && x.setSinkId(out).catch(() => {}); } catch (_) { /* non géré */ } }); },
};
async function switchMic(id) {
  Dev.set('mic', id); const c = S.call; if (!c || !c.mic) return;
  let s; try { s = await Dev.open('mic'); } catch (_) { return toast('Ce micro est inaccessible.', 'err'); }
  if (S.call !== c) { s.getTracks().forEach((t) => t.stop()); return; }
  const track = s.getAudioTracks()[0], old = c.mic; track.enabled = !c.muted;
  c.peers.forEach((p) => p.pc.getSenders().forEach((sd) => { if (sd.track && sd.track.kind === 'audio' && !p.screenSenders.includes(sd)) sd.replaceTrack(track).catch(() => {}); }));
  /* le flux garde son identité côté amis : on y remplace seulement la piste */
  old.getAudioTracks().forEach((t) => { old.removeTrack(t); t.stop(); }); old.addTrack(track); watchSpeaking(uid(), old);
}
async function switchCam(id) { Dev.set('cam', id); const c = S.call; if (c && c.cam) { await toggleCam(); await toggleCam(); } }
function switchOut(id) { Dev.set('out', id); Dev.sinkAll(); }
function applyVolume(pid) {
  const c = S.call, p = c && c.peers.get(pid); if (!p) return; const v = Vol.get(pid), meta = roomPeers(c.id).find((x) => x.uid === pid) || {};
  p.audios.forEach((a, sid) => {
    const want = sid === meta.screen ? v.screen : v.muted ? 0 : v.mic;
    if (want > 1) {
      /* au-delà de 100 % : amplification, le lecteur reste branché mais silencieux */
      try {
        if (!a._gain) { boostCtx = boostCtx || new (window.AudioContext || window.webkitAudioContext)(); const src = boostCtx.createMediaStreamSource(a.srcObject); a._gain = boostCtx.createGain(); src.connect(a._gain); a._gain.connect(boostCtx.destination); }
        if (Dev.get().out && boostCtx.setSinkId && boostCtx.sinkId !== Dev.get().out) boostCtx.setSinkId(Dev.get().out).catch(() => {});
        boostCtx.resume?.(); a._gain.gain.value = c.deaf ? 0 : want; a.muted = true; return;
      } catch (_) { /* amplification indisponible : on reste à 100 % */ }
    }
    if (a._gain) a._gain.gain.value = 0;
    a.volume = Math.max(0, Math.min(1, want)); a.muted = !!c.deaf;
  });
}
const CAP = { audio: 40000, music: 128000, cam: 650000, screen: 1400000 };
async function capSender(sender, kind) {
  try {
    const p = sender.getParameters(); if (!p.encodings || !p.encodings.length) p.encodings = [{}];
    p.encodings[0].maxBitrate = CAP[kind]; if (kind === 'screen') p.degradationPreference = 'maintain-resolution';
    await sender.setParameters(p);
  } catch (_) { /* le navigateur garde ses réglages */ }
}
function capPeer(p) {
  p.pc.getSenders().forEach((s) => { if (!s.track) return; const kind = s.track.kind === 'audio' ? (p.screenSenders.includes(s) ? 'music' : 'audio') : p.screenSenders.includes(s) ? 'screen' : 'cam'; capSender(s, kind); });
}
const speakers = new Map(); let speakTimer = null;

/* ---------- salons (présence + signalisation) ---------- */
function roomPeers(id) { return S.rooms.get(id)?.peers || []; }
function getRoom(id, isDm = false) {
  let r = S.rooms.get(id); if (r) { if (isDm) r.dm = true; return r; }
  const ch = sb.channel('alc-room:' + id, { config: { private: true, presence: { key: uid() }, broadcast: { self: false } } });
  r = { id, ch, peers: [], dm: isDm };
  ch.on('presence', { event: 'sync' }, () => {
    r.peers = Object.entries(ch.presenceState()).map(([k, metas]) => ({ ...metas[metas.length - 1], uid: k }));
    onRoomSync(r);
  });
  ch.on('broadcast', { event: 'sig' }, ({ payload }) => onSignal(id, payload));
  r.ready = new Promise((res) => ch.subscribe((st) => { if (st === 'SUBSCRIBED') { res(true); if (S.call?.id === id && S.call.ready) ch.track(callState()); } }));
  S.rooms.set(id, r); return r;
}
function syncRooms() {
  const ids = new Set(S.channels.filter((c) => c.kind === 'voice').map((c) => c.id));
  ids.forEach((id) => getRoom(id));
  S.rooms.forEach((r, id) => { if (!ids.has(id) && !r.dm && S.call?.id !== id) { sb.removeChannel(r.ch); S.rooms.delete(id); } });
}
function onRoomSync(r) {
  const c = S.call;
  if (c && c.id === r.id && c.ready) {
    c.present = r.peers.some((p) => p.uid === uid());
    const others = r.peers.filter((p) => p.uid !== uid());
    others.forEach((o) => {
      const cur = c.peers.get(o.uid);
      if (cur && o.sess && cur.sess && cur.sess !== o.sess) { dropPeer(o.uid); connectPeer(o.uid, o.sess); return; }   /* il a relancé QG : connexion neuve */
      if (cur && o.sess && !cur.sess) cur.sess = o.sess;
      if (!cur) { connectPeer(o.uid, o.sess); Sound.play('peerJoin'); }
    });
    [...c.peers.keys()].forEach((id) => { if (!others.some((p) => p.uid === id)) { dropPeer(id); Sound.play('peerLeave'); } });
    if (c.kind === 'dm' && c.hadPeer && !others.length) { toast('Appel terminé'); leaveCall(); return; }
    renderStage();
  }
  if (S.incoming && S.incoming.dmId === r.id) { const there = r.peers.some((p) => p.uid === S.incoming.from); if (there) S.incoming.seen = true; else if (S.incoming.seen) dismissIncoming(); }
  if (S.view.serverId) renderSide();
  if (S.view.type === 'voice' && S.view.id === r.id && !(c && c.id === r.id)) renderVoiceView();
}
const callState = () => { const c = S.call; return { sess: c.sess, muted: c.muted, cam: c.cam, camStream: c.camStream?.id || null, screen: c.screenStream?.id || null }; };
const publish = () => { const c = S.call; if (c && c.ready) S.rooms.get(c.id)?.ch.track(callState()); };
/* chaque message porte la session de l'appel (de l'envoyeur et du destinataire) : un message resté d'un ancien appel est ignoré */
const sig = (to, data) => { const c = S.call; if (!c) return; S.rooms.get(c.id)?.ch.send({ type: 'broadcast', event: 'sig', payload: { from: uid(), to, sess: c.sess, toSess: c.peers.get(to)?.sess || null, ...data } }); };

/* ---------- connexions ---------- */
function connectPeer(pid, sess = null, tries = 0) {
  const c = S.call; if (!c || c.peers.has(pid)) return;
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const p = { pc, sess, tries, born: Date.now(), polite: uid() > pid, makingOffer: false, ignore: false, streams: new Map(), audios: new Map(), queue: [], camSender: null, screenSenders: [] };
  c.peers.set(pid, p); c.hadPeer = true; c.ringing = false;
  c.mic.getTracks().forEach((t) => pc.addTrack(t, c.mic));
  if (c.camTrack) p.camSender = pc.addTrack(c.camTrack, c.camStream);
  if (c.screenStream) p.screenSenders = c.screenStream.getTracks().map((t) => pc.addTrack(t, c.screenStream));
  pc.onnegotiationneeded = async () => {
    try { p.makingOffer = true; await pc.setLocalDescription(); sig(pid, { desc: pc.localDescription.toJSON() }); } catch (_) { /* renégociation suivante */ } finally { p.makingOffer = false; }
  };
  pc.onicecandidate = ({ candidate }) => { if (candidate) sig(pid, { cand: candidate.toJSON() }); };
  pc.ontrack = (e) => {
    const s = e.streams[0]; if (!s) return;
    p.streams.set(s.id, s); if (e.track.kind === 'video' && document.hidden) e.track.enabled = false; s.onremovetrack = () => renderStage(); e.track.onunmute = () => renderStage(); e.track.onended = () => renderStage();
    if (e.track.kind === 'audio' && !p.audios.has(s.id)) {
      const a = document.createElement('audio'); a.autoplay = true; a.srcObject = s; a.muted = c.deaf; Dev.sink(a); $('#audioSink').append(a); a.play().catch(() => unlockAudio());
      p.audios.set(s.id, a); if (!s.getVideoTracks().length) watchSpeaking(pid, s); applyVolume(pid);
    }
    renderStage();
  };
  pc.onsignalingstatechange = () => { if (pc.signalingState === 'stable') capPeer(p); };
  pc.onconnectionstatechange = () => {
    const st = pc.connectionState;
    if (st === 'connected') { capPeer(p); p.tries = 0; clearTimeout(p.heal); }
    if (st === 'failed') { try { pc.restartIce(); } catch (_) { /* navigateur ancien */ } healLater(pid, p, 5000); }
    if (st === 'disconnected') healLater(pid, p, 6000);
    renderStage();
  };
  healLater(pid, p, 6500);   /* toujours pas de son entre vous au bout de 6,5 s : on refait la connexion des deux côtés */
  /* échange terminé mais la liaison n'a jamais démarré : inutile d'attendre, on refait tout de suite */
  setTimeout(() => { if (S.call?.peers.get(pid) === p && pc.connectionState === 'new' && pc.signalingState === 'stable' && pc.remoteDescription) healLater(pid, p, 0); }, 3000);
}
/* Réparation automatique : si une connexion n'aboutit pas (ou tombe et ne revient pas), elle est refaite à neuf des deux côtés,
   sans avoir à relancer QG. Après plusieurs essais, les tentatives s'espacent. */
function healLater(pid, p, ms) {
  clearTimeout(p.heal);
  p.heal = setTimeout(() => {
    const c = S.call; if (!c || c.peers.get(pid) !== p || p.pc.connectionState === 'connected') return;
    const tries = (p.tries || 0) + 1;
    dropPeer(pid); sig(pid, { reset: true }); connectPeer(pid, p.sess, tries);
    const np = c.peers.get(pid); if (np && tries > 3) healLater(pid, np, Math.min(30000, 6500 * (tries - 2)));
  }, ms);
}
function dropPeer(pid) {
  const p = S.call?.peers.get(pid); if (!p) return;
  clearTimeout(p.heal); try { p.pc.close(); } catch (_) { /* déjà fermé */ } p.audios.forEach((a) => a.remove()); speakers.delete(pid); S.call.peers.delete(pid);
}
async function onSignal(roomId, m) {
  const c = S.call; if (!c || c.id !== roomId || !m || m.to !== uid()) return;
  if (!c.ready) { (c.early = c.early || []).push(m); return; }          /* reçu pendant que le micro se branchait : traité juste après, pas perdu */
  if (m.toSess && c.sess && m.toSess !== c.sess) return;                  /* destiné à un appel précédent */
  const cur = c.peers.get(m.from);
  if (m.reset) { if (cur && (!cur.sess || !m.sess || cur.sess === m.sess) && Date.now() - cur.born > 1500) { dropPeer(m.from); connectPeer(m.from, m.sess, (cur.tries || 0) + 1); } else if (!cur) connectPeer(m.from, m.sess); return; }
  if (cur && m.sess && cur.sess && cur.sess !== m.sess) dropPeer(m.from);  /* l'autre a relancé QG */
  if (!c.peers.has(m.from)) connectPeer(m.from, m.sess);
  else if (m.sess && !c.peers.get(m.from).sess) c.peers.get(m.from).sess = m.sess;
  const p = c.peers.get(m.from), pc = p.pc;
  try {
    if (m.desc) {
      const collision = m.desc.type === 'offer' && (p.makingOffer || pc.signalingState !== 'stable');
      p.ignore = !p.polite && collision; if (p.ignore) return;
      await pc.setRemoteDescription(m.desc);
      for (const cand of p.queue.splice(0)) { try { await pc.addIceCandidate(cand); } catch (_) { /* candidat périmé */ } }
      if (m.desc.type === 'offer') { await pc.setLocalDescription(); sig(m.from, { desc: pc.localDescription.toJSON() }); }
    } else if (m.cand) {
      if (!pc.remoteDescription) p.queue.push(m.cand);
      else { try { await pc.addIceCandidate(m.cand); } catch (err) { if (!p.ignore) console.warn('ICE', err); } }
    }
  } catch (err) { console.warn('signal', err); }
}

/* ---------- rejoindre / quitter ---------- */
async function joinCall(id, meta) {
  if (S.call) { if (S.call.id === id) return true; await leaveCall(true); }
  if (!navigator.mediaDevices?.getUserMedia) { toast("Ce navigateur ne permet pas les appels.", 'err'); return false; }
  /* l'appel s'affiche tout de suite ; le micro et la connexion se branchent juste derrière */
  const r = getRoom(id, meta.kind === 'dm');
  const c = S.call = { id, sess: Math.random().toString(36).slice(2, 10) + Date.now().toString(36), kind: meta.kind, title: meta.title, other: meta.other || null, mic: null, ready: false, camTrack: null, camStream: null, screenStream: null, peers: new Map(), muted: false, deaf: false, cam: false, screen: false, hadPeer: false, ringing: false };
  Sound.play('join'); renderSide(); mountStage(); refreshHead();
  const abort = () => { if (S.call === c) { S.call = null; renderSide(); mountStage(); refreshHead(); } };
  let mic;
  try { mic = await Dev.open('mic'); }
  catch (_) { abort(); toast('Micro inaccessible. Autorise le micro pour ce site puis réessaie.', 'err'); return false; }
  if (S.call !== c) { mic.getTracks().forEach((t) => t.stop()); return false; }
  c.mic = mic; if (c.muted) mic.getAudioTracks().forEach((t) => { t.enabled = false; }); watchSpeaking(uid(), mic);
  await Promise.race([r.ready, new Promise((res) => setTimeout(res, 4000))]); if (S.call !== c) return false;
  c.ready = true; keepPresence(c);
  onRoomSync(S.rooms.get(id) || r);
  (c.early || []).splice(0).forEach((m) => onSignal(id, m));
  if (meta.video) toggleCam();
  return true;
}
/* garantit qu'on est réellement dans le salon : tant que les autres ne nous voient pas, on se ré-annonce, et on rouvre le canal s'il est tombé */
function rebuildRoom(id) {
  const old = S.rooms.get(id); if (old) { try { sb.removeChannel(old.ch); } catch (_) { /* déjà fermé */ } S.rooms.delete(id); }
  return getRoom(id, !!old?.dm);
}
function keepPresence(c) {
  clearInterval(c.pt); let misses = 0, busy = false;
  const tick = async () => {
    if (S.call !== c) return clearInterval(c.pt); if (busy) return; busy = true;
    try {
      const r = S.rooms.get(c.id) || getRoom(c.id, c.kind === 'dm'), here = r.peers.some((p) => p.uid === uid());
      if (here) { if (!c.present || misses) { c.present = true; misses = 0; renderStage(); renderSide(); } return; }
      misses++; if (c.present) { c.present = false; renderStage(); }
      if (r.ch.state === 'joined') { await Promise.race([r.ch.track(callState()), new Promise((res) => setTimeout(res, 3000))]); }
      else if (misses % 3 === 0 || r.ch.state === 'closed' || r.ch.state === 'errored') rebuildRoom(c.id);
      if (misses === 8) toast('Connexion au salon difficile, nouvelle tentative…');
    } catch (_) { /* on réessaie au prochain passage */ } finally { busy = false; }
  };
  c.pt = setInterval(tick, 1200); tick();
}
async function leaveCall(silent) {
  const c = S.call; if (!c) return; S.call = null; clearTimeout(c.ringTimer); clearInterval(c.pt);
  if (c.kind === 'dm' && c.ringing && c.other) signalUser(c.other, 'cancel', { dmId: c.id });
  [...c.peers.values()].forEach((p) => { try { p.pc.close(); } catch (_) { /* déjà fermé */ } p.audios.forEach((a) => a.remove()); });
  [c.mic, c.camStream, c.screenStream].forEach((s) => s?.getTracks().forEach((t) => t.stop()));
  speakers.clear(); clearInterval(speakTimer); speakTimer = null;
  try { await S.rooms.get(c.id)?.ch.untrack(); } catch (_) { /* hors ligne */ }
  if (!silent) Sound.play('leave');
  renderSide(); mountStage(); refreshHead();
}
window.addEventListener('pagehide', () => { if (S.call) { try { S.rooms.get(S.call.id)?.ch.untrack(); } catch (_) { /* fermeture */ } } });

/* ---------- commandes ---------- */
/* F12 : couper ou rouvrir son micro. Dans l'application Windows récente, la touche marche même quand QG n'est pas au premier plan (en jeu). */
window.qgHotkey = (k) => { if (k === 'mute' && S.call && S.call.mic) toggleMute(); };
/* la touche se choisit dans les réglages : certains claviers n'envoient pas F12 sans leur touche de fonction */
const MuteKey = {
  get: () => store.get('muteKey', null) || { code: 'F12', keyCode: 123, label: 'F12' },
  set(k) { store.set('muteKey', k); MuteKey.push(); },
  push() { if (window.qgSetMuteKey) { try { window.qgSetMuteKey(MuteKey.get().keyCode); } catch (_) { /* hors application */ } } },
  label(e) { const k = e.key === ' ' ? 'Espace' : e.key.length === 1 ? e.key.toUpperCase() : e.key; return /^(Unidentified|Dead|Process)$/.test(k) ? e.code || 'Touche ' + e.keyCode : k; },
};
MuteKey.push();
document.addEventListener('keydown', (e) => {
  if (MuteKey.capturing) return; const k = MuteKey.get(); if (e.code !== k.code && !(e.keyCode === k.keyCode && !e.code)) { if (e.key === 'F12') e.preventDefault(); return; }
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (/^F\d+$/.test(e.key) || (S.call && !e.target.closest?.('input,textarea,[contenteditable]'))) e.preventDefault(); else return;   /* une lettre choisie comme touche reste utilisable pour écrire */
  if (!window.QG_HOTKEY && !e.repeat) window.qgHotkey('mute');
});
function toggleMute() { const c = S.call; c.muted = !c.muted; c.mic?.getAudioTracks().forEach((t) => { t.enabled = !c.muted; }); Sound.play(c.muted ? 'mute' : 'unmute'); publish(); renderSide(); renderStage(); }
function toggleDeaf() { const c = S.call; c.deaf = !c.deaf; c.peers.forEach((p, id) => applyVolume(id)); Sound.play(c.deaf ? 'mute' : 'unmute'); renderSide(); renderStage(); }
async function toggleCam() {
  const c = S.call; if (!c) return;
  if (c.cam) {
    c.peers.forEach((p) => { if (p.camSender) { try { p.pc.removeTrack(p.camSender); } catch (_) { /* fermé */ } p.camSender = null; } });
    c.camTrack?.stop(); c.camTrack = null; c.camStream = null; c.cam = false; Sound.play('off');
  } else {
    try { const s = await Dev.open('cam'); c.camStream = s; c.camTrack = s.getVideoTracks()[0]; }
    catch (_) { return toast('Caméra inaccessible. Autorise la caméra pour ce site.', 'err'); }
    if (S.call !== c) { c.camTrack.stop(); return; }
    c.camTrack.onended = () => { if (S.call === c && c.cam) toggleCam(); };
    c.peers.forEach((p) => { p.camSender = p.pc.addTrack(c.camTrack, c.camStream); }); c.cam = true; Sound.play('on');
  }
  publish(); renderSide(); renderStage();
}
/* fenêtre de QG avant un partage d'écran */
function askShare() {
  return new Promise((res) => {
    let done = false, sound = store.get('shareSound', false);
    const m = openModal({
      title: 'Partager ton écran', width: 430,
      body: `<div class="share-art" aria-hidden="true"><span class="share-screen">${icon('screen')}</span><i></i><i></i><i></i></div>
        <p class="hint" style="text-align:center;margin:0 0 16px">${window.QG_PICKER ? "Windows va te demander quoi montrer : tout l'écran ou une seule fenêtre. Tu peux arrêter à tout moment avec le même bouton." : "Tout ton écran sera visible dans l'appel. Tu peux arrêter à tout moment avec le même bouton."}</p>
        <div class="set-row" style="border-top:1px solid var(--line)"><div class="grow"><b>Partager aussi le son du PC</b><small>${window.QG_PICKER ? "Musique, vidéos, jeux. Dans la fenêtre de Windows, choisis « Écran entier » et laisse le partage de l'audio activé." : window.QG_APP ? "Musique, vidéos, jeux. Demande la dernière version de l'application QG." : 'Musique, vidéos, jeux'}</small></div><button class="switch ${sound ? 'on' : ''}" id="shSound" aria-label="Partager le son"></button></div>`,
      foot: `<button class="btn" data-close>Annuler</button><button class="btn primary" id="shGo">${icon('screen')}Partager l'écran</button>`,
      onMount(w, close) {
        w.querySelector('#shSound').onclick = (e) => { sound = !sound; e.currentTarget.classList.toggle('on', sound); store.set('shareSound', sound); Sound.play(sound ? 'on' : 'off'); };
        w.querySelector('#shGo').onclick = () => { done = true; close(); res({ sound }); };
      },
    });
    const obs = new MutationObserver(() => { if (!m.el.isConnected) { obs.disconnect(); if (!done) res(null); } }); obs.observe($('#modalHost'), { childList: true });
  });
}
/* ---------- partage d'écran ---------- */
function stopShare(c) {
  c.peers.forEach((p) => { p.screenSenders.forEach((s) => { try { p.pc.removeTrack(s); } catch (_) { /* fermé */ } }); p.screenSenders = []; });
  c.screenStream?.getTracks().forEach((t) => { t.onended = null; t.stop(); }); c.screenStream = null; c.screen = false;
}
/* fluidité (jeux, vidéos) ou netteté (texte, bureau) : l'encodeur privilégie l'un ou l'autre */
function applyShareMode(c) {
  const mode = store.get('shareMode', 'detail'), v = c.screenStream?.getVideoTracks()[0]; if (!v) return;
  try { v.contentHint = mode === 'motion' ? 'motion' : 'detail'; } catch (_) { /* non géré */ }
  v.applyConstraints({ frameRate: mode === 'motion' ? { ideal: 30, max: 30 } : { ideal: 15, max: 24 } }).catch(() => {});
  CAP.screen = mode === 'motion' ? 2500000 : 1400000; c.peers.forEach((p) => capPeer(p));
}
async function startShare(c, sound) {
  /* ancienne application : elle ne sait pas capter le son du PC et envoyait le micro une deuxième fois à la place (voix en double) */
  if (sound && window.QG_APP && !window.QG_PICKER) { sound = false; toast("Partage lancé sans le son : il faut la nouvelle version de l'application QG pour partager le son du PC.", 'err'); }
  /* le son du PC : sans traitement « voix » (qui abîme la musique), et sans y remettre le son de l'appel lui-même */
  const audio = sound ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, restrictOwnAudio: true } : false;
  let s; try { s = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'monitor', frameRate: { ideal: 15, max: 30 } }, audio, selfBrowserSurface: 'exclude', monitorTypeSurfaces: 'include', surfaceSwitching: 'include', systemAudio: sound ? 'include' : 'exclude' }); } catch (_) { toast("Le partage d'écran n'a pas démarré."); return false; }
  if (S.call !== c) { s.getTracks().forEach((t) => t.stop()); return false; }
  c.screenStream = s; c.screen = true; c.shareSound = sound; s.getVideoTracks()[0].onended = () => { if (S.call === c && c.screen) toggleScreen(); };
  c.peers.forEach((p) => { p.screenSenders = s.getTracks().map((t) => p.pc.addTrack(t, s)); }); applyShareMode(c); Sound.play('success');
  if (window.qgHideShareBar) { try { window.qgHideShareBar(); } catch (_) { /* hors application */ } }   /* QG a son propre indicateur de partage */
  if (sound && !s.getAudioTracks().length) toast(window.QG_PICKER ? "Écran partagé, mais sans le son : dans la fenêtre de Windows, choisis « Écran entier » et active le partage de l'audio du système." : "Écran partagé, mais sans le son : il faut la dernière version de l'application QG pour partager le son du PC.", 'err');
  else toast(sound ? 'Ton écran est partagé, avec le son du PC' : 'Ton écran est partagé');
  return true;
}
async function toggleScreen() {
  const c = S.call; if (!c) return;
  if (c.screen) { stopShare(c); Sound.play('off'); }
  else {
    if (!navigator.mediaDevices.getDisplayMedia) return toast("Le partage d'écran n'est pas disponible sur cet appareil.", 'err');
    const ask = await askShare(); if (!ask || S.call !== c) return;
    if (!await startShare(c, ask.sound)) return;
  }
  publish(); renderSide(); renderStage();
}
/* changer ce qui est partagé, ou relancer avec ou sans le son, sans repasser par la fenêtre de QG */
async function restartShare(sound) {
  const c = S.call; if (!c || !c.screen) return; const keep = sound == null ? !!c.shareSound : sound;
  stopShare(c); publish(); renderStage(); await startShare(c, keep); if (S.call === c) { publish(); renderSide(); renderStage(); }
}
function toggleShareSound() {
  const c = S.call, a = c?.screenStream?.getAudioTracks() || []; if (!a.length) return restartShare(true);
  const on = !a[0].enabled; a.forEach((t) => { t.enabled = on; }); Sound.play(on ? 'on' : 'off'); toast(on ? 'Le son de ton partage est réactivé' : 'Le son de ton partage est coupé');
}
function callAction(a) {
  if (!S.call) return; S.call.last = a;
  if (a === 'mute') toggleMute(); else if (a === 'deaf') toggleDeaf(); else if (a === 'cam') toggleCam(); else if (a === 'screen') toggleScreen(); else if (a === 'end') leaveCall();
}
function gotoCall() { const c = S.call; if (!c) return; if (c.kind === 'dm') setView({ type: 'dm', id: c.id }); else { const ch = channelOf(c.id); if (ch) setView({ type: 'voice', id: c.id, serverId: ch.server_id }); } }

/* fenêtre cachée (rangée près de l'horloge) : on arrête de décoder les caméras et écrans des autres, le son continue */
function syncRemoteVideo() { const c = S.call; if (!c) return; const show = !document.hidden; c.peers.forEach((p) => p.streams.forEach((s) => s.getVideoTracks().forEach((t) => { if (t.enabled !== show) t.enabled = show; }))); }
document.addEventListener('visibilitychange', syncRemoteVideo);

/* partage d'écran : les bandes vides autour de l'image sont remplies par l'image elle-même, agrandie et floutée.
   On recopie une miniature de la vidéo une fois par seconde : presque gratuit, contrairement à un flou appliqué à la vidéo en direct. */
setInterval(() => {
  if (!S.call || document.hidden || Idle.on) return;
  document.querySelectorAll('#stage .tile.screen').forEach((t) => {
    const v = t.querySelector('video'), cv = t.querySelector('.tile-bg'); if (!v || !cv || v.hidden || v.readyState < 2 || !v.videoWidth) return;
    try { cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height); cv.classList.add('on'); } catch (_) { /* image pas encore disponible */ }
  });
}, 1000);

/* ---------- qui parle ---------- */
function watchSpeaking(id, stream) {
  const ctx = Sound.ctx(); if (!ctx) return;
  try { const src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser(); an.fftSize = 512; src.connect(an); speakers.set(id, { an, buf: new Uint8Array(an.fftSize) }); } catch (_) { return; }
  if (!speakTimer) speakTimer = setInterval(() => {
    if (document.hidden) return;                      /* personne ne regarde : inutile de mesurer qui parle */
    speakers.forEach((s, who) => {
      s.an.getByteTimeDomainData(s.buf); let sum = 0; for (const v of s.buf) sum += (v - 128) * (v - 128);
      const on = Math.sqrt(sum / s.buf.length) > 4.5 && !(who === uid() && S.call?.muted);
      if (s.on === on) return; s.on = on;              /* on ne touche à l'affichage que lorsque ça change */
      $$(`.tile[data-uid="${who}"]:not(.screen)`).forEach((t) => t.classList.toggle('speaking', on));
    });
  }, 160);
}

/* ---------- scène ---------- */
function mountStage() {
  const c = S.call, v = S.view;
  if (v.type === 'voice') return renderVoiceView();
  if (v.type !== 'dm') return;
  let st = $('#stage');
  if (c && c.id === v.id) { if (!st) { st = el('<div class="stage half" id="stage"></div>'); $('#feed')?.before(st); } renderStage(); scrollBottom(true); }
  else st?.remove();
}
function renderVoiceView() {
  const box = $('#voiceView'); if (!box) return; const v = S.view, ch = channelOf(v.id); if (!ch) return;
  if (S.call?.id === v.id) { if (!$('#stage', box)) box.innerHTML = '<div class="stage" id="stage"></div>'; return renderStage(); }
  const peers = roomPeers(v.id);
  box.innerHTML = `<div class="join-voice"><div><div class="big-emo">${emo(ch.emoji)}</div><h3>${esc(ch.name)}</h3>
    <p>${peers.length ? esc(peers.map((p) => prof(p.uid).display_name).join(', ')) + (peers.length > 1 ? ' sont dans le salon.' : ' est dans le salon.') : 'Personne dans le salon pour le moment.'}</p>
    <button class="btn primary" style="height:46px;padding:0 24px" id="joinVoice">${icon('volume')}Rejoindre le vocal</button></div></div>`;
  $('#joinVoice', box).onclick = () => joinCall(v.id, { kind: 'voice', title: `${ch.name} · ${serverOf(ch.server_id)?.name || ''}` });
}
function renderStage() {
  const st = $('#stage'), c = S.call; if (!st || !c) return;
  if (!st.firstElementChild) { st.innerHTML = '<div class="tiles"></div><div class="stage-ctl"></div>'; st.querySelector('.tiles').ondblclick = (e) => { const t = e.target.closest('.tile'); if (!t) return; if (document.fullscreenElement) document.exitFullscreen(); else t.requestFullscreen?.(); }; st.querySelector('.stage-ctl').onclick = (e) => { const b = e.target.closest('[data-call]'); if (b) callAction(b.dataset.call); }; }
  const tiles = [{ key: 'u:' + uid(), uid: uid(), self: true, joining: !c.present, stream: c.cam ? c.camStream : null, muted: c.muted }];
  if (c.screen) tiles.push({ key: 's:' + uid(), uid: uid(), self: true, screen: true, stream: c.screenStream });
  const others = roomPeers(c.id).filter((p) => p.uid !== uid());
  others.forEach((m) => {
    const p = c.peers.get(m.uid), live = (s) => (s && s.getVideoTracks().some((t) => t.readyState === 'live') ? s : null);
    tiles.push({ key: 'u:' + m.uid, uid: m.uid, stream: m.cam ? live(p?.streams.get(m.camStream)) : null, muted: m.muted, state: p?.pc.connectionState });
    if (m.screen) tiles.push({ key: 's:' + m.uid, uid: m.uid, screen: true, stream: live(p?.streams.get(m.screen)) });
  });
  if (c.kind === 'dm' && !others.length && c.other) tiles.push({ key: 'w:' + c.other, uid: c.other, wait: true });
  c.peers.forEach((p, id) => applyVolume(id));
  const box = st.querySelector('.tiles'), seen = new Set();
  tiles.forEach((t) => {
    seen.add(t.key); let n = box.querySelector(`.tile[data-key="${t.key}"]`); const p = prof(t.uid);
    if (!n) { n = el(`<div class="tile" data-key="${t.key}" data-uid="${t.uid}"><canvas class="tile-bg" width="64" height="36" aria-hidden="true"></canvas><video autoplay playsinline muted hidden></video><span class="avbox"></span><span class="wait"></span><div class="tag"></div></div>`); box.append(n); }
    n.className = `tile ${t.self ? 'self' : ''} ${t.screen ? 'screen' : ''} ${t.stream && !t.screen ? 'cam' : ''} ${n.classList.contains('speaking') ? 'speaking' : ''}`;
    const vid = n.querySelector('video');
    if (t.stream) { if (vid.srcObject !== t.stream) { vid.srcObject = t.stream; vid.play().catch(() => {}); } vid.hidden = false; } else { vid.hidden = true; if (vid.srcObject) vid.srcObject = null; }
    setHTML(n.querySelector('.avbox'), t.stream ? '' : avatar(p, 96), true);
    n.querySelector('.wait').textContent = t.joining ? 'Connexion au salon…' : t.wait ? 'Ça sonne…' : t.screen && !t.stream ? "Chargement de l'écran…" : t.state && !['connected', 'new'].includes(t.state) && !t.self ? 'Connexion…' : '';
    setHTML(n.querySelector('.tag'), `${esc(t.self ? 'Toi' : p.display_name)}${t.screen ? ' · écran' : ''}${t.muted ? icon('micOff') : ''}`);
  });
  [...box.children].forEach((n) => { if (!seen.has(n.dataset.key)) n.remove(); });
  setHTML(st.querySelector('.stage-ctl'), `
    <button class="cc ${c.muted ? 'off' : ''}" data-call="mute" title="${c.muted ? 'Réactiver le micro' : 'Couper le micro'} (${esc(MuteKey.get().label)}) · clic droit : choisir le micro">${icon(c.muted ? 'micOff' : 'mic')}</button>
    <button class="cc ${c.deaf ? 'off' : ''}" data-call="deaf" title="${c.deaf ? 'Réactiver le son' : 'Couper le son'} · clic droit : choisir le casque">${icon(c.deaf ? 'headOff' : 'head')}</button>
    <button class="cc ${c.cam ? 'on' : ''}" data-call="cam" title="Caméra · clic droit : choisir la caméra">${icon(c.cam ? 'video' : 'videoOff')}</button>
    <button class="cc ${c.screen ? 'on' : ''}" data-call="screen" title="Partager l'écran">${icon('screen')}</button>
    <button class="cc end" data-call="end" title="Raccrocher">${icon('phoneOff')}</button>`);
  if (c.last) { st.querySelector(`.stage-ctl [data-call="${c.last}"]`)?.classList.add('bump'); c.last = null; }
}

/* ---------- appels privés : sonnerie ---------- */
async function startDmCall(video = false) {
  const v = S.view; if (v.type !== 'dm') return; const dm = S.dms.find((d) => d.id === v.id); if (!dm || dm.user_a === dm.user_b) return; const o = dmOther(dm);
  if (S.call?.id === dm.id) return;
  const ok = await joinCall(dm.id, { kind: 'dm', title: o.display_name, other: o.id, video }); if (!ok) return;
  const c = S.call; if (c.peers.size) return;           // l'autre était déjà dans l'appel
  c.ringing = true; signalUser(o.id, 'ring', { dmId: dm.id, from: uid(), video });
  c.ringTimer = setTimeout(() => { if (S.call === c && !c.hadPeer) { toast(`${o.display_name} ne répond pas`); leaveCall(); } }, 45000);
  renderStage();
}
function onRing(p) {
  if (!p || !S.dms.some((d) => d.id === p.dmId && [d.user_a, d.user_b].includes(p.from)) || S.call?.id === p.dmId) return;
  const o = prof(p.from); S.incoming = { dmId: p.dmId, from: p.from, seen: false }; getRoom(p.dmId, true);
  const box = $('#incoming');
  box.innerHTML = `${avatar(o, 52)}<div class="who"><b>${esc(o.display_name)}</b><span>${p.video ? "T'appelle en vidéo" : "T'appelle"}</span></div>
    <button class="cc end" style="width:46px;border-radius:50%" data-no title="Refuser">${icon('phoneOff')}</button><button class="cc go" data-yes title="Décrocher">${icon('phone')}</button>`;
  box.hidden = false; Sound.startRing(); notifyDesktop(o.display_name, "T'appelle sur QG");
  clearTimeout(onRing.t); onRing.t = setTimeout(dismissIncoming, 46000);
  box.onclick = async (e) => {
    const inc = S.incoming; if (!inc) return;
    if (e.target.closest('[data-yes]')) { dismissIncoming(); setView({ type: 'dm', id: inc.dmId }); await joinCall(inc.dmId, { kind: 'dm', title: o.display_name, other: o.id }); }
    else if (e.target.closest('[data-no]')) { dismissIncoming(); signalUser(inc.from, 'decline', { dmId: inc.dmId }); }
  };
}
function dismissIncoming() { S.incoming = null; clearTimeout(onRing.t); Sound.stopRing(); $('#incoming').hidden = true; }
function onRingCancel(p) { if (S.incoming && p && S.incoming.dmId === p.dmId) { const o = prof(S.incoming.from); dismissIncoming(); toast(`Appel manqué de ${o.display_name}`); } }
function onRingDeclined(p) { const c = S.call; if (c && p && c.id === p.dmId && !c.hadPeer) { c.ringing = false; toast(`${prof(c.other).display_name} a refusé l'appel`); leaveCall(); } }

/* Certains téléphones bloquent le son tant qu'on n'a pas touché l'écran : on prévient, et le son part au premier toucher. */
function unlockAudio() {
  if (unlockAudio.on) return; unlockAudio.on = true; toast('Touche l\'écran pour entendre l\'appel');
  const go = () => { unlockAudio.on = false; ['pointerdown', 'keydown'].forEach((n) => removeEventListener(n, go, true)); $$('#audioSink audio').forEach((a) => a.play().catch(() => {})); };
  ['pointerdown', 'keydown'].forEach((n) => addEventListener(n, go, true));
}
