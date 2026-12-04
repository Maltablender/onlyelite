/* QG — socle : configuration, état, utilitaires, sons, composants */
const SB_URL = 'https://inmzqkaerclawagbpofr.supabase.co';
const SB_KEY = 'sb_publishable_t-5OQk1H4K_Dxm9yx7nwjQ_XqPqryLi';
const BUCKET = 'alcove';
const MAX_FILE = 50 * 1024 * 1024;
/* ---------- économie de ressources : QG se fait tout petit quand on ne le regarde pas (en jeu) ----------
   « away » : la fenêtre n'est plus active (on joue, on est sur un autre logiciel) → tout ce qui est décoratif se met en pause.
   « deep » : fenêtre cachée ou délaissée depuis un moment → les vidéos de fond sont déchargées de la mémoire.
   L'appel, le son et la réception des messages ne sont jamais touchés. */
const Idle = {
  on: false, deep: false, subs: [], t1: 0, t2: 0,
  watch(fn) { Idle.subs.push(fn); },
  set(on, deep) { if (on === Idle.on && deep === Idle.deep) return; Idle.on = on; Idle.deep = deep; const de = document.documentElement; if (on) de.dataset.idle = deep ? 'deep' : '1'; else delete de.dataset.idle; Idle.subs.forEach((f) => { try { f(on, deep); } catch (_) { /* un abonné en panne ne bloque pas les autres */ } }); },
  check() {
    const away = document.hidden || !document.hasFocus();
    if (!away) { clearTimeout(Idle.t1); clearTimeout(Idle.t2); Idle.t1 = Idle.t2 = 0; return Idle.set(false, false); }
    if (!Idle.t1) Idle.t1 = setTimeout(() => Idle.set(true, Idle.deep), document.hidden ? 300 : 3500);
    if (!Idle.t2) Idle.t2 = setTimeout(() => Idle.set(true, true), document.hidden ? 15000 : 90000);
  },
};
['focus', 'blur'].forEach((ev) => window.addEventListener(ev, () => Idle.check()));
document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(Idle.t1); clearTimeout(Idle.t2); Idle.t1 = Idle.t2 = 0; } Idle.check(); });
setInterval(() => Idle.check(), 4000);

/* une image qui ne charge pas : réaction décrite par un attribut, traitée ici (aucun code dans le HTML : la page l'interdit) */
document.addEventListener('error', (e) => {
  const t = e.target; if (!t || t.tagName !== 'IMG' || !t.dataset || !t.dataset.err) return; const how = t.dataset.err;
  if (how === 'self') t.remove(); else if (how === 'parent') t.parentNode && t.parentNode.remove();
  else if (how === 'unlogo') { t.parentNode && t.parentNode.classList.remove('logo'); t.remove(); }
  else if (how === 'text') t.replaceWith(document.createTextNode(t.dataset.alt || ''));
}, true);
window.QG_BUILD = window.QG_BUILD || (document.querySelector('meta[name="qg-build"]') || {}).content || '';
const sb = supabase.createClient(SB_URL, SB_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'alcove-session' },
  realtime: { params: { eventsPerSecond: 20 } },
});

const S = {
  me: null, session: null,
  profiles: new Map(), friendships: [], dms: [], servers: [], roles: [], members: [], channels: [],
  view: { type: 'home' },            // home | dm | channel | voice
  messages: [], hasMore: false, loadingMore: false, replyTo: null, pending: [],
  online: new Set(), typing: new Map(), unread: {}, lastRead: {},
  call: null, rooms: new Map(), incoming: null, msgCache: new Map(),
  prefs: { theme: 'aurore', sound: true, volume: 0.6, notif: false, compress: true, videoHD: true, motion: true },
};

/* ---------- utilitaires ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const uid = () => S.me?.id;
/* emojis : ceux de Windows, tels quels */
const emoHTML = (escaped) => String(escaped);
const emo = (t) => emoHTML(esc(t));
/* ne redessine un bloc que si son contenu a vraiment changé : pas de clignotement, les images et animations ne repartent pas de zéro */
function setHTML(node, html, fresh) {
  if (!node) return false; if (node.__html === html && node.childNodes.length) return false; node.__html = html;
  if (fresh || !node.childNodes.length) { node.innerHTML = html; return true; }
  /* mise à jour sur place : seuls les éléments qui diffèrent sont touchés (un logo qui change ne redessine pas ses voisins) */
  const tpl = document.createElement(node.tagName); tpl.innerHTML = html; morphKids(node, tpl); return true;
}
function morphKids(a, b) {
  const live = [...a.childNodes].filter((n) => !(n.nodeType === 1 && n.classList.contains('side-pill'))), next = [...b.childNodes], n = Math.min(live.length, next.length);
  for (let i = 0; i < n; i++) morph(live[i], next[i]);
  for (let i = n; i < next.length; i++) a.appendChild(next[i]);
  for (let i = n; i < live.length; i++) live[i].remove();
}
function morph(a, b) {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return a.replaceWith(b);
  if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  if (a.nodeType !== 1) return;
  /* une image ou une vidéo dont l'adresse change est remplacée d'un bloc (pas d'ancienne image qui traîne pendant le chargement) */
  if ((a.tagName === 'IMG' || a.tagName === 'VIDEO') && a.getAttribute('src') !== b.getAttribute('src')) return a.replaceWith(b);
  for (const at of [...b.attributes]) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
  for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
  if (a.namespaceURI !== 'http://www.w3.org/1999/xhtml') { if (a.innerHTML !== b.innerHTML) a.innerHTML = b.innerHTML; return; }   /* icônes : remplacées telles quelles */
  morphKids(a, b);
}
const prof = (id) => S.profiles.get(id) || { id, username: 'inconnu', display_name: 'Inconnu', accent: '#8892a6', bio: '' };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const store = {
  get(k, d) { try { const v = localStorage.getItem('alcove:' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('alcove:' + k, JSON.stringify(v)); } catch (_) { /* stockage indisponible */ } },
};
function fmtTime(d) { return new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); }
function fmtDay(d) {
  const x = new Date(d), n = new Date(); const day = (t) => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  const diff = Math.round((day(n) - day(x)) / 864e5);
  if (diff === 0) return "Aujourd'hui"; if (diff === 1) return 'Hier';
  return x.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: x.getFullYear() === n.getFullYear() ? undefined : 'numeric' });
}
function fmtSize(b) { if (b < 1024) return b + ' o'; if (b < 1048576) return (b / 1024).toFixed(0) + ' Ko'; return (b / 1048576).toFixed(1).replace('.', ',') + ' Mo'; }
function safeUrl(u) { try { const x = new URL(u); return ['http:', 'https:'].includes(x.protocol) ? x.href : ''; } catch (_) { return ''; } }
function safeColor(c, d = '#7fd4ff') { return /^#[0-9a-f]{6}$/i.test(c || '') ? c : d; }

/* ---------- icônes ---------- */
const ICON_SLASH = '@slash';
const ICONS = {
  eye: '<path d="M2.500 12s3.500-6.500 9.500-6.500S21.500 12 21.500 12s-3.500 6.500-9.500 6.500S2.500 12 2.500 12z"/><circle cx="12" cy="12" r="2.800"/>',
  eyeOff: '<path d="M9.900 5.800A9.300 9.300 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a15 15 0 0 1-2.700 3.400M6.300 7.300A15 15 0 0 0 2.500 12s3.500 6.500 9.500 6.500a9 9 0 0 0 4-1M9.900 9.900a2.900 2.900 0 0 0 4.100 4.100M4 4l16 16"/>',
  users: '<path d="M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19"/><circle cx="10" cy="8" r="3.5"/><path d="M20 19v-1.5a3.5 3.5 0 0 0-2.5-3.35M15 4.7a3.5 3.5 0 0 1 0 6.6"/>',
  lock: '<rect x="5.500" y="10.500" width="13" height="9.500" rx="2.400"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/>',
  pin: '<path d="M9 4.500h6l-.800 5.200 3.300 3.300H6.500l3.300-3.300zM12 13v7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  hash: '<path d="M9 4L7 20M17 4l-2 16M4 9h16M3.5 15h16"/>',
  volume: '<path d="M4 10v4h3.5L12 18V6L7.5 10z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
  micOff: ICON_SLASH,
  head: '<path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2"/><rect x="3.5" y="13.5" width="4" height="6" rx="1.6"/><rect x="16.5" y="13.5" width="4" height="6" rx="1.6"/>',
  headOff: ICON_SLASH,
  video: '<rect x="3" y="6.5" width="12.5" height="11" rx="2.6"/><path d="M15.5 10.5l5-2.8v8.6l-5-2.8z"/>',
  videoOff: ICON_SLASH,
  screen: '<rect x="3" y="4.5" width="18" height="12" rx="2.4"/><path d="M8.5 20h7M12 16.5V20M12 13V8M9.5 10.2L12 7.7l2.5 2.5"/>',
  phone: '<path d="M6.6 3.5h2.2l1.5 4-1.9 1.4a11 11 0 0 0 6.7 6.7l1.4-1.9 4 1.5v2.2a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.700a2 2 0 0 1 2-2.2z"/>',
  phoneOff: '<path d="M3 13.500c5-4.6 13-4.6 18 0l-1.600 2.400-3.400-1.200v-2.300a9 9 0 0 0-8 0v2.300l-3.400 1.200z"/>',
  send: '<path d="M12 19V5M5.5 11.500L12 5l6.500 6.500"/>', clip: '<path d="M19.500 11.500l-7.300 7.300a4.500 4.500 0 0 1-6.400-6.400l7.800-7.800a3 3 0 0 1 4.300 4.300l-7.700 7.700a1.500 1.500 0 0 1-2.200-2.100l6.900-6.900"/>',
  smile: '<circle cx="12" cy="12" r="8.500"/><path d="M8.500 14a4.200 4.200 0 0 0 7 0M9.200 9.500v.6M14.800 9.500v.6"/>',
  reply: '<path d="M9.500 6L4.500 11l5 5"/><path d="M4.500 11h9a6 6 0 0 1 6 6v1.500"/>',
  edit: '<path d="M4 20h4L19.500 8.500a2.100 2.100 0 0 0-3-3L5 17z"/>', trash: '<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l.8 12.500h9.400L17.500 7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800"/>',
  copy: '<rect x="8.500" y="8.500" width="11" height="11" rx="2.400"/><path d="M15.500 8.500V6.900a2.400 2.400 0 0 0-2.400-2.400H6.900a2.400 2.400 0 0 0-2.400 2.400v6.200a2.400 2.400 0 0 0 2.400 2.400h1.600"/>',
  menu: '<path d="M4.500 7h15M4.500 12h15M4.500 17h15"/>', file: '<path d="M13.500 3.500H7.600A2.100 2.100 0 0 0 5.500 5.600v12.800c0 1.200.9 2.100 2.100 2.100h8.800c1.200 0 2.100-.9 2.100-2.100V8.500z"/><path d="M13.500 3.500v5h5"/>',
  down: '<path d="M12 4.500v11M7.500 11.500l4.500 4.500 4.500-4.500M5 19.500h14"/>', out: '<path d="M14.500 7V5.600a2.100 2.100 0 0 0-2.100-2.100H6.600a2.100 2.100 0 0 0-2.100 2.100v12.800c0 1.200.9 2.100 2.100 2.100h5.800a2.100 2.100 0 0 0 2.100-2.100V17M10 12h10.500M17.500 9l3 3-3 3"/>',
  bell: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15z"/><path d="M10 20.500a2 2 0 0 0 4 0"/>', belloff: '<path d="M8.200 6.300A6 6 0 0 1 18 11v4.800M19.500 18.500h-15l1.500-2V11c0-.700.100-1.400.300-2"/><path d="M10 20.500a2 2 0 0 0 4 0"/><path d="M4 4l16 16"/>',
  chat: '<path d="M20 11.500a7.500 7.500 0 0 1-10.900 6.700L4.500 19.500l1.300-4.200A7.500 7.500 0 1 1 20 11.500z"/>', more: '<circle cx="6" cy="12" r="1.200"/><circle cx="12" cy="12" r="1.200"/><circle cx="18" cy="12" r="1.200"/>',
};
const OFF_OF = { micOff: 'mic', headOff: 'head', videoOff: 'video' };
/* icône « coupé » : le pictogramme normal, une découpe autour de la barre, puis la barre */
const icon = (n) => (OFF_OF[n]
  ? `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><defs><mask id="cut-${n}"><rect width="24" height="24" fill="#fff"/><path d="M4.500 3.500l16 16" stroke="#000" stroke-width="5" stroke-linecap="round"/></mask></defs><g mask="url(#cut-${n})">${ICONS[OFF_OF[n]]}</g><path d="M4.200 4.200l15.600 15.600"/></svg>`
  : `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`);

/* photo, GIF ou vidéo de profil / bannière : l'adresse porte le cadrage (#c=x,y,zoom) et, pour une vidéo, son image fixe (&p=) */
function mediaParts(url) {
  const u = safeUrl(url); if (!u) return null; const i = u.indexOf('#'), base = i < 0 ? u : u.slice(0, i), q = new URLSearchParams(i < 0 ? '' : u.slice(i + 1));
  const c = (q.get('c') || '50,50,1').split(',').map(Number), n = (v, d, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  return { src: base, video: /\.(mp4|webm|mov|m4v)$/i.test(base.split('?')[0]), x: n(c[0], 50, 0, 100), y: n(c[1], 50, 0, 100), z: n(c[2], 1, 1, 4), poster: safeUrl(q.get('p') || '') };
}
function mediaHTML(url, live = true) {
  const m = mediaParts(url); if (!m) return ''; const st = `object-position:${m.x}% ${m.y}%;transform:scale(${m.z});transform-origin:${m.x}% ${m.y}%`;
  if (m.video && (live || !m.poster)) return `<video src="${esc(m.src)}"${m.poster ? ` poster="${esc(m.poster)}"` : ''} autoplay loop muted playsinline disablepictureinpicture style="${st}"></video>`;
  return `<img src="${esc(m.video ? m.poster : m.src)}" alt="" loading="lazy" style="${st}">`;
}
const mediaTag = (base, crop, poster) => `${base}#c=${crop.x},${crop.y},${crop.z}${poster ? '&p=' + encodeURIComponent(poster) : ''}`;
/* toutes les copies d'une même vidéo de profil restent calées sur la même horloge : pas de saut quand un panneau se redessine */
document.addEventListener('loadedmetadata', (e) => { const v = e.target; if (v.matches?.('.av-m video') && v.duration > 1) { try { v.currentTime = (Date.now() / 1000) % v.duration; } catch (_) { /* lecture simple */ } } }, true);

function avatar(p, size = 36, withDot = false, live = true) {
  const c = safeColor(p.accent), media = p.avatar_url ? mediaHTML(p.avatar_url, live) : '';
  const inner = media ? `<span class="av-m">${media}</span>` : esc((p.display_name || '?').trim().charAt(0).toUpperCase());
  const dot = withDot ? `<i class="dot ${S.online.has(p.id) ? 'on' : ''}"></i>` : '';
  return `<span class="av" style="--s:${size}px;--c:${c}" data-uid="${esc(p.id)}">${inner}${dot}</span>`;
}

/* ---------- sound design (synthèse, aucun fichier) ---------- */
const Sound = (() => {
  let ctx = null, ringTimer = null;
  const ac = () => { if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) { return null; } } if (ctx.state === 'suspended') ctx.resume(); return ctx; };
  function tone(freq, t0, dur, { type = 'sine', gain = 0.16, to = null, attack = 0.008 } = {}) {
    const c = ac(); if (!c || !S.prefs.sound) return;
    const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    const t = c.currentTime + t0, v = gain * S.prefs.volume;
    o.type = type; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    f.type = 'lowpass'; f.frequency.value = 4200;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  const bell = (f, t, d = 0.5, g = 0.14) => { tone(f, t, d, { gain: g }); tone(f * 2.01, t, d * 0.5, { gain: g * 0.28 }); tone(f * 3, t, d * 0.25, { gain: g * 0.1 }); };
  const lib = {
    tick: () => tone(1500, 0, 0.035, { gain: 0.045 }),
    pop: () => tone(420, 0, 0.09, { gain: 0.1, to: 760 }),
    send: () => { tone(540, 0, 0.1, { gain: 0.11, to: 900 }); tone(1080, 0.05, 0.12, { gain: 0.05 }); },
    receive: () => { bell(784, 0, 0.42, 0.12); bell(1175, 0.09, 0.5, 0.1); },
    notify: () => { bell(659, 0, 0.4, 0.13); bell(988, 0.11, 0.4, 0.12); bell(1319, 0.22, 0.6, 0.1); },
    join: () => { bell(523, 0, 0.3); bell(659, 0.1, 0.3); bell(784, 0.2, 0.55); },
    leave: () => { bell(784, 0, 0.3); bell(587, 0.11, 0.3); bell(440, 0.22, 0.55); },
    peerJoin: () => { bell(659, 0, 0.25, 0.1); bell(880, 0.09, 0.4, 0.1); },
    peerLeave: () => { bell(880, 0, 0.25, 0.1); bell(587, 0.09, 0.4, 0.1); },
    /* micro coupé : deux notes qui descendent, sourdes. Micro rouvert : deux notes qui montent, claires. Reconnaissables sans regarder l'écran. */
    mute: () => { tone(520, 0, 0.11, { gain: 0.13 }); tone(330, 0.1, 0.2, { gain: 0.13, to: 290 }); },
    unmute: () => { tone(520, 0, 0.09, { gain: 0.12 }); tone(784, 0.09, 0.16, { gain: 0.13 }); tone(1568, 0.09, 0.12, { gain: 0.03 }); },
    on: () => tone(520, 0, 0.12, { gain: 0.09, to: 840 }), off: () => tone(700, 0, 0.12, { gain: 0.09, to: 380 }),
    error: () => { tone(220, 0, 0.16, { type: 'triangle', gain: 0.14 }); tone(175, 0.1, 0.24, { type: 'triangle', gain: 0.14 }); },
    success: () => { bell(659, 0, 0.3, 0.11); bell(1047, 0.1, 0.6, 0.11); },
    open: () => tone(640, 0, 0.14, { gain: 0.05, to: 980 }),
    ringOnce: () => { [0, 0.16, 0.32].forEach((t, i) => bell([880, 1109, 1319][i], t, 0.5, 0.13)); },
  };
  return {
    play(n) { try { lib[n]?.(); } catch (_) { /* audio indisponible */ } },
    startRing() { this.stopRing(); this.play('ringOnce'); ringTimer = setInterval(() => this.play('ringOnce'), 1900); },
    stopRing() { clearInterval(ringTimer); ringTimer = null; },
    unlock() { ac(); }, ctx: ac,
  };
})();

/* ---------- toasts, fenêtres, bulles ---------- */
function toast(msg, kind = '') {
  /* le même message n'est jamais empilé plusieurs fois */
  if ([...$('#toasts').children].some((x) => !x.classList.contains('out') && x.textContent === String(msg))) return;
  const t = el(`<div class="toast ${kind}">${esc(msg)}</div>`); $('#toasts').append(t);
  if (kind === 'err') Sound.play('error');
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 260); }, kind === 'err' ? 4200 : 2600);
}
function openModal({ title, body, foot = '', width = 460, onMount }) {
  const w = el(`<div class="modal-wrap"><div class="modal" style="--w:${width}px" role="dialog" aria-modal="true">
    <div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close aria-label="Fermer">${icon('x')}</button></div>
    <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div></div>`);
  /* champs toujours vides à l'ouverture : pas de liste de suggestions d'anciennes saisies */
  w.querySelectorAll('input:not([type=password]):not([type=file]):not([type=range]):not([autocomplete])').forEach((i) => { i.setAttribute('autocomplete', 'off'); i.setAttribute('spellcheck', 'false'); });
  const close = () => { w.classList.add('out'); document.removeEventListener('keydown', onKey); setTimeout(() => w.remove(), 200); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  w.addEventListener('mousedown', (e) => { if (e.target === w) close(); });
  w.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', onKey);
  $('#modalHost').append(w); Sound.play('open');
  onMount?.(w, close);
  setTimeout(() => (w.querySelector('[autofocus]') || w.querySelector('input:not([type=file]):not([type=color])'))?.focus(), 60);
  return { el: w, close };
}
function confirmBox(title, text, okLabel = 'Confirmer', danger = true) {
  return new Promise((res) => {
    let done = false;
    const m = openModal({
      title, body: `<p class="hint" style="margin:0">${esc(text)}</p>`, width: 400,
      foot: `<button class="btn" data-close>Annuler</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(okLabel)}</button>`,
      onMount(w, close) { w.querySelector('[data-ok]').onclick = () => { done = true; close(); res(true); }; },
    });
    const obs = new MutationObserver(() => { if (!m.el.isConnected) { obs.disconnect(); if (!done) res(false); } });
    obs.observe($('#modalHost'), { childList: true });
  });
}
function closePops() { $('#popHost').innerHTML = ''; $$('.msg.menu-open').forEach((m) => m.classList.remove('menu-open')); }
function openPop(anchor, html, { align = 'left', cls = '' } = {}) {
  closePops();
  const p = el(`<div class="pop ${cls}">${html}</div>`); $('#popHost').append(p);
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor;
  const pw = p.offsetWidth, ph = p.offsetHeight;
  let x = align === 'right' ? r.right - pw : r.left, y = r.bottom + 8, oy = '0%';
  if (y + ph > innerHeight - 10) { y = Math.max(10, r.top - ph - 8); oy = '100%'; }
  x = Math.min(Math.max(10, x), innerWidth - pw - 10);
  p.style.left = x + 'px'; p.style.top = y + 'px'; p.style.setProperty('--oy', oy); p.style.setProperty('--ox', align === 'right' ? '90%' : '10%');
  Sound.play('tick');
  return p;
}
document.addEventListener('mousedown', (e) => { if (!e.target.closest('.pop') && !e.target.closest('[data-pop]')) closePops(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closePops(); $('#lightbox').hidden = true; }
  if (!$('#lightbox').hidden && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); stepLightbox(e.key === 'ArrowLeft' ? -1 : 1); }
});
/* ---------- visionneuse : une photo en grand, flèches pour passer aux autres photos de la conversation ---------- */
const LB = { list: [], i: 0 };
function openLightbox(list, i = 0) { LB.list = list.filter(Boolean); LB.i = Math.max(0, Math.min(i, LB.list.length - 1)); if (!LB.list.length) return; drawLightbox(0); Sound.play('open'); }
function drawLightbox(dir) {
  const lb = $('#lightbox'), n = LB.list.length, i = LB.i, src = esc(LB.list[i]);
  const nav = (d, on, label, path) => `<button class="lb-nav ${d < 0 ? 'prev' : 'next'}" data-lb="${d}" ${on ? '' : 'disabled'} aria-label="${label}"><svg viewBox="0 0 24 24" class="ic"><path d="${path}"/></svg></button>`;
  lb.innerHTML = `${n > 1 ? nav(-1, i > 0, 'Photo précédente', 'M15 5l-7 7 7 7') + nav(1, i < n - 1, 'Photo suivante', 'M9 5l7 7-7 7') : ''}
    <img class="${dir > 0 ? 'from-r' : dir < 0 ? 'from-l' : ''}" src="${src}" alt="">
    <div class="lb-foot">${n > 1 ? `<span class="lb-count">${i + 1} / ${n}</span>` : ''}<button class="btn" data-lbact="copy">${icon('copy')}Copier</button><button class="btn" data-lbact="save">${icon('down')}Enregistrer sous</button></div>`;
  lb.hidden = false; [i - 1, i + 1].forEach((j) => { if (LB.list[j]) new Image().src = LB.list[j]; });
}
/* ---------- copier une image, ou l'enregistrer où l'on veut ---------- */
async function imageBlob(url) { const r = await fetch(url, { mode: 'cors' }); if (!r.ok) throw new Error('image'); return r.blob(); }
async function copyImage(url) {
  try {
    const src = await imageBlob(url), bmp = await createImageBitmap(src), cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height; cv.getContext('2d').drawImage(bmp, 0, 0);
    const png = await new Promise((r) => cv.toBlob(r, 'image/png'));   /* le presse-papiers de Windows attend du PNG */
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); Sound.play('pop'); toast('Image copiée');
  } catch (_) { toast("Cette image ne peut pas être copiée. Essaie « Enregistrer sous ».", 'err'); }
}
async function saveImage(url, name) {
  let blob; try { blob = await imageBlob(url); } catch (_) { return toast("Cette image ne peut pas être enregistrée d'ici.", 'err'); }
  const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, ''), base = String(name || 'image').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[\\/:*?"<>|]/g, ' ').trim() || 'image', file = `${base}.${ext}`;
  if (window.showSaveFilePicker) {
    try {
      const h = await window.showSaveFilePicker({ suggestedName: file, types: [{ description: 'Image', accept: { [blob.type || 'image/png']: ['.' + ext] } }] });
      const w = await h.createWritable(); await w.write(blob); await w.close(); Sound.play('success'); return toast('Image enregistrée');
    } catch (err) { if (err && err.name === 'AbortError') return; /* sinon : téléchargement classique ci-dessous */ }
  }
  const u = URL.createObjectURL(blob), a = el(`<a href="${u}" download="${esc(file)}" hidden></a>`); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 20000); toast('Image enregistrée dans tes téléchargements');
}
function stepLightbox(d) { const j = LB.i + d; if (j < 0 || j >= LB.list.length) return; LB.i = j; drawLightbox(d); Sound.play('tick'); }
/* ---------- liens en navigation privée, salon par salon (réglage personnel, enregistré sur l'appareil) ---------- */
const Priv = {
  get: () => store.get('privlinks:' + uid(), {}) || {},
  on: (conv) => !!(conv && window.qgOpenPrivate && Priv.get()[conv]),
  set(conv, v) { const m = Priv.get(); if (v) m[conv] = 1; else delete m[conv]; store.set('privlinks:' + uid(), m); },
  async open(url) { let ok = false; try { ok = await window.qgOpenPrivate(url); } catch (_) { /* application fermée */ } if (!ok) { toast("Impossible d'ouvrir une fenêtre privée sur ce PC : le lien s'ouvre normalement.", 'err'); if (window.qgOpenExternal) window.qgOpenExternal(url); else window.open(url, '_blank', 'noopener'); } },
};

/* dans l'application Windows : les liens externes s'ouvrent dans le navigateur du PC */
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[target="_blank"]'); if (!a) return;
  /* un fichier de QG ouvert hors de QG (navigateur, téléchargement) : lien signé, valable 5 minutes */
  if (typeof Vault !== 'undefined' && Vault.path(a.href)) {
    e.preventDefault(); const name = a.getAttribute('download') || '', tab = window.qgOpenExternal ? null : window.open('', '_blank');
    Vault.signed(a.href, name).then((u) => { if (!u) { tab && tab.close(); return toast("Ce fichier est inaccessible pour le moment.", 'err'); } if (window.qgOpenExternal) window.qgOpenExternal(u); else if (tab) tab.location = u; else location.href = u; });
    return;
  }
  if (a.closest('#feed') && !a.hasAttribute('download') && Priv.on(convId())) { e.preventDefault(); return Priv.open(a.href); }
  if (!window.qgOpenExternal) return;
  e.preventDefault(); window.qgOpenExternal(a.href);
});

/* onde au clic sur les boutons */
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest?.('.btn,.cc,.dock-item,.theme,.send,.icon-btn,.chip,.rx'); if (!b || S.prefs.motion === false) return;
  const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2, s = document.createElement('span');
  s.className = 'rip'; s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  b.append(s); setTimeout(() => s.remove(), 650);
}, { passive: true });

/* le fond photo suit très légèrement la souris (profondeur) */
(() => {
  /* à peine perceptible : quelques pixels au plus, et le fond rejoint sa place en glissant, sans à-coup */
  let raf = 0, tx = 0, ty = 0, x = 0, y = 0;
  const step = () => {
    x += (tx - x) * 0.06; y += (ty - y) * 0.06; const s = document.documentElement.style; s.setProperty('--px', x.toFixed(2) + 'px'); s.setProperty('--py', y.toFixed(2) + 'px');
    raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.03 ? requestAnimationFrame(step) : 0;
  };
  document.addEventListener('pointermove', (e) => {
    tx = (e.clientX / innerWidth - 0.5) * -5; ty = (e.clientY / innerHeight - 0.5) * -3;
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: true });
})();
/* horloge des ambiances immersives */
function clockHTML() { const d = new Date(); return `<b>${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</b><span>${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</span>`; }
setInterval(() => { const c = document.querySelector('.clock'); if (c) c.innerHTML = clockHTML(); }, 15000);

/* reflet qui suit le curseur sur les panneaux de verre */
document.addEventListener('pointermove', (e) => {
  const g = e.target.closest?.('.glass'); if (!g) return;
  const r = g.getBoundingClientRect();
  g.style.setProperty('--mx', (e.clientX - r.left) + 'px'); g.style.setProperty('--my', (e.clientY - r.top) + 'px');
}, { passive: true });

function applyPrefs() {
  const de = document.documentElement, key = THEMES[S.prefs.theme] ? S.prefs.theme : 'aurore'; let t = THEMES[key];
  /* un serveur peut avoir son propre fond : il remplace l'ambiance tant qu'on est dans ce serveur */
  const srv = S.view && S.view.serverId ? S.servers.find((x) => x.id === S.view.serverId) : null, cm = srv && srv.bg_url ? mediaParts(srv.bg_url) : null;
  if (cm) t = { name: 'Serveur', kind: cm.video ? 'video' : 'photo', custom: cm, bg: '#0b0d12' };
  /* ou l'une des ambiances de QG, choisie pour ce serveur */
  const st = srv && typeof srv.bg_url === 'string' && srv.bg_url.startsWith('theme:') ? srv.bg_url.slice(6) : null; let key2 = key; if (st && THEMES[st]) { key2 = st; t = THEMES[st]; }
  de.dataset.motion = S.prefs.motion === false ? 'off' : 'on'; de.dataset.theme = key2; de.dataset.kind = t.kind === 'video' ? 'photo' : t.kind; de.dataset.look = t.look || 'verre';
  ['bg', 'b1', 'b2', 'b3'].forEach((v) => (t[v] ? de.style.setProperty('--' + v, t[v]) : de.style.removeProperty('--' + v)));
  $('meta[name=theme-color]')?.setAttribute('content', t.bg || getComputedStyle(de).getPropertyValue('--bg').trim() || '#0d1020');
  if (S.me) { de.style.setProperty('--accent', safeColor(S.me.accent)); de.style.setProperty('--me', safeColor(S.me.accent)); }
  if (typeof Wall !== 'undefined') Wall.set(t);
  syncChrome(key2, t);
}
/* dans l'application Windows : la barre de titre prend la couleur du haut de l'ambiance */
const mixHex = (a, b, k) => { const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), x = p(a), y = p(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
function syncChrome(key, t) {
  const de = document.documentElement, send = (c) => { if (window.qgChrome) { try { window.qgChrome(c); } catch (_) { /* hors application */ } } };
  const base = t.bg || { aurore: '#0d1020', braise: '#160d10', lagon: '#06161c', graphite: '#111216' }[key] || '#0d1020';
  /* les panneaux prennent la teinte du fond, en version sombre et translucide */
  const tint = (hex) => { const d = mixHex(hex, '#05070a', 0.62), n = parseInt(d.slice(1), 16); de.style.setProperty('--glass', `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${t.clear ? 0.2 : t.look === 'immersif' ? 0.3 : 0.34})`); };
  if (t.kind === 'blobs') { de.style.removeProperty('--glass'); return send(mixHex(base, t.sw[0], 0.45)); }
  if (t.kind === 'fx') { de.style.removeProperty('--glass'); return send(base); }
  send(t.bar || base); tint(t.bar || base); if (t.kind !== 'photo') return;
  const im = new Image(); im.crossOrigin = 'anonymous';
  im.onload = () => { try {
    const c = document.createElement('canvas'); c.width = 32; c.height = 20; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 32, 20);
    const avg = (d) => { let r = 0, gr = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; } const n = d.length / 4; return '#' + [r, gr, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join(''); };
    if (S.prefs.theme !== key) return;
    send(mixHex(avg(g.getImageData(0, 0, 32, 2).data), '#040806', t.look === 'immersif' ? 0.1 : 0.13)); tint(avg(g.getImageData(0, 0, 32, 20).data));
  } catch (_) { /* image protégée : on garde la couleur de base */ } };
  im.src = t.custom ? t.custom.src : photoUrl(t.img, 64);
}
function savePrefs() { store.set('prefs', S.prefs); applyPrefs(); }
Object.assign(S.prefs, store.get('prefs', {}));
/* applyPrefs() est appelé à la fin de fx.js, une fois les ambiances déclarées */

const EMOJIS = '😀 😄 😁 😂 🤣 😊 😍 🥰 😘 😎 🤩 🥳 😇 🙂 😉 😌 🤔 🤨 😐 😴 🥱 😮 😱 😭 😢 😤 😡 🤯 🥶 🥵 🤝 👍 👎 👏 🙌 🙏 💪 👀 🫡 🤞 ✌️ 🤙 👋 👆 👇 👈 👉 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 🔥 ✨ ⭐ 💯 ✅ ❌ ⚡ 💡 🎉 🎁 🏆 🎮 🎧 🎵 🎬 📸 💻 📱 🌐 🚀 💰 📈 🍕 🍔 ☕ 🍺 🌙 ☀️ 🌈'.split(' ');
const CH_EMOJIS = '💬 📸 🎬 🌐 🎓 🧩 🎮 🎵 💡 📌 📚 💰 🔥 🚀 🛠️ 📝 🎧 🎙️ 🍿 ❤️ ✅ 👆 👇 👈 👉 ⭐'.split(' ');
const ACCENTS = ['#7fd4ff', '#8fa7ff', '#c79bff', '#ff8fc7', '#ff8f8f', '#ffb86b', '#ffe07a', '#7ff0b8', '#6fe6e0', '#f4f2fa'];
const photoUrl = (id, w) => `https://images.unsplash.com/photo-${id}?auto=format&fit=max&q=${w > 600 ? 88 : 75}&w=${w}`;
/* l'ambiance est un réglage personnel, enregistré sur l'appareil */
const THEMES = {
  /* trois rangées dans les réglages : couleurs, photos, animées */
  aurore: { name: 'Aurore', kind: 'blobs', sw: ['#4b3fd1', '#c2477f'] },
  braise: { name: 'Braise', kind: 'blobs', sw: ['#c2410c', '#9f1239'] },
  lagon: { name: 'Lagon', kind: 'blobs', sw: ['#0e7490', '#10b981'] },
  graphite: { name: 'Graphite', kind: 'blobs', sw: ['#454a59', '#2c3040'] },
  brume: { name: 'Brume', kind: 'photo', img: '1476362555312-ab9e108a0b7e', fx: 'brouillard', bg: '#0d1114', b1: '#4a5a66', b2: '#27343c', b3: '#6d7c85' },
  jungle: { name: 'Jungle', kind: 'photo', img: '1493673272479-a20888bcee10', fx: 'lucioles', bg: '#07100b', b1: '#1f6b46', b2: '#0f3d2a', b3: '#3f8a5a' },
  boreale: { name: 'Boréale', kind: 'photo', img: '1604608672516-f1b9b1d37076', bg: '#050d14', b1: '#1fbf8a', b2: '#0f5a6a', b3: '#7af0c0' },
  sommets: { name: 'Sommets', kind: 'photo', img: '1566570634886-3e27e1e0e39b', fx: 'brouillard', bg: '#0a0a0b', b1: '#6a6a70', b2: '#2a2a2e', b3: '#8d8d93' },
  vitre: { name: 'Vitre', kind: 'video', clear: true, bar: '#4a5458', vid: 2846, bg: '#0d1114', b1: '#5a6a76', b2: '#c8782a', b3: '#27343c' },
  nuages: { name: 'Nuages', kind: 'video', bar: '#3f6fb5', vid: 26112, bg: '#0d1a2a', b1: '#3d7bd6', b2: '#8cc4ee', b3: '#2a5aa8' },
  ecume: { name: 'Écume', kind: 'video', bar: '#2b6a68', look: 'immersif', vid: 2091, bg: '#08181a', b1: '#2a9a9a', b2: '#1a5a6a', b3: '#9adada' },
  encre: { name: 'Encre', kind: 'fx', look: 'mono', fx: 'encre', bg: '#060606', b1: '#5c5c5c', b2: '#1e1e1e', b3: '#8a8a8a', thumb: 'repeating-linear-gradient(115deg,#0a0a0a 0 7px,#2b2b2b 7px 8px),#060606' },
};
const videoUrl = (id, q) => `https://assets.mixkit.co/videos/${id}/${id}-${q}`;
const themeThumb = (t) => (t.kind === 'video' ? `url('${videoUrl(t.vid, 'thumb-360-0.jpg')}') center/cover` : t.kind === 'photo' ? `url('${photoUrl(t.img, 400)}') center/cover` : t.thumb || `radial-gradient(circle at 20% 20%,${t.sw[0]},transparent 70%),radial-gradient(circle at 90% 90%,${t.sw[1]},#0c0d16 80%)`);

/* Appelé par l'application Windows quand la fenêtre revient à l'écran : on sort de veille et on force un nouveau dessin de la page. */
window.qgWake = () => {
  try { clearTimeout(Idle.t1); clearTimeout(Idle.t2); Idle.t1 = Idle.t2 = 0; Idle.set(false, false); } catch (_) { /* veille indisponible */ }
  const b = document.body; if (!b) return; b.style.transform = 'translateZ(0)'; void b.offsetHeight; requestAnimationFrame(() => { b.style.transform = ''; });
};
