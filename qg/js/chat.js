/* QG — zone principale : en-tête, messages, saisie */
const URL_RE = /https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g;
const replyCache = new Map();

function headHTML() {
  const v = S.view, menu = `<button class="icon-btn menu-btn" data-menu aria-label="Menu">${icon('menu')}</button>`;
  const apps = typeof Apps !== 'undefined' ? Apps.html() : '', pins = `<button class="icon-btn" data-pins data-pop title="Messages épinglés">${icon('pin')}</button>`;
  if (v.type === 'home') return `<div class="main-head">${menu}<span class="title">Amis</span><span class="grow"></span>${apps}</div>`;
  if (v.type === 'dm') {
    const dm = S.dms.find((d) => d.id === v.id), o = dm ? dmOther(dm) : prof(null), inCall = S.call?.id === v.id;
    if (dm && dm.user_a === dm.user_b) return `<div class="main-head">${menu}<span style="font-size:20px">📝</span><span class="title">Mes notes</span><span class="topic">Visible uniquement par toi</span>${apps}${pins}</div>`;
    return `<div class="main-head">${menu}${avatar(o, 34, true)}<span class="title" style="cursor:pointer" data-card="${o.id}">${esc(o.display_name)}</span><span class="topic" data-status="${o.id}">${S.online.has(o.id) ? 'En ligne' : 'Hors ligne'}</span>
      ${apps}${pins}${inCall ? '' : `<button class="icon-btn" data-dmcall title="Appeler">${icon('phone')}</button><button class="icon-btn" data-dmcall="video" title="Appel vidéo">${icon('video')}</button>`}</div>`;
  }
  const c = channelOf(v.id);
  if (!c) return `<div class="main-head">${menu}<span class="title">${esc(serverOf(v.serverId)?.name || '')}</span><span class="grow"></span></div>`;
  const par = c.parent_id && channelOf(c.parent_id);
  return `<div class="main-head">${menu}<span style="font-size:20px">${emo(c.emoji)}</span>${par ? `<span class="crumb" data-chan-go="${par.id}">${esc(par.name)}</span><span class="crumb-sep">›</span>` : ''}<span class="title">${esc(c.name)}</span>${c.private ? `<span class="lock-tag" title="Salon privé : toi seul le vois">${icon('lock')}Privé</span>` : ''}${c.topic ? `<span class="topic">${esc(c.topic)}</span>` : '<span class="grow"></span>'}
    ${apps}${c.kind === 'text' ? pins : ''}<button class="icon-btn ${store.get('showMembers', true) ? 'on' : ''}" data-toggle-members title="Membres">${icon('users')}</button></div>`;
}
function refreshHead() { const h = $('#main .main-head'); if (h) h.outerHTML = headHTML(); }

const isNotes = (id) => { const d = S.dms.find((x) => x.id === id); return !!d && d.user_a === d.user_b; };
const composerHint = (v) => (v.type !== 'dm' ? `Écrire dans ${channelOf(v.id)?.name || ''}` : isNotes(v.id) ? 'Écrire une note, déposer un fichier, garder un lien…' : `Écrire à ${dmOther(S.dms.find((d) => d.id === v.id) || {}).display_name}`);
/* passage d'une conversation à une autre sans tout reconstruire : seul le fil change, en fondu */
function swapMain(prev, v) {
  const chat = (x) => ['dm', 'channel'].includes(x.type) && x.id, feed = $('#feed'), ta = $('#composerInput');
  if (!chat(prev) || !chat(v) || !feed || !ta) return false;
  if (v.type === 'channel' && !canSend(v.serverId)) return false;
  if (S.call && (S.call.id === prev.id || S.call.id === v.id)) return false;
  refreshHead(); ta.value = ''; autosize(ta); renderReplyBar(); renderTray(); renderTyping();
  if (typeof Dictee !== 'undefined') Dictee.stop(true); const dict = $('[data-dict]'); if (dict) dict.hidden = !(v.type === 'dm' && isNotes(v.id));   /* la dictée n'existe que dans « Mes notes » */
  ta.placeholder = composerHint(v);
  const my = v.id, cached = S.msgCache.get(v.id), reveal = () => { if (convId() === my) requestAnimationFrame(() => feed.classList.remove('swap')); };
  feed.classList.add('swap');
  if (cached) { S.messages = cached.messages; S.hasMore = cached.hasMore; setTimeout(() => { if (convId() !== my) return; renderFeed(true); reveal(); }, 85); loadMessages(false, true); }
  else { S.messages = []; S.hasMore = false; setTimeout(() => { if (convId() === my && !S.messages.length) feed.innerHTML = ''; }, 90); loadMessages().then(reveal); setTimeout(reveal, 1500); }
  if (!matchMedia('(max-width:860px)').matches) ta.focus();
  return true;
}
function renderMain() {
  const v = S.view, main = $('#main');
  if (v.type === 'home') { main.innerHTML = headHTML() + friendsView(); bindFriends($('.friends', main)); return; }
  if (v.type === 'voice') { main.innerHTML = headHTML() + `<div class="view" id="voiceView"></div>`; renderVoiceView(); return; }
  if (!v.id) { main.innerHTML = headHTML() + '<div class="view"><div class="join-voice"><div><h3>Aucun salon</h3><p>Crée un premier salon depuis la colonne de gauche.</p></div></div></div>'; return; }
  const locked = v.type === 'channel' && !canSend(v.serverId);
  const ph = composerHint(v);
  main.innerHTML = headHTML() + `<div class="view">
    ${S.call?.id === v.id ? '<div class="stage half" id="stage"></div>' : ''}
    <div class="feed" id="feed"></div><div class="typing" id="typing"></div>
    ${locked ? '<div class="locked">Ton rôle ne permet pas d\'écrire dans ce serveur.</div>' : `<div class="composer"><div id="replyBar"></div><div id="dictBar" class="dict-bar" hidden></div><div class="tray" id="tray" hidden></div>
      <div class="composer-row"><button class="icon-btn" data-attach title="Joindre un fichier">${icon('clip')}</button><input type="file" id="fileIn" multiple hidden>
      <textarea id="composerInput" rows="1" placeholder="${esc(ph)}" maxlength="4000"></textarea>
      <button class="icon-btn dict-btn" data-dict title="Dicter : parle, ça s'écrit" ${v.type === 'dm' && isNotes(v.id) ? '' : 'hidden'}>${icon('mic')}</button><button class="gif-btn" data-gif title="Envoyer un GIF">GIF</button><button class="icon-btn" data-emoji data-pop title="Émojis">${icon('smile')}</button><button class="send" id="sendBtn" disabled aria-label="Envoyer">${icon('send')}</button></div></div>`}
  </div>`;
  if (S.call?.id === v.id) renderStage();
  bindComposer();
  const cached = S.msgCache.get(v.id);
  if (cached) { S.messages = cached.messages; S.hasMore = cached.hasMore; renderFeed(true); loadMessages(false, true); } else { S.messages = []; S.hasMore = false; loadMessages(); }
  if (!matchMedia('(max-width:860px)').matches) $('#composerInput')?.focus();
}

/* ---------- mise en forme ---------- */
function fmtText(src) {
  let s = esc(src); const keep = [];
  const hold = (h) => { keep.push(h); return `\u0000${keep.length - 1}\u0000`; };
  s = s.replace(/```([\s\S]+?)```/g, (_, c) => hold(`<pre>${c.replace(/^\n/, '')}</pre>`));
  s = s.replace(/`([^`\n]+)`/g, (_, c) => hold(`<code>${c}</code>`));
  s = s.replace(URL_RE, (u) => (safeUrl(u.replace(/&amp;/g, '&')) ? hold(`<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`) : u));
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
  return emoHTML(s).replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
}
const isJumbo = (t) => t.length <= 14 && /\p{Extended_Pictographic}/u.test(t) && /^(\p{Extended_Pictographic}|\p{Emoji_Modifier}|‍|️|\s)+$/u.test(t);
const ytId = (u) => { const m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(u); return m ? m[1] : null; };

function attHTML(a, i) {
  const url = safeUrl(a.url); if (!url) return ''; const t = a.type || '', logo = safeUrl(a.icon || '');
  if (t.startsWith('image/')) { const k = a.w && a.h ? Math.min(1, 440 / a.w, 360 / a.h) : 0, r = k ? ` width="${Math.round(a.w)}" height="${Math.round(a.h)}" style="width:${Math.max(40, Math.round(a.w * k))}px;aspect-ratio:${a.w}/${a.h};height:auto"` : '';   /* la place de l'image est réservée avant son chargement : la conversation ne saute pas */ return `<img class="att-img" src="${esc(url)}" alt="${esc(a.name)}" loading="lazy" data-zoom${r}>`; }
  if (t.startsWith('video/')) return `<video class="att-vid" src="${esc(url)}" controls preload="metadata" playsinline></video>`;
  if (t.startsWith('audio/')) return `<audio class="att-aud" src="${esc(url)}" controls preload="metadata"></audio>`;
  /* un logiciel : juste son logo et son nom, comme une icône d'application ; un clic le télécharge */
  if (isProgram(a.name)) {
    const lg = logo || Logos.get(a.name), label = a.label || String(a.name).replace(/\.[a-z0-9]{1,6}$/i, ''), dl = /\/storage\/v1\/object\/public\//.test(url) && !url.includes('?') ? `${url}?download=${encodeURIComponent(a.name)}` : url;
    return `<a class="att-file att-app" data-ai="${i}" href="${esc(dl)}" target="_blank" rel="noopener" download="${esc(a.name)}" title="Télécharger ${esc(a.name)}"><span class="app-logo">${lg ? `<img src="${esc(lg)}" alt="" loading="lazy" data-err="text" data-alt="${esc(label.slice(0, 1).toUpperCase())}">` : esc(label.slice(0, 1).toUpperCase())}</span><b>${esc(label)}</b></a>`;
  }
  return `<a class="att-file" data-ai="${i}" href="${esc(url)}" target="_blank" rel="noopener" download="${esc(a.name)}"><span class="fi ${logo ? 'logo' : ''}">${logo ? `<img src="${esc(logo)}" alt="" loading="lazy" data-err="unlogo">` : icon('file')}</span><span><b>${esc(a.name)}</b><span>${fmtSize(a.size || 0)}</span></span>${icon('down')}</a>`;
}
function embedHTML(e) {
  if (e.type === 'youtube' && /^[\w-]{11}$/.test(e.id || '')) return `<div class="yt" data-yt="${e.id}"><img src="https://i.ytimg.com/vi/${e.id}/hqdefault.jpg" alt="" loading="lazy">${e.title ? `<div class="yt-title">${esc(e.title)}</div>` : ''}<span class="play"><svg viewBox="0 0 24 24"><path d="M7 4.500v15l13-7.500z"/></svg></span></div>`;
  const url = safeUrl(e.url); if (!url) return '';
  if (e.type === 'image') return `<img class="att-img" src="${esc(url)}" alt="" loading="lazy" data-zoom>`;
  const img = safeUrl(e.image); let host = '', path = ''; try { const u = new URL(url); host = u.hostname.replace(/^www\./, ''); path = u.pathname.length > 1 ? u.pathname : ''; } catch (_) { /* adresse inhabituelle */ }
  return `<a class="embed" href="${esc(url)}" target="_blank" rel="noopener noreferrer" style="--ec:${safeColor(e.color, 'var(--me, var(--accent))')}">
    ${img ? `<span class="embed-cover"><img src="${esc(img)}" alt="" loading="lazy" data-err="parent"></span>` : ''}
    <span class="embed-body"><small><img class="fav" src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64" alt="" loading="lazy" data-err="self">${esc(e.site || host)}</small>
    <b>${esc(e.title || host || url)}</b>${e.description ? `<p>${esc(e.description)}</p>` : ''}<span class="embed-url">${esc((host + path).slice(0, 60))}</span></span></a>`;
}
function rxHTML(m) {
  const g = new Map(); (m.alc_reactions || []).forEach((r) => { const x = g.get(r.emoji) || { n: 0, mine: false, who: [] }; x.n++; x.who.push(prof(r.user_id).display_name); if (r.user_id === uid()) x.mine = true; g.set(r.emoji, x); });
  return [...g].map(([e, x]) => `<button class="rx ${x.mine ? 'mine' : ''}" data-rx="${esc(e)}" title="${esc(x.who.join(', '))}">${emo(e)} <span>${x.n}</span></button>`).join('');
}
function isHead(m, prev) {
  return !prev || prev.author_id !== m.author_id || !!m.reply_to || new Date(m.created_at) - new Date(prev.created_at) > 5 * 60000 || new Date(m.created_at).toDateString() !== new Date(prev.created_at).toDateString();
}
function msgHTML(m, prev, fresh = false) {
  const p = prof(m.author_id), head = isHead(m, prev), sid = S.view.serverId, role = sid ? roleOf(sid, m.author_id) : null;
  const mine = m.author_id === uid(), canDel = mine || (sid && isAdmin(sid));
  let reply = '';
  if (m.reply_to) { const r = S.messages.find((x) => x.id === m.reply_to) || replyCache.get(m.reply_to); reply = r ? `<div class="msg-reply" data-jump="${r.id}">${icon('reply')}<b>${esc(prof(r.author_id).display_name)}</b><span>${esc((r.content || 'Pièce jointe').slice(0, 120))}</span></div>` : `<div class="msg-reply">${icon('reply')}<span>Message supprimé</span></div>`; }
  /* un message qui n'est qu'un lien : on n'affiche que sa carte d'aperçu, pas l'adresse */
  const urls = m.content ? [...new Set(m.content.match(URL_RE) || [])].filter((u) => safeUrl(u)).slice(0, 2) : [];
  const bare = urls.length > 0 && !m.content.replace(URL_RE, '').trim();
  /* l'aperçu enrichi arrive une seconde après l'envoi (ou jamais si le site le refuse) : en attendant, une carte simple, déjà cliquable */
  const cards = (m.embeds || []).length ? m.embeds : urls.length ? urls.map((u) => (ytId(u) ? { type: 'youtube', id: ytId(u), url: u } : /\.(png|jpe?g|gif|webp|avif)(\?.*)?$/i.test(u) ? { type: 'image', url: u } : { type: 'link', url: u })) : [];
  const onlyLink = bare && cards.length > 0;
  /* un de mes anciens messages resté sans aperçu : on retente une fois, discrètement */
  if (urls.length && !(m.embeds || []).length && m.author_id === uid() && !enrich.tried.has(m.id)) setTimeout(() => enrich(m), 600);
  /* le lien a sa carte juste en dessous : on n'affiche pas l'adresse en plus dans le texte */
  const shown = cards.length && !bare && (m.content.match(URL_RE) || []).length <= 2 ? m.content.replace(URL_RE, '').replace(/[ \t]{2,}/g, ' ').trim() : m.content;
  const text = m.content && !onlyLink ? `<div class="msg-text ${isJumbo(m.content) ? 'jumbo' : ''}">${fmtText(shown)}${m.edited_at ? '<span class="edited">(modifié)</span>' : ''}</div>` : '';
  const atts = (m.attachments || []).length ? `<div class="atts">${m.attachments.map(attHTML).join('')}</div>` : '';
  const embeds = cards.map(embedHTML).join('');
  return `<article class="msg ${head ? 'head' : ''} ${fresh ? 'fresh' : ''} ${m.pinned ? 'pinned' : ''}" data-id="${m.id}">${m.pinned ? `<span class="pin-mark" title="Message épinglé">${icon('pin')}</span>` : ''}
    ${head ? avatar(p, 40, false, false) : `<span class="gutter">${fmtTime(m.created_at)}</span>`}
    <div class="msg-body">${reply}${head ? `<div class="msg-top"><span class="msg-author" data-card="${p.id}" style="color:${safeColor(role?.color, '#f4f2fa')}">${esc(p.display_name)}</span>${role ? `<span class="role-tag" style="--rc:${safeColor(role.color, '#9aa4b8')}">${esc(role.name)}</span>` : ''}<time>${fmtTime(m.created_at)}</time></div>` : ''}
      ${text}${atts}${embeds}<div class="rxs">${rxHTML(m)}</div></div>
    <div class="msg-tools"><button data-quick="👍">👍</button><button data-quick="❤️">❤️</button><button data-quick="😂">😂</button>
      <button data-react data-pop title="Réagir">${icon('smile')}</button><button data-reply title="Répondre">${icon('reply')}</button><button data-pin title="${m.pinned ? 'Retirer l\'épingle' : 'Épingler'}">${icon('pin')}</button>
      ${mine && m.content ? `<button data-edit title="Modifier">${icon('edit')}</button>` : ''}${canDel ? `<button data-del title="Supprimer">${icon('trash')}</button>` : ''}</div>
  </article>`;
}
function feedStartHTML() {
  const v = S.view;
  if (v.type === 'dm' && isNotes(v.id)) return '<div class="feed-start"><div class="big-emo">📝</div><h3>Mes notes</h3><p>Ton espace à toi : messages, photos, fichiers et liens que tu veux garder. Personne d\'autre ne les voit.</p></div>';
  if (v.type === 'dm') { const o = dmOther(S.dms.find((d) => d.id === v.id) || {}); return `<div class="feed-start">${avatar(o, 68)}<h3 style="margin-top:14px">${esc(o.display_name)}</h3><p>Le début de votre conversation privée.</p></div>`; }
  const c = channelOf(v.id) || {}; return `<div class="feed-start"><div class="big-emo">${emo(c.emoji || '💬')}</div><h3>${esc(c.name || '')}</h3><p>${esc(c.topic || 'Le tout début de ce salon.')}</p></div>`;
}
function renderFeed(stick = true) {
  const feed = $('#feed'); if (!feed) return; let html = S.hasMore ? '' : feedStartHTML(), prev = null;
  S.messages.forEach((m) => { if (!prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString()) html += `<div class="day">${fmtDay(m.created_at)}</div>`; html += msgHTML(m, prev); prev = m; });
  feed.innerHTML = html; if (stick) scrollBottom(true);
}
/* Les rappels différés (images qui finissent d'arriver) ne ramènent en bas que si l'utilisateur n'a pas remonté entre-temps. */
function scrollBottom(force) { const f = $('#feed'); if (!f) return; S.pinned = true; const go = (late) => { if (late && !S.pinned) return; if (!f.classList.contains('gliding')) f.scrollTop = f.scrollHeight; }; go(); if (force) { requestAnimationFrame(() => go(true)); setTimeout(() => go(true), 250); setTimeout(() => go(true), 900); } }
/* Dès que l'utilisateur remonte lui-même (molette, doigt, clavier, barre de défilement), la conversation n'est plus tenue en bas ;
   elle ne le redevient que lorsqu'il revient tout en bas. */
const unpin = () => { S.pinned = false; unpin.at = Date.now(); };
document.addEventListener('wheel', (e) => { if (e.deltaY < 0 && e.target.closest?.('#feed')) unpin(); }, { passive: true, capture: true });
document.addEventListener('touchmove', (e) => { if (e.target.closest?.('#feed')) unpin(); }, { passive: true, capture: true });
document.addEventListener('keydown', (e) => { if (/^(PageUp|ArrowUp|Home)$/.test(e.key) && $('#feed') && e.target?.tagName !== 'TEXTAREA' && e.target?.tagName !== 'INPUT') unpin(); }, true);
document.addEventListener('pointerdown', (e) => { const f = e.target.closest?.('#feed'); if (f && e.target === f && e.offsetX > f.clientWidth) unpin(); }, true);   /* barre de défilement */
const nearBottom = () => { const f = $('#feed'); return !f || f.scrollHeight - f.scrollTop - f.clientHeight < 180; };
const atBottom = () => { const f = $('#feed'); return !f || f.scrollHeight - f.scrollTop - f.clientHeight < 6; };
const stuck = () => S.pinned !== false && nearBottom();

/* ---------- chargement ---------- */
async function fetchReplies(list) {
  const ids = [...new Set(list.map((m) => m.reply_to).filter((id) => id && !S.messages.some((x) => x.id === id) && !replyCache.has(id)))];
  if (!ids.length) return; const { data } = await sb.from('alc_messages').select('id,author_id,content').in('id', ids); (data || []).forEach((r) => replyCache.set(r.id, r));
}
const msgSig = (l) => l.map((m) => m.id + (m.edited_at || '') + (m.pinned ? 'p' : '') + (m.embeds || []).length + (m.alc_reactions || []).map((r) => r.user_id + r.emoji).join('')).join('|');
async function loadMessages(keepScroll = false, quiet = false) {
  const conv = convId(); if (!conv) return; const col = S.view.type === 'dm' ? 'dm_id' : 'channel_id';
  const { data, error } = await sb.from('alc_messages').select('*, alc_reactions(user_id,emoji)').eq(col, conv).order('created_at', { ascending: false }).limit(50);
  if (conv !== convId()) return; if (error) { if (!quiet) toast('Impossible de charger les messages.', 'err'); return; }
  const fresh = data.reverse(), same = quiet && !!$('#feed .msg') && msgSig(fresh) === msgSig(S.messages.slice(-fresh.length)) && S.messages.length >= fresh.length;
  if (same) { if (document.hasFocus()) markRead(conv); return; }      /* rien de neuf : on ne touche pas à l'affichage */
  S.messages = fresh; S.hasMore = data.length === 50; await fetchReplies(S.messages);
  if (conv !== convId()) return; renderFeed(!keepScroll); if (document.hasFocus()) markRead(conv);
}
async function loadMore() {
  if (!S.hasMore || S.loadingMore || !S.messages.length) return; S.loadingMore = true;
  const conv = convId(), col = S.view.type === 'dm' ? 'dm_id' : 'channel_id', feed = $('#feed'), before = feed.scrollHeight;
  const { data } = await sb.from('alc_messages').select('*, alc_reactions(user_id,emoji)').eq(col, conv).lt('created_at', S.messages[0].created_at).order('created_at', { ascending: false }).limit(50);
  S.loadingMore = false; if (conv !== convId() || !data) return;
  S.messages = [...data.reverse(), ...S.messages]; S.hasMore = data.length === 50; await fetchReplies(data);
  renderFeed(false); feed.scrollTop = feed.scrollHeight - before;
}

/* ---------- temps réel ---------- */
/* Une ligne de date ne reste que si un message la suit : après une suppression, les lignes « Aujourd'hui » orphelines disparaissent. */
function tidyDays() {
  $$('#feed .day').forEach((d) => { let n = d.nextElementSibling; while (n && !n.classList.contains('msg') && !n.classList.contains('day')) n = n.nextElementSibling; if (!n || n.classList.contains('day')) d.remove(); });
}
function addMessage(m, mine) {
  if (S.messages.some((x) => x.id === m.id)) return; const feed = $('#feed'); if (!feed) return;
  m.alc_reactions = m.alc_reactions || []; const prev = S.messages[S.messages.length - 1], stick = mine || stuck();
  S.messages.push(m);
  if (!prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString()) { tidyDays(); feed.append(el(`<div class="day">${fmtDay(m.created_at)}</div>`)); }
  feed.append(el(msgHTML(m, prev, true))); if (stick) scrollBottom(true);
}
function rerenderMsg(id) {
  const i = S.messages.findIndex((x) => x.id === id), node = $(`#feed .msg[data-id="${id}"]`); if (i < 0 || !node) return;
  node.replaceWith(el(msgHTML(S.messages[i], S.messages[i - 1])));
}
function onMessageChange(p) {
  if (p.eventType === 'DELETE') {
    Notif.drop(p.old.id);
    const i = S.messages.findIndex((x) => x.id === p.old.id); if (i < 0) return;
    S.messages.splice(i, 1); $(`#feed .msg[data-id="${p.old.id}"]`)?.remove(); if (S.messages[i]) rerenderMsg(S.messages[i].id); tidyDays(); return;
  }
  const m = p.new, conv = m.channel_id || m.dm_id, mine = m.author_id === uid();
  if (p.eventType === 'UPDATE') { Notif.update(m); const i = S.messages.findIndex((x) => x.id === m.id); if (i >= 0) { const stick = stuck(); m.alc_reactions = S.messages[i].alc_reactions; S.messages[i] = m; rerenderMsg(m.id); if (stick) scrollBottom(true); } return; }
  if (conv === convId()) {
    addMessage(m, mine); if (mine) return;
    S.typing.forEach((t, k) => { if (k === conv + '|' + m.author_id) { clearTimeout(t); S.typing.delete(k); } }); renderTyping();
    if (document.hasFocus()) { Sound.play('receive'); markRead(conv); return; }
  } else if (mine) return;
  S.unread[conv] = (S.unread[conv] || 0) + 1; renderDock(); renderSide(); renderMembers();
  if (Mute.get().all || Mute.conv(conv)) return;                       /* en sourdine : ni son, ni fenêtre */
  Sound.play('notify'); Notif.show(m);
  const a = prof(m.author_id), c = m.channel_id ? channelOf(m.channel_id) : null;
  notifyDesktop(c ? `${a.display_name} · ${c.name}` : a.display_name, m.content || 'A envoyé un fichier', () => (c ? setView({ type: 'channel', id: c.id, serverId: c.server_id }) : setView({ type: 'dm', id: m.dm_id })));
}
window.addEventListener('focus', () => { const c = convId(); if (c && nearBottom()) markRead(c); });
async function onReactionChange(p) {
  const mid = (p.new && p.new.message_id) || (p.old && p.old.message_id), m = S.messages.find((x) => x.id === mid); if (!m) return;
  const { data } = await sb.from('alc_reactions').select('user_id,emoji').eq('message_id', mid); if (!data) return; m.alc_reactions = data; paintRx(m);
}
function paintRx(m) { const box = $(`#feed .msg[data-id="${m.id}"] .rxs`); if (box) box.innerHTML = rxHTML(m); }
async function toggleRx(mid, emoji) {
  const m = S.messages.find((x) => x.id === mid); if (!m) return; const has = m.alc_reactions.some((r) => r.user_id === uid() && r.emoji === emoji);
  m.alc_reactions = has ? m.alc_reactions.filter((r) => !(r.user_id === uid() && r.emoji === emoji)) : [...m.alc_reactions, { user_id: uid(), emoji }];
  paintRx(m); Sound.play('pop');
  const q = has ? sb.from('alc_reactions').delete().eq('message_id', mid).eq('user_id', uid()).eq('emoji', emoji) : sb.from('alc_reactions').insert({ message_id: mid, user_id: uid(), emoji });
  const { error } = await q; if (error && !/duplicate/i.test(error.message)) toast('Réaction refusée.', 'err');
}
function renderTyping() {
  const box = $('#typing'); if (!box) return; const conv = convId();
  const who = [...S.typing.keys()].filter((k) => k.startsWith(conv + '|')).map((k) => prof(k.split('|')[1]).display_name);
  box.innerHTML = who.length ? `<i><s></s><s></s><s></s></i><span>${esc(who.join(', '))} ${who.length > 1 ? 'écrivent' : 'écrit'}…</span>` : '';
}

/* ---------- saisie et envoi ---------- */
function autosize(ta) { ta.style.height = '36px'; ta.style.height = Math.min(ta.scrollHeight, 180) + 'px'; }
function refreshSend() { const b = $('#sendBtn'), ta = $('#composerInput'); if (b && ta) b.disabled = !ta.value.trim() && !S.pending.length; }
function renderReplyBar() { const b = $('#replyBar'); if (!b) return; const r = S.replyTo; b.innerHTML = r ? `<div class="reply-bar">${icon('reply')}<span>Réponse à <b>${esc(prof(r.author_id).display_name)}</b> · ${esc((r.content || 'Pièce jointe').slice(0, 90))}</span><button class="icon-btn" data-noreply style="width:26px;height:26px">${icon('x')}</button></div>` : ''; }
function renderTray() {
  const t = $('#tray'); if (!t) return; t.hidden = !S.pending.length;
  t.innerHTML = S.pending.map((f, i) => { const ty = f.file.type; return `<div class="tray-item" data-i="${i}">${ty.startsWith('image/') ? `<img src="${f.preview}" alt="">` : ty.startsWith('video/') ? `<video src="${f.preview}" muted></video>` : icon('file')}<span class="nm">${esc(f.file.name)}</span><button class="rm" data-rm="${i}" aria-label="Retirer">${icon('x')}</button><i class="bar"></i></div>`; }).join('');
  refreshSend();
}
function systemHostNotice(name) {
  openModal({ title: "Ce n'est pas ton logiciel", width: 460,
    body: `<p class="hint" style="margin:0 0 10px">Tu as déposé un raccourci, et Windows l'a remplacé par l'outil qu'il lance : <b>${esc(name)}</b>, un programme de Windows lui-même.</p><p class="hint" style="margin:0">Envoyer ce fichier ne donnerait pas ton logiciel à ton ami, et QG ne peut pas deviner de quel logiciel il s'agit : le raccourci n'arrive jamais jusqu'ici. Il faut envoyer le vrai fichier du logiciel (son installeur, son .exe ou son dossier compressé).</p>`,
    foot: '<button class="btn primary" data-close>Compris</button>' });
}
function addFiles(list) {
  if (!$('#composerInput')) return;
  for (const file of list) {
    if (file.size > MAX_FILE) { toast(`« ${file.name} » dépasse 50 Mo.`, 'err'); continue; }
    if (S.pending.length >= 10) { toast('10 fichiers maximum par message.', 'err'); break; }
    /* Windows remplace un raccourci par le programme qu'il lance : si c'est un outil de Windows, ce n'est pas le logiciel voulu */
    if (/^(wscript|cscript|cmd|powershell|pwsh|mshta|rundll32|explorer|conhost|msiexec|pythonw?|javaw?|node)\.exe$/i.test(file.name)) { systemHostNotice(file.name); continue; }
    S.pending.push({ file, preview: /^(image|video)\//.test(file.type) ? URL.createObjectURL(file) : '' });
  }
  renderTray(); Sound.play('pop'); $('#composerInput').focus();
}
async function sendMessage() {
  const ta = $('#composerInput'); if (!ta || sendMessage.busy) return; const content = ta.value.trim(), files = S.pending.slice(); if (!content && !files.length) return;
  const conv = convId(), type = S.view.type, reply = S.replyTo; sendMessage.busy = true; $('#sendBtn').disabled = true;
  const attachments = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const f = await slimImage(files[i].file), dims = await imageSize(f);
      const url = await uploadFile(f, (p) => $(`#tray .tray-item[data-i="${i}"] .bar`)?.style.setProperty('--p', Math.round(p * 100) + '%'));
      const logo = await logoFor(f);
      attachments.push({ url, name: f.name, size: f.size, type: f.type || 'application/octet-stream', ...dims, ...(logo ? { icon: logo } : {}) });
    }
  } catch (_) { sendMessage.busy = false; refreshSend(); return toast("L'envoi du fichier a échoué. Vérifie ta connexion et réessaie.", 'err'); }
  const row = { author_id: uid(), content, attachments, reply_to: reply?.id || null, [type === 'dm' ? 'dm_id' : 'channel_id']: conv };
  let data = null, error = null;
  try { ({ data, error } = await sb.from('alc_messages').insert(row).select().single()); } catch (err) { error = err || true; }   /* une coupure réseau ne doit jamais bloquer les envois suivants */
  sendMessage.busy = false;
  if (error) { refreshSend(); return toast("Le message n'est pas parti.", 'err'); }
  files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
  if (conv === convId()) { ta.value = ''; autosize(ta); if (typeof Dictee !== 'undefined' && Dictee.state !== 'off') { Dictee.base = ''; Dictee.reset(); } S.pending = []; S.replyTo = null; renderTray(); renderReplyBar(); addMessage(data, true); }
  Sound.play('send'); markRead(conv); enrich(data);
}
async function enrich(m, force) {
  if (!force && enrich.tried.has(m.id)) return; enrich.tried.add(m.id);
  const urls = [...new Set(m.content.match(URL_RE) || [])].slice(0, 2), embeds = [];
  const unfurl = async (url) => { try { const r = await sb.functions.invoke('alc-unfurl', { body: { url } }); return r.data && !r.data.none && !r.data.error ? r.data : null; } catch (_) { return null; } };
  for (const u of urls) {
    const yt = ytId(u); let meta = null;
    if (/\.(png|jpe?g|gif|webp|avif)(\?.*)?$/i.test(u)) { embeds.push({ type: 'image', url: u }); continue; }
    meta = await unfurl(u);
    /* la page ne donne pas d'aperçu : on prend celui de l'accueil du site, le lien reste celui de la page */
    if (!meta && !yt) { try { const o = new URL(u); if (o.pathname.length > 1 || o.search) meta = await unfurl(o.origin + '/'); } catch (_) { /* adresse inhabituelle */ } }
    if (yt) embeds.push({ type: 'youtube', id: yt, url: u, title: meta?.title || '' });
    else if (meta) embeds.push({ type: 'link', url: u, title: meta.title, description: meta.description, image: meta.image, site: meta.site, color: meta.color });
  }
  if (!embeds.length && !(force && (m.embeds || []).length)) return;      /* après une modification, un ancien aperçu devenu faux est retiré */
  /* on l'affiche tout de suite chez soi, sans attendre le retour du serveur */
  const i = S.messages.findIndex((x) => x.id === m.id); if (i >= 0) { const stick = stuck(); S.messages[i].embeds = embeds; rerenderMsg(m.id); if (stick) scrollBottom(true); }
  await sb.from('alc_messages').update({ embeds }).eq('id', m.id);
}
enrich.tried = new Set();
function bindComposer() {
  const ta = $('#composerInput'); if (!ta) return;
  ta.addEventListener('input', () => { autosize(ta); refreshSend(); if (ta.value) sendTyping(); });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && !ta.value) { const last = [...S.messages].reverse().find((m) => m.author_id === uid() && m.content); if (last) { e.preventDefault(); startEdit(last.id); } }
    if (e.key === 'Escape' && S.replyTo) { S.replyTo = null; renderReplyBar(); }
  });
  ta.addEventListener('paste', (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } });
  $('#fileIn').addEventListener('change', (e) => { addFiles([...e.target.files]); e.target.value = ''; });
  $('#feed').addEventListener('scroll', () => { const f = $('#feed'); if (f.scrollTop < 120 && !f.classList.contains('gliding')) loadMore(); if (atBottom()) S.pinned = true; else if (!nearBottom() || Date.now() - (unpin.at || 0) < 1500) S.pinned = false; if (nearBottom() && S.unread[convId()]) markRead(convId()); }, { passive: true });
}
function startEdit(id) {
  const m = S.messages.find((x) => x.id === id), body = $(`#feed .msg[data-id="${id}"] .msg-body`); if (!m || !body) return;
  let node = body.querySelector('.msg-text'); if (!node) { node = document.createElement('div'); node.className = 'msg-text'; (body.querySelector('.msg-top') || body.querySelector('.msg-reply'))?.after(node) || body.prepend(node); if (!node.isConnected) body.prepend(node); }
  const ta = el(`<textarea rows="1" maxlength="4000" style="width:100%"></textarea>`); ta.value = m.content; node.replaceWith(ta); autosize(ta); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  const done = async (save) => {
    const val = ta.value.trim(); ta.onblur = null;
    if (save && val && val !== m.content) { const { error } = await sb.from('alc_messages').update({ content: val, edited_at: new Date().toISOString() }).eq('id', id); if (error) toast('Modification impossible.', 'err'); else { m.content = val; m.edited_at = new Date().toISOString(); enrich(m, true); } }
    rerenderMsg(id); $('#composerInput')?.focus();
  };
  ta.oninput = () => autosize(ta);
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(true); } if (e.key === 'Escape') done(false); };
  ta.onblur = () => done(true);
}
function emojiPop(anchor, onPick) {
  const p = openPop(anchor, `<div class="emo-grid">${EMOJIS.map((e) => `<button data-e="${e}">${e}</button>`).join('')}</div><button class="mi emo-all" data-all>${icon('smile')}Tous les emojis</button>`, { align: 'right' });
  p.onclick = (e) => { if (e.target.closest('[data-all]')) return allEmojiPop(anchor, onPick); const b = e.target.closest('[data-e]'); if (b) { onPick(b.dataset.e); if (!e.shiftKey) closePops(); } };
}
/* tous les emojis, par famille : une famille affichée à la fois pour rester instantané */
function allEmojiPop(anchor, onPick) {
  let cur = store.get('emoFam', 0); if (!EMOJI_ALL[cur]) cur = 0;
  const p = openPop(anchor, `<div class="emo-tabs">${EMOJI_ALL.map((g, i) => `<button data-fam="${i}" title="${esc(g.name)}">${g.list[0]}</button>`).join('')}</div><div class="emo-fam"></div><div class="emo-grid all"></div>`, { align: 'right', cls: 'emo-full' });
  const draw = () => { p.querySelector('.emo-fam').textContent = EMOJI_ALL[cur].name; p.querySelector('.emo-grid').innerHTML = EMOJI_ALL[cur].list.map((e) => `<button data-e="${e}">${e}</button>`).join(''); p.querySelector('.emo-grid').scrollTop = 0; p.querySelectorAll('[data-fam]').forEach((b) => b.classList.toggle('on', +b.dataset.fam === cur)); };
  draw();
  p.onclick = (e) => { const f = e.target.closest('[data-fam]'); if (f) { cur = +f.dataset.fam; store.set('emoFam', cur); Sound.play('tick'); return draw(); } const b = e.target.closest('[data-e]'); if (b) { onPick(b.dataset.e); if (!e.shiftKey) closePops(); } };
}

/* ---------- clics dans la zone principale ---------- */
$('#main').addEventListener('click', async (e) => {
  const t = e.target;
  if (t.closest('[data-menu]')) return $('#shell').classList.toggle('nav-open');
  if (t.closest('[data-toggle-members]')) { store.set('showMembers', !store.get('showMembers', true)); renderMembers(); refreshHead(); return Sound.play('tick'); }
  const dc = t.closest('[data-dmcall]'); if (dc) return startDmCall(dc.dataset.dmcall === 'video');
  if (t.closest('[data-attach]')) return $('#fileIn').click();
  if (t.closest('[data-gif]')) return openGifPicker(sendGif);
  if (t.closest('#sendBtn')) return sendMessage();
  if (t.closest('[data-noreply]')) { S.replyTo = null; return renderReplyBar(); }
  const rm = t.closest('[data-rm]'); if (rm) { const f = S.pending.splice(+rm.dataset.rm, 1)[0]; if (f?.preview) URL.revokeObjectURL(f.preview); return renderTray(); }
  if (t.closest('[data-emoji]')) { const ta = $('#composerInput'); return emojiPop(t.closest('[data-emoji]'), (em) => { const s = ta.selectionStart ?? ta.value.length; ta.value = ta.value.slice(0, s) + em + ta.value.slice(ta.selectionEnd ?? s); ta.selectionStart = ta.selectionEnd = s + em.length; ta.focus(); refreshSend(); Sound.play('pop'); }); }
  const zoom = t.closest('[data-zoom]'); if (zoom) { const all = $$('#feed [data-zoom]'); return openLightbox(all.map((x) => x.currentSrc || x.src), all.indexOf(zoom)); }
  const yt = t.closest('[data-yt]'); if (yt && Priv.on(convId())) return Priv.open('https://www.youtube.com/watch?v=' + yt.dataset.yt);
  if (yt && !yt.querySelector('iframe')) { yt.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${yt.dataset.yt}?autoplay=1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="Vidéo YouTube"></iframe>`; return; }
  const card = t.closest('[data-card]'); if (card) return profileCard(card.dataset.card, card);
  const jump = t.closest('[data-jump]'); if (jump) { const n = $(`#feed .msg[data-id="${jump.dataset.jump}"]`); if (n) glideTo(n, () => { n.classList.remove('flash'); void n.offsetWidth; n.classList.add('flash'); }); return; }
  const msg = t.closest('.msg'); if (!msg) return; const id = msg.dataset.id, m = S.messages.find((x) => x.id === id); if (!m) return;
  const rx = t.closest('[data-rx]'); if (rx) return toggleRx(id, rx.dataset.rx);
  const quick = t.closest('[data-quick]'); if (quick) return toggleRx(id, quick.dataset.quick);
  if (t.closest('[data-react]')) { msg.classList.add('menu-open'); return emojiPop(t.closest('[data-react]'), (em) => toggleRx(id, em)); }
  if (t.closest('[data-reply]')) { S.replyTo = m; renderReplyBar(); return $('#composerInput')?.focus(); }
  if (t.closest('[data-pin]')) return togglePin(id);
  if (t.closest('[data-edit]')) return startEdit(id);
  if (t.closest('[data-del]')) {
    if (!e.shiftKey && !await confirmBox('Supprimer ce message ?', 'Il disparaîtra pour vous deux, définitivement.', 'Supprimer')) return;
    const { error } = await sb.from('alc_messages').delete().eq('id', id); if (error) return toast('Suppression impossible.', 'err');
    onMessageChange({ eventType: 'DELETE', old: { id } }); Sound.play('off');
  }
});
$('#lightbox').addEventListener('click', (e) => { const n = e.target.closest('[data-lb]'); if (n) return stepLightbox(+n.dataset.lb); const act = e.target.closest('[data-lbact]'); if (act) return act.dataset.lbact === 'copy' ? copyImage(LB.list[LB.i]) : saveImage(LB.list[LB.i], 'image'); if (!e.target.closest('a')) $('#lightbox').hidden = true; });

/* glisser-déposer */
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', (e) => { if (!hasFiles(e) || !$('#composerInput')) return; dragDepth++; $('#dropveil').hidden = false; });
window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#dropveil').hidden = true; });
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth = 0; $('#dropveil').hidden = true; addFiles([...e.dataTransfer.files]); });

/* une image ou une vidéo qui finit de charger agrandit la conversation : si on était en bas, on y reste, sans à-coup */
['load', 'loadedmetadata'].forEach((ev) => document.addEventListener(ev, (e) => {
  const t = e.target, f = t && t.closest && t.closest('#feed'); if (!f) return;
  if (ev === 'loadedmetadata' && t.tagName === 'VIDEO' && t.videoWidth && t.videoHeight) t.style.aspectRatio = t.videoWidth + ' / ' + t.videoHeight;
  if (S.pinned && !f.classList.contains('gliding')) f.scrollTop = f.scrollHeight;
}, true));

/* Écrire sans cliquer : dès qu'on tape au clavier dans un salon ou une conversation, le texte va dans la zone d'écriture.
   Entrée envoie aussi le message quand la zone n'a pas le curseur. Rien ne bouge si une fenêtre, un menu ou un autre champ est ouvert. */
document.addEventListener('keydown', (e) => {
  const ta = $('#composerInput'); if (!ta || ta.disabled || e.defaultPrevented || e.isComposing) return;
  const a = document.activeElement;
  if (a === ta) return;
  if (a && a !== document.body && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  if (document.querySelector('.modal-wrap, .modal, #lightbox:not([hidden]), #popHost .pop:not(.hover-card)')) return;
  if (typeof MuteKey !== 'undefined' && MuteKey.capturing) return;
  const paste = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'v';
  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
    if (a && a !== document.body && /^(BUTTON|A|SUMMARY)$/.test(a.tagName)) return;
    if (ta.value.trim() || S.pending.length) { e.preventDefault(); sendMessage(); }
    return;
  }
  if (!paste && (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1)) return;
  if (e.key === ' ' && a && a !== document.body && /^(BUTTON|A|SUMMARY)$/.test(a.tagName)) return;
  ta.focus({ preventScroll: true }); const n = ta.value.length; try { ta.setSelectionRange(n, n); } catch (_) { /* champ non sélectionnable */ }
});

/* Entrée envoie le message. Posé une fois pour toute la page (et non sur la zone d'écriture elle-même) : l'envoi marche
   quelle que soit la façon dont la zone a été affichée, avec la touche Entrée du pavé numérique, et avec les claviers de téléphone. */
let shiftEnterAt = 0;
document.addEventListener('keydown', (e) => {
  if (e.target?.id !== 'composerInput') return;
  const enter = e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.keyCode === 13;
  if (!enter) return;
  if (e.shiftKey) { shiftEnterAt = Date.now(); return; }                    /* Maj+Entrée : retour à la ligne */
  if (e.isComposing && e.keyCode === 229) return;                           /* saisie assistée en cours : traité juste en dessous */
  e.preventDefault(); sendMessage();
}, true);
document.addEventListener('beforeinput', (e) => {
  if (e.target?.id !== 'composerInput' || (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph')) return;
  if (Date.now() - shiftEnterAt < 400) return;
  e.preventDefault(); sendMessage();
}, true);

/* Dans une fenêtre (nouveau salon, code d'accès, mot de passe…), Entrée dans un champ valide comme le bouton principal. */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
  const t = e.target; if (!t || t.tagName !== 'INPUT' || t.onkeydown || /^(checkbox|radio|file|range|button|submit)$/.test(t.type)) return;   /* champ qui gère déjà Entrée : pas de double validation */
  const b = t.closest('.modal')?.querySelector('.modal-foot .btn.primary:not([disabled])'); if (!b) return;
  e.preventDefault(); b.click();
});

/* fil d'Ariane du salon parent dans l'en-tête d'une sous-catégorie */
document.addEventListener('click', (e) => { const g = e.target.closest?.('[data-chan-go]'); if (!g) return; const c = channelOf(g.dataset.chanGo); if (c) { Sound.play('tick'); setView({ type: c.kind === 'voice' ? 'voice' : 'channel', id: c.id, serverId: c.server_id }); } });
