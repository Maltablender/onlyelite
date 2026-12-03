/* QG — notifications : voyants, fenêtre en bas à droite, sourdine */
const Mute = {
  cache: null, cacheKey: '',
  get() {
    const k = 'mute:' + uid(); if (Mute.cacheKey !== k || !Mute.cache) { const m = store.get(k, {}) || {}; Mute.cache = { all: !!m.all, ch: m.ch || {}, sv: m.sv || {}, dm: m.dm || {} }; Mute.cacheKey = k; }
    return Mute.cache;
  },
  set(m) { Mute.cache = m; Mute.cacheKey = 'mute:' + uid(); store.set(Mute.cacheKey, m); renderDock(); renderSide(); renderMembers(); },
  direct: (id) => { const m = Mute.get(); return !!(m.ch[id] || m.dm[id]); },
  conv(id) { const m = Mute.get(); if (m.ch[id] || m.dm[id]) return true; const c = channelOf(id); return !!(c && m.sv[c.server_id]); },
  toggle(kind, id, name) {
    const m = Mute.get(), on = !m[kind][id]; if (on) m[kind][id] = 1; else delete m[kind][id]; Mute.set(m); Sound.play(on ? 'off' : 'on');
    if (on) { if (kind === 'sv') S.channels.filter((c) => c.server_id === id).forEach((c) => Notif.clear(c.id)); else Notif.clear(id); }
    toast(on ? `Notifications coupées : ${name}` : `Notifications réactivées : ${name}`);
  },
};
const unreadOn = (id) => (Mute.conv(id) ? 0 : S.unread[id] || 0);
/* le petit voyant d'une ligne (ou la cloche barrée si la conversation est en sourdine) */
function pipHTML(id, bare) {
  if (Mute.direct(id)) return bare ? '' : `<span class="lock" title="Notifications coupées">${icon('belloff')}</span>`;
  const n = unreadOn(id); return n ? `<i class="pip ${n > 1 ? 'num' : ''}" title="${n > 1 ? n + ' nouveaux messages' : 'Nouveau message'}">${n > 1 ? (n > 99 ? '99+' : n) : ''}</i>` : '';
}

const Notif = {
  host: null, cards: [],
  body(m) {
    const att = (m.attachments || [])[0], emb = (m.embeds || [])[0], more = (m.attachments || []).length - 1;
    const linkOnly = /^https?:\/\/\S+$/.test((m.content || '').trim());
    let text = m.content && !(linkOnly && emb) ? `<p class="nt-text">${esc(m.content.length > 200 ? m.content.slice(0, 200) + '…' : m.content)}</p>` : '', media = '';
    if (att) {
      const u = safeUrl(att.url), t = att.type || '';
      media = u && t.startsWith('image/') ? `<span class="nt-media"><img src="${esc(u)}" alt="">${more > 0 ? `<i>+${more}</i>` : ''}</span>`
        : `<span class="nt-file">${icon(t.startsWith('video/') ? 'video' : t.startsWith('audio/') ? 'volume' : 'file')}<b>${t.startsWith('video/') ? 'Vidéo' : t.startsWith('audio/') ? 'Message audio' : esc(att.name || 'Fichier')}</b></span>`;
    } else if (emb) {
      if (emb.type === 'youtube' && /^[\w-]{11}$/.test(emb.id || '')) media = `<span class="nt-link"><span class="nt-cover"><img src="https://i.ytimg.com/vi/${emb.id}/mqdefault.jpg" alt=""></span><span class="nt-meta"><small>YouTube</small><b>${esc(emb.title || 'Vidéo')}</b></span></span>`;
      else if (emb.type === 'image' && safeUrl(emb.url)) media = `<span class="nt-media"><img src="${esc(safeUrl(emb.url))}" alt=""></span>`;
      else if (safeUrl(emb.url)) { let host = ''; try { host = new URL(emb.url).hostname.replace(/^www\./, ''); } catch (_) { /* adresse inhabituelle */ }
        media = `<span class="nt-link">${safeUrl(emb.image) ? `<span class="nt-cover"><img src="${esc(safeUrl(emb.image))}" alt="" onerror="this.parentNode.remove()"></span>` : ''}<span class="nt-meta"><small>${esc(emb.site || host)}</small><b>${esc(emb.title || host)}</b></span></span>`; }
    }
    return text + media || '<p class="nt-text">Nouveau message</p>';
  },
  show(m) {
    if (!Notif.host) { Notif.host = el('<div id="notifs" class="notifs" aria-live="polite"></div>'); document.body.append(Notif.host); setInterval(Notif.tick, 250); }
    const a = prof(m.author_id), c = m.channel_id ? channelOf(m.channel_id) : null, s = c ? serverOf(c.server_id) : null, conv = m.channel_id || m.dm_id;
    const where = c ? `${emo(c.emoji || '#')} ${esc(c.name)}${s ? ' · ' + esc(s.name) : ''}` : 'Message privé';
    const card = el(`<div class="nt" role="button" tabindex="0" style="--c:${safeColor(a.accent)}"><button class="nt-x" aria-label="Fermer la notification">${icon('x')}</button>
      <div class="nt-head">${avatar(a, 38)}<div class="nt-who"><b>${esc(a.display_name)}</b><span>${where}</span></div></div><div class="nt-body">${Notif.body(m)}</div><i class="nt-bar"></i></div>`);
    const item = { id: m.id, conv, card, left: 7000 };
    card.onclick = (e) => {
      if (e.target.closest('.nt-x')) return Notif.close(item);
      Notif.clear(conv); if (c) setView({ type: 'channel', id: c.id, serverId: c.server_id }); else setView({ type: 'dm', id: m.dm_id });
    };
    card.onkeydown = (e) => { if (e.key === 'Enter') card.click(); };
    Notif.host.append(card); Notif.cards.push(item); while (Notif.cards.length > 3) Notif.close(Notif.cards[0], true);
  },
  update(m) { const it = Notif.cards.find((x) => x.id === m.id); if (it) { it.card.querySelector('.nt-body').innerHTML = Notif.body(m); it.left = Math.max(it.left, 5000); } },
  drop(id) { const it = Notif.cards.find((x) => x.id === id); if (it) Notif.close(it); },
  clear(conv) { Notif.cards.filter((x) => x.conv === conv).forEach((x) => Notif.close(x)); },
  close(it, now) { const i = Notif.cards.indexOf(it); if (i < 0) return; Notif.cards.splice(i, 1); if (now) return it.card.remove(); it.card.classList.add('out'); setTimeout(() => it.card.remove(), 280); },
  /* le compte à rebours ne tourne que si la fenêtre est devant et que la souris n'est pas sur la carte : rien ne disparaît sans avoir été vu */
  tick() {
    if (!document.hasFocus()) return;
    Notif.cards.slice().forEach((it) => { if (it.card.matches(':hover')) return; it.left -= 250; it.card.style.setProperty('--left', Math.max(0, it.left / 7000)); if (it.left <= 0) Notif.close(it); });
  },
};
